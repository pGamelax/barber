import { asc, eq } from "drizzle-orm";
import type { Tx } from "../../infra/db/context.js";
import {
  appointmentServices,
  appointments,
  barbers,
  customers,
  organizations,
  users,
} from "../../infra/db/schema/index.js";
import { enqueueEmail, enqueuePush } from "../../shared/outbox.js";

export type AppointmentEmailKind = "received" | "confirmed" | "cancelled" | "rescheduled";

/** "sábado, 12/12 às 10:00" no fuso da barbearia. */
export function whenLabel(at: Date, tz: string): string {
  const day = new Intl.DateTimeFormat("pt-BR", {
    timeZone: tz,
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
  }).format(at);
  const time = new Intl.DateTimeFormat("pt-BR", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(at);
  return `${day} às ${time}`;
}

/**
 * E-mail ao cliente sobre um agendamento (Fase 3, entrega 3b; ADR-049). Vai pelo outbox na mesma
 * transação da mudança: só existe se ela for gravada. Só para clientes com conta (e-mail confirmado
 * no cadastro); cliente cadastrado só pela equipe, sem conta, não recebe. Horário já passado também não.
 */
export async function notifyCustomer(
  tx: Tx,
  appointmentId: string,
  kind: AppointmentEmailKind,
  opts: { by?: "customer" | "barbershop"; reason?: string | null; previous?: Date } = {},
): Promise<boolean> {
  const [row] = await tx
    .select({
      a: appointments,
      org: organizations,
      barberName: barbers.displayName,
      customerName: customers.fullName,
      email: users.email,
      userId: users.id,
    })
    .from(appointments)
    .innerJoin(organizations, eq(organizations.id, appointments.organizationId))
    .innerJoin(barbers, eq(barbers.id, appointments.barberId))
    .innerJoin(customers, eq(customers.id, appointments.customerId))
    .innerJoin(users, eq(users.id, customers.userId))
    .where(eq(appointments.id, appointmentId));
  if (!row?.email || row.a.startsAt.getTime() <= Date.now()) return false;

  const { a, org } = row;
  const items = await tx
    .select({ name: appointmentServices.serviceName })
    .from(appointmentServices)
    .where(eq(appointmentServices.appointmentId, appointmentId))
    .orderBy(asc(appointmentServices.position));
  const address = [
    [org.addressLine, org.addressNumber].filter(Boolean).join(", "),
    org.district,
    [org.city, org.state].filter(Boolean).join("/"),
  ]
    .filter(Boolean)
    .join(" · ");
  const limit = a.startsAt.getTime() - org.cancellationWindowMinutes * 60_000;
  const data = {
    name: row.customerName,
    organizationName: org.name,
    slug: org.slug,
    when: whenLabel(a.startsAt, org.timezone),
    barberName: row.barberName,
    services: items.map((i) => i.name),
    totalCents: a.totalPriceCents,
    address: address || null,
    phone: org.phone,
    cancelUntil:
      kind !== "cancelled" && limit > Date.now()
        ? whenLabel(new Date(limit), org.timezone)
        : null,
  };
  const to = row.email;
  if (kind === "cancelled") {
    await enqueueEmail(
      tx,
      {
        template: "appointment_cancelled",
        to,
        data: {
          ...data,
          by: opts.by ?? "barbershop",
          reason: opts.reason ?? null,
        },
      },
      org.id,
    );
  } else if (kind === "rescheduled") {
    await enqueueEmail(
      tx,
      {
        template: "appointment_rescheduled",
        to,
        data: { ...data, previousWhen: opts.previous ? whenLabel(opts.previous, org.timezone) : null },
      },
      org.id,
    );
  } else {
    await enqueueEmail(
      tx,
      {
        template:
          kind === "confirmed"
            ? "appointment_confirmed"
            : "appointment_received",
        to,
        data,
      },
      org.id,
    );
  }
  // Push no app do cliente (ADR-052): confirmação, remarcação e cancelamento pela barbearia.
  if (kind === "rescheduled") {
    await enqueuePush(tx, { userIds: [row.userId], app: "cliente", title: "Horário remarcado", body: `${org.name} · agora ${data.when} com ${row.barberName}`, url: "/horarios" }, org.id);
  } else if (kind === "confirmed") {
    await enqueuePush(tx, { userIds: [row.userId], app: "cliente", title: "Horário confirmado", body: `${org.name} · ${data.when} com ${row.barberName}`, url: "/horarios" }, org.id);
  } else if (kind === "cancelled" && (opts.by ?? "barbershop") === "barbershop") {
    await enqueuePush(
      tx,
      { userIds: [row.userId], app: "cliente", title: "Horário cancelado", body: `${org.name} cancelou seu horário de ${data.when}.${opts.reason ? ` Motivo: ${opts.reason}` : ""}`, url: `/b/${org.slug}` },
      org.id,
    );
  }
  return true;
}
