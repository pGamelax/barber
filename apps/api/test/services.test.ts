/**
 * Fase 2, entrega 2: serviços. Aceite: autorização por função, isolamento das linhas,
 * validação (também no banco), nome único entre ativos, ordem, auditoria.
 */
import { formatBRL, parseBRL } from "@barber/shared";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildTestApp, createOrg, signUp } from "./app-helpers.js";
import { superuserPool } from "./helpers.js";

let app: FastifyInstance;
let pool: pg.Pool;
let su: pg.Pool;
let owner: { cookie: string; userId: string };
let orgId: string;

beforeAll(async () => {
  ({ app, pool } = await buildTestApp());
  su = superuserPool();
  owner = await signUp(app);
  orgId = (await createOrg(app, owner.cookie)).id;
});
afterAll(async () => {
  await app.close();
  await pool.end();
  await su.end();
});

const base = (id = orgId) => `/v1/orgs/${id}/services`;
const create = (cookie: string, payload: object, id = orgId) => app.inject({ method: "POST", url: base(id), headers: { cookie }, payload });
const list = async (cookie: string, inactive = false, id = orgId) =>
  (await app.inject({ url: `${base(id)}?includeInactive=${inactive}`, headers: { cookie } })).json().services as { id: string; name: string; isActive: boolean; position: number }[];

async function member(role: "manager" | "barber") {
  const u = await signUp(app);
  await su.query(`insert into organization_members (organization_id, user_id, role) values ($1, $2, $3)`, [orgId, u.userId, role]);
  return u;
}

describe("cadastro", () => {
  it("dono cria serviço com padrões (intervalo 0, sem descrição) e posição sequencial", async () => {
    const a = await create(owner.cookie, { name: "Corte", durationMinutes: 30, priceCents: 4500 });
    expect(a.statusCode, a.body).toBe(201);
    expect(a.json()).toMatchObject({ name: "Corte", durationMinutes: 30, bufferAfterMinutes: 0, priceCents: 4500, currency: "BRL", isActive: true, description: null, position: 0 });
    const b = await create(owner.cookie, { name: "Barba", description: "Toalha quente", durationMinutes: 20, bufferAfterMinutes: 5, priceCents: 3000 });
    expect(b.json().position).toBe(1);
    const audit = await su.query(`select count(*)::int n from audit_logs where organization_id = $1 and action = 'service.create'`, [orgId]);
    expect(audit.rows[0].n).toBe(2);
  });

  it("gerente também cadastra e edita; barbeiro só lê", async () => {
    const manager = await member("manager");
    expect((await create(manager.cookie, { name: "Sobrancelha", durationMinutes: 10, priceCents: 1500 })).statusCode).toBe(201);
    const barber = await member("barber");
    expect((await create(barber.cookie, { name: "Pigmentação", durationMinutes: 30, priceCents: 5000 })).statusCode).toBe(403);
    const seen = await list(barber.cookie);
    expect(seen.map((s) => s.name)).toEqual(expect.arrayContaining(["Corte", "Barba", "Sobrancelha"]));
    const id = seen[0]!.id;
    expect((await app.inject({ method: "PATCH", url: `${base()}/${id}`, headers: { cookie: barber.cookie }, payload: { priceCents: 1 } })).statusCode).toBe(403);
  });

  it("nome repetido entre ativos (sem diferenciar maiúsculas) → 409 SERVICE_NAME_TAKEN", async () => {
    const dup = await create(owner.cookie, { name: "  CORTE ", durationMinutes: 30, priceCents: 4500 });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.code).toBe("SERVICE_NAME_TAKEN");
  });

  it.each([
    ["duração fora do passo de 5", { name: "X1", durationMinutes: 32, priceCents: 100 }],
    ["duração acima de 8 h", { name: "X2", durationMinutes: 485, priceCents: 100 }],
    ["preço negativo", { name: "X3", durationMinutes: 30, priceCents: -1 }],
    ["preço em reais com centavos quebrados", { name: "X4", durationMinutes: 30, priceCents: 45.5 }],
    ["preço acima de R$ 10.000", { name: "X5", durationMinutes: 30, priceCents: 1_000_001 }],
    ["intervalo acima de 2 h", { name: "X6", durationMinutes: 30, priceCents: 100, bufferAfterMinutes: 125 }],
    ["nome curto", { name: "X", durationMinutes: 30, priceCents: 100 }],
  ])("recusa %s (400)", async (_label, payload) => {
    const res = await create(owner.cookie, payload);
    expect(res.statusCode, res.body).toBe(400);
  });

  it("o banco também recusa valores fora dos limites (defesa além da API)", async () => {
    await expect(
      su.query(`insert into services (organization_id, name, duration_minutes, price_cents) values ($1, 'Direto', 600, 100)`, [orgId]),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      su.query(`insert into services (organization_id, name, duration_minutes, price_cents, buffer_after_minutes) values ($1, 'Direto2', 30, 100, 7)`, [orgId]),
    ).rejects.toMatchObject({ code: "23514" });
  });
});

