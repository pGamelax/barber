/**
 * Fase 2, entrega 4: horários. Aceite: funcionamento com várias faixas, jornada dentro do
 * funcionamento, folgas e bloqueios no fuso da barbearia, permissões por função e flags (P-19),
 * isolamento e auditoria.
 */
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildTestApp, createOrg, signUp } from "./app-helpers.js";
import { superuserPool } from "./helpers.js";

type User = { cookie: string; userId: string; email: string };
let app: FastifyInstance;
let pool: pg.Pool;
let su: pg.Pool;
let owner: User;
let orgId: string;
let ownerBarber: string;
let joao: string;

beforeAll(async () => {
  ({ app, pool } = await buildTestApp());
  su = superuserPool();
  owner = await signUp(app);
  orgId = (await createOrg(app, owner.cookie)).id;
  ownerBarber = (await call("POST", "/barbers", owner.cookie, { displayName: "Dono", linkSelf: true })).json().id;
  joao = (await call("POST", "/barbers", owner.cookie, { displayName: "João" })).json().id;
});
afterAll(async () => {
  await app.close();
  await pool.end();
  await su.end();
});

function call(method: "GET" | "POST" | "PUT" | "DELETE", path: string, cookie: string, payload?: object, id = orgId) {
  return app.inject({ method, url: `/v1/orgs/${id}${path}`, headers: { cookie }, ...(payload ? { payload } : {}) });
}
const schedule = async (cookie: string) => {
  const res = await call("GET", "/schedule", cookie);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};

async function member(role: "manager" | "barber") {
  const u = await signUp(app);
  await su.query(`insert into organization_members (organization_id, user_id, role) values ($1, $2, $3)`, [orgId, u.userId, role]);
  const { rows } = await su.query(`insert into barbers (organization_id, user_id, display_name) values ($1, $2, 'Equipe') returning id`, [orgId, u.userId]);
  return { ...u, barberId: rows[0].id as string };
}
const flags = (own: boolean, block: boolean) =>
  su.query(`update organizations set barbers_can_manage_own_availability = $2, barbers_can_block_time = $3 where id = $1`, [orgId, own, block]);

// Seg a sáb, 9–12 e 13–19.
const WEEK = [1, 2, 3, 4, 5, 6].flatMap((weekday) => [
  { weekday, start: "09:00", end: "12:00" },
  { weekday, start: "13:00", end: "19:00" },
]);

describe("funcionamento", () => {
  it("sem horário cadastrado, todos seguem a barbearia e nada está aberto", async () => {
    const s = await schedule(owner.cookie);
    expect(s).toMatchObject({ timezone: "America/Sao_Paulo", businessHours: [], canEditBusiness: true });
    expect(s.barbers.every((b: { followsBusinessHours: boolean }) => b.followsBusinessHours)).toBe(true);
  });

  it("dono grava a semana com intervalo de almoço; leitura volta ordenada; auditoria", async () => {
    const res = await call("PUT", "/business-hours", owner.cookie, { ranges: [...WEEK].reverse() });
    expect(res.statusCode, res.body).toBe(204);
    const s = await schedule(owner.cookie);
    expect(s.businessHours).toEqual(WEEK);
    const { rows } = await su.query(`select metadata from audit_logs where organization_id = $1 and action = 'hours.business.update'`, [orgId]);
    expect(rows[0].metadata).toEqual({ ranges: 12, openDays: 6 });
  });

  it.each([
    ["sobreposição no mesmo dia", [{ weekday: 1, start: "09:00", end: "12:00" }, { weekday: 1, start: "11:00", end: "14:00" }]],
    ["minutos fora do passo de 5", [{ weekday: 1, start: "09:03", end: "12:00" }]],
    ["fim antes do início", [{ weekday: 1, start: "12:00", end: "09:00" }]],
    ["dia inválido", [{ weekday: 7, start: "09:00", end: "12:00" }]],
    ["hora inválida", [{ weekday: 1, start: "25:00", end: "26:00" }]],
  ])("recusa %s (400) e mantém o que estava", async (_l, ranges) => {
    expect((await call("PUT", "/business-hours", owner.cookie, { ranges })).statusCode).toBe(400);
    expect((await schedule(owner.cookie)).businessHours).toEqual(WEEK);
  });

  it("aceita fechar à meia-noite (24:00) e faixas que só encostam", async () => {
    const ranges = [...WEEK, { weekday: 0, start: "18:00", end: "24:00" }, { weekday: 0, start: "12:00", end: "18:00" }];
    expect((await call("PUT", "/business-hours", owner.cookie, { ranges })).statusCode).toBe(204);
    expect((await call("PUT", "/business-hours", owner.cookie, { ranges: WEEK })).statusCode).toBe(204);
  });
});

