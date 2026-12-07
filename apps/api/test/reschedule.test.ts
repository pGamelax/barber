/**
 * Remarcar e encaixe (ADR-055): outro horário e/ou profissional com os mesmos serviços e preço;
 * dentro do trabalho, ou como encaixe fora dele — nunca sobre outro cliente; só dono e gerente;
 * cliente avisado; lembretes do novo horário; isolamento.
 */
import type { FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runReminders } from "../src/modules/notifications/reminder-job.js";
import { addDays, localDate, zonedToInstant } from "../src/modules/scheduling/time.js";
import { buildTestApp, createOrg, signUp } from "./app-helpers.js";
import { testUrls } from "./env.js";
import { superuserPool } from "./helpers.js";

type User = { cookie: string; userId: string; email: string };
const SP = "America/Sao_Paulo";
let app: FastifyInstance;
let pool: pg.Pool;
let su: pg.Pool;
let owner: User;
let orgId: string;
let corte: string;
let barba: string;
let joao: string;
let pedro: string;
const day = addDays(localDate(Date.now(), SP), 10);
const at = (hhmm: string, d = day) => new Date(zonedToInstant(d, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)), SP)).toISOString();
const call = (method: "GET" | "POST" | "PUT", path: string, cookie = owner.cookie, payload?: object, id = orgId) =>
  app.inject({ method, url: `/v1/orgs/${id}${path}`, headers: { cookie }, ...(payload ? { payload } : {}) });
async function book(time: string, barberId = joao, serviceIds = [corte], extra: object = {}) {
  const res = await call("POST", "/appointments", owner.cookie, { barberId, serviceIds, startsAt: at(time), customer: { fullName: `Cliente ${time}` }, ...extra });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id as string;
}
const move = (id: string, body: object, cookie = owner.cookie) => call("POST", `/appointments/${id}/reschedule`, cookie, body);
const row = async (id: string) => (await su.query(`select barber_id, starts_at, ends_at, blocked_until, total_price_cents, rescheduled_at from appointments where id = $1`, [id])).rows[0];

beforeAll(async () => {
  ({ app, pool } = await buildTestApp());
  su = superuserPool();
  owner = await signUp(app);
  orgId = (await createOrg(app, owner.cookie)).id;
  const svc = async (name: string, durationMinutes: number, bufferAfterMinutes: number, priceCents: number) =>
    (await call("POST", "/services", owner.cookie, { name, durationMinutes, bufferAfterMinutes, priceCents })).json().id as string;
  corte = await svc("Corte", 30, 0, 4500);
  barba = await svc("Barba", 20, 10, 3000);
  joao = (await call("POST", "/barbers", owner.cookie, { displayName: "João", serviceIds: [corte, barba] })).json().id;
  pedro = (await call("POST", "/barbers", owner.cookie, { displayName: "Pedro", serviceIds: [corte] })).json().id;
  const ranges = [0, 1, 2, 3, 4, 5, 6].flatMap((weekday) => [
    { weekday, start: "09:00", end: "12:00" },
    { weekday, start: "13:00", end: "19:00" },
  ]);
  expect((await call("PUT", "/business-hours", owner.cookie, { ranges })).statusCode).toBe(204);
});
afterAll(async () => {
  await app.close();
  await pool.end();
  await su.end();
});

