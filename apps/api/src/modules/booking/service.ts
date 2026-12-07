import { and, asc, desc, eq, gt, inArray, or, sql } from "drizzle-orm";
import {
  ErrorCode,
  type CustomerBookingInput,
  type MyAppointment,
  type PublicOrganization,
  type PublicSlots,
} from "@barber/shared";
import type { Actor } from "../../auth/guards.js";
import type { Database } from "../../infra/db/client.js";
import { withDbContext, type Tx } from "../../infra/db/context.js";
import {
  appointmentServices,
  appointments,
  auditLogs,
  barberAvailability,
  barberServices,
  barbers,
  bookingIdempotency,
  businessHours,
  customers,
  organizations,
  services,
} from "../../infra/db/schema/index.js";
import { AppError, errors } from "../../shared/errors.js";
import { insertAppointment } from "../appointments/index.js";
import { isBlocked, recentNoShows } from "../no-shows/index.js";
import { notifyCustomer, notifyStaff } from "../notifications/index.js";
import {
  addDays,
  computeSlots,
  hhmm,
  localDate,
  localMinutes,
  weekdayOf,
  zonedToInstant,
  type Interval,
} from "../scheduling/index.js";

/**
 * Agendamento pelo cliente (Fase 3, entrega 2; ADR-045). Leituras públicas no escopo `public`
 * (só barbearias publicadas, RLS); ocupação via `app.public_busy` (só intervalos, sem dados de
 * clientes); gravação no escopo da barbearia depois de a API conferir tudo.
 */
const t5 = (t: string) => t.slice(0, 5);
const MIN = 60_000;
const notFound = () => errors.notFound("Barbearia não encontrada");

async function publishedOrg(tx: Tx, slug: string) {
  const [o] = await tx
    .select()
    .from(organizations)
    .where(eq(organizations.slug, slug.toLowerCase()));
  if (!o) throw notFound();
  return o;
}

// ---------------------------------------------------------------- página pública

export async function getPublicOrganization(
  db: Database,
  slug: string,
): Promise<PublicOrganization> {
  return withDbContext(db, { scope: "public" }, async (tx) => {
    const o = await publishedOrg(tx, slug);
    const [bh, svc, bs, links] = await Promise.all([
      tx
        .select()
        .from(businessHours)
        .where(eq(businessHours.organizationId, o.id))
        .orderBy(asc(businessHours.weekday), asc(businessHours.opensAt)),
      tx
        .select()
        .from(services)
        .where(eq(services.organizationId, o.id))
        .orderBy(asc(services.position), asc(services.name)),
      tx
        .select()
        .from(barbers)
        .where(
          and(
            eq(barbers.organizationId, o.id),
            eq(barbers.acceptsOnlineBooking, true),
          ),
        )
        .orderBy(asc(barbers.displayName)),
      tx
        .select()
        .from(barberServices)
        .where(eq(barberServices.organizationId, o.id)),
    ]);
    const activeSvc = new Set(svc.map((s) => s.id));
    return {
      id: o.id,
      slug: o.slug,
      name: o.name,
      description: o.description,
      phone: o.phone,
      addressLine: o.addressLine,
      addressNumber: o.addressNumber,
      district: o.district,
      city: o.city,
      state: o.state,
      timezone: o.timezone,
      businessHours: bh.map((r) => ({
        weekday: r.weekday,
        start: t5(r.opensAt),
        end: t5(r.closesAt),
      })),
      services: svc.map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        durationMinutes: s.durationMinutes,
        priceCents: s.priceCents,
      })),
      barbers: bs
        .map((b) => ({
          id: b.id,
          displayName: b.displayName,
          bio: b.bio,
          photoId: b.photoMediaId,
          serviceIds: links
            .filter((l) => l.barberId === b.id && activeSvc.has(l.serviceId))
            .map((l) => l.serviceId),
        }))
        .filter((b) => b.serviceIds.length > 0),
      rules: {
        maxBookingDaysAhead: o.maxBookingDaysAhead,
        cancellationWindowMinutes: o.cancellationWindowMinutes,
        autoConfirmAppointments: o.autoConfirmAppointments,
      },
    };
  });
}

