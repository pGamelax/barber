import { and, asc, eq, gte, inArray, isNull, lt } from "drizzle-orm";
import {
  ErrorCode,
  PAYMENT_METHODS,
  type CashDayOutput,
  type CashTotals,
  type CloseCashInput,
  type OrgRole,
  type PaymentMethod,
  type PaymentSummary,
} from "@barber/shared";
import type { Database } from "../../infra/db/client.js";
import { withDbContext, type Tx } from "../../infra/db/context.js";
import {
  appointmentServices,
  appointments,
  auditLogs,
  barbers,
  cashClosings,
  customers,
  organizations,
  payments,
  users,
} from "../../infra/db/schema/index.js";
import { AppError, errors } from "../../shared/errors.js";
import {
  addDays,
  hhmm,
  localMinutes,
  zonedToInstant,
} from "../scheduling/index.js";

/**
 * Caixa (Fase 5, ADR-054). Receber = concluir o atendimento (se ainda não estava) e registrar
 * forma de pagamento, desconto e gorjeta, numa transação. Estorno marca e guarda o motivo.
 * Fechamento do dia compara o dinheiro esperado na gaveta com o contado.
 */
type Ctx = { orgId: string; userId: string; role: OrgRole };
const STAFF: OrgRole[] = ["owner", "manager"];
const scopeOf = (c: Ctx) => ({
  scope: "tenant" as const,
  orgId: c.orgId,
  userId: c.userId,
});
const requireStaff = (c: Ctx) => {
  if (!STAFF.includes(c.role))
    throw errors.forbidden("Só o proprietário e gerentes acessam o caixa");
};

function summary(p: typeof payments.$inferSelect): PaymentSummary {
  return {
    id: p.id,
    method: p.method,
    grossCents: p.grossCents,
    discountCents: p.discountCents,
    amountCents: p.amountCents,
    tipCents: p.tipCents,
    receivedAt: p.receivedAt.toISOString(),
  };
}

async function myBarberId(tx: Tx, ctx: Ctx) {
  const [b] = await tx
    .select({ id: barbers.id })
    .from(barbers)
    .where(
      and(
        eq(barbers.organizationId, ctx.orgId),
        eq(barbers.userId, ctx.userId),
      ),
    );
  return b?.id ?? null;
}

export async function checkout(
  db: Database,
  ctx: Ctx,
  appointmentId: string,
  input: {
    method: PaymentMethod;
    discountCents: number;
    tipCents: number;
    note?: string;
  },
): Promise<PaymentSummary> {
  return withDbContext(db, scopeOf(ctx), async (tx) => {
    const [a] = await tx
      .select()
      .from(appointments)
      .where(eq(appointments.id, appointmentId))
      .for("no key update");
    if (!a) throw errors.notFound("Agendamento não encontrado");
    const mine = await myBarberId(tx, ctx);
    if (!STAFF.includes(ctx.role) && a.barberId !== mine)
      throw errors.notFound("Agendamento não encontrado");
    if (a.status === "confirmed" && a.startsAt.getTime() > Date.now()) {
      throw new AppError(
        ErrorCode.APPOINTMENT_NOT_STARTED,
        409,
        "Só dá para receber a partir do horário de início",
      );
    }
    if (a.status !== "confirmed" && a.status !== "completed")
      throw new AppError(
        ErrorCode.INVALID_TRANSITION,
        409,
        "Este agendamento não pode ser recebido",
      );
    const [paid] = await tx
      .select({ id: payments.id })
      .from(payments)
      .where(and(eq(payments.appointmentId, a.id), isNull(payments.voidedAt)));
    if (paid)
      throw errors.conflict(
        ErrorCode.CONFLICT,
        "Este atendimento já foi recebido",
      );
    if (input.discountCents > a.totalPriceCents)
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        400,
        "O desconto é maior que o valor",
        { field: "discountCents" },
      );

    if (a.status === "confirmed") {
      await tx
        .update(appointments)
        .set({ status: "completed", updatedAt: new Date() })
        .where(eq(appointments.id, a.id));
      await tx
        .insert(auditLogs)
        .values({
          organizationId: ctx.orgId,
          actorUserId: ctx.userId,
          action: "appointment.completed",
          entityType: "appointment",
          entityId: a.id,
          metadata: { from: "confirmed", via: "checkout" },
        });
    }
    const [p] = await tx
      .insert(payments)
      .values({
        organizationId: ctx.orgId,
        appointmentId: a.id,
        barberId: a.barberId,
        customerId: a.customerId,
        method: input.method,
        grossCents: a.totalPriceCents,
        discountCents: input.discountCents,
        amountCents: a.totalPriceCents - input.discountCents,
        tipCents: input.tipCents,
        note: input.note || null,
        receivedBy: ctx.userId,
      })
      .returning();
    await tx.insert(auditLogs).values({
      organizationId: ctx.orgId,
      actorUserId: ctx.userId,
      action: "payment.create",
      entityType: "payment",
      entityId: p!.id,
      metadata: {
        appointmentId: a.id,
        method: input.method,
        amountCents: p!.amountCents,
        tipCents: input.tipCents,
        discountCents: input.discountCents,
      },
    });
    return summary(p!);
  });
}

