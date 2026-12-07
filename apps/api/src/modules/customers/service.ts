import { and, eq, sql } from "drizzle-orm";
import {
  ErrorCode,
  type CreateCustomerInput,
  type CustomerDetail,
  type CustomerInsightsOutput,
  type CustomerListOutput,
  type OrgRole,
  type UpdateCustomerInput,
} from "@barber/shared";
import type { Database } from "../../infra/db/client.js";
import { withDbContext, type Tx } from "../../infra/db/context.js";
import { auditLogs, barbers, customers, organizations } from "../../infra/db/schema/index.js";
import { AppError, errors } from "../../shared/errors.js";
import { addDays, hhmm, localDate, localMinutes } from "../scheduling/index.js";

/**
 * Aba Clientes (ADR-050). Dono e gerente: todos os clientes, com edição. Barbeiro (P-21): só
 * quem já teve horário com ele; números e histórico só dos atendimentos dele; sem e-mail e sem
 * editar. Tudo no escopo `tenant` (RLS) da barbearia.
 */
type Ctx = { orgId: string; userId: string; role: OrgRole };
const STAFF: OrgRole[] = ["owner", "manager"];
const PAGE = 50;
const ctxOf = (c: Ctx) => ({ scope: "tenant" as const, orgId: c.orgId, userId: c.userId });
const notFound = () => errors.notFound("Cliente não encontrado");
const iso = (v: string | Date | null) => (v ? new Date(v).toISOString() : null);

/** Barbeiro: id do próprio perfil (sem perfil, não vê ninguém). Equipe: null = sem filtro. */
async function scopeOf(tx: Tx, ctx: Ctx): Promise<{ barberId: string | null; restricted: boolean }> {
  if (STAFF.includes(ctx.role)) return { barberId: null, restricted: false };
  const [b] = await tx
    .select({ id: barbers.id })
    .from(barbers)
    .where(and(eq(barbers.organizationId, ctx.orgId), eq(barbers.userId, ctx.userId)));
  return { barberId: b?.id ?? null, restricted: true };
}

function searchFilter(q: string, withEmail: boolean) {
  if (!q) return sql`true`;
  const term = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  const digits = q.replace(/\D/g, "");
  return sql`(c.full_name ilike ${term}${withEmail ? sql` or c.email ilike ${term}` : sql``}${digits.length >= 4 ? sql` or c.phone like ${`%${digits}%`}` : sql``})`;
}

export async function listCustomers(db: Database, ctx: Ctx, q: { q: string; order: "recent" | "name"; offset: number }): Promise<CustomerListOutput> {
  return withDbContext(db, ctxOf(ctx), async (tx) => {
    const scope = await scopeOf(tx, ctx);
    const canEdit = !scope.restricted;
    if (scope.restricted && !scope.barberId) return { items: [], hasMore: false, canEdit };
    const mine = scope.barberId ? sql` and a.barber_id = ${scope.barberId}` : sql``;
    const onlyMine = scope.barberId
      ? sql` and exists (select 1 from appointments x where x.customer_id = c.id and x.organization_id = c.organization_id and x.barber_id = ${scope.barberId})`
      : sql``;
    const order =
      q.order === "name"
        ? sql`lower(c.full_name), c.id`
        : sql`coalesce(max(a.starts_at) filter (where a.status <> 'cancelled'), c.created_at) desc, c.id`;
    const { rows } = await tx.execute<{
      id: string;
      full_name: string;
      phone: string | null;
      has_account: boolean;
      visits: number;
      last_visit: string | null;
      next_at: string | null;
    }>(sql`
      select c.id, c.full_name, c.phone, c.user_id is not null as has_account,
             (count(a.id) filter (where a.status = 'completed'))::int as visits,
             max(a.starts_at) filter (where a.status = 'completed') as last_visit,
             min(a.starts_at) filter (where a.status in ('pending', 'confirmed') and a.starts_at > now()) as next_at
        from customers c
        left join appointments a on a.customer_id = c.id and a.organization_id = c.organization_id${mine}
       where c.organization_id = ${ctx.orgId} and ${searchFilter(q.q, !scope.restricted)}${onlyMine}
       group by c.id
       order by ${order}
       limit ${PAGE + 1} offset ${q.offset}`);
    return {
      items: rows.slice(0, PAGE).map((r) => ({
        id: r.id,
        fullName: r.full_name,
        phone: r.phone,
        hasAccount: r.has_account,
        visits: Number(r.visits),
        lastVisitAt: iso(r.last_visit),
        nextAt: iso(r.next_at),
      })),
      hasMore: rows.length > PAGE,
      canEdit,
    };
  });
}