// ---------------------------------------------------------------- horários livres para o cliente

type SlotPlan = {
  org: typeof organizations.$inferSelect;
  ordered: (typeof services.$inferSelect)[];
  duration: number;
  occupancy: number;
  price: number;
  /** início (ms) → profissionais livres naquele horário, do menos ao mais ocupado no dia. */
  byStart: Map<number, string[]>;
};

async function planSlots(
  tx: Tx,
  slug: string,
  q: { date: string; barberId?: string | null; serviceIds: string[] },
): Promise<SlotPlan> {
  const org = await publishedOrg(tx, slug);
  const tz = org.timezone;
  const rows = await tx
    .select()
    .from(services)
    .where(
      and(
        eq(services.organizationId, org.id),
        inArray(services.id, q.serviceIds),
      ),
    );
  if (rows.length !== q.serviceIds.length)
    throw new AppError(ErrorCode.VALIDATION_ERROR, 400, "Serviço indisponível");
  const ordered = q.serviceIds.map((id) => rows.find((r) => r.id === id)!);
  const duration = ordered.reduce((n, s) => n + s.durationMinutes, 0);
  const occupancy = duration + ordered[ordered.length - 1]!.bufferAfterMinutes;
  const price = ordered.reduce((n, s) => n + s.priceCents, 0);

  // Profissionais que aceitam agendamento online e fazem todos os serviços.
  const bs = await tx
    .select()
    .from(barbers)
    .where(
      and(
        eq(barbers.organizationId, org.id),
        eq(barbers.acceptsOnlineBooking, true),
        q.barberId ? eq(barbers.id, q.barberId) : sql`true`,
      ),
    );
  const links = bs.length
    ? await tx
        .select()
        .from(barberServices)
        .where(
          and(
            inArray(
              barberServices.barberId,
              bs.map((b) => b.id),
            ),
            inArray(barberServices.serviceId, q.serviceIds),
          ),
        )
    : [];
  const able = bs.filter((b) =>
    q.serviceIds.every((s) =>
      links.some((l) => l.barberId === b.id && l.serviceId === s),
    ),
  );
  if (q.barberId && !able.length)
    throw new AppError(
      ErrorCode.SERVICE_NOT_OFFERED,
      400,
      "Este profissional não faz todos os serviços escolhidos",
    );

  const now = Date.now();
  const notBefore = now + org.minBookingNoticeMinutes * MIN;
  const notAfter = zonedToInstant(
    addDays(localDate(now, tz), org.maxBookingDaysAhead),
    24 * 60,
    tz,
  );
  const dayStart = zonedToInstant(q.date, 0, tz);
  const dayEnd = zonedToInstant(addDays(q.date, 1), 0, tz);
  const byStart = new Map<number, string[]>();
  if (!able.length || dayEnd <= notBefore || dayStart > notAfter)
    return { org, ordered, duration, occupancy, price, byStart };

  const weekday = weekdayOf(q.date);
  const [bh, av, busy] = await Promise.all([
    tx
      .select()
      .from(businessHours)
      .where(
        and(
          eq(businessHours.organizationId, org.id),
          eq(businessHours.weekday, weekday),
        ),
      ),
    tx
      .select()
      .from(barberAvailability)
      .where(
        and(
          inArray(
            barberAvailability.barberId,
            able.map((b) => b.id),
          ),
          eq(barberAvailability.weekday, weekday),
        ),
      ),
    tx.execute<{
      barber_id: string | null;
      starts_at: string | Date;
      ends_at: string | Date;
    }>(
      sql`select * from app.public_busy(${org.id}, ${new Date(dayStart).toISOString()}::timestamptz, ${new Date(dayEnd).toISOString()}::timestamptz)`,
    ),
  ]);
  const business = bh.map((r) => ({
    start: t5(r.opensAt),
    end: t5(r.closesAt),
  }));
  const intervals = busy.rows.map((r) => ({
    barberId: r.barber_id,
    i: {
      start: new Date(r.starts_at).getTime(),
      end: new Date(r.ends_at).getTime(),
    } as Interval,
  }));
  // Quem tem menos compromissos no dia recebe primeiro quando o cliente escolhe "qualquer um".
  const load = (id: string) =>
    intervals.filter((x) => x.barberId === id).length;
  const sorted = [...able].sort(
    (a, b) =>
      load(a.id) - load(b.id) || a.displayName.localeCompare(b.displayName),
  );
  for (const b of sorted) {
    const own = av
      .filter((r) => r.barberId === b.id)
      .map((r) => ({ start: t5(r.startsAt), end: t5(r.endsAt) }));
    const slots = computeSlots({
      date: q.date,
      tz,
      business,
      barber: own.length ? own : null,
      unavailable: intervals.filter((x) => x.barberId === null).map((x) => x.i),
      busy: intervals.filter((x) => x.barberId === b.id).map((x) => x.i),
      durationMinutes: duration,
      occupancyMinutes: occupancy,
      stepMinutes: org.bookingSlotIntervalMinutes,
      notBefore,
      notAfter,
    });
    for (const s of slots)
      byStart.set(s.startsAt, [...(byStart.get(s.startsAt) ?? []), b.id]);
  }
  return { org, ordered, duration, occupancy, price, byStart };
}

