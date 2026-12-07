/**
 * Isolamento entre barbearias no próprio PostgreSQL (ADR-021), conectando como barber_app.
 * Cobre os critérios da Fase 1: catálogo RLS, zero linhas sem contexto, org A x org B,
 * último owner, organization_id imutável e transições de status.
 */
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appPool, asApp, seedOrg, seedUser, superuserPool, type SeededOrg } from "./helpers.js";

const TENANT_TABLES = [
  "organizations",
  "organization_members",
  "barbers",
  "services",
  "customers",
  "appointments",
  "subscriptions",
  "organization_invitations",
  "barber_services",
  "business_hours",
  "barber_availability",
  "availability_exceptions",
  "appointment_services",
  "booking_idempotency",
  "media_files",
  "payments",
  "cash_closings",
];
/** Só o worker usa (sem grant para a API): RLS forçada mesmo assim. */
const WORKER_ONLY_TABLES = ["appointment_reminders"];

let su: pg.Pool;
let app: pg.Pool;
let A: SeededOrg;
let B: SeededOrg;

beforeAll(async () => {
  su = superuserPool();
  app = appPool();
  A = await seedOrg(su);
  B = await seedOrg(su);
});

afterAll(async () => {
  await app.end();
  await su.end();
});

describe("catálogo de segurança", () => {
  it("toda tabela com organization_id tem RLS habilitada e forçada", async () => {
    const { rows } = await su.query<{ relname: string; rls: boolean; forced: boolean }>(`
      select c.relname, c.relrowsecurity as rls, c.relforcerowsecurity as forced
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
        and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'organization_id' and not a.attisdropped)
        and c.relname not in ('outbox_events', 'audit_logs')`);
    const tables = rows.map((r) => r.relname).sort();
    expect(tables).toEqual([...TENANT_TABLES.filter((t) => t !== "organizations"), ...WORKER_ONLY_TABLES].sort());
    for (const r of rows) {
      expect({ table: r.relname, rls: r.rls, forced: r.forced }).toEqual({ table: r.relname, rls: true, forced: true });
    }
    const org = await su.query(`select relrowsecurity, relforcerowsecurity from pg_class where relname = 'organizations'`);
    expect(org.rows[0]).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
  });

  it("barber_app não é superusuário, não ignora RLS e não é dono de nenhuma tabela", async () => {
    const { rows } = await su.query(`select rolsuper, rolbypassrls from pg_roles where rolname = 'barber_app'`);
    expect(rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
    const owned = await su.query(
      `select count(*)::int as n from pg_tables where schemaname = 'public' and tableowner = 'barber_app'`,
    );
    expect(owned.rows[0].n).toBe(0);
  });

  it("barber_app não pode apagar linhas de tabelas de negócio", async () => {
    await expect(
      asApp(app, { scope: "tenant", orgId: A.orgId }, (c) => c.query(`delete from appointments`)),
    ).rejects.toMatchObject({ code: "42501" });
  });
});

describe("falha fechada sem contexto", () => {
  it.each(TENANT_TABLES)("%s retorna zero linhas sem contexto", async (table) => {
    const { rows } = await asApp(app, null, (c) => c.query(`select * from ${table}`));
    expect(rows).toHaveLength(0);
  });

  it("escopo tenant com organização inexistente não vê nada", async () => {
    const { rows } = await asApp(app, { scope: "tenant", orgId: randomUUID() }, (c) => c.query(`select * from services`));
    expect(rows).toHaveLength(0);
  });
});

describe("isolamento entre organizações", () => {
  it.each(TENANT_TABLES)("contexto da org A só enxerga linhas da org A em %s", async (table) => {
    const col = table === "organizations" ? "id" : "organization_id";
    const { rows } = await asApp(app, { scope: "tenant", orgId: A.orgId }, (c) =>
      c.query<{ org: string }>(`select ${col} as org from ${table}`),
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(new Set(rows.map((r) => r.org))).toEqual(new Set([A.orgId]));
  });

  it("contexto da org A não insere linha da org B", async () => {
    await expect(
      asApp(app, { scope: "tenant", orgId: A.orgId }, (c) =>
        c.query(`insert into services (organization_id, name, duration_minutes, price_cents) values ($1, 'X', 30, 0)`, [
          B.orgId,
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("contexto da org A não altera linha da org B (0 linhas afetadas)", async () => {
    const res = await asApp(app, { scope: "tenant", orgId: A.orgId }, (c) =>
      c.query(`update services set name = 'invadido' where organization_id = $1`, [B.orgId]),
    );
    expect(res.rowCount).toBe(0);
    const check = await su.query(`select name from services where organization_id = $1`, [B.orgId]);
    expect(check.rows[0].name).toBe("Corte");
  });

  it("FK composta impede agendamento da org A apontando para barbeiro da org B", async () => {
    await expect(
      asApp(app, { scope: "tenant", orgId: A.orgId }, (c) =>
        c.query(
          `insert into appointments (organization_id, barber_id, customer_id, source, starts_at, ends_at, blocked_until, total_price_cents)
           values ($1, $2, $3, 'manual', now() + interval '1 day', now() + interval '1 day 30 min', now() + interval '1 day 30 min', 0)`,
          [A.orgId, B.barberId, A.customerId],
        ),
      ),
    ).rejects.toMatchObject({ code: "23503" });
  });

  it("organization_id é imutável", async () => {
    // Mesmo com permissão de superusuário (sem RLS), o trigger bloqueia a troca.
    await expect(
      su.query(`update services set organization_id = $1 where id = $2`, [B.orgId, A.serviceId]),
    ).rejects.toMatchObject({ code: "23514" });
  });
});

describe("escopos self, customer e public", () => {
  it("self: usuário só vê os próprios vínculos e as organizações em que atua", async () => {
    const members = await asApp(app, { scope: "self", userId: A.ownerId }, (c) =>
      c.query<{ organization_id: string }>(`select organization_id from organization_members`),
    );
    expect(members.rows.map((r) => r.organization_id)).toEqual([A.orgId]);
    const orgs = await asApp(app, { scope: "self", userId: A.ownerId }, (c) =>
      c.query<{ id: string }>(`select id from organizations`),
    );
    expect(orgs.rows.map((r) => r.id)).toEqual([A.orgId]);
    const services = await asApp(app, { scope: "self", userId: A.ownerId }, (c) => c.query(`select * from services`));
    expect(services.rows).toHaveLength(0);
  });

  it("customer: cliente vê só os próprios agendamentos e nunca a tabela customers", async () => {
    const userId = await seedUser(su);
    const mine = randomUUID();
    await su.query(`insert into customers (id, organization_id, user_id, full_name) values ($1, $2, $3, 'Eu')`, [
      mine,
      A.orgId,
      userId,
    ]);
    const base = Date.now() + 10 * 864e5;
    const ins = `insert into appointments (organization_id, barber_id, customer_id, source, status, starts_at, ends_at, blocked_until, total_price_cents)
                 values ($1, $2, $3, 'direct_link', 'confirmed', $4, $5, $5, 0)`;
    await su.query(ins, [A.orgId, A.barberId, mine, new Date(base), new Date(base + 30 * 6e4)]);
    await su.query(ins, [A.orgId, A.barberId, A.customerId, new Date(base + 60 * 6e4), new Date(base + 90 * 6e4)]);

    const appts = await asApp(app, { scope: "customer", userId }, (c) =>
      c.query<{ customer_id: string }>(`select customer_id from appointments`),
    );
    expect(appts.rows.map((r) => r.customer_id)).toEqual([mine]);
    const customers = await asApp(app, { scope: "customer", userId }, (c) => c.query(`select * from customers`));
    expect(customers.rows).toHaveLength(0);
  });

  it("public: só organizações publicadas, ativas e com assinatura válida; somente leitura", async () => {
    const published = await seedOrg(su, { published: true });
    const trialOver = await seedOrg(su, { published: true, trialEndsAt: new Date(Date.now() - 864e5) });
    const suspended = await seedOrg(su, { published: true, status: "suspended" });

    const { rows } = await asApp(app, { scope: "public" }, (c) => c.query<{ id: string }>(`select id from organizations`));
    const ids = rows.map((r) => r.id);
    expect(ids).toContain(published.orgId);
    expect(ids).not.toContain(trialOver.orgId);
    expect(ids).not.toContain(suspended.orgId);
    expect(ids).not.toContain(A.orgId); // não publicada

    const customers = await asApp(app, { scope: "public" }, (c) => c.query(`select * from customers`));
    expect(customers.rows).toHaveLength(0);

    await expect(
      asApp(app, { scope: "public" }, (c) =>
        c.query(`insert into services (organization_id, name, duration_minutes, price_cents) values ($1, 'X', 30, 0)`, [
          published.orgId,
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });
});

describe("invariantes de negócio no banco", () => {
  it("a organização nunca fica sem proprietário ativo", async () => {
    await expect(
      asApp(app, { scope: "tenant", orgId: A.orgId }, (c) =>
        c.query(`update organization_members set role = 'manager' where user_id = $1`, [A.ownerId]),
      ),
    ).rejects.toMatchObject({ code: "23514", hint: "LAST_OWNER" });

    // Com um segundo owner, o rebaixamento passa.
    const second = await seedUser(su);
    await su.query(`insert into organization_members (organization_id, user_id, role) values ($1, $2, 'owner')`, [
      A.orgId,
      second,
    ]);
    const res = await asApp(app, { scope: "tenant", orgId: A.orgId }, (c) =>
      c.query(`update organization_members set role = 'manager' where user_id = $1`, [second]),
    );
    expect(res.rowCount).toBe(1);
  });

  it("transições de status inválidas são rejeitadas pelo banco", async () => {
    const start = new Date(Date.now() + 20 * 864e5);
    const end = new Date(start.getTime() + 30 * 6e4);
    const { rows } = await su.query<{ id: string }>(
      `insert into appointments (organization_id, barber_id, customer_id, source, status, starts_at, ends_at, blocked_until, total_price_cents)
       values ($1, $2, $3, 'manual', 'cancelled', $4, $5, $5, 0) returning id`,
      [A.orgId, A.barberId, A.customerId, start, end],
    );
    await expect(
      asApp(app, { scope: "tenant", orgId: A.orgId }, (c) =>
        c.query(`update appointments set status = 'confirmed' where id = $1`, [rows[0]!.id]),
      ),
    ).rejects.toMatchObject({ code: "23514", hint: "INVALID_TRANSITION" });
  });

  it("fuso horário inválido é rejeitado", async () => {
    await expect(
      su.query(`update organizations set timezone = 'Marte/Olympus' where id = $1`, [A.orgId]),
    ).rejects.toMatchObject({ code: "23514" });
  });
});

describe("horários: faixas sobrepostas recusadas pelo banco", () => {
  it("funcionamento: sobreposição no mesmo dia falha; faixas que só encostam e outro dia passam", async () => {
    await su.query(`insert into business_hours (organization_id, weekday, opens_at, closes_at) values ($1, 2, '09:00', '12:00')`, [A.orgId]);
    await expect(
      su.query(`insert into business_hours (organization_id, weekday, opens_at, closes_at) values ($1, 2, '11:30', '14:00')`, [A.orgId]),
    ).rejects.toMatchObject({ code: "23P01" });
    await su.query(`insert into business_hours (organization_id, weekday, opens_at, closes_at) values ($1, 2, '12:00', '13:00')`, [A.orgId]);
    await su.query(`insert into business_hours (organization_id, weekday, opens_at, closes_at) values ($1, 3, '11:30', '14:00')`, [A.orgId]);
    // Outra barbearia, mesmo dia e hora: independente.
    await su.query(`insert into business_hours (organization_id, weekday, opens_at, closes_at) values ($1, 2, '09:00', '12:00')`, [B.orgId]);
  });

  it("jornada do profissional: sobreposição no mesmo dia falha", async () => {
    await expect(
      su.query(`insert into barber_availability (organization_id, barber_id, weekday, starts_at, ends_at) values ($1, $2, 1, '16:00', '18:00')`, [
        A.orgId,
        A.barberId,
      ]),
    ).rejects.toMatchObject({ code: "23P01" });
  });

  it("horários fora do passo de 5 min, invertidos ou dia inválido são recusados", async () => {
    for (const [d, o, c] of [
      [4, "09:07", "10:00"],
      [4, "10:00", "09:00"],
      [7, "09:00", "10:00"],
    ] as const) {
      await expect(
        su.query(`insert into business_hours (organization_id, weekday, opens_at, closes_at) values ($1, $2, $3, $4)`, [A.orgId, d, o, c]),
      ).rejects.toMatchObject({ code: "23514" });
    }
  });

  it("folga não pode apontar para profissional de outra barbearia (FK composta)", async () => {
    await expect(
      su.query(`insert into availability_exceptions (organization_id, barber_id, starts_at, ends_at, created_by) values ($1, $2, now(), now() + interval '1 hour', $3)`, [
        A.orgId,
        B.barberId,
        A.ownerId,
      ]),
    ).rejects.toMatchObject({ code: "23503" });
  });
});
