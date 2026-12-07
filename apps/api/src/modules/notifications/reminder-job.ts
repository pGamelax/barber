import type pg from "pg";
import type { Logger } from "pino";
import { whenLabel } from "./appointment-email.js";

/**
 * Lembretes ao cliente (ADR-051), rodados pelo worker a cada poucos minutos (fila `reminders`):
 *  - 24 h antes: horários confirmados que entraram na janela de 24 h, marcados com mais de 24 h
 *    de antecedência e ainda a mais de 3 h (senão o lembrete chegaria colado à confirmação);
 *  - 2 h antes: confirmados na janela de 2 h, marcados com mais de 3 h de antecedência.
 * A linha em `appointment_reminders` e o e-mail (outbox) são gravados na mesma transação; a chave
 * (agendamento, tipo, horário) impede duplicar. Cancelado antes da janela: não sai lembrete.
 * Remarcado (ADR-055): o novo horário ganha os próprios lembretes, e a antecedência conta da remarcação.
 * Só para clientes com conta (e-mail confirmado), como os demais e-mails (ADR-049).
 */
export async function runReminders(
  pool: pg.Pool,
  log: Pick<Logger, "info">,
): Promise<{ "24h": number; "2h": number; emails: number }> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const { rows: due } = await client.query<{
      appointment_id: string;
      kind: "24h" | "2h";
    }>(`
      with due as (
        select a.id, a.organization_id, a.starts_at, '24h' as kind
          from appointments a
         where a.status = 'confirmed'
           and a.starts_at > now() + interval '3 hours'
           and a.starts_at <= now() + interval '24 hours'
           and coalesce(a.rescheduled_at, a.created_at) <= a.starts_at - interval '24 hours'
        union all
        select a.id, a.organization_id, a.starts_at, '2h'
          from appointments a
         where a.status = 'confirmed'
           and a.starts_at > now()
           and a.starts_at <= now() + interval '2 hours'
           and coalesce(a.rescheduled_at, a.created_at) <= a.starts_at - interval '3 hours'
      )
      insert into appointment_reminders (appointment_id, organization_id, starts_at, kind)
      select id, organization_id, starts_at, kind from due
      on conflict do nothing
      returning appointment_id, kind`);

    let emails = 0;
    if (due.length) {
      const { rows } = await client.query<{
        id: string;
        organization_id: string;
        starts_at: Date;
        total_price_cents: number;
        cancellation_window_minutes: number;
        org_name: string;
        slug: string;
        timezone: string;
        phone: string | null;
        address_line: string | null;
        address_number: string | null;
        district: string | null;
        city: string | null;
        state: string | null;
        barber_name: string;
        customer_name: string;
        user_id: string | null;
        email: string | null;
        services: string[] | null;
      }>(
        `select a.id, a.organization_id, a.starts_at, a.total_price_cents, o.cancellation_window_minutes,
                o.name as org_name, o.slug, o.timezone, o.phone, o.address_line, o.address_number, o.district, o.city, o.state,
                b.display_name as barber_name, c.full_name as customer_name, u.email, u.id as user_id,
                (select array_agg(s.service_name order by s.position) from appointment_services s where s.appointment_id = a.id) as services
           from appointments a
           join organizations o on o.id = a.organization_id
           join barbers b on b.id = a.barber_id
           join customers c on c.id = a.customer_id
           left join users u on u.id = c.user_id
          where a.id = any($1::uuid[])`,
        [due.map((d) => d.appointment_id)],
      );
      const byId = new Map(rows.map((r) => [r.id, r]));
      for (const d of due) {
        const r = byId.get(d.appointment_id);
        if (!r?.email || !r.services?.length) continue;
        const address = [
          [r.address_line, r.address_number].filter(Boolean).join(", "),
          r.district,
          [r.city, r.state].filter(Boolean).join("/"),
        ]
          .filter(Boolean)
          .join(" · ");
        const limit =
          r.starts_at.getTime() - r.cancellation_window_minutes * 60_000;
        const payload = {
          template: "appointment_reminder",
          to: r.email,
          data: {
            name: r.customer_name,
            organizationName: r.org_name,
            slug: r.slug,
            when: whenLabel(r.starts_at, r.timezone),
            barberName: r.barber_name,
            services: r.services,
            totalCents: Number(r.total_price_cents),
            address: address || null,
            phone: r.phone,
            cancelUntil:
              limit > Date.now()
                ? whenLabel(new Date(limit), r.timezone)
                : null,
            hoursBefore: d.kind === "24h" ? 24 : 2,
          },
        };
        await client.query(
          `insert into outbox_events (organization_id, event_type, payload) values ($1, 'email.send', $2)`,
          [r.organization_id, payload],
        );
        emails++;
        // Push no app do cliente (ADR-052), junto do e-mail.
        if (r.user_id) {
          const push = {
            userIds: [r.user_id],
            app: "cliente",
            title: d.kind === "24h" ? "Lembrete do seu horário" : "Seu horário é daqui a pouco",
            body: `${r.org_name} · ${payload.data.when} com ${r.barber_name}`,
            url: "/horarios",
          };
          await client.query(`insert into outbox_events (organization_id, event_type, payload) values ($1, 'push.send', $2)`, [r.organization_id, push]);
        }
      }
    }
    await client.query("commit");
    const result = {
      "24h": due.filter((d) => d.kind === "24h").length,
      "2h": due.filter((d) => d.kind === "2h").length,
      emails,
    };
    if (due.length) log.info(result, "lembretes gerados");
    return result;
  } catch (err) {
    await client.query("rollback").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