describe("remarcar", () => {
  it("muda horário e profissional, mantém serviços e preço; agenda mostra que pode remarcar", async () => {
    const id = await book("09:00");
    const a = (await call("GET", `/agenda?date=${day}`)).json();
    expect(a.barbers.flatMap((b: { appointments: object[] }) => b.appointments).find((x: { id: string }) => x.id === id)).toMatchObject({ canReschedule: true });
    const res = await move(id, { barberId: pedro, startsAt: at("15:00") });
    expect(res.statusCode, res.body).toBe(204);
    const r = await row(id);
    expect(r.barber_id).toBe(pedro);
    expect(r.starts_at.toISOString()).toBe(at("15:00"));
    expect(r.ends_at.toISOString()).toBe(at("15:30"));
    expect(r.total_price_cents).toBe(4500);
    expect(r.rescheduled_at).not.toBeNull();
    const audit = await su.query(`select metadata from audit_logs where action = 'appointment.reschedule' and entity_id = $1`, [id]);
    expect(audit.rows[0].metadata).toMatchObject({ from: { barberId: joao }, to: { barberId: pedro } });
  });

  it("ocupação usa o intervalo do último serviço gravado; sobre outro cliente → 409; o próprio horário não conta", async () => {
    const a = await book("10:00", joao, [barba]); // 20 min + 10 de intervalo
    await book("10:30");
    expect((await move(a, { barberId: joao, startsAt: at("10:05") })).statusCode).toBe(409);
    expect((await move(a, { barberId: joao, startsAt: at("10:15") })).statusCode).toBe(409); // 10:15–10:35 avança no das 10:30
    const s = (await call("GET", `/appointments/${a}/slots?date=${day}&barberId=${joao}`)).json();
    expect(s.durationMinutes).toBe(20);
    expect(s.slots.map((x: { time: string }) => x.time)).toContain("10:00");
    expect(s.slots.map((x: { time: string }) => x.time)).not.toContain("10:15");
  });

  it("profissional que não faz o serviço → 400; fora do expediente sem encaixe → 400", async () => {
    const a = await book("16:00", joao, [barba]);
    expect((await move(a, { barberId: pedro, startsAt: at("16:00") })).json().error.code).toBe("SERVICE_NOT_OFFERED");
    const b = await book("17:00");
    const lunch = await move(b, { barberId: joao, startsAt: at("12:15") });
    expect(lunch.statusCode).toBe(400);
    expect(lunch.json().error.code).toBe("OUTSIDE_BUSINESS_HOURS");
  });

  it("encaixe: no almoço e depois do expediente pode, sobre outro cliente não", async () => {
    const b = await book("17:30");
    expect((await move(b, { barberId: joao, startsAt: at("12:15"), fit: true })).statusCode).toBe(204);
    const s = (await call("GET", `/appointments/${b}/slots?date=${day}&barberId=${joao}&fit=1`)).json();
    const times = s.slots.map((x: { time: string }) => x.time);
    expect(times).toContain("20:00");
    expect(times).toContain("12:00");
    expect(times).not.toContain("10:30"); // outro cliente
  });

  it("encaixe também ao agendar: slots com fit=1 e criação fora do expediente", async () => {
    const plain = (await call("GET", `/slots?date=${day}&barberId=${pedro}&serviceIds=${corte}`)).json().slots.map((x: { time: string }) => x.time);
    const fit = (await call("GET", `/slots?date=${day}&barberId=${pedro}&serviceIds=${corte}&fit=1`)).json().slots.map((x: { time: string }) => x.time);
    expect(plain).not.toContain("20:00");
    expect(fit).toContain("20:00");
    expect(fit).not.toContain("15:00"); // ocupado
    const off = await call("POST", "/appointments", owner.cookie, { barberId: pedro, serviceIds: [corte], startsAt: at("20:00"), customer: { fullName: "Tarde" } });
    expect(off.statusCode).toBe(400);
    expect((await call("POST", "/appointments", owner.cookie, { barberId: pedro, serviceIds: [corte], startsAt: at("20:00"), fit: true, customer: { fullName: "Tarde" } })).statusCode).toBe(201);
  });

  it("só dono e gerente; encerrado ou já iniciado não remarca", async () => {
    const id = await book("18:00");
    const barberUser = await signUp(app);
    await su.query(`insert into organization_members (organization_id, user_id, role) values ($1, $2, 'barber')`, [orgId, barberUser.userId]);
    await su.query(`update barbers set user_id = $2 where id = $1`, [joao, barberUser.userId]);
    expect((await move(id, { barberId: joao, startsAt: at("18:30") }, barberUser.cookie)).statusCode).toBe(403);
    const manager = await signUp(app);
    await su.query(`insert into organization_members (organization_id, user_id, role) values ($1, $2, 'manager')`, [orgId, manager.userId]);
    expect((await move(id, { barberId: joao, startsAt: at("18:30") }, manager.cookie)).statusCode).toBe(204);
    await su.query(`update appointments set status = 'cancelled', cancelled_at = now() where id = $1`, [id]);
    expect((await move(id, { barberId: joao, startsAt: at("18:00") })).statusCode).toBe(409);
    const started = await book("13:00");
    await su.query(`update appointments set starts_at = now() - interval '5 minutes', ends_at = now() + interval '25 minutes', blocked_until = now() + interval '25 minutes' where id = $1`, [started]);
    expect((await move(started, { barberId: joao, startsAt: at("13:30") })).statusCode).toBe(409);
  });

  it("outra barbearia não remarca", async () => {
    const id = await book("14:00");
    const other = await signUp(app);
    const { id: otherOrg } = await createOrg(app, other.cookie);
    expect((await call("POST", `/appointments/${id}/reschedule`, other.cookie, { barberId: joao, startsAt: at("14:30") }, otherOrg)).statusCode).toBe(404);
    expect((await call("POST", `/appointments/${id}/reschedule`, other.cookie, { barberId: joao, startsAt: at("14:30") })).statusCode).toBe(404);
  });
});