async function detailIn(tx: Tx, ctx: Ctx, id: string): Promise<CustomerDetail> {
  const scope = await scopeOf(tx, ctx);
  if (scope.restricted && !scope.barberId) throw notFound();
  const [c] = await tx.select().from(customers).where(and(eq(customers.id, id), eq(customers.organizationId, ctx.orgId)));
  if (!c) throw notFound();
  const [org] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, ctx.orgId));
  const mine = scope.barberId ? sql` and a.barber_id = ${scope.barberId}` : sql``;
  const { rows } = await tx.execute<{
    id: string;
    starts_at: string;
    status: "pending" | "confirmed" | "completed" | "cancelled" | "no_show";
    barber_name: string;
    total_price_cents: number;
    services: string[] | null;
  }>(sql`
    select a.id, a.starts_at, a.status, b.display_name as barber_name, a.total_price_cents,
           (select array_agg(s.service_name order by s.position) from appointment_services s where s.appointment_id = a.id) as services
      from appointments a
      join barbers b on b.id = a.barber_id and b.organization_id = a.organization_id
     where a.customer_id = ${c.id} and a.organization_id = ${ctx.orgId}${mine}
     order by a.starts_at desc
     limit 100`);
  // Barbeiro só abre a ficha de quem já atendeu (ou tem horário marcado) com ele.
  if (scope.restricted && rows.length === 0) throw notFound();
  const tz = org?.tz ?? "America/Sao_Paulo";
  const all = rows.map((r) => {
    const t = new Date(r.starts_at).getTime();
    return {
      id: r.id,
      startsAt: new Date(r.starts_at).toISOString(),
      date: localDate(t, tz),
      time: hhmm(localMinutes(t, tz)),
      status: r.status,
      barberName: r.barber_name,
      services: r.services ?? [],
      totalPriceCents: Number(r.total_price_cents),
    };
  });
  const done = all.filter((a) => a.status === "completed");
  return {
    id: c.id,
    fullName: c.fullName,
    phone: c.phone,
    email: scope.restricted ? null : c.email,
    internalNotes: c.internalNotes,
    birthDate: c.birthDate,
    hasAccount: c.userId !== null,
    createdAt: c.createdAt.toISOString(),
    stats: {
      visits: done.length,
      noShows: all.filter((a) => a.status === "no_show").length,
      cancelled: all.filter((a) => a.status === "cancelled").length,
      spentCents: done.reduce((n, a) => n + a.totalPriceCents, 0),
    },
    appointments: all,
    canEdit: !scope.restricted,
  };
}

export async function getCustomer(db: Database, ctx: Ctx, id: string): Promise<CustomerDetail> {
  return withDbContext(db, ctxOf(ctx), (tx) => detailIn(tx, ctx, id));
}

async function phoneTaken(tx: Tx, orgId: string, phone: string | null | undefined, except?: string) {
  if (!phone) return;
  const [other] = await tx
    .select({ id: customers.id, name: customers.fullName })
    .from(customers)
    .where(and(eq(customers.organizationId, orgId), eq(customers.phone, phone), except ? sql`${customers.id} <> ${except}` : sql`true`));
  if (other) throw new AppError(ErrorCode.CUSTOMER_PHONE_TAKEN, 409, `Este telefone já é de ${other.name}`, { id: other.id });
}

function requireStaff(ctx: Ctx) {
  if (!STAFF.includes(ctx.role)) throw errors.forbidden("Só o proprietário e gerentes cadastram e editam clientes");
}

export async function createCustomer(db: Database, ctx: Ctx, input: CreateCustomerInput): Promise<CustomerDetail> {
  requireStaff(ctx);
  return withDbContext(db, ctxOf(ctx), async (tx) => {
    await phoneTaken(tx, ctx.orgId, input.phone);
    const [c] = await tx
      .insert(customers)
      .values({
        organizationId: ctx.orgId,
        fullName: input.fullName,
        phone: input.phone ?? null,
        email: input.email ?? null,
        internalNotes: input.internalNotes ?? null,
        birthDate: input.birthDate ?? null,
      })
      .returning({ id: customers.id });
    await tx.insert(auditLogs).values({ organizationId: ctx.orgId, actorUserId: ctx.userId, action: "customer.create", entityType: "customer", entityId: c!.id, metadata: {} });
    return detailIn(tx, ctx, c!.id);
  });
}