describe("jornada do profissional", () => {
  it("faixas próprias dentro do funcionamento; fora dele → 400; voltar a seguir a barbearia", async () => {
    const custom = [
      { weekday: 2, start: "09:00", end: "12:00" },
      { weekday: 2, start: "14:00", end: "18:00" },
    ];
    const ok = await call("PUT", `/barbers/${joao}/hours`, owner.cookie, { followBusinessHours: false, ranges: custom });
    expect(ok.statusCode, ok.body).toBe(204);
    let j = (await schedule(owner.cookie)).barbers.find((b: { id: string }) => b.id === joao);
    expect(j).toMatchObject({ followsBusinessHours: false, ranges: custom });

    const outside = await call("PUT", `/barbers/${joao}/hours`, owner.cookie, { followBusinessHours: false, ranges: [{ weekday: 2, start: "11:00", end: "14:00" }] });
    expect(outside.statusCode).toBe(400);
    expect(outside.json().error.code).toBe("OUTSIDE_BUSINESS_HOURS");
    const sunday = await call("PUT", `/barbers/${joao}/hours`, owner.cookie, { followBusinessHours: false, ranges: [{ weekday: 0, start: "10:00", end: "12:00" }] });
    expect(sunday.json().error.code).toBe("OUTSIDE_BUSINESS_HOURS");

    expect((await call("PUT", `/barbers/${joao}/hours`, owner.cookie, { followBusinessHours: true })).statusCode).toBe(204);
    j = (await schedule(owner.cookie)).barbers.find((b: { id: string }) => b.id === joao);
    expect(j).toMatchObject({ followsBusinessHours: true, ranges: [] });
  });

  it("faixas próprias vazias sem seguir a barbearia → 400", async () => {
    expect((await call("PUT", `/barbers/${joao}/hours`, owner.cookie, { followBusinessHours: false, ranges: [] })).statusCode).toBe(400);
  });
});

describe("permissões", () => {
  it("gerente altera funcionamento e jornada de qualquer profissional", async () => {
    const m = await member("manager");
    expect((await call("PUT", "/business-hours", m.cookie, { ranges: WEEK })).statusCode).toBe(204);
    expect((await call("PUT", `/barbers/${ownerBarber}/hours`, m.cookie, { followBusinessHours: true })).statusCode).toBe(204);
    expect((await schedule(m.cookie)).timeOff.shop).toBe(true);
  });

  it("barbeiro: vê os horários, não mexe no funcionamento nem nos colegas; a própria jornada depende da opção", async () => {
    const b = await member("barber");
    const s = await schedule(b.cookie);
    expect(s.canEditBusiness).toBe(false);
    expect(s.barbers.find((x: { id: string }) => x.id === b.barberId)).toMatchObject({ isMe: true, canEdit: true });
    expect(s.barbers.find((x: { id: string }) => x.id === joao).canEdit).toBe(false);

    expect((await call("PUT", "/business-hours", b.cookie, { ranges: WEEK })).statusCode).toBe(403);
    expect((await call("PUT", `/barbers/${joao}/hours`, b.cookie, { followBusinessHours: true })).statusCode).toBe(403);
    const mine = { followBusinessHours: false, ranges: [{ weekday: 3, start: "13:00", end: "19:00" }] };
    expect((await call("PUT", `/barbers/${b.barberId}/hours`, b.cookie, mine)).statusCode).toBe(204);

    await flags(false, true);
    expect((await call("PUT", `/barbers/${b.barberId}/hours`, b.cookie, mine)).statusCode).toBe(403);
    expect((await schedule(b.cookie)).barbers.find((x: { id: string }) => x.id === b.barberId).canEdit).toBe(false);
    await flags(true, true);
  });

  it("barbeiro: folga própria (opção de horário) e bloqueio próprio (opção de bloqueio); nunca da barbearia nem de colegas", async () => {
    const b = await member("barber");
    const day = { barberId: b.barberId, allDay: true, startDate: "2027-03-10", endDate: "2027-03-12" };
    const block = { barberId: b.barberId, allDay: false, startDate: "2027-03-15", startTime: "12:00", endTime: "13:00" };
    expect((await call("POST", "/time-off", b.cookie, day)).statusCode).toBe(201);
    expect((await call("POST", "/time-off", b.cookie, block)).statusCode).toBe(201);
    expect((await call("POST", "/time-off", b.cookie, { ...day, barberId: null })).statusCode).toBe(403);
    expect((await call("POST", "/time-off", b.cookie, { ...day, barberId: joao })).statusCode).toBe(403);

    await flags(true, false);
    expect((await call("POST", "/time-off", b.cookie, block)).statusCode).toBe(403);
    expect((await call("POST", "/time-off", b.cookie, { ...day, startDate: "2027-04-01", endDate: "2027-04-01" })).statusCode).toBe(201);
    expect((await schedule(b.cookie)).timeOff).toEqual({ shop: false, allDayFor: [b.barberId], blockFor: [] });
    await flags(false, false);
    expect((await call("POST", "/time-off", b.cookie, day)).statusCode).toBe(403);
    await flags(true, true);

    // Remover: só o que é dele; a do colega não.
    const items = (await call("GET", "/time-off", owner.cookie)).json().items;
    const joaoOff = (await call("POST", "/time-off", owner.cookie, { ...day, barberId: joao })).json().id;
    const mine = items.find((i: { barberId: string }) => i.barberId === b.barberId);
    expect((await call("DELETE", `/time-off/${joaoOff}`, b.cookie)).statusCode).toBe(403);
    expect((await call("DELETE", `/time-off/${mine.id}`, b.cookie)).statusCode).toBe(204);
  });
});

