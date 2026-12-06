/**
 * Fase 3, entrega 2: agendamento pelo cliente. Aceite: só barbearia publicada; horários
 * respeitam antecedência e horizonte; "qualquer profissional"; Idempotency-Key não duplica;
 * concorrência; cancelamento na janela; o cliente só vê os próprios; nada privado no público.
 */
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, localDate, zonedToInstant } from "../src/modules/scheduling/time.js";
import { buildTestApp, createOrg, signUp } from "./app-helpers.js";
import { asApp, superuserPool } from "./helpers.js";

type User = { cookie: string; userId: string; email: string };
const SP = "America/Sao_Paulo";
let app: FastifyInstance;
let pool: pg.Pool;
let su: pg.Pool;
let owner: User;
let orgId: string;
let slug: string;
let corte: string;
let barba: string;
let joao: string;
let pedro: string;
const DAY = addDays(localDate(Date.now(), SP), 3);
const at = (hhmm: string, day = DAY) => new Date(zonedToInstant(day, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)), SP)).toISOString();
let seq = 0;
const key = () => `chave-teste-${Date.now()}-${seq++}`;

const staff = (method: "GET" | "POST" | "PUT" | "PATCH", path: string, payload?: object) =>
  app.inject({ method, url: `/v1/orgs/${orgId}${path}`, headers: { cookie: owner.cookie }, ...(payload ? { payload } : {}) });