export async function getPublicSlots(
  db: Database,
  slug: string,
  q: { date: string; barberId?: string; serviceIds: string[] },
): Promise<PublicSlots> {
  return withDbContext(db, { scope: "public" }, async (tx) => {
    const p = await planSlots(tx, slug, q);
    return {
      durationMinutes: p.duration,
      totalPriceCents: p.price,
      slots: [...p.byStart.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([start, ids]) => ({
          startsAt: new Date(start).toISOString(),
          time: hhmm(localMinutes(start, p.org.timezone)),
          barberIds: ids,
        })),
    };
  });
}

// ---------------------------------------------------------------- agendar

const isUnique = (e: unknown, constraint: string) =>
  (e as { code?: string } | undefined)?.code === "23505" &&
  (e as { constraint?: string }).constraint === constraint;
const pgCode = (e: unknown) =>
  (e as { code?: string; cause?: { code?: string } }).code ??
  (e as { cause?: { code?: string } }).cause?.code;

async function existingBooking(
  db: Database,
  orgId: string,
  userId: string,
  key: string,
) {
  return withDbContext(db, { scope: "tenant", orgId, userId }, async (tx) => {
    const [row] = await tx
      .select({
        id: appointments.id,
        status: appointments.status,
        startsAt: appointments.startsAt,
        barberName: barbers.displayName,
      })
      .from(bookingIdempotency)
      .innerJoin(
        appointments,
        eq(appointments.id, bookingIdempotency.appointmentId),
      )
      .innerJoin(barbers, eq(barbers.id, appointments.barberId))
      .where(
        and(
          eq(bookingIdempotency.organizationId, orgId),
          eq(bookingIdempotency.userId, userId),
          eq(bookingIdempotency.key, key),
        ),
      );
    return row ? { ...row, startsAt: row.startsAt.toISOString() } : null;
  });
}