export async function voidPayment(
  db: Database,
  ctx: Ctx,
  paymentId: string,
  reason: string,
): Promise<void> {
  requireStaff(ctx);
  await withDbContext(db, scopeOf(ctx), async (tx) => {
    const [p] = await tx
      .select()
      .from(payments)
      .where(eq(payments.id, paymentId))
      .for("update");
    if (!p) throw errors.notFound("Recebimento não encontrado");
    if (p.voidedAt) return;
    await tx
      .update(payments)
      .set({ voidedAt: new Date(), voidedBy: ctx.userId, voidReason: reason })
      .where(eq(payments.id, p.id));
    await tx
      .insert(auditLogs)
      .values({
        organizationId: ctx.orgId,
        actorUserId: ctx.userId,
        action: "payment.void",
        entityType: "payment",
        entityId: p.id,
        metadata: { reason, amountCents: p.amountCents },
      });
  });
}

function totalsOf(list: (typeof payments.$inferSelect)[]): CashTotals {
  const valid = list.filter((p) => !p.voidedAt);
  const byMethod = Object.fromEntries(
    PAYMENT_METHODS.map((m) => [m, 0]),
  ) as Record<PaymentMethod, number>;
  for (const p of valid) byMethod[p.method] += p.amountCents;
  return {
    byMethod,
    amountCents: valid.reduce((n, p) => n + p.amountCents, 0),
    tipCents: valid.reduce((n, p) => n + p.tipCents, 0),
    discountCents: valid.reduce((n, p) => n + p.discountCents, 0),
    count: valid.length,
    expectedCashCents: valid
      .filter((p) => p.method === "cash")
      .reduce((n, p) => n + p.amountCents + p.tipCents, 0),
  };
}

async function dayRange(tx: Tx, orgId: string, date: string) {
  const [o] = await tx
    .select({ tz: organizations.timezone })
    .from(organizations)
    .where(eq(organizations.id, orgId));
  const tz = o!.tz;
  return {
    tz,
    start: new Date(zonedToInstant(date, 0, tz)),
    end: new Date(zonedToInstant(addDays(date, 1), 0, tz)),
  };
}

async function paymentsOfDay(tx: Tx, orgId: string, start: Date, end: Date) {
  return tx
    .select()
    .from(payments)
    .where(
      and(
        eq(payments.organizationId, orgId),
        gte(payments.receivedAt, start),
        lt(payments.receivedAt, end),
      ),
    )
    .orderBy(asc(payments.receivedAt));
}