export async function updateCustomer(db: Database, ctx: Ctx, id: string, input: UpdateCustomerInput): Promise<CustomerDetail> {
  requireStaff(ctx);
  return withDbContext(db, ctxOf(ctx), async (tx) => {
    const [c] = await tx.select().from(customers).where(and(eq(customers.id, id), eq(customers.organizationId, ctx.orgId))).for("no key update");
    if (!c) throw notFound();
    if (input.phone !== undefined) await phoneTaken(tx, ctx.orgId, input.phone, id);
    const changes = Object.fromEntries(Object.entries(input).filter(([k, v]) => v !== undefined && (c as Record<string, unknown>)[k] !== v));
    if (Object.keys(changes).length) {
      await tx.update(customers).set({ ...changes, updatedAt: new Date() }).where(eq(customers.id, id));
      // Na auditoria só os nomes dos campos: dados pessoais não vão para o log.
      await tx.insert(auditLogs).values({ organizationId: ctx.orgId, actorUserId: ctx.userId, action: "customer.update", entityType: "customer", entityId: id, metadata: { changed: Object.keys(changes) } });
    }
    return detailIn(tx, ctx, id);
  });
}

// ---------------------------------------------------------------- relacionamento (entrega E)

/**
 * Clientes sumidos (pelo menos uma visita, a última há `days` dias ou mais, e nada marcado
 * para frente) e aniversariantes dos próximos 7 dias. Só dono e gerente.
 */
export async function customerInsights(db: Database, ctx: Ctx, days: number): Promise<CustomerInsightsOutput> {
  requireStaff(ctx);
  return withDbContext(db, ctxOf(ctx), async (tx) => {
    const [org] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, ctx.orgId));
    const tz = org?.tz ?? "America/Sao_Paulo";
    const now = Date.now();
    const today = localDate(now, tz);

    const { rows: lapsed } = await tx.execute<{ id: string; full_name: string; phone: string | null; visits: number; last_visit: string }>(sql`
      select c.id, c.full_name, c.phone,
             (count(a.id) filter (where a.status = 'completed'))::int as visits,
             max(a.starts_at) filter (where a.status = 'completed') as last_visit
        from customers c
        join appointments a on a.customer_id = c.id and a.organization_id = c.organization_id
       where c.organization_id = ${ctx.orgId}
       group by c.id
      having max(a.starts_at) filter (where a.status = 'completed') < now() - make_interval(days => ${days})
         and count(a.id) filter (where a.status in ('pending', 'confirmed') and a.starts_at > now()) = 0
       order by last_visit desc
       limit 200`);

    // Próximos 7 dias como "MM-DD"; 29/02 comemora em 28/02 nos anos não bissextos.
    const next = Array.from({ length: 7 }, (_, i) => addDays(today, i));
    const keys = new Map<string, string>();
    for (const d of next) {
      keys.set(d.slice(5), d);
      const y = Number(d.slice(0, 4));
      const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
      if (d.slice(5) === "02-28" && !leap) keys.set("02-29", d);
    }
    const { rows: bdays } = await tx.execute<{ id: string; full_name: string; phone: string | null; birth_date: string }>(sql`
      select c.id, c.full_name, c.phone, c.birth_date::text as birth_date
        from customers c
       where c.organization_id = ${ctx.orgId}
         and c.birth_date is not null
         and to_char(c.birth_date, 'MM-DD') = any(${`{${[...keys.keys()].join(",")}}`}::text[])`);

    const dayMs = 86_400_000;
    return {
      lapsed: lapsed.map((r) => ({
        id: r.id,
        fullName: r.full_name,
        phone: r.phone,
        visits: Number(r.visits),
        lastVisitAt: new Date(r.last_visit).toISOString(),
        daysAway: Math.floor((now - new Date(r.last_visit).getTime()) / dayMs),
      })),
      birthdays: bdays
        .map((r) => {
          const date = keys.get(r.birth_date.slice(5))!;
          const year = Number(r.birth_date.slice(0, 4));
          return {
            id: r.id,
            fullName: r.full_name,
            phone: r.phone,
            date,
            daysUntil: next.indexOf(date),
            turning: year > 1904 ? Number(date.slice(0, 4)) - year : null,
          };
        })
        .sort((a, b) => a.daysUntil - b.daysUntil || a.fullName.localeCompare(b.fullName)),
    };
  });
}
