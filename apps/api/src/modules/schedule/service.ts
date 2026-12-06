import { and, asc, eq, gt, sql } from "drizzle-orm";
import {
  ErrorCode,
  toMinutes,
  type CreateTimeOffInput,
  type OrgRole,
  type ScheduleOutput,
  type TimeOff,
  type UpdateBarberHoursInput,
  type WeekRange,
} from "@barber/shared";
import type { Database } from "../../infra/db/client.js";
import { withDbContext, type Tx } from "../../infra/db/context.js";
import { auditLogs, availabilityExceptions, barberAvailability, barbers, businessHours, organizations } from "../../infra/db/schema/index.js";
import { AppError, errors } from "../../shared/errors.js";

type Ctx = { orgId: string; userId: string; role: OrgRole };
const STAFF: OrgRole[] = ["owner", "manager"];

/** "09:00:00" → "09:00" (o banco devolve com segundos). */
const hhmm = (t: string) => t.slice(0, 5);

async function audit(tx: Tx, ctx: Ctx, action: string, entityType: string, entityId: string, metadata: Record<string, unknown> = {}) {
  await tx.insert(auditLogs).values({ organizationId: ctx.orgId, actorUserId: ctx.userId, action, entityType, entityId, metadata });
}

/**
 * Quem pode o quê nos horários (PRODUCT §3, P-19):
 * - dono e gerente: funcionamento, jornadas, folgas e bloqueios de todos e da barbearia;
 * - barbeiro: a própria jornada e as próprias folgas se "ajustam o próprio horário";
 *   os próprios bloqueios de horário se "bloqueiam horários".
 */
async function access(tx: Tx, ctx: Ctx) {
  const [org] = await tx
    .select({
      timezone: organizations.timezone,
      ownAvailability: organizations.barbersCanManageOwnAvailability,
      blockTime: organizations.barbersCanBlockTime,
    })
    .from(organizations)
    .where(eq(organizations.id, ctx.orgId));
  if (!org) throw errors.notFound("Barbearia não encontrada");
  const staff = STAFF.includes(ctx.role);
  const [mine] = await tx
    .select({ id: barbers.id })
    .from(barbers)
    .where(and(eq(barbers.organizationId, ctx.orgId), eq(barbers.userId, ctx.userId)));
  return {
    timezone: org.timezone,
    staff,
    myBarberId: mine?.id ?? null,
    canEditHours: (barberId: string) => staff || (org.ownAvailability && barberId === mine?.id),
    canTimeOff: (barberId: string | null, allDay: boolean) =>
      staff || (barberId !== null && barberId === mine?.id && (allDay ? org.ownAvailability : org.blockTime)),
  };
}

function mapOverlap(e: unknown): never {
  const err = e as { code?: string; constraint?: string };
  if (err.code === "23P01" && /_no_overlap$/.test(err.constraint ?? "")) {
    throw new AppError(ErrorCode.HOURS_OVERLAP, 400, "Há faixas que se sobrepõem no mesmo dia");
  }
  throw e;
}

// ---------------------------------------------------------------- leitura

export async function getSchedule(db: Database, ctx: Ctx): Promise<ScheduleOutput> {
  return withDbContext(db, { scope: "tenant", orgId: ctx.orgId, userId: ctx.userId }, async (tx) => {
    const a = await access(tx, ctx);
    const bh = await tx
      .select()
      .from(businessHours)
      .where(eq(businessHours.organizationId, ctx.orgId))
      .orderBy(asc(businessHours.weekday), asc(businessHours.opensAt));
    const bs = await tx.select().from(barbers).where(eq(barbers.organizationId, ctx.orgId)).orderBy(asc(barbers.displayName));
    const av = await tx
      .select()
      .from(barberAvailability)
      .where(eq(barberAvailability.organizationId, ctx.orgId))
      .orderBy(asc(barberAvailability.weekday), asc(barberAvailability.startsAt));
    const active = bs.filter((b) => b.isActive || b.id === a.myBarberId);
    return {
      timezone: a.timezone,
      businessHours: bh.map((r) => ({ weekday: r.weekday, start: hhmm(r.opensAt), end: hhmm(r.closesAt) })),
      barbers: bs.map((b) => {
        const ranges = av.filter((r) => r.barberId === b.id).map((r) => ({ weekday: r.weekday, start: hhmm(r.startsAt), end: hhmm(r.endsAt) }));
        return {
          id: b.id,
          displayName: b.displayName,
          photoId: b.photoMediaId,
          isActive: b.isActive,
          isMe: b.id === a.myBarberId,
          followsBusinessHours: ranges.length === 0,
          ranges,
          canEdit: a.canEditHours(b.id),
        };
      }),
      canEditBusiness: a.staff,
      timeOff: {
        shop: a.staff,
        allDayFor: active.filter((b) => a.canTimeOff(b.id, true)).map((b) => b.id),
        blockFor: active.filter((b) => a.canTimeOff(b.id, false)).map((b) => b.id),
      },
    };
  });
}