describe("edição, desativação e ordem", () => {
  it("edita preço e duração; auditoria registra os campos", async () => {
    const corte = (await list(owner.cookie)).find((s) => s.name === "Corte")!;
    const res = await app.inject({ method: "PATCH", url: `${base()}/${corte.id}`, headers: { cookie: owner.cookie }, payload: { priceCents: 5000, durationMinutes: 40 } });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ priceCents: 5000, durationMinutes: 40 });
    const { rows } = await su.query(`select metadata from audit_logs where entity_id = $1 and action = 'service.update' order by id desc limit 1`, [corte.id]);
    expect(rows[0].metadata.changed.sort()).toEqual(["durationMinutes", "priceCents"]);
  });

  it("desativar some da lista padrão, aparece com includeInactive, libera o nome; reativar com nome ocupado → 409", async () => {
    const barba = (await list(owner.cookie)).find((s) => s.name === "Barba")!;
    const off = await app.inject({ method: "PATCH", url: `${base()}/${barba.id}`, headers: { cookie: owner.cookie }, payload: { isActive: false } });
    expect(off.json().isActive).toBe(false);
    expect((await list(owner.cookie)).some((s) => s.id === barba.id)).toBe(false);
    expect((await list(owner.cookie, true)).some((s) => s.id === barba.id)).toBe(true);

    expect((await create(owner.cookie, { name: "Barba", durationMinutes: 25, priceCents: 3500 })).statusCode).toBe(201);
    const back = await app.inject({ method: "PATCH", url: `${base()}/${barba.id}`, headers: { cookie: owner.cookie }, payload: { isActive: true } });
    expect(back.statusCode).toBe(409);
    expect(back.json().error.code).toBe("SERVICE_NAME_TAKEN");
  });

  it("reordena com todos os ids; conjunto incompleto ou repetido → 400", async () => {
    const all = await list(owner.cookie, true);
    const reversed = [...all].reverse().map((s) => s.id);
    const ok = await app.inject({ method: "PUT", url: `${base()}/order`, headers: { cookie: owner.cookie }, payload: { ids: reversed } });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().services.map((s: { id: string }) => s.id)).toEqual(reversed);
    expect((await list(owner.cookie, true)).map((s) => s.id)).toEqual(reversed);

    const missing = await app.inject({ method: "PUT", url: `${base()}/order`, headers: { cookie: owner.cookie }, payload: { ids: reversed.slice(1) } });
    expect(missing.statusCode).toBe(400);
    const repeated = await app.inject({ method: "PUT", url: `${base()}/order`, headers: { cookie: owner.cookie }, payload: { ids: [...reversed.slice(1), reversed[1]] } });
    expect(repeated.statusCode).toBe(400);
  });

  it("PATCH vazio ou com campo desconhecido → 400", async () => {
    const id = (await list(owner.cookie))[0]!.id;
    expect((await app.inject({ method: "PATCH", url: `${base()}/${id}`, headers: { cookie: owner.cookie }, payload: {} })).statusCode).toBe(400);
    expect((await app.inject({ method: "PATCH", url: `${base()}/${id}`, headers: { cookie: owner.cookie }, payload: { organizationId: orgId } })).statusCode).toBe(400);
  });
});

describe("isolamento entre barbearias", () => {
  it("dono de outra barbearia não lê, não edita e não reordena serviços daqui", async () => {
    const other = await signUp(app);
    const otherOrg = (await createOrg(app, other.cookie)).id;
    const target = (await list(owner.cookie))[0]!;

    expect((await app.inject({ url: base(), headers: { cookie: other.cookie } })).statusCode).toBe(404);
    // Mesmo usando a rota da própria barbearia com o id de um serviço daqui: 404 (RLS).
    const hijack = await app.inject({ method: "PATCH", url: `${base(otherOrg)}/${target.id}`, headers: { cookie: other.cookie }, payload: { priceCents: 1 } });
    expect(hijack.statusCode).toBe(404);
    const reorder = await app.inject({ method: "PUT", url: `${base(otherOrg)}/order`, headers: { cookie: other.cookie }, payload: { ids: [target.id] } });
    expect(reorder.statusCode).toBe(400);

    const { rows } = await su.query(`select price_cents from services where id = $1`, [target.id]);
    expect(rows[0].price_cents).not.toBe(1);
    expect(await list(other.cookie, true, otherOrg)).toEqual([]);
  });
});

describe("dinheiro em reais", () => {
  it.each([
    ["45", 4500], ["45,5", 4550], ["45,50", 4550], ["R$ 1.234,56", 123456], ["45.50", 4550], ["0", 0],
  ])("parseBRL(%s) = %i", (text, cents) => expect(parseBRL(text)).toBe(cents));
  it.each(["", "abc", "45,555", "1,2,3"])("parseBRL(%s) inválido", (text) => expect(parseBRL(text)).toBeNull());
  it("formatBRL", () => {
    expect(formatBRL(4550)).toBe("R$ 45,50");
    expect(formatBRL(123456)).toBe("R$ 1.234,56");
    expect(formatBRL(0)).toBe("R$ 0,00");
  });
});
