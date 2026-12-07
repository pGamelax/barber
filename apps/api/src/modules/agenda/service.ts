import { and, asc, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import {
  ErrorCode,
  type AgendaAppointment,
  type AgendaOutput,
  type AppointmentStatus,
  type CreateAppointmentInput,
  type RescheduleInput,
  type CustomerSummary,
  type OrgRole,
  type SlotsOutput,
} from "@barber/shared";
import type { Database } from "../../infra/db/client.js";
import { withDbContext, type Tx } from "../../infra/db/context.js";
import {
  appointmentServices,
  appointments,
  auditLogs,
  availabilityExceptions,
  barberAvailability,
  barberServices,
  barbers,
  businessHours,
  customers,
  organizations,
  services,
  payments,
} from "../../infra/db/schema/index.js";
import { AppError, errors } from "../../shared/errors.js";
import { insertAppointment, moveAppointment } from "../appointments/index.js";
import { notifyCustomer } from "../notifications/index.js";
import {
  computeSlots,
  freeWindows,
  subtract,
  type Interval,
} from "../scheduling/index.js";
import {
  addDays,
  hhmm,
  localDate,
  localMinutes,
  weekdayOf,
  zonedToInstant,
} from "../scheduling/index.js";

type Ctx = { orgId: string; userId: string; role: OrgRole };
const STAFF: OrgRole[] = ["owner", "manager"];
const ACTIVE = ["pending", "confirmed", "completed"] as const;
const t5 = (t: string) => t.slice(0, 5);
/** Encaixe (ADR-055): o dia "aberto" para horários fora do expediente. */
const FIT_DAY = [{ start: "06:00", end: "23:00" }];

async function audit(
  tx: Tx,
  ctx: Ctx,
  action: string,
  entityId: string,
  metadata: Record<string, unknown> = {},
) {
  await tx.insert(auditLogs).values({
    organizationId: ctx.orgId,
    actorUserId: ctx.userId,
    action,
    entityType: "appointment",
    entityId,
    metadata,
  });
}

async function orgInfo(tx: Tx, orgId: string) {
  const [o] = await tx
    .select({
      timezone: organizations.timezone,
      step: organizations.bookingSlotIntervalMinutes,
    })
    .from(organizations)
    .where(eq(organizations.id, orgId));
  if (!o) throw errors.notFound("Barbearia não encontrada");
  return o;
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

/** Tudo que define a agenda de um dia para os profissionais pedidos. */
async function loadDay(
  tx: Tx,
  orgId: string,
  barberIds: string[],
  date: string,
  tz: string,
) {
  const dayStart = zonedToInstant(date, 0, tz);
  const dayEnd = zonedToInstant(addDays(date, 1), 0, tz);
  const weekday = weekdayOf(date);
  const [bh, av, ex, ap] = await Promise.all([
    tx
      .select()
      .from(businessHours)
      .where(
        and(
          eq(businessHours.organizationId, orgId),
          eq(businessHours.weekday, weekday),
        ),
      ),
    barberIds.length
      ? tx
          .select()
          .from(barberAvailability)
          .where(
            and(
              inArray(barberAvailability.barberId, barberIds),
              eq(barberAvailability.weekday, weekday),
            ),
          )
      : Promise.resolve([]),
    tx
      .select()
      .from(availabilityExceptions)
      .where(
        and(
          eq(availabilityExceptions.organizationId, orgId),
          eq(availabilityExceptions.kind, "unavailable"),
          lt(availabilityExceptions.startsAt, new Date(dayEnd)),
          gt(availabilityExceptions.endsAt, new Date(dayStart)),
          barberIds.length
            ? or(
                isNull(availabilityExceptions.barberId),
                inArray(availabilityExceptions.barberId, barberIds),
              )
            : isNull(availabilityExceptions.barberId),
        ),
      ),
    barberIds.length
      ? tx
          .select()
          .from(appointments)
          .where(
            and(
              inArray(appointments.barberId, barberIds),
              lt(appointments.startsAt, new Date(dayEnd)),
              gt(appointments.blockedUntil, new Date(dayStart)),
            ),
          )
          .orderBy(asc(appointments.startsAt))
      : Promise.resolve([]),
  ]);
  const business = bh
    .map((r) => ({ start: t5(r.opensAt), end: t5(r.closesAt) }))
    .sort((a, b) => a.start.localeCompare(b.start));
  return {
    dayStart,
    dayEnd,
    business,
    barberHours: (id: string) => {
      const rs = av
        .filter((r) => r.barberId === id)
        .map((r) => ({ start: t5(r.startsAt), end: t5(r.endsAt) }));
      return rs.length ? rs : null;
    },
    exceptionsFor: (id: string) =>
      ex.filter((e) => e.barberId === null || e.barberId === id),
    appointmentsFor: (id: string) => ap.filter((a) => a.barberId === id),
  };
}

const toInterval = (s: Date, e: Date): Interval => ({
  start: s.getTime(),
  end: e.getTime(),
});
const isActive = (s: AppointmentStatus) =>
  (ACTIVE as readonly string[]).includes(s);

/** Mudanças de status que quem pede pode fazer (o banco ainda valida a transição). */
/** Receber no caixa (ADR-054): equipe ou o próprio profissional, atendimento já iniciado ou concluído. */
export function canReceive(ctx: Ctx, mine: string | null, a: { status: AppointmentStatus; barberId: string; startsAt: Date }, now: number): boolean {
  if (!STAFF.includes(ctx.role) && a.barberId !== mine) return false;
  return a.status === "completed" || (a.status === "confirmed" && a.startsAt.getTime() <= now);
}

function allowedStatus(
  ctx: Ctx,
  mine: string | null,
  a: { status: AppointmentStatus; barberId: string; startsAt: Date },
  now: number,
): AppointmentStatus[] {
  const staff = STAFF.includes(ctx.role);
  const own = a.barberId === mine;
  if (!staff && !own) return [];
  const started = a.startsAt.getTime() <= now;
  const out: AppointmentStatus[] = [];
  if (a.status === "pending") out.push("confirmed");
  if (a.status === "confirmed" && started) out.push("completed", "no_show");
  if (staff && (a.status === "pending" || a.status === "confirmed"))
    out.push("cancelled");
  return out;
}

// ---------------------------------------------------------------- agenda do dia

export async function getAgenda(
  db: Database,
  ctx: Ctx,
  date: string,
  onlyBarber?: string,
): Promise<AgendaOutput> {
  return withDbContext(
    db,
    { scope: "tenant", orgId: ctx.orgId, userId: ctx.userId },
    async (tx) => {
      const { timezone: tz } = await orgInfo(tx, ctx.orgId);
      const staff = STAFF.includes(ctx.role);
      const mine = await myBarberId(tx, ctx);
      // Barbeiro vê só a própria agenda (dados de clientes de outros ficam de fora, P-21).
      const list = await tx
        .select({
          id: barbers.id,
          displayName: barbers.displayName,
          photoId: barbers.photoMediaId,
        })
        .from(barbers)
        .where(
          and(
            eq(barbers.organizationId, ctx.orgId),
            eq(barbers.isActive, true),
          ),
        )
        .orderBy(asc(barbers.displayName));
      const visible = list.filter(
        (b) => (staff || b.id === mine) && (!onlyBarber || b.id === onlyBarber),
      );
      const day = await loadDay(
        tx,
        ctx.orgId,
        visible.map((b) => b.id),
        date,
        tz,
      );

      const apIds = visible.flatMap((b) =>
        day.appointmentsFor(b.id).map((a) => a.id),
      );
      const [svc, cus, pays] = apIds.length
        ? await Promise.all([
            tx
              .select()
              .from(appointmentServices)
              .where(inArray(appointmentServices.appointmentId, apIds))
              .orderBy(asc(appointmentServices.position)),
            tx
              .select({
                id: customers.id,
                name: customers.fullName,
                phone: customers.phone,
              })
              .from(customers)
              .where(
                inArray(
                  customers.id,
                  visible.flatMap((b) =>
                    day.appointmentsFor(b.id).map((a) => a.customerId),
                  ),
                ),
              ),
            tx
              .select()
              .from(payments)
              .where(and(inArray(payments.appointmentId, apIds), isNull(payments.voidedAt))),
          ])
        : [[], [], []];
      const now = Date.now();
      const fmt = (d: Date) => hhmm(localMinutes(d.getTime(), tz));

      return {
        date,
        timezone: tz,
        canCreate: staff,
        barbers: visible.map((b) => {
          const exceptions = day.exceptionsFor(b.id);
          const apps = day.appointmentsFor(b.id);
          const unavailable = exceptions.map((e) =>
            toInterval(e.startsAt, e.endsAt),
          );
          const working = freeWindows({
            date,
            tz,
            business: day.business,
            barber: day.barberHours(b.id),
            unavailable,
            busy: [],
          });
          const free = subtract(
            working,
            apps
              .filter((a) => isActive(a.status))
              .map((a) => toInterval(a.startsAt, a.blockedUntil)),
          );
          const clock = (i: Interval) => ({
            start: hhmm(
              i.start <= day.dayStart ? 0 : localMinutes(i.start, tz),
            ),
            end: i.end >= day.dayEnd ? "24:00" : hhmm(localMinutes(i.end, tz)),
          });
          const allDayOff = exceptions.find(
            (e) =>
              e.startsAt.getTime() <= day.dayStart &&
              e.endsAt.getTime() >= day.dayEnd,
          );
          return {
            id: b.id,
            displayName: b.displayName,
            photoId: b.photoId,
            isMe: b.id === mine,
            working: working.map(clock),
            free: free.map(clock),
            offReason: allDayOff
              ? (allDayOff.reason ??
                (allDayOff.barberId ? "Folga" : "Barbearia fechada"))
              : null,
            appointments: apps.map((a): AgendaAppointment => {
              const c = cus.find((x) => x.id === a.customerId);
              const items = svc.filter((s) => s.appointmentId === a.id);
              return {
                id: a.id,
                barberId: a.barberId,
                status: a.status,
                source: a.source,
                startsAt: a.startsAt.toISOString(),
                endsAt: a.endsAt.toISOString(),
                startTime: fmt(a.startsAt),
                endTime: fmt(a.endsAt),
                customer: {
                  id: a.customerId,
                  name: c?.name ?? "Cliente",
                  phone: c?.phone ?? null,
                },
                services: items.map((s) => ({
                  serviceId: s.serviceId,
                  name: s.serviceName,
                  durationMinutes: s.durationMinutes,
                  priceCents: s.priceCents,
                })),
                totalPriceCents: a.totalPriceCents,
                notes: a.customerNotes,
                allowedStatus: allowedStatus(ctx, mine, a, now),
                payment: (() => {
                  const p = pays.find((x) => x.appointmentId === a.id);
                  return p
                    ? { id: p.id, method: p.method, grossCents: p.grossCents, discountCents: p.discountCents, amountCents: p.amountCents, tipCents: p.tipCents, receivedAt: p.receivedAt.toISOString() }
                    : null;
                })(),
                canReceive: canReceive(ctx, mine, a, now) && !pays.some((x) => x.appointmentId === a.id),
                canReschedule: STAFF.includes(ctx.role) && (a.status === "pending" || a.status === "confirmed") && a.startsAt.getTime() > now,
              };
            }),
          };
        }),
      };
    },
  );
}

// ---------------------------------------------------------------- horários livres

/** Serviços pedidos, na ordem pedida, ativos e feitos pelo profissional. */
async function resolveServices(tx: Tx, barberId: string, serviceIds: string[]) {
  const [b] = await tx.select().from(barbers).where(eq(barbers.id, barberId));
  if (!b || !b.isActive) throw errors.notFound("Profissional não encontrado");
  const rows = await tx
    .select()
    .from(services)
    .where(and(inArray(services.id, serviceIds), eq(services.isActive, true)));
  if (rows.length !== serviceIds.length)
    throw new AppError(
      ErrorCode.VALIDATION_ERROR,
      400,
      "Serviço inválido ou desativado",
    );
  const offered = await tx
    .select({ id: barberServices.serviceId })
    .from(barberServices)
    .where(
      and(
        eq(barberServices.barberId, barberId),
        inArray(barberServices.serviceId, serviceIds),
      ),
    );
  if (offered.length !== serviceIds.length) {
    throw new AppError(
      ErrorCode.SERVICE_NOT_OFFERED,
      400,
      `${b.displayName} não faz todos os serviços escolhidos`,
    );
  }
  const ordered = serviceIds.map((id) => rows.find((r) => r.id === id)!);
  const duration = ordered.reduce((n, s) => n + s.durationMinutes, 0);
  // P-08: o intervalo que conta é o do último serviço da sequência.
  const occupancy = duration + ordered[ordered.length - 1]!.bufferAfterMinutes;
  return {
    barber: b,
    ordered,
    duration,
    occupancy,
    price: ordered.reduce((n, s) => n + s.priceCents, 0),
  };
}

export async function getSlots(
  db: Database,
  ctx: Ctx,
  q: { date: string; barberId: string; serviceIds: string[]; fit?: "0" | "1" },
): Promise<SlotsOutput> {
  return withDbContext(
    db,
    { scope: "tenant", orgId: ctx.orgId, userId: ctx.userId },
    async (tx) => {
      if (!STAFF.includes(ctx.role))
        throw errors.forbidden(
          "Só o proprietário e gerentes agendam pela gestão",
        );
      const org = await orgInfo(tx, ctx.orgId);
      const r = await resolveServices(tx, q.barberId, q.serviceIds);
      const day = await loadDay(
        tx,
        ctx.orgId,
        [q.barberId],
        q.date,
        org.timezone,
      );
      // Pela gestão: sem antecedência mínima nem horizonte, mas nunca no passado.
      // Encaixe: o dia todo, ignorando expediente, almoço e bloqueios; nunca sobre outro cliente.
      const fit = q.fit === "1";
      const slots = computeSlots({
        date: q.date,
        tz: org.timezone,
        business: fit ? FIT_DAY : day.business,
        barber: fit ? null : day.barberHours(q.barberId),
        unavailable: fit
          ? []
          : day
              .exceptionsFor(q.barberId)
              .map((e) => toInterval(e.startsAt, e.endsAt)),
        busy: day
          .appointmentsFor(q.barberId)
          .filter((a) => isActive(a.status))
          .map((a) => toInterval(a.startsAt, a.blockedUntil)),
        durationMinutes: r.duration,
        occupancyMinutes: r.occupancy,
        stepMinutes: org.step,
        notBefore: Date.now(),
      });
      return {
        durationMinutes: r.duration,
        totalPriceCents: r.price,
        slots: slots.map((s) => ({
          startsAt: new Date(s.startsAt).toISOString(),
          time: hhmm(localMinutes(s.startsAt, org.timezone)),
        })),
      };
    },
  );
}

// ---------------------------------------------------------------- agendamento manual

export async function createManualAppointment(
  db: Database,
  ctx: Ctx,
  input: CreateAppointmentInput,
) {
  return withDbContext(
    db,
    { scope: "tenant", orgId: ctx.orgId, userId: ctx.userId },
    async (tx) => {
      if (!STAFF.includes(ctx.role))
        throw errors.forbidden(
          "Só o proprietário e gerentes agendam pela gestão",
        );
      const org = await orgInfo(tx, ctx.orgId);
      const r = await resolveServices(tx, input.barberId, input.serviceIds);
      const start = Date.parse(input.startsAt);
      if (start < Date.now() - 60_000)
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          400,
          "Escolha um horário a partir de agora",
        );
      const minute = 60_000;
      const blockedUntil = start + r.occupancy * minute;

      // O horário precisa caber no trabalho do profissional naquele dia (funcionamento ∩ jornada − folgas).
      const localDay = localDate(start, org.timezone);
      const day = await loadDay(
        tx,
        ctx.orgId,
        [input.barberId],
        localDay,
        org.timezone,
      );
      const working = freeWindows({
        date: localDay,
        tz: org.timezone,
        business: day.business,
        barber: day.barberHours(input.barberId),
        unavailable: day
          .exceptionsFor(input.barberId)
          .map((e) => toInterval(e.startsAt, e.endsAt)),
        busy: [],
      });
      if (!input.fit && !working.some((w) => w.start <= start && blockedUntil <= w.end)) {
        throw new AppError(
          ErrorCode.OUTSIDE_BUSINESS_HOURS,
          400,
          "Fora do horário de trabalho do profissional nesse dia",
        );
      }

      let customerId: string;
      let createdCustomer = false;
      if ("id" in input.customer) {
        const [c] = await tx
          .select({ id: customers.id })
          .from(customers)
          .where(eq(customers.id, input.customer.id));
        if (!c) throw errors.notFound("Cliente não encontrado");
        customerId = c.id;
      } else {
        // Mesmo telefone na mesma barbearia = mesma pessoa: reaproveita em vez de duplicar.
        const phone = input.customer.phone ?? null;
        const [same] = phone
          ? await tx
              .select({ id: customers.id })
              .from(customers)
              .where(
                and(
                  eq(customers.organizationId, ctx.orgId),
                  eq(customers.phone, phone),
                ),
              )
              .limit(1)
          : [];
        const [c] = same
          ? [same]
          : await tx
              .insert(customers)
              .values({
                organizationId: ctx.orgId,
                fullName: input.customer.fullName,
                phone: input.customer.phone ?? null,
                email: input.customer.email ?? null,
              })
              .returning({ id: customers.id });
        customerId = c!.id;
        createdCustomer = !same;
      }

      // Único caminho de gravação (ADR-038): trava o profissional; sobreposição → 409 SLOT_UNAVAILABLE.
      const [ap] = await insertAppointment(tx, {
        organizationId: ctx.orgId,
        barberId: input.barberId,
        customerId,
        status: "confirmed",
        source: "manual",
        startsAt: new Date(start),
        endsAt: new Date(start + r.duration * minute),
        blockedUntil: new Date(blockedUntil),
        totalPriceCents: r.price,
        customerNotes: input.notes ?? null,
        createdBy: ctx.userId,
      });
      if (!ap) throw new Error("insert de agendamento sem retorno");
      await tx.insert(appointmentServices).values(
        r.ordered.map((s, position) => ({
          appointmentId: ap.id,
          organizationId: ctx.orgId,
          serviceId: s.id,
          position,
          serviceName: s.name,
          durationMinutes: s.durationMinutes,
          bufferAfterMinutes: s.bufferAfterMinutes,
          priceCents: s.priceCents,
        })),
      );
      await audit(tx, ctx, "appointment.create", ap.id, {
        source: "manual",
        services: r.ordered.length,
        newCustomer: createdCustomer,
        ...(input.fit ? { fit: true } : {}),
      });
      // Cliente com conta recebe a confirmação também quando a equipe marca (ADR-049).
      await notifyCustomer(tx, ap.id, "confirmed");
      return ap.id;
    },
  );
}

// ---------------------------------------------------------------- remarcar (ADR-055)

/** Serviços gravados no agendamento: duração, ocupação e se o profissional faz todos. */
async function snapshotOf(tx: Tx, appointmentId: string) {
  const items = await tx
    .select()
    .from(appointmentServices)
    .where(eq(appointmentServices.appointmentId, appointmentId))
    .orderBy(asc(appointmentServices.position));
  const duration = items.reduce((n, s) => n + s.durationMinutes, 0);
  return { items, duration, occupancy: duration + (items[items.length - 1]?.bufferAfterMinutes ?? 0) };
}

async function assertBarberDoes(tx: Tx, barberId: string, serviceIds: string[]) {
  const [b] = await tx.select().from(barbers).where(eq(barbers.id, barberId));
  if (!b || !b.isActive) throw errors.notFound("Profissional não encontrado");
  const ids = serviceIds.filter(Boolean);
  if (!ids.length) return b;
  const offered = await tx
    .select({ id: barberServices.serviceId })
    .from(barberServices)
    .where(and(eq(barberServices.barberId, barberId), inArray(barberServices.serviceId, ids)));
  if (offered.length !== new Set(ids).size)
    throw new AppError(ErrorCode.SERVICE_NOT_OFFERED, 400, `${b.displayName} não faz todos os serviços deste agendamento`);
  return b;
}

/** Agendamento que pode ser remarcado (dono/gerente, pendente ou confirmado, ainda não começou). */
async function reschedulable(tx: Tx, ctx: Ctx, id: string, lock: boolean) {
  if (!STAFF.includes(ctx.role)) throw errors.forbidden("Só o proprietário e gerentes remarcam");
  const q = tx.select().from(appointments).where(eq(appointments.id, id));
  const [a] = lock ? await q.for("no key update") : await q;
  if (!a) throw errors.notFound("Agendamento não encontrado");
  if (a.status !== "pending" && a.status !== "confirmed")
    throw new AppError(ErrorCode.INVALID_TRANSITION, 409, "Agendamento encerrado não pode ser remarcado");
  if (a.startsAt.getTime() <= Date.now())
    throw new AppError(ErrorCode.INVALID_TRANSITION, 409, "Só dá para remarcar antes do horário de início");
  return a;
}

/** Horários para remarcar: os do profissional escolhido, sem contar o próprio agendamento. */
export async function getRescheduleSlots(
  db: Database,
  ctx: Ctx,
  id: string,
  q: { date: string; barberId: string; fit?: "0" | "1" },
): Promise<SlotsOutput> {
  return withDbContext(db, { scope: "tenant", orgId: ctx.orgId, userId: ctx.userId }, async (tx) => {
    const a = await reschedulable(tx, ctx, id, false);
    const snap = await snapshotOf(tx, id);
    if (q.barberId !== a.barberId) await assertBarberDoes(tx, q.barberId, snap.items.map((s) => s.serviceId));
    const org = await orgInfo(tx, ctx.orgId);
    const day = await loadDay(tx, ctx.orgId, [q.barberId], q.date, org.timezone);
    const fit = q.fit === "1";
    const slots = computeSlots({
      date: q.date,
      tz: org.timezone,
      business: fit ? FIT_DAY : day.business,
      barber: fit ? null : day.barberHours(q.barberId),
      unavailable: fit ? [] : day.exceptionsFor(q.barberId).map((e) => toInterval(e.startsAt, e.endsAt)),
      busy: day
        .appointmentsFor(q.barberId)
        .filter((x) => x.id !== id && isActive(x.status))
        .map((x) => toInterval(x.startsAt, x.blockedUntil)),
      durationMinutes: snap.duration,
      occupancyMinutes: snap.occupancy,
      stepMinutes: org.step,
      notBefore: Date.now(),
    });
    return {
      durationMinutes: snap.duration,
      totalPriceCents: a.totalPriceCents,
      slots: slots.map((s) => ({ startsAt: new Date(s.startsAt).toISOString(), time: hhmm(localMinutes(s.startsAt, org.timezone)) })),
    };
  });
}

/**
 * Remarcar (ADR-055): outro horário e/ou profissional, mesmos serviços e preço. Sem `fit`, o novo
 * horário precisa caber no trabalho do profissional; com `fit` (encaixe), só não pode cair sobre
 * outro cliente — `appointments_no_overlap` garante (409 SLOT_UNAVAILABLE).
 */
export async function rescheduleAppointment(db: Database, ctx: Ctx, id: string, input: RescheduleInput) {
  return withDbContext(db, { scope: "tenant", orgId: ctx.orgId, userId: ctx.userId }, async (tx) => {
    const a = await reschedulable(tx, ctx, id, true);
    const start = Date.parse(input.startsAt);
    if (start < Date.now() - 60_000) throw new AppError(ErrorCode.VALIDATION_ERROR, 400, "Escolha um horário a partir de agora");
    if (start === a.startsAt.getTime() && input.barberId === a.barberId) return;
    const snap = await snapshotOf(tx, id);
    if (input.barberId !== a.barberId) await assertBarberDoes(tx, input.barberId, snap.items.map((s) => s.serviceId));
    const org = await orgInfo(tx, ctx.orgId);
    const blockedUntil = start + snap.occupancy * 60_000;
    if (!input.fit) {
      const localDay = localDate(start, org.timezone);
      const day = await loadDay(tx, ctx.orgId, [input.barberId], localDay, org.timezone);
      const working = freeWindows({
        date: localDay,
        tz: org.timezone,
        business: day.business,
        barber: day.barberHours(input.barberId),
        unavailable: day.exceptionsFor(input.barberId).map((e) => toInterval(e.startsAt, e.endsAt)),
        busy: [],
      });
      if (!working.some((w) => w.start <= start && blockedUntil <= w.end))
        throw new AppError(ErrorCode.OUTSIDE_BUSINESS_HOURS, 400, "Fora do horário de trabalho do profissional. Para encaixar mesmo assim, use o encaixe.");
    }
    // Mesmo cuidado da gravação (ADR-038): trava o profissional de destino antes de mudar.
    await moveAppointment(tx, id, {
      barberId: input.barberId,
      startsAt: new Date(start),
      endsAt: new Date(start + snap.duration * 60_000),
      blockedUntil: new Date(blockedUntil),
      rescheduledAt: new Date(),
    });
    await audit(tx, ctx, "appointment.reschedule", id, {
      from: { barberId: a.barberId, startsAt: a.startsAt.toISOString() },
      to: { barberId: input.barberId, startsAt: new Date(start).toISOString() },
      ...(input.fit ? { fit: true } : {}),
    });
    await notifyCustomer(tx, id, "rescheduled", { previous: a.startsAt });
  });
}

// ---------------------------------------------------------------- status

export async function updateAppointmentStatus(
  db: Database,
  ctx: Ctx,
  id: string,
  status: Exclude<AppointmentStatus, "pending">,
  reason?: string,
) {
  return withDbContext(
    db,
    { scope: "tenant", orgId: ctx.orgId, userId: ctx.userId },
    async (tx) => {
      const [a] = await tx
        .select()
        .from(appointments)
        .where(eq(appointments.id, id))
        .for("no key update");
      if (!a) throw errors.notFound("Agendamento não encontrado");
      const mine = await myBarberId(tx, ctx);
      if (!STAFF.includes(ctx.role) && a.barberId !== mine)
        throw errors.notFound("Agendamento não encontrado");
      if (a.status === status) return;
      const allowed = allowedStatus(ctx, mine, a, Date.now());
      if (!allowed.includes(status)) {
        if (
          (status === "completed" || status === "no_show") &&
          a.status === "confirmed" &&
          a.startsAt.getTime() > Date.now()
        ) {
          throw new AppError(
            ErrorCode.APPOINTMENT_NOT_STARTED,
            409,
            "Só dá para concluir ou marcar falta depois do horário de início",
          );
        }
        if (status === "cancelled" && !STAFF.includes(ctx.role))
          throw errors.forbidden(
            "Só o proprietário e gerentes cancelam pela gestão",
          );
        throw new AppError(
          ErrorCode.INVALID_TRANSITION,
          409,
          "Mudança de status não permitida",
        );
      }
      await tx
        .update(appointments)
        .set({
          status,
          updatedAt: new Date(),
          ...(status === "cancelled"
            ? {
                cancelledAt: new Date(),
                cancelledBy: ctx.userId,
                cancellationReason: reason ?? null,
              }
            : {}),
        })
        .where(eq(appointments.id, id));
      await audit(tx, ctx, `appointment.${status}`, id, { from: a.status });
      // E-mail ao cliente (ADR-049): confirmação de pedido e cancelamento pela barbearia.
      if (status === "confirmed" && a.status === "pending")
        await notifyCustomer(tx, id, "confirmed");
      if (status === "cancelled")
        await notifyCustomer(tx, id, "cancelled", {
          by: "barbershop",
          reason: reason ?? null,
        });
    },
  );
}

// ---------------------------------------------------------------- clientes (busca para agendar)

export async function searchCustomers(
  db: Database,
  ctx: Ctx,
  q: string,
): Promise<CustomerSummary[]> {
  return withDbContext(
    db,
    { scope: "tenant", orgId: ctx.orgId, userId: ctx.userId },
    async (tx) => {
      if (!STAFF.includes(ctx.role))
        throw errors.forbidden("Sem acesso à lista de clientes");
      const digits = q.replace(/\D/g, "");
      const term = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
      const rows = await tx
        .select({
          id: customers.id,
          fullName: customers.fullName,
          phone: customers.phone,
          email: customers.email,
        })
        .from(customers)
        .where(
          and(
            eq(customers.organizationId, ctx.orgId),
            q
              ? or(
                  sql`${customers.fullName} ilike ${term}`,
                  sql`${customers.email} ilike ${term}`,
                  digits.length >= 4
                    ? sql`${customers.phone} like ${`%${digits}%`}`
                    : sql`false`,
                )
              : sql`true`,
          ),
        )
        .orderBy(asc(customers.fullName))
        .limit(20);
      return rows;
    },
  );
}