// ---------------------------------------------------------------- funcionamento e jornadas

export async function setBusinessHours(db: Database, ctx: Ctx, ranges: WeekRange[]) {
  return withDbContext(db, { scope: "tenant", orgId: ctx.orgId, userId: ctx.userId }, async (tx) => {
    if (!STAFF.includes(ctx.role)) throw errors.forbidden("Só o proprietário e gerentes alteram o funcionamento");
    // Trava a barbearia: duas edições simultâneas não intercalam apagar/inserir.
    await tx.select({ id: organizations.id }).from(organizations).where(eq(organizations.id, ctx.orgId)).for("no key update");
    await tx.delete(businessHours).where(eq(businessHours.organizationId, ctx.orgId));
    if (ranges.length) {
      await tx
        .insert(businessHours)
        .values(ranges.map((r) => ({ organizationId: ctx.orgId, weekday: r.weekday, opensAt: r.start, closesAt: r.end })))
        .catch(mapOverlap);
    }
    await audit(tx, ctx, "hours.business.update", "organization", ctx.orgId, { ranges: ranges.length, openDays: new Set(ranges.map((r) => r.weekday)).size });
  });
}

/** A faixa cabe inteira em alguma faixa de funcionamento do mesmo dia? */
function insideBusiness(r: WeekRange, business: WeekRange[]) {
  return business.some((b) => b.weekday === r.weekday && toMinutes(b.start) <= toMinutes(r.start) && toMinutes(r.end) <= toMinutes(b.end));
}

export async function setBarberHours(db: Database, ctx: Ctx, barberId: string, input: UpdateBarberHoursInput) {
  return withDbContext(db, { scope: "tenant", orgId: ctx.orgId, userId: ctx.userId }, async (tx) => {
    const [b] = await tx.select().from(barbers).where(eq(barbers.id, barberId)).for("no key update");
    if (!b) throw errors.notFound("Profissional não encontrado");
    const a = await access(tx, ctx);
    if (!a.canEditHours(b.id)) throw errors.forbidden("Sem permissão para alterar a jornada deste profissional");

    const ranges = input.followBusinessHours ? [] : (input.ranges ?? []);
    if (ranges.length) {
      const bh = await tx.select().from(businessHours).where(eq(businessHours.organizationId, ctx.orgId));
      const business = bh.map((r) => ({ weekday: r.weekday, start: hhmm(r.opensAt), end: hhmm(r.closesAt) }));
      const outside = ranges.find((r) => !insideBusiness(r, business));
      if (outside) {
        throw new AppError(
          ErrorCode.OUTSIDE_BUSINESS_HOURS,
          400,
          `A jornada precisa ficar dentro do horário da barbearia (${outside.start}–${outside.end} não cabe).`,
        );
      }
    }
    await tx.delete(barberAvailability).where(eq(barberAvailability.barberId, barberId));
    if (ranges.length) {
      await tx
        .insert(barberAvailability)
        .values(ranges.map((r) => ({ organizationId: ctx.orgId, barberId, weekday: r.weekday, startsAt: r.start, endsAt: r.end })))
        .catch(mapOverlap);
    }
    await audit(tx, ctx, "hours.barber.update", "barber", barberId, { followsBusinessHours: ranges.length === 0, ranges: ranges.length });
  });
}

// ---------------------------------------------------------------- folgas e bloqueios

const localCols = (tz: string) => ({
  startDate: sql<string>`to_char(${availabilityExceptions.startsAt} at time zone ${tz}, 'YYYY-MM-DD')`,
  // Dia inteiro termina à meia-noite do dia seguinte: mostra o último dia de folga.
  endDate: sql<string>`to_char((${availabilityExceptions.endsAt} - case when ${availabilityExceptions.allDay} then interval '1 minute' else interval '0' end) at time zone ${tz}, 'YYYY-MM-DD')`,
  startTime: sql<string>`to_char(${availabilityExceptions.startsAt} at time zone ${tz}, 'HH24:MI')`,
  endTime: sql<string>`to_char(${availabilityExceptions.endsAt} at time zone ${tz}, 'HH24:MI')`,
});