export async function createCustomerBooking(
  db: Database,
  actor: Actor,
  slug: string,
  key: string | undefined,
  input: CustomerBookingInput,
) {
  if (!key || key.length < 8 || key.length > 128) {
    throw new AppError(
      ErrorCode.IDEMPOTENCY_KEY_REQUIRED,
      400,
      "Envie o cabeçalho Idempotency-Key (8 a 128 caracteres)",
    );
  }
  if (!actor.emailVerified)
    throw new AppError(
      ErrorCode.EMAIL_NOT_VERIFIED,
      403,
      "Confirme seu e-mail para agendar",
    );

  // 1) Planejamento no escopo público: barbearia publicada, horário oferecido, quem atende.
  const start = Date.parse(input.startsAt);
  const plan = await withDbContext(db, { scope: "public" }, async (tx) => {
    const org = await publishedOrg(tx, slug);
    return planSlots(tx, slug, {
      date: localDate(start, org.timezone),
      barberId: input.barberId,
      serviceIds: input.serviceIds,
    });
  });
  const replay = await existingBooking(db, plan.org.id, actor.userId, key);
  if (replay) return replay;
  const candidates = plan.byStart.get(start);
  if (!candidates?.length)
    throw errors.conflict(ErrorCode.SLOT_UNAVAILABLE, "Horário indisponível");

  // 2) Gravação no escopo da barbearia (ADR-045).
  try {
    return await withDbContext(
      db,
      { scope: "tenant", orgId: plan.org.id, userId: actor.userId },
      async (tx) => {
        const [mine] = await tx
          .select()
          .from(customers)
          .where(
            and(
              eq(customers.organizationId, plan.org.id),
              eq(customers.userId, actor.userId),
            ),
          );
        // Faltas (P-35): com o bloqueio ligado, quem faltou demais agenda falando com a barbearia.
        if (plan.org.noShowBlockThreshold > 0) {
          const phone = input.phone ?? mine?.phone ?? null;
          const same = await tx
            .select({ id: customers.id })
            .from(customers)
            .where(
              and(
                eq(customers.organizationId, plan.org.id),
                or(eq(customers.userId, actor.userId), phone ? eq(customers.phone, phone) : sql`false`),
              ),
            );
          const recent = await recentNoShows(tx, same.map((c) => c.id));
          if (isBlocked(plan.org.noShowBlockThreshold, recent))
            throw new AppError(ErrorCode.BOOKING_BLOCKED, 403, "Para agendar, fale direto com a barbearia.");
        }
        let customerId = mine?.id;
        if (!customerId) {
          const [c] = await tx
            .insert(customers)
            .values({
              organizationId: plan.org.id,
              userId: actor.userId,
              fullName: actor.name,
              email: actor.email,
              phone: input.phone ?? null,
            })
            .returning({ id: customers.id });
          customerId = c!.id;
        } else if (input.phone && !mine!.phone) {
          await tx
            .update(customers)
            .set({ phone: input.phone, updatedAt: new Date() })
            .where(eq(customers.id, customerId));
        }

        const status = plan.org.autoConfirmAppointments
          ? ("confirmed" as const)
          : ("pending" as const);
        let created: { id: string; barberId: string } | null = null;
        for (const barberId of candidates) {
          try {
            // Savepoint: se outro cliente levou o horário com este profissional, tenta o próximo.
            const [ap] = await tx.transaction((sp) =>
              insertAppointment(sp, {
                organizationId: plan.org.id,
                barberId,
                customerId: customerId!,
                status,
                source: "direct_link",
                startsAt: new Date(start),
                endsAt: new Date(start + plan.duration * MIN),
                blockedUntil: new Date(start + plan.occupancy * MIN),
                totalPriceCents: plan.price,
                customerNotes: input.notes ?? null,
                createdBy: actor.userId,
              }),
            );
            created = { id: ap!.id, barberId };
            break;
          } catch (e) {
            if (pgCode(e) !== "23P01") throw e;
          }
        }
        if (!created)
          throw errors.conflict(
            ErrorCode.SLOT_UNAVAILABLE,
            "Horário indisponível",
          );

        await tx.insert(appointmentServices).values(
          plan.ordered.map((s, position) => ({
            appointmentId: created!.id,
            organizationId: plan.org.id,
            serviceId: s.id,
            position,
            serviceName: s.name,
            durationMinutes: s.durationMinutes,
            bufferAfterMinutes: s.bufferAfterMinutes,
            priceCents: s.priceCents,
          })),
        );
        await tx
          .insert(bookingIdempotency)
          .values({
            organizationId: plan.org.id,
            userId: actor.userId,
            key,
            appointmentId: created.id,
          });
        await tx.insert(auditLogs).values({
          organizationId: plan.org.id,
          actorUserId: actor.userId,
          action: "appointment.create",
          entityType: "appointment",
          entityId: created.id,
          metadata: {
            source: "direct_link",
            services: plan.ordered.length,
            anyBarber: input.barberId === null,
          },
        });
        await notifyCustomer(
          tx,
          created.id,
          status === "confirmed" ? "confirmed" : "received",
        );
        await notifyStaff(tx, created.id, status === "confirmed" ? "new" : "request", actor.userId);
        const [b] = await tx
          .select({ name: barbers.displayName })
          .from(barbers)
          .where(eq(barbers.id, created.barberId));
        return {
          id: created.id,
          status,
          barberName: b?.name ?? "",
          startsAt: new Date(start).toISOString(),
        };
      },
    );
  } catch (e) {
    // Mesma chave enviada duas vezes ao mesmo tempo: a segunda devolve o agendamento da primeira.
    if (
      isUnique(e, "booking_idempotency_pkey") ||
      isUnique((e as { cause?: unknown }).cause, "booking_idempotency_pkey")
    ) {
      const again = await existingBooking(db, plan.org.id, actor.userId, key);
      if (again) return again;
    }
    throw e;
  }
}