export async function getCashDay(
  db: Database,
  ctx: Ctx,
  date: string,
): Promise<CashDayOutput> {
  requireStaff(ctx);
  return withDbContext(db, scopeOf(ctx), async (tx) => {
    const { tz, start, end } = await dayRange(tx, ctx.orgId, date);
    const list = await paymentsOfDay(tx, ctx.orgId, start, end);
    const doneOfDay = await tx
      .select({
        id: appointments.id,
        startsAt: appointments.startsAt,
        barberId: appointments.barberId,
        customerId: appointments.customerId,
        total: appointments.totalPriceCents,
      })
      .from(appointments)
      .where(
        and(
          eq(appointments.organizationId, ctx.orgId),
          eq(appointments.status, "completed"),
          gte(appointments.startsAt, start),
          lt(appointments.startsAt, end),
        ),
      );
    const validApptIds = new Set(
      (doneOfDay.length
        ? await tx
            .select({ a: payments.appointmentId })
            .from(payments)
            .where(
              and(
                inArray(
                  payments.appointmentId,
                  doneOfDay.map((d) => d.id),
                ),
                isNull(payments.voidedAt),
              ),
            )
        : []
      ).map((r) => r.a),
    );
    const unpaidRows = doneOfDay.filter((d) => !validApptIds.has(d.id));
    const apptIds = [
      ...new Set([
        ...list.map((p) => p.appointmentId),
        ...unpaidRows.map((u) => u.id),
      ]),
    ];
    const [appts, svc] = apptIds.length
      ? await Promise.all([
          tx
            .select({ id: appointments.id, startsAt: appointments.startsAt })
            .from(appointments)
            .where(inArray(appointments.id, apptIds)),
          tx
            .select()
            .from(appointmentServices)
            .where(inArray(appointmentServices.appointmentId, apptIds))
            .orderBy(asc(appointmentServices.position)),
        ])
      : [[], []];
    const cusIds = [
      ...new Set([
        ...list.map((p) => p.customerId),
        ...unpaidRows.map((u) => u.customerId),
      ]),
    ];
    const barIds = [
      ...new Set([
        ...list.map((p) => p.barberId),
        ...unpaidRows.map((u) => u.barberId),
      ]),
    ];
    const [cus, bar] = await Promise.all([
      cusIds.length
        ? tx
            .select({ id: customers.id, name: customers.fullName })
            .from(customers)
            .where(inArray(customers.id, cusIds))
        : [],
      barIds.length
        ? tx
            .select({ id: barbers.id, name: barbers.displayName })
            .from(barbers)
            .where(inArray(barbers.id, barIds))
        : [],
    ]);
    const nameOf = (
      arr: { id: string; name: string }[],
      id: string,
      fb: string,
    ) => arr.find((x) => x.id === id)?.name ?? fb;
    const timeOf = (d: Date) => hhmm(localMinutes(d.getTime(), tz));
    const [closing] = await tx
      .select({ c: cashClosings, closedByName: users.name })
      .from(cashClosings)
      .innerJoin(users, eq(users.id, cashClosings.closedBy))
      .where(
        and(
          eq(cashClosings.organizationId, ctx.orgId),
          eq(cashClosings.date, date),
        ),
      );
    return {
      date,
      totals: totalsOf(list),
      payments: list.map((p) => ({
        ...summary(p),
        appointmentId: p.appointmentId,
        time: timeOf(
          appts.find((a) => a.id === p.appointmentId)?.startsAt ?? p.receivedAt,
        ),
        customerName: nameOf(cus, p.customerId, "Cliente"),
        barberName: nameOf(bar, p.barberId, "Profissional"),
        services: svc
          .filter((s) => s.appointmentId === p.appointmentId)
          .map((s) => s.serviceName),
        voided: !!p.voidedAt,
        voidReason: p.voidReason,
      })),
      unpaid: unpaidRows
        .sort((x, y) => x.startsAt.getTime() - y.startsAt.getTime())
        .map((u) => ({
          appointmentId: u.id,
          time: timeOf(u.startsAt),
          customerName: nameOf(cus, u.customerId, "Cliente"),
          barberName: nameOf(bar, u.barberId, "Profissional"),
          totalPriceCents: u.total,
        })),
      closing: closing
        ? {
            countedCashCents: closing.c.countedCashCents,
            expectedCashCents: closing.c.expectedCashCents,
            differenceCents:
              closing.c.countedCashCents - closing.c.expectedCashCents,
            note: closing.c.note,
            closedAt: closing.c.closedAt.toISOString(),
            closedByName: closing.closedByName,
          }
        : null,
    };
  });
}

/** Fecha (ou fecha de novo, corrigindo) o caixa do dia com o dinheiro contado. */
export async function closeCash(
  db: Database,
  ctx: Ctx,
  date: string,
  input: CloseCashInput,
): Promise<CashDayOutput> {
  requireStaff(ctx);
  await withDbContext(db, scopeOf(ctx), async (tx) => {
    const { start, end } = await dayRange(tx, ctx.orgId, date);
    const totals = totalsOf(await paymentsOfDay(tx, ctx.orgId, start, end));
    const values = {
      totals,
      expectedCashCents: totals.expectedCashCents,
      countedCashCents: input.countedCashCents,
      note: input.note || null,
      closedBy: ctx.userId,
      closedAt: new Date(),
    };
    await tx
      .insert(cashClosings)
      .values({ organizationId: ctx.orgId, date, ...values })
      .onConflictDoUpdate({
        target: [cashClosings.organizationId, cashClosings.date],
        set: values,
      });
    await tx.insert(auditLogs).values({
      organizationId: ctx.orgId,
      actorUserId: ctx.userId,
      action: "cash.close",
      entityType: "cash_closing",
      entityId: ctx.orgId,
      metadata: {
        date,
        expectedCashCents: totals.expectedCashCents,
        countedCashCents: input.countedCashCents,
      },
    });
  });
  return getCashDay(db, ctx, date);
}
