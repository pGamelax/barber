import { and, eq, inArray } from "drizzle-orm";
import type { Tx } from "../../infra/db/context.js";
import { appointments, barbers, customers, organizationMembers, organizations } from "../../infra/db/schema/index.js";
import { enqueuePush } from "../../shared/outbox.js";
import { localDate } from "../scheduling/index.js";
import { whenLabel } from "./appointment-email.js";

export type StaffPushKind = "new" | "request" | "cancelled_by_customer";

/**
 * Aviso no app da barbearia (ADR-052): dono e gerentes ativos e o profissional do horário (se
 * tiver conta), menos quem fez a ação. Vai pelo outbox na mesma transação da mudança.
 */
export async function notifyStaff(tx: Tx, appointmentId: string, kind: StaffPushKind, actorUserId?: string): Promise<void> {
  const [row] = await tx
    .select({ a: appointments, org: organizations, barberName: barbers.displayName, barberUserId: barbers.userId, customerName: customers.fullName })
    .from(appointments)
    .innerJoin(organizations, eq(organizations.id, appointments.organizationId))
    .innerJoin(barbers, eq(barbers.id, appointments.barberId))
    .innerJoin(customers, eq(customers.id, appointments.customerId))
    .where(eq(appointments.id, appointmentId));
  if (!row) return;
  const { a, org } = row;
  const members = await tx
    .select({ userId: organizationMembers.userId, role: organizationMembers.role })
    .from(organizationMembers)
    .where(and(eq(organizationMembers.organizationId, org.id), eq(organizationMembers.status, "active"), inArray(organizationMembers.role, ["owner", "manager", "barber"])));
  const userIds = members
    .filter((m) => m.role !== "barber" || m.userId === row.barberUserId)
    .map((m) => m.userId)
    .filter((id) => id !== actorUserId);
  if (!userIds.length) return;
  const when = whenLabel(a.startsAt, org.timezone);
  const title = kind === "cancelled_by_customer" ? "Cancelamento" : kind === "request" ? "Novo pedido de horário" : "Novo agendamento";
  const body =
    kind === "cancelled_by_customer"
      ? `${row.customerName} cancelou ${when} (${row.barberName}).`
      : `${row.customerName} · ${when} com ${row.barberName}${kind === "request" ? ". Confirme na agenda." : ""}`;
  await enqueuePush(tx, { userIds, app: "gestao", title, body, url: `/barbearia/${org.id}/agenda?data=${localDate(a.startsAt.getTime(), org.timezone)}` }, org.id);
}