// ---------------------------------------------------------------- meus horários

function cancelUntil(
  a: { status: string; startsAt: Date },
  windowMinutes: number,
  now: number,
): string | null {
  if (a.status !== "pending" && a.status !== "confirmed") return null;
  const limit = a.startsAt.getTime() - windowMinutes * MIN;
  return limit > now ? new Date(limit).toISOString() : null;
}

export async function listMyAppointments(
  db: Database,
  userId: string,
): Promise<MyAppointment[]> {
  return withDbContext(db, { scope: "customer", userId }, async (tx) => {
    const since = new Date(Date.now() - 180 * 24 * 3_600_000);
    const rows = await tx
      .select({
        a: appointments,
        org: organizations,
        barberName: barbers.displayName,
      })
      .from(appointments)
      .innerJoin(
        organizations,
        eq(organizations.id, appointments.organizationId),
      )
      .innerJoin(barbers, eq(barbers.id, appointments.barberId))
      .where(gt(appointments.startsAt, since))
      .orderBy(desc(appointments.startsAt))
      .limit(100);
    const ids = rows.map((r) => r.a.id);
    const items = ids.length
      ? await tx
          .select()
          .from(appointmentServices)
          .where(inArray(appointmentServices.appointmentId, ids))
          .orderBy(asc(appointmentServices.position))
      : [];
    const now = Date.now();
    return rows.map(({ a, org, barberName }) => {
      const tz = org.timezone;
      return {
        id: a.id,
        organization: {
          id: org.id,
          name: org.name,
          slug: org.slug,
          timezone: tz,
          phone: org.phone,
        },
        barberName,
        status: a.status,
        startsAt: a.startsAt.toISOString(),
        endsAt: a.endsAt.toISOString(),
        date: localDate(a.startsAt.getTime(), tz),
        startTime: hhmm(localMinutes(a.startsAt.getTime(), tz)),
        endTime: hhmm(localMinutes(a.endsAt.getTime(), tz)),
        services: items
          .filter((s) => s.appointmentId === a.id)
          .map((s) => ({
            name: s.serviceName,
            durationMinutes: s.durationMinutes,
            priceCents: s.priceCents,
          })),
        totalPriceCents: a.totalPriceCents,
        cancelUntil: cancelUntil(a, org.cancellationWindowMinutes, now),
      };
    });
  });
}