const pub = (path: string) => app.inject({ method: "GET", url: `/v1/public/orgs/${slug}${path}` });
const slots = async (serviceIds: string[], barberId?: string, date = DAY) => {
  const res = await pub(`/slots?date=${date}&serviceIds=${serviceIds.join(",")}${barberId ? `&barberId=${barberId}` : ""}`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as { durationMinutes: number; totalPriceCents: number; slots: { startsAt: string; time: string; barberIds: string[] }[] };
};
const book = (u: User, body: object, k: string | null = key()) =>
  app.inject({
    method: "POST",
    url: `/v1/public/orgs/${slug}/appointments`,
    // Cada cliente de teste vem de um endereço: o limite de 10/min por IP é proteção real.
    remoteAddress: `10.9.${(seq += 1) % 250}.${Math.floor(Math.random() * 250)}`,
    headers: { cookie: u.cookie, ...(k ? { "idempotency-key": k } : {}) },
    payload: { serviceIds: [corte], barberId: null, startsAt: at("10:00"), ...body },
  });
async function customer() {
  const u = await signUp(app);
  await su.query(`update users set email_verified = true where id = $1`, [u.userId]);
  return u;
}
const mine = async (u: User) => {
  const res = await app.inject({ method: "GET", url: "/v1/me/appointments", headers: { cookie: u.cookie } });
  expect(res.statusCode, res.body).toBe(200);
  return res.json().items;
};

beforeAll(async () => {
  ({ app, pool } = await buildTestApp());
  su = superuserPool();
  owner = await signUp(app);
  const org = await createOrg(app, owner.cookie);
  orgId = org.id;
  slug = org.slug;
  const svc = async (name: string, durationMinutes: number, priceCents: number) =>
    (await staff("POST", "/services", { name, durationMinutes, bufferAfterMinutes: 0, priceCents })).json().id as string;
  corte = await svc("Corte", 30, 4500);
  barba = await svc("Barba", 20, 3000);
  joao = (await staff("POST", "/barbers", { displayName: "João", serviceIds: [corte, barba] })).json().id;
  pedro = (await staff("POST", "/barbers", { displayName: "Pedro", serviceIds: [corte] })).json().id;
  await staff("POST", "/barbers", { displayName: "Sem Serviço" });
  const ranges = [0, 1, 2, 3, 4, 5, 6].flatMap((weekday) => [
    { weekday, start: "09:00", end: "12:00" },
    { weekday, start: "13:00", end: "19:00" },
  ]);
  expect((await staff("PUT", "/business-hours", { ranges })).statusCode).toBe(204);
  await su.query(`update customers set internal_notes = 'segredo' where organization_id = $1`, [orgId]);
});
afterAll(async () => {
  await app.close();
  await pool.end();
  await su.end();
});

describe("página pública", () => {
  it("barbearia não publicada não existe para o público", async () => {
    expect((await pub("")).statusCode).toBe(404);
    expect((await pub(`/slots?date=${DAY}&serviceIds=${corte}`)).statusCode).toBe(404);
    await su.query(`update organizations set is_published = true where id = $1`, [orgId]);
  });

  it("publicada: serviços, quem atende (com serviço) e horário; nada privado", async () => {
    const res = await pub("");
    expect(res.statusCode, res.body).toBe(200);
    const o = res.json();
    expect(o).toMatchObject({ id: orgId, slug, timezone: SP, rules: { maxBookingDaysAhead: expect.any(Number), cancellationWindowMinutes: expect.any(Number) } });
    expect(o.services.map((s: { name: string }) => s.name).sort()).toEqual(["Barba", "Corte"]);
    expect(o.barbers.map((b: { displayName: string }) => b.displayName)).toEqual(["João", "Pedro"]);
    expect(o.businessHours).toHaveLength(14);
    expect(res.body).not.toMatch(/segredo|internal|email/);
    // Quem não aceita agendamento online some.
    await staff("PATCH", `/barbers/${pedro}`, { acceptsOnlineBooking: false });
    expect((await pub("")).json().barbers.map((b: { displayName: string }) => b.displayName)).toEqual(["João"]);
    await staff("PATCH", `/barbers/${pedro}`, { acceptsOnlineBooking: true });
  });

  it("barbearia suspensa ou sem assinatura válida some de novo", async () => {
    await su.query(`update subscriptions set status = 'canceled' where organization_id = $1`, [orgId]);
    expect((await pub("")).statusCode).toBe(404);
    await su.query(`update subscriptions set status = 'trialing' where organization_id = $1`, [orgId]);
    expect((await pub("")).statusCode).toBe(200);
  });
});

describe("horários livres para o cliente", () => {
  it("qualquer profissional: cada horário diz quem pode atender", async () => {
    const s = await slots([corte]);
    expect(s).toMatchObject({ durationMinutes: 30, totalPriceCents: 4500 });
    const ten = s.slots.find((x) => x.time === "10:00")!;
    expect(ten.barberIds.sort()).toEqual([joao, pedro].sort());
    expect((await slots([barba])).slots.every((x) => x.barberIds.length === 1 && x.barberIds[0] === joao)).toBe(true);
    expect((await slots([corte], pedro)).slots.every((x) => x.barberIds[0] === pedro)).toBe(true);
  });

  it("profissional que não faz o serviço → 400; serviço de outra barbearia → 400", async () => {
    expect((await pub(`/slots?date=${DAY}&serviceIds=${barba}&barberId=${pedro}`)).statusCode).toBe(400);
    const other = await signUp(app);
    const otherOrg = (await createOrg(app, other.cookie)).id;
    const foreign = (await app.inject({ method: "POST", url: `/v1/orgs/${otherOrg}/services`, headers: { cookie: other.cookie }, payload: { name: "X", durationMinutes: 30, priceCents: 1 } })).json().id;
    expect((await pub(`/slots?date=${DAY}&serviceIds=${foreign}`)).statusCode).toBe(400);
  });

  it("antecedência mínima e horizonte", async () => {
    await staff("PATCH", "", { maxBookingDaysAhead: 2 });
    expect((await slots([corte])).slots).toEqual([]);
    await staff("PATCH", "", { maxBookingDaysAhead: 60, minBookingNoticeMinutes: 7 * 24 * 60 });
    expect((await slots([corte])).slots).toEqual([]);
    await staff("PATCH", "", { minBookingNoticeMinutes: 60 });
    expect((await slots([corte])).slots.length).toBeGreaterThan(0);
  });
});

describe("agendar", () => {
  it("exige sessão, Idempotency-Key e e-mail confirmado", async () => {
    expect((await app.inject({ method: "POST", url: `/v1/public/orgs/${slug}/appointments`, payload: {} })).statusCode).toBe(401);
    const c = await customer();
    expect((await book(c, {}, null)).json().error.code).toBe("IDEMPOTENCY_KEY_REQUIRED");
    const unverified = await signUp(app);
    expect((await book(unverified, {})).json().error.code).toBe("EMAIL_NOT_VERIFIED");
  });

  it("agenda com qualquer profissional: preço do servidor, cliente ligado à conta, aparece na agenda da barbearia", async () => {
    const c = await customer();
    const res = await book(c, { serviceIds: [corte, barba], barberId: null, startsAt: at("09:00"), phone: "+5511966665555", notes: "Primeira vez" });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({ status: "confirmed", barberName: "João" });
    const { rows } = await su.query(
      `select a.source, a.status, a.total_price_cents, a.customer_notes, c.user_id, c.phone, c.full_name from appointments a join customers c on c.id = a.customer_id where a.id = $1`,
      [res.json().id],
    );
    expect(rows[0]).toMatchObject({ source: "direct_link", status: "confirmed", total_price_cents: 7500, customer_notes: "Primeira vez", user_id: c.userId, phone: "+5511966665555" });
    const agenda = (await staff("GET", `/agenda?date=${DAY}`)).json();
    const j = agenda.barbers.find((b: { id: string }) => b.id === joao);
    expect(j.appointments.find((a: { id: string }) => a.id === res.json().id)).toMatchObject({ source: "direct_link", startTime: "09:00", endTime: "09:50" });
    const audit = await su.query(`select actor_user_id, metadata from audit_logs where entity_id = $1`, [res.json().id]);
    expect(audit.rows[0]).toMatchObject({ actor_user_id: c.userId, metadata: { source: "direct_link", anyBarber: true } });
  });

  it("mesma Idempotency-Key devolve o mesmo agendamento (em sequência e ao mesmo tempo)", async () => {
    const c = await customer();
    const k = key();
    const first = await book(c, { startsAt: at("11:00") }, k);
    const again = await book(c, { startsAt: at("11:00") }, k);
    expect(first.statusCode).toBe(201);
    expect(again.statusCode).toBe(201);
    expect(again.json().id).toBe(first.json().id);
    const k2 = key();
    const both = await Promise.all([book(c, { startsAt: at("14:00") }, k2), book(c, { startsAt: at("14:00") }, k2)]);
    expect(both.map((r) => r.statusCode)).toEqual([201, 201]);
    expect(both[0]!.json().id).toBe(both[1]!.json().id);
    const { rows } = await su.query(`select count(*)::int n from appointments a join customers c on c.id = a.customer_id where c.user_id = $1`, [c.userId]);
    expect(rows[0].n).toBe(2);
  });

  it("concorrência: 6 clientes no mesmo horário com 2 profissionais → 2 conseguem, 4 recebem 409", async () => {
    const people = await Promise.all(Array.from({ length: 6 }, () => customer()));
    const results = await Promise.all(people.map((p) => book(p, { startsAt: at("15:00") })));
    const ok = results.filter((r) => r.statusCode === 201);
    expect(ok).toHaveLength(2);
    expect(new Set(ok.map((r) => r.json().barberName))).toEqual(new Set(["João", "Pedro"]));
    expect(results.filter((r) => r.statusCode === 409).every((r) => r.json().error.code === "SLOT_UNAVAILABLE")).toBe(true);
  });

  it("horário não oferecido (almoço, ocupado) → 409", async () => {
    const c = await customer();
    expect((await book(c, { startsAt: at("12:00") })).statusCode).toBe(409);
    expect((await book(c, { startsAt: at("15:00") })).statusCode).toBe(409);
  });

  it("com confirmação manual, entra como aguardando confirmação", async () => {
    await staff("PATCH", "", { autoConfirmAppointments: false });
    const c = await customer();
    expect((await book(c, { startsAt: at("16:00"), barberId: pedro })).json()).toMatchObject({ status: "pending", barberName: "Pedro" });
    await staff("PATCH", "", { autoConfirmAppointments: true });
  });
});

describe("meus horários e cancelamento", () => {
  it("lista só os próprios, com barbearia, profissional, serviços e prazo para cancelar", async () => {
    const c = await customer();
    const id = (await book(c, { startsAt: at("17:00"), serviceIds: [barba], barberId: joao })).json().id;
    const items = await mine(c);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id,
      organization: { id: orgId, slug },
      barberName: "João",
      status: "confirmed",
      date: DAY,
      startTime: "17:00",
      endTime: "17:20",
      services: [{ name: "Barba", durationMinutes: 20, priceCents: 3000 }],
      totalPriceCents: 3000,
    });
    expect(Date.parse(items[0].cancelUntil)).toBeLessThan(Date.parse(at("17:00")));
    const stranger = await customer();
    expect(await mine(stranger)).toEqual([]);
    expect((await app.inject({ method: "POST", url: `/v1/me/appointments/${id}/cancel`, headers: { cookie: stranger.cookie } })).statusCode).toBe(404);
  });

  it("cancelar dentro do prazo libera o horário; fora do prazo → 409", async () => {
    const c = await customer();
    const id = (await book(c, { startsAt: at("18:00"), barberId: pedro })).json().id;
    const res = await app.inject({ method: "POST", url: `/v1/me/appointments/${id}/cancel`, headers: { cookie: c.cookie } });
    expect(res.statusCode, res.body).toBe(204);
    expect((await mine(c))[0]).toMatchObject({ status: "cancelled", cancelUntil: null });
    expect((await slots([corte], pedro)).slots.map((s) => s.time)).toContain("18:00");

    // Começa daqui a 1 h, prazo de 2 h.
    const { rows: cust } = await su.query(`select id from customers where user_id = $1`, [c.userId]);
    const soon = new Date(Date.now() + 3_600_000);
    const { rows } = await su.query(
      `insert into appointments (organization_id, barber_id, customer_id, source, status, starts_at, ends_at, blocked_until, total_price_cents)
       values ($1, $2, $3, 'direct_link', 'confirmed', $4, $5, $5, 4500) returning id`,
      [orgId, pedro, cust[0].id, soon, new Date(soon.getTime() + 30 * 60_000)],
    );
    await staff("PATCH", "", { cancellationWindowMinutes: 120 });
    const late = await app.inject({ method: "POST", url: `/v1/me/appointments/${rows[0].id}/cancel`, headers: { cookie: c.cookie } });
    expect(late.statusCode).toBe(409);
    expect(late.json().error.code).toBe("CANCELLATION_WINDOW_CLOSED");
  });
});

describe("privacidade da ocupação", () => {
  it("app.public_busy só devolve intervalos de barbearia publicada", async () => {
    const from = new Date(zonedToInstant(DAY, 0, SP)).toISOString();
    const to = new Date(zonedToInstant(addDays(DAY, 1), 0, SP)).toISOString();
    const rows = await asApp(pool, { scope: "public" }, async (c) => (await c.query(`select * from app.public_busy($1, $2, $3)`, [orgId, from, to])).rows);
    expect(rows.length).toBeGreaterThan(0);
    expect(Object.keys(rows[0]).sort()).toEqual(["barber_id", "ends_at", "starts_at"]);
    await su.query(`update organizations set is_published = false where id = $1`, [orgId]);
    const hidden = await asApp(pool, { scope: "public" }, async (c) => (await c.query(`select * from app.public_busy($1, $2, $3)`, [orgId, from, to])).rows);
    expect(hidden).toEqual([]);
    await su.query(`update organizations set is_published = true where id = $1`, [orgId]);
  });
});
