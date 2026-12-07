/**
 * Controle de faltas (P-35): contador na agenda, na busca e na lista de clientes; bloqueio do
 * agendamento online opcional (faltas dos últimos 90 dias, por conta ou pelo mesmo telefone);
 * equipe sempre agenda; dono libera; barbeiro não vê o bloqueio; configuração só do dono.
 */
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, localDate, zonedToInstant } from "../src/modules/scheduling/time.js";
import { buildTestApp, createOrg, signUp } from "./app-helpers.js";
import { superuserPool } from "./helpers.js";

type User = { cookie: string; userId: string; email: string };
const SP = "America/Sao_Paulo";
let app: FastifyInstance;
let pool: pg.Pool;
let su: pg.Pool;
let owner: User;
let orgId: string;
let slug: string;
let corte: string;
let joao: string;
const DAY = addDays(localDate(Date.now(), SP), 3);
const at = (hhmm: string) => new Date(zonedToInstant(DAY, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)), SP)).toISOString();
let seq = 0;
const staff = (method: "GET" | "POST" | "PATCH", path: string, payload?: object, cookie = owner.cookie) =>
  app.inject({ method, url: `/v1/orgs/${orgId}${path}`, headers: { cookie }, ...(payload ? { payload } : {}) });
const book = (u: User, time: string, phone?: string) =>
  app.inject({
    method: "POST",
    url: `/v1/public/orgs/${slug}/appointments`,
    remoteAddress: `10.8.${(seq += 1) % 250}.${Math.floor(Math.random() * 250)}`,
    headers: { cookie: u.cookie, "idempotency-key": `falta-${Date.now()}-${seq}` },
    payload: { serviceIds: [corte], barberId: null, startsAt: at(time), ...(phone ? { phone } : {}) },
  });
async function client() {
  const u = await signUp(app);
  await su.query(`update users set email_verified = true where id = $1`, [u.userId]);
  return u;
}
/** Faltas no passado para um cliente (dias atrás). */
async function noShows(customerId: string, daysAgo: number[]) {
  for (const [i, d] of daysAgo.entries()) {
    const { rows } = await su.query(
      `insert into appointments (organization_id, barber_id, customer_id, status, source, starts_at, ends_at, blocked_until, total_price_cents)
       values ($1, $2, $3, 'no_show', 'manual', now() - make_interval(days => $4, mins => $5), now() - make_interval(days => $4, mins => $5 - 30), now() - make_interval(days => $4, mins => $5 - 30), 4500) returning id`,
      [orgId, joao, customerId, d, i * 60 + Math.floor(Math.random() * 1000) * 60],
    );
    await su.query(
      `insert into appointment_services (appointment_id, organization_id, service_id, position, service_name, duration_minutes, buffer_after_minutes, price_cents) values ($1, $2, $3, 0, 'Corte', 30, 0, 4500)`,
      [rows[0].id, orgId, corte],
    );
  }
}
const customerOf = async (userId: string) => (await su.query(`select id from customers where organization_id = $1 and user_id = $2`, [orgId, userId])).rows[0].id as string;

beforeAll(async () => {
  ({ app, pool } = await buildTestApp());
  su = superuserPool();
  owner = await signUp(app);
  ({ id: orgId, slug } = await createOrg(app, owner.cookie));
  corte = (await staff("POST", "/services", { name: "Corte", durationMinutes: 30, priceCents: 4500 })).json().id;
  joao = (await staff("POST", "/barbers", { displayName: "João", serviceIds: [corte] })).json().id;
  const ranges = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: "08:00", end: "20:00" }));
  await app.inject({ method: "PUT", url: `/v1/orgs/${orgId}/business-hours`, headers: { cookie: owner.cookie }, payload: { ranges } });
  await su.query(`update organizations set is_published = true where id = $1`, [orgId]);
});
afterAll(async () => {
  await app.close();
  await pool.end();
  await su.end();
});

describe("contador", () => {
  it("agenda, busca e lista de clientes mostram as faltas", async () => {
    const u = await client();
    expect((await book(u, "09:00")).statusCode).toBe(201);
    const id = await customerOf(u.userId);
    await noShows(id, [5, 40]);
    const agenda = (await staff("GET", `/agenda?date=${DAY}`)).json();
    const a = agenda.barbers[0].appointments.find((x: { customer: { id: string } }) => x.customer.id === id);
    expect(a.customer.noShows).toBe(2);
    const name = (await su.query(`select full_name from customers where id = $1`, [id])).rows[0].full_name;
    const search = (await staff("GET", `/customers?q=${encodeURIComponent(name)}`)).json().customers;
    expect(search.find((c: { id: string }) => c.id === id).noShows).toBe(2);
    const list = (await staff("GET", `/customers/list?q=${encodeURIComponent(name)}`)).json().items;
    expect(list.find((c: { id: string }) => c.id === id).noShows).toBe(2);
    const detail = (await staff("GET", `/customers/${id}`)).json();
    expect(detail.bookingBlock).toEqual({ threshold: 0, recentNoShows: 2, blocked: false, forgivenAt: null });
  });
});