export async function cancelMyAppointment(
  db: Database,
  userId: string,
  id: string,
) {
  // Dono do agendamento? A política customer_own só mostra os da própria pessoa.
  const [mine] = await withDbContext(db, { scope: "customer", userId }, (tx) =>
    tx
      .select({ orgId: appointments.organizationId })
      .from(appointments)
      .where(eq(appointments.id, id)),
  );
  if (!mine) throw errors.notFound("Agendamento não encontrado");
  await withDbContext(
    db,
    { scope: "tenant", orgId: mine.orgId, userId },
    async (tx) => {
      const [a] = await tx
        .select()
        .from(appointments)
        .where(eq(appointments.id, id))
        .for("no key update");
      const [org] = await tx
        .select({ window: organizations.cancellationWindowMinutes })
        .from(organizations)
        .where(eq(organizations.id, mine.orgId));
      if (!a || !org) throw errors.notFound("Agendamento não encontrado");
      if (a.status === "cancelled") return;
      if (!cancelUntil(a, org.window, Date.now())) {
        throw new AppError(
          ErrorCode.CANCELLATION_WINDOW_CLOSED,
          409,
          a.status === "pending" || a.status === "confirmed"
            ? "O prazo para cancelar pelo app acabou. Fale com a barbearia."
            : "Este agendamento não pode mais ser cancelado.",
        );
      }
      await tx
        .update(appointments)
        .set({
          status: "cancelled",
          cancelledAt: new Date(),
          cancelledBy: userId,
          cancellationReason: "Cancelado pelo cliente",
          updatedAt: new Date(),
        })
        .where(eq(appointments.id, id));
      await tx
        .insert(auditLogs)
        .values({
          organizationId: mine.orgId,
          actorUserId: userId,
          action: "appointment.cancelled",
          entityType: "appointment",
          entityId: id,
          metadata: { by: "customer", from: a.status },
        });
      await notifyCustomer(tx, id, "cancelled", { by: "customer" });
      await notifyStaff(tx, id, "cancelled_by_customer", userId);
    },
  );
}

// ---------------------------------------------------------------- barbearias perto (ADR-047)

/**
 * Barbearias publicadas dentro do raio, da mais perto para a mais longe. Caixa de lat/lng
 * (usa o índice) e depois distância exata pela fórmula de haversine, em km. Sem PostGIS:
 * suficiente para milhares de barbearias; rever no marketplace (P-09).
 */
export async function findNearby(
  db: Database,
  q: { lat: number; lng: number; radiusKm: number },
) {
  const dLat = q.radiusKm / 111.32;
  const dLng =
    q.radiusKm / (111.32 * Math.max(Math.cos((q.lat * Math.PI) / 180), 0.01));
  return withDbContext(db, { scope: "public" }, async (tx) => {
    const rows = await tx.execute<{
      slug: string;
      name: string;
      district: string | null;
      city: string | null;
      state: string | null;
      distance_km: number;
      price_from: number | null;
    }>(sql`
      select * from (
        select o.slug, o.name, o.district, o.city, o.state,
          6371 * 2 * asin(sqrt(
            power(sin(radians(o.latitude - ${q.lat}) / 2), 2) +
            cos(radians(${q.lat})) * cos(radians(o.latitude)) * power(sin(radians(o.longitude - ${q.lng}) / 2), 2)
          )) as distance_km,
          (select min(s.price_cents) from services s where s.organization_id = o.id and s.is_active) as price_from
        from organizations o
        where o.latitude between ${q.lat - dLat} and ${q.lat + dLat}
          and o.longitude between ${q.lng - dLng} and ${q.lng + dLng}
      ) x
      where x.distance_km <= ${q.radiusKm}
      order by x.distance_km, x.name
      limit 50`);
    return rows.rows.map((r) => ({
      slug: r.slug,
      name: r.name,
      district: r.district,
      city: r.city,
      state: r.state,
      distanceKm: Math.round(Number(r.distance_km) * 10) / 10,
      priceFromCents: r.price_from === null ? null : Number(r.price_from),
    }));
  });
}
