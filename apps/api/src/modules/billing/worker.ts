import type { Job } from "pg-boss";
import type pg from "pg";
import type { Logger } from "pino";
import type { AsaasClient } from "../../infra/billing/asaas.js";
import { describe, priceOf } from "./access.js";

/** Carência depois do vencimento não pago (P-12): 7 dias. */
export const GRACE_DAYS = 7;
const addMonth = (date: string) => {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m, 1, 12)); // primeiro dia do mês seguinte
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0, 12)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
};

type Payment = { id?: string; subscription?: string; status?: string; dueDate?: string; invoiceUrl?: string };

/**
 * Aplica um evento do Asaas (ADR-053) à assinatura, numa transação, uma vez só (processed_at).
 * Pago → ativa até um mês depois do vencimento; vencido → atrasada com carência de 7 dias;
 * assinatura removida → cancelada. Evento de uma cobrança mais antiga que a última paga não
 * regride o estado (o Asaas pode entregar fora de ordem).
 */
export async function processBillingEvent(pool: pg.Pool, eventId: string, log: Pick<Logger, "info" | "warn">): Promise<string> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const { rows } = await client.query<{ type: string; payload: { payment?: Payment; subscription?: { id?: string } } }>(
      `select type, payload from billing_events where event_id = $1 and processed_at is null for update`,
      [eventId],
    );
    const ev = rows[0];
    if (!ev) {
      await client.query("commit");
      return "already";
    }
    const pay = ev.payload.payment;
    const subId = pay?.subscription ?? ev.payload.subscription?.id;
    let outcome = "ignored";
    const { rows: subs } = subId
      ? await client.query<{ id: string; organization_id: string; status: string; paid_through: string | null }>(
          `select id, organization_id, status, paid_through::text from subscriptions where asaas_subscription_id = $1 for update`,
          [subId],
        )
      : { rows: [] };
    const s = subs[0];
    if (s) {
      const due = pay?.dueDate;
      const newer = !!due && (!s.paid_through || due > s.paid_through);
      switch (ev.type) {
        case "PAYMENT_CREATED":
        case "PAYMENT_UPDATED":
          if (due && newer && (pay?.status === "PENDING" || pay?.status === "OVERDUE")) {
            await client.query(`update subscriptions set pending_invoice_url = $2, next_due_date = $3, updated_at = now() where id = $1`, [s.id, pay?.invoiceUrl ?? null, due]);
            outcome = "pending";
          }
          break;
        case "PAYMENT_CONFIRMED":
        case "PAYMENT_RECEIVED":
          if (due && (!s.paid_through || due >= s.paid_through)) {
            const until = addMonth(due);
            await client.query(
              `update subscriptions set status = 'active', paid_through = $2, current_period_start = $2::date, current_period_end = $3::date,
                      next_due_date = $3::date, grace_until = null, pending_invoice_url = null, updated_at = now() where id = $1`,
              [s.id, due, until],
            );
            outcome = "active";
          }
          break;
        case "PAYMENT_OVERDUE":
          if (due && newer && s.status !== "canceled") {
            await client.query(
              `update subscriptions set status = 'past_due', grace_until = ($2::date + 1)::timestamptz + make_interval(days => $3), pending_invoice_url = coalesce($4, pending_invoice_url), updated_at = now() where id = $1`,
              [s.id, due, GRACE_DAYS, pay?.invoiceUrl ?? null],
            );
            outcome = "past_due";
          }
          break;
        case "SUBSCRIPTION_DELETED":
        case "SUBSCRIPTION_INACTIVATED":
          await client.query(`update subscriptions set status = 'canceled', canceled_at = now(), updated_at = now() where id = $1`, [s.id]);
          outcome = "canceled";
          break;
      }
      if (outcome !== "ignored") {
        await client.query(
          `insert into audit_logs (organization_id, action, entity_type, entity_id, metadata) values ($1, $2, 'subscription', $3, $4)`,
          [s.organization_id, `billing.${outcome}`, s.id, { event: ev.type, eventId, dueDate: due ?? null }],
        );
      }
    } else {
      log.warn({ eventId, type: ev.type, subId }, "billing: evento sem assinatura conhecida");
    }
    await client.query(`update billing_events set processed_at = now() where event_id = $1`, [eventId]);
    await client.query("commit");
    log.info({ eventId, type: ev.type, outcome }, "billing: evento processado");
    return outcome;
  } catch (err) {
    await client.query("rollback").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export function makeBillingHandler(deps: { pool: pg.Pool; log: Pick<Logger, "info" | "warn" | "error"> }) {
  return async (jobs: Job<{ billingEventId?: string }>[]) => {
    for (const job of jobs) {
      const id = job.data.billingEventId;
      if (!id) {
        deps.log.error({ jobId: job.id }, "billing: job sem id de evento");
        continue;
      }
      await processBillingEvent(deps.pool, id, deps.log);
    }
  };
}

/**
 * Diário: o valor acompanha o número de profissionais ativos. Se mudou, atualiza a assinatura
 * no Asaas (inclusive a cobrança em aberto) e grava o novo valor.
 */
export async function syncBillingValues(
  pool: pg.Pool,
  asaas: AsaasClient,
  cfg: { baseCents: number; perBarberCents: number },
  log: Pick<Logger, "info" | "warn">,
): Promise<number> {
  const { rows } = await pool.query<{ id: string; asaas_subscription_id: string; value_cents: number | null; barbers: number }>(`
    select s.id, s.asaas_subscription_id, s.value_cents,
           (select count(*)::int from barbers b where b.organization_id = s.organization_id and b.is_active) as barbers
      from subscriptions s
     where s.asaas_subscription_id is not null and s.status in ('trialing', 'active', 'past_due')`);
  let changed = 0;
  for (const r of rows) {
    const price = priceOf(cfg, r.barbers);
    if (price.totalCents === r.value_cents) continue;
    try {
      await asaas.updateSubscriptionValue(r.asaas_subscription_id, price.totalCents, describe(price.barbers));
      await pool.query(`update subscriptions set value_cents = $2, quantity = $3, updated_at = now() where id = $1`, [r.id, price.totalCents, price.barbers]);
      changed++;
    } catch (err) {
      log.warn({ subscriptionId: r.id, err: (err as Error).message }, "billing: falha ao atualizar valor; tenta amanhã");
    }
  }
  if (changed) log.info({ changed }, "billing: valores atualizados");
  return changed;
}