export async function listTimeOff(db: Database, ctx: Ctx): Promise<TimeOff[]> {
  return withDbContext(db, { scope: "tenant", orgId: ctx.orgId, userId: ctx.userId }, async (tx) => {
    const a = await access(tx, ctx);
    const rows = await tx
      .select({
        id: availabilityExceptions.id,
        barberId: availabilityExceptions.barberId,
        barberName: barbers.displayName,
        allDay: availabilityExceptions.allDay,
        startsAt: availabilityExceptions.startsAt,
        endsAt: availabilityExceptions.endsAt,
        reason: availabilityExceptions.reason,
        ...localCols(a.timezone),
      })
      .from(availabilityExceptions)
      .leftJoin(barbers, eq(barbers.id, availabilityExceptions.barberId))
      .where(
        and(
          eq(availabilityExceptions.organizationId, ctx.orgId),
          eq(availabilityExceptions.kind, "unavailable"),
          gt(availabilityExceptions.endsAt, sql`now()`),
        ),
      )
      .orderBy(asc(availabilityExceptions.startsAt))
      .limit(200);
    return rows.map((r) => ({
      ...r,
      barberName: r.barberName ?? null,
      startsAt: r.startsAt.toISOString(),
      endsAt: r.endsAt.toISOString(),
      canDelete: a.canTimeOff(r.barberId, r.allDay),
    }));
  });
}

export async function createTimeOff(db: Database, ctx: Ctx, input: CreateTimeOffInput) {
  return withDbContext(db, { scope: "tenant", orgId: ctx.orgId, userId: ctx.userId }, async (tx) => {
    const a = await access(tx, ctx);
    if (input.barberId) {
      const [b] = await tx.select({ id: barbers.id }).from(barbers).where(eq(barbers.id, input.barberId));
      if (!b) throw errors.notFound("Profissional não encontrado");
    }
    if (!a.canTimeOff(input.barberId, input.allDay)) {
      throw errors.forbidden(input.barberId ? "Sem permissão para lançar folga ou bloqueio para este profissional" : "Só o proprietário e gerentes fecham a barbearia");
    }
    const tz = a.timezone;
    // Datas e horas chegam no fuso da barbearia; o banco converte para instantes reais.
    const startsAt = input.allDay
      ? sql`(${input.startDate}::date)::timestamp at time zone ${tz}`
      : sql`(${input.startDate}::date + ${input.startTime}::time) at time zone ${tz}`;
    const endsAt = input.allDay
      ? sql`((${input.endDate ?? input.startDate})::date + 1)::timestamp at time zone ${tz}`
      : sql`(${input.startDate}::date + ${input.endTime}::time) at time zone ${tz}`;
    const [row] = await tx
      .insert(availabilityExceptions)
      .values({
        organizationId: ctx.orgId,
        barberId: input.barberId,
        kind: "unavailable",
        allDay: input.allDay,
        startsAt: startsAt as unknown as Date,
        endsAt: endsAt as unknown as Date,
        reason: input.reason ?? null,
        createdBy: ctx.userId,
      })
      .returning({ id: availabilityExceptions.id });
    if (!row) throw new Error("insert de folga sem retorno");
    await audit(tx, ctx, "timeoff.create", "availability_exception", row.id, { allDay: input.allDay, shop: input.barberId === null });
    return row.id;
  });
}

export async function deleteTimeOff(db: Database, ctx: Ctx, id: string) {
  return withDbContext(db, { scope: "tenant", orgId: ctx.orgId, userId: ctx.userId }, async (tx) => {
    const a = await access(tx, ctx);
    const [row] = await tx.select().from(availabilityExceptions).where(eq(availabilityExceptions.id, id));
    if (!row) throw errors.notFound("Folga ou bloqueio não encontrado");
    if (!a.canTimeOff(row.barberId, row.allDay)) throw errors.forbidden("Sem permissão para remover esta folga ou bloqueio");
    await tx.delete(availabilityExceptions).where(eq(availabilityExceptions.id, id));
    await audit(tx, ctx, "timeoff.delete", "availability_exception", id, { allDay: row.allDay, shop: row.barberId === null });
  });
}