describe("bloqueio do agendamento online", () => {
  it("desligado por padrão: quem falta continua agendando", async () => {
    const u = await client();
    expect((await book(u, "10:00")).statusCode).toBe(201);
    await noShows(await customerOf(u.userId), [1, 2, 3, 4]);
    expect((await book(u, "10:30")).statusCode).toBe(201);
  });

  it("ligado (3): bloqueia com 3 faltas em 90 dias; faltas antigas não contam; equipe agenda", async () => {
    expect((await staff("PATCH", "", { noShowBlockThreshold: 3 })).statusCode).toBe(200);
    const u = await client();
    expect((await book(u, "11:00")).statusCode).toBe(201);
    const id = await customerOf(u.userId);
    await noShows(id, [10, 20, 200, 300]);
    expect((await book(u, "11:30")).statusCode).toBe(201); // 2 recentes
    await noShows(id, [30]);
    const blocked = await book(u, "12:00");
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe("BOOKING_BLOCKED");
    expect((await staff("GET", `/customers/${id}`)).json().bookingBlock).toMatchObject({ threshold: 3, recentNoShows: 3, blocked: true });
    const manual = await staff("POST", "/appointments", { barberId: joao, serviceIds: [corte], startsAt: at("12:00"), customer: { id } });
    expect(manual.statusCode, manual.body).toBe(201);
  });

  it("mesmo telefone de um cadastro feito pela equipe também conta", async () => {
    const { rows } = await su.query(`insert into customers (organization_id, full_name, phone) values ($1, 'Balcão', '+5511977776666') returning id`, [orgId]);
    await noShows(rows[0].id, [3, 6, 9]);
    const u = await client();
    const res = await book(u, "13:00", "+5511977776666");
    expect(res.statusCode).toBe(403);
    const other = await client();
    expect((await book(other, "13:00", "+5511900001111")).statusCode).toBe(201);
  });

  it("dono libera: faltas até ali não contam mais; barbeiro não libera nem vê o bloqueio", async () => {
    const u = await client();
    expect((await book(u, "14:00")).statusCode).toBe(201);
    const id = await customerOf(u.userId);
    await noShows(id, [1, 2, 3]);
    expect((await book(u, "14:30")).statusCode).toBe(403);
    const barberUser = await signUp(app);
    await su.query(`insert into organization_members (organization_id, user_id, role) values ($1, $2, 'barber')`, [orgId, barberUser.userId]);
    await su.query(`update barbers set user_id = $2 where id = $1`, [joao, barberUser.userId]);
    expect((await staff("POST", `/customers/${id}/forgive-no-shows`, undefined, barberUser.cookie)).statusCode).toBe(403);
    expect((await staff("GET", `/customers/${id}`, undefined, barberUser.cookie)).json().bookingBlock).toBeNull();
    const res = await staff("POST", `/customers/${id}/forgive-no-shows`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().bookingBlock).toMatchObject({ blocked: false, recentNoShows: 0 });
    expect((await book(u, "14:30")).statusCode).toBe(201);
    const audit = await su.query(`select 1 from audit_logs where action = 'customer.forgive_no_shows' and entity_id = $1`, [id]);
    expect(audit.rowCount).toBe(1);
  });

  it("configuração: só o dono altera; limites validados", async () => {
    expect((await staff("PATCH", "", { noShowBlockThreshold: 50 })).statusCode).toBe(400);
    const manager = await signUp(app);
    await su.query(`insert into organization_members (organization_id, user_id, role) values ($1, $2, 'manager')`, [orgId, manager.userId]);
    expect((await staff("PATCH", "", { noShowBlockThreshold: 0 }, manager.cookie)).statusCode).toBe(403);
    const o = (await staff("GET", "")).json();
    expect(o.bookingRules.noShowBlockThreshold).toBe(3);
  });

  it("outra barbearia não libera", async () => {
    const other = await signUp(app);
    const { id: otherOrg } = await createOrg(app, other.cookie);
    const { rows } = await su.query(`select id from customers where organization_id = $1 limit 1`, [orgId]);
    const res = await app.inject({ method: "POST", url: `/v1/orgs/${otherOrg}/customers/${rows[0].id}/forgive-no-shows`, headers: { cookie: other.cookie } });
    expect(res.statusCode).toBe(404);
  });
});