describe("aviso ao cliente e lembretes", () => {
  it("cliente com conta recebe 'remarcado' (e-mail e push) com o horário antigo e o novo", async () => {
    const client = await signUp(app);
    const { rows } = await su.query(`insert into customers (organization_id, user_id, full_name) values ($1, $2, 'Lia') returning id`, [orgId, client.userId]);
    const res = await call("POST", "/appointments", owner.cookie, { barberId: joao, serviceIds: [corte], startsAt: at("11:00"), customer: { id: rows[0].id } });
    const id = res.json().id;
    expect((await move(id, { barberId: joao, startsAt: at("11:30") })).statusCode).toBe(204);
    const mail = await su.query(`select payload from outbox_events where payload->>'template' = 'appointment_rescheduled' and payload->>'to' = $1`, [client.email]);
    expect(mail.rows).toHaveLength(1);
    expect(mail.rows[0].payload.data.previousWhen).toMatch(/às 11:00$/);
    expect(mail.rows[0].payload.data.when).toMatch(/às 11:30$/);
    const push = await su.query(`select payload from outbox_events where event_type = 'push.send' and payload->>'title' = 'Horário remarcado'`);
    expect(push.rows.length).toBeGreaterThan(0);
  });

  it("lembrete de 24 h já enviado: o novo horário ganha o próprio lembrete", async () => {
    // Dois dias à frente: marcado há tempo, entra na janela de 24 h, sai o lembrete; remarcado
    // para outra hora dentro da janela (com folga de antecedência da remarcação), sai de novo.
    const worker = new pg.Pool({ connectionString: testUrls.worker, max: 2 });
    const { rows } = await su.query(
      `insert into appointments (organization_id, barber_id, customer_id, status, source, starts_at, ends_at, blocked_until, total_price_cents, created_at)
       select $1, $2, c.id, 'confirmed', 'manual', now() + interval '20 hours', now() + interval '20 hours 30 minutes', now() + interval '20 hours 30 minutes', 4500, now() - interval '3 days'
         from customers c where c.organization_id = $1 limit 1 returning id`,
      [orgId, pedro],
    );
    const id = rows[0].id;
    await su.query(`insert into appointment_services (appointment_id, organization_id, service_id, position, service_name, duration_minutes, buffer_after_minutes, price_cents) values ($1, $2, $3, 0, 'Corte', 30, 0, 4500)`, [id, orgId, corte]);
    const log = { info: () => undefined };
    await runReminders(worker, log);
    const count = async () => (await su.query(`select count(*)::int as n from appointment_reminders where appointment_id = $1 and kind = '24h'`, [id])).rows[0].n;
    expect(await count()).toBe(1);
    // Remarcação recente: o novo horário (em 21 h) não tem 24 h de antecedência desde a remarcação → sem lembrete de 24 h.
    await su.query(`update appointments set starts_at = starts_at + interval '1 hour', ends_at = ends_at + interval '1 hour', blocked_until = blocked_until + interval '1 hour', rescheduled_at = now() where id = $1`, [id]);
    await runReminders(worker, log);
    expect(await count()).toBe(1);
    // Remarcado há tempo (antecedência suficiente): o novo horário ganha o lembrete.
    await su.query(`update appointments set rescheduled_at = now() - interval '2 days' where id = $1`, [id]);
    await runReminders(worker, log);
    expect(await count()).toBe(2);
    await worker.end();
  });
});