describe("folgas, fechamentos e bloqueios", () => {
  it("fechamento da barbearia em dias inteiros vira instantes no fuso dela (São Paulo, UTC−3)", async () => {
    const res = await call("POST", "/time-off", owner.cookie, { barberId: null, allDay: true, startDate: "2027-12-24", endDate: "2027-12-25", reason: "Natal" });
    expect(res.statusCode, res.body).toBe(201);
    const { rows } = await su.query(`select starts_at, ends_at from availability_exceptions where id = $1`, [res.json().id]);
    expect(rows[0].starts_at.toISOString()).toBe("2027-12-24T03:00:00.000Z");
    expect(rows[0].ends_at.toISOString()).toBe("2027-12-26T03:00:00.000Z");
    const item = (await call("GET", "/time-off", owner.cookie)).json().items.find((i: { id: string }) => i.id === res.json().id);
    expect(item).toMatchObject({ barberId: null, barberName: null, allDay: true, startDate: "2027-12-24", endDate: "2027-12-25", reason: "Natal", canDelete: true });
  });

  it("bloqueio de horário num dia, mostrado na hora local", async () => {
    const res = await call("POST", "/time-off", owner.cookie, { barberId: joao, allDay: false, startDate: "2027-05-03", startTime: "12:00", endTime: "13:30" });
    expect(res.statusCode, res.body).toBe(201);
    const item = (await call("GET", "/time-off", owner.cookie)).json().items.find((i: { id: string }) => i.id === res.json().id);
    expect(item).toMatchObject({ barberName: "João", allDay: false, startDate: "2027-05-03", endDate: "2027-05-03", startTime: "12:00", endTime: "13:30" });
    expect(item.startsAt).toBe("2027-05-03T15:00:00.000Z");
  });

  it("a lista traz só o que ainda não terminou", async () => {
    await su.query(
      `insert into availability_exceptions (organization_id, barber_id, starts_at, ends_at, created_by, reason) values ($1, $2, now() - interval '3 days', now() - interval '2 days', $3, 'passada')`,
      [orgId, joao, owner.userId],
    );
    const items = (await call("GET", "/time-off", owner.cookie)).json().items;
    expect(items.some((i: { reason: string }) => i.reason === "passada")).toBe(false);
  });

  it.each([
    ["fim antes do início (dia inteiro)", { barberId: null, allDay: true, startDate: "2027-06-10", endDate: "2027-06-09" }],
    ["mais de um ano", { barberId: null, allDay: true, startDate: "2027-01-01", endDate: "2028-06-01" }],
    ["bloqueio sem horário", { barberId: null, allDay: false, startDate: "2027-06-10" }],
    ["bloqueio com fim antes do início", { barberId: null, allDay: false, startDate: "2027-06-10", startTime: "14:00", endTime: "13:00" }],
    ["data inválida", { barberId: null, allDay: true, startDate: "2027-02-30" }],
  ])("recusa %s (400)", async (_l, payload) => {
    expect((await call("POST", "/time-off", owner.cookie, payload)).statusCode).toBe(400);
  });

  it("auditoria registra criação e remoção", async () => {
    const id = (await call("POST", "/time-off", owner.cookie, { barberId: null, allDay: true, startDate: "2027-09-07" })).json().id;
    expect((await call("DELETE", `/time-off/${id}`, owner.cookie)).statusCode).toBe(204);
    expect((await call("DELETE", `/time-off/${id}`, owner.cookie)).statusCode).toBe(404);
    const { rows } = await su.query(`select action from audit_logs where entity_id = $1 order by created_at`, [id]);
    expect(rows.map((r) => r.action)).toEqual(["timeoff.create", "timeoff.delete"]);
  });
});

describe("isolamento entre barbearias", () => {
  it("dono de outra barbearia não lê nem altera horários daqui", async () => {
    const other = await signUp(app);
    const otherOrg = (await createOrg(app, other.cookie)).id;
    expect((await call("GET", "/schedule", other.cookie)).statusCode).toBe(404);
    expect((await call("PUT", "/business-hours", other.cookie, { ranges: [] })).statusCode).toBe(404);
    // Pela barbearia dele, o profissional e a folga daqui não existem.
    expect((await call("PUT", `/barbers/${joao}/hours`, other.cookie, { followBusinessHours: true }, otherOrg)).statusCode).toBe(404);
    expect((await call("POST", "/time-off", other.cookie, { barberId: joao, allDay: true, startDate: "2027-08-01" }, otherOrg)).statusCode).toBe(404);
    const anyOff = (await call("GET", "/time-off", owner.cookie)).json().items[0].id;
    expect((await call("DELETE", `/time-off/${anyOff}`, other.cookie, undefined, otherOrg)).statusCode).toBe(404);
    expect((await call("GET", "/time-off", other.cookie, undefined, otherOrg)).json().items).toEqual([]);
    expect((await schedule(owner.cookie)).businessHours).toEqual(WEEK);
  });
});
