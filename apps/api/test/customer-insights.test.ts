/** Relacionamento (entrega E): aniversário no cadastro; clientes sumidos; aniversariantes. */
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, localDate } from "../src/modules/scheduling/time.js";
import { buildTestApp, createOrg, signUp } from "./app-helpers.js";
import { superuserPool } from "./helpers.js";

type User = { cookie: string; userId: string; email: string };
const SP = "America/Sao_Paulo";
let app: FastifyInstance;
let pool: pg.Pool;
let su: pg.Pool;
let owner: User;
let orgId: string;
let corte: string;
let joao: string;
let slot = 0;
const call = (method: "GET" | "POST" | "PATCH", path: string, payload?: object, cookie = owner.cookie, id = orgId) =>
  app.inject({ method, url: `/v1/orgs/${id}${path}`, headers: { cookie }, ...(payload ? { payload } : {}) });
const customer = async (fullName: string, extra: object = {}) => {
  const res = await call("POST", "/customers", { fullName, ...extra });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id as string;
};
/** Atendimento no passado (dias atrás) ou futuro (negativo), com status. */
async function visit(customerId: string, daysAgo: number, status = "completed") {
  const { rows } = await su.query(
    `insert into appointments (organization_id, barber_id, customer_id, status, source, starts_at, ends_at, blocked_until, total_price_cents)
     select $1, $2, $3, $4, 'manual', t, t + interval '30 minutes', t + interval '30 minutes', 4500
       from (select now() - make_interval(days => $5, mins => $6) as t) x returning id`,
    [orgId, joao, customerId, status, daysAgo, (slot++ % 40) * 30],
  );
  await su.query(
    `insert into appointment_services (appointment_id, organization_id, service_id, position, service_name, duration_minutes, buffer_after_minutes, price_cents) values ($1, $2, $3, 0, 'Corte', 30, 0, 4500)`,
    [rows[0].id, orgId, corte],
  );
}
const insights = async (days = 45) => {
  const res = await call("GET", `/customers/insights?days=${days}`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};

beforeAll(async () => {
  ({ app, pool } = await buildTestApp());
  su = superuserPool();
  owner = await signUp(app);
  orgId = (await createOrg(app, owner.cookie)).id;
  corte = (await call("POST", "/services", { name: "Corte", durationMinutes: 30, priceCents: 4500 })).json().id;
  joao = (await call("POST", "/barbers", { displayName: "João", serviceIds: [corte] })).json().id;
});
afterAll(async () => {
  await app.close();
  await pool.end();
  await su.end();
});

describe("aniversário no cadastro", () => {
  it("cria e edita; data inválida ou no futuro → 400", async () => {
    const id = await customer("Rita", { birthDate: "1990-05-20" });
    expect((await call("GET", `/customers/${id}`)).json().birthDate).toBe("1990-05-20");
    expect((await call("PATCH", `/customers/${id}`, { birthDate: "1904-12-25" })).json().birthDate).toBe("1904-12-25");
    expect((await call("PATCH", `/customers/${id}`, { birthDate: null })).json().birthDate).toBeNull();
    expect((await call("PATCH", `/customers/${id}`, { birthDate: "1990-02-31" })).statusCode).toBe(400);
    expect((await call("PATCH", `/customers/${id}`, { birthDate: "2999-01-01" })).statusCode).toBe(400);
  });
});

describe("sumidos", () => {
  it("última visita há mais que o período e nada marcado; ordenados da mais recente", async () => {
    const a = await customer("Sumido 60");
    await visit(a, 200);
    await visit(a, 60);
    const b = await customer("Sumido 100");
    await visit(b, 100);
    const recent = await customer("Veio 10");
    await visit(recent, 10);
    const booked = await customer("Sumido com horário");
    await visit(booked, 90);
    await visit(booked, -3, "confirmed");
    const never = await customer("Só faltou");
    await visit(never, 90, "no_show");
    const r = await insights(45);
    const ids = r.lapsed.map((x: { id: string }) => x.id);
    expect(ids).toEqual(expect.arrayContaining([a, b]));
    expect(ids).not.toContain(recent);
    expect(ids).not.toContain(booked);
    expect(ids).not.toContain(never);
    expect(ids.indexOf(a)).toBeLessThan(ids.indexOf(b));
    expect(r.lapsed.find((x: { id: string }) => x.id === a)).toMatchObject({ visits: 2, daysAway: 60 });
    expect((await insights(90)).lapsed.map((x: { id: string }) => x.id)).not.toContain(a);
  });
});

describe("aniversariantes", () => {
  it("próximos 7 dias, com a idade quando há ano; fora da janela não aparece", async () => {
    const today = localDate(Date.now(), SP);
    const inTwo = addDays(today, 2);
    const today1 = await customer("Aniversário hoje", { birthDate: `1995-${today.slice(5)}` });
    const two = await customer("Em dois dias", { birthDate: `1904-${inTwo.slice(5)}` });
    const far = await customer("Longe", { birthDate: `1980-${addDays(today, 20).slice(5)}` });
    const r = await insights();
    const got = r.birthdays.map((x: { id: string }) => x.id);
    expect(got).toEqual(expect.arrayContaining([today1, two]));
    expect(got).not.toContain(far);
    expect(r.birthdays.find((x: { id: string }) => x.id === today1)).toMatchObject({ date: today, daysUntil: 0, turning: Number(today.slice(0, 4)) - 1995 });
    expect(r.birthdays.find((x: { id: string }) => x.id === two)).toMatchObject({ date: inTwo, daysUntil: 2, turning: null });
  });

  it("só dono e gerente; outra barbearia não vê", async () => {
    const barberUser = await signUp(app);
    await su.query(`insert into organization_members (organization_id, user_id, role) values ($1, $2, 'barber')`, [orgId, barberUser.userId]);
    expect((await call("GET", "/customers/insights", undefined, barberUser.cookie)).statusCode).toBe(403);
    const other = await signUp(app);
    const { id: otherOrg } = await createOrg(app, other.cookie);
    const r = (await call("GET", "/customers/insights", undefined, other.cookie, otherOrg)).json();
    expect(r).toEqual({ lapsed: [], birthdays: [] });
  });
});
