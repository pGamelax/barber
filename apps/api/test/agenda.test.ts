/**
 * Fase 3, entrega 1: agenda da gestão. Aceite: horários livres respeitam funcionamento,
 * jornada, folgas e agendamentos; agendamento manual com preço/duração do servidor;
 * concorrência (1 sucesso); transições por função; isolamento; auditoria.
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
let corte: string;
let barba: string;
let joao: string;
let pedro: string;
// Um dia daqui a 10 dias, no fuso da barbearia.
const DAY = addDays(localDate(Date.now(), SP), 10);
const at = (hhmm: string, day = DAY) => new Date(zonedToInstant(day, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)), SP)).toISOString();

function call(method: "GET" | "POST" | "PUT" | "PATCH", path: string, cookie: string, payload?: object, id = orgId) {
  return app.inject({ method, url: `/v1/orgs/${id}${path}`, headers: { cookie }, ...(payload ? { payload } : {}) });
}
const slots = async (barberId: string, serviceIds: string[], date = DAY, cookie = owner.cookie) => {
  const res = await call("GET", `/slots?date=${date}&barberId=${barberId}&serviceIds=${serviceIds.join(",")}`, cookie);
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as { durationMinutes: number; totalPriceCents: number; slots: { startsAt: string; time: string }[] };
};
const agenda = async (cookie = owner.cookie, date = DAY) => {
  const res = await call("GET", `/agenda?date=${date}`, cookie);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};
const book = (startsAt: string, extra: object = {}, cookie = owner.cookie) =>
  call("POST", "/appointments", cookie, { barberId: joao, serviceIds: [corte], startsAt, customer: { fullName: "Carlos Mendes", phone: "+5511988887777" }, ...extra });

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

async function member(role: "manager" | "barber", withBarber = false) {
  const u = await signUp(app);
  await su.query(`insert into organization_members (organization_id, user_id, role) values ($1, $2, $3)`, [orgId, u.userId, role]);
  let barberId: string | null = null;
  if (withBarber) {
    const { rows } = await su.query(`insert into barbers (organization_id, user_id, display_name) values ($1, $2, 'Barbeiro App') returning id`, [orgId, u.userId]);
    barberId = rows[0].id;
    await su.query(`insert into barber_services (barber_id, service_id, organization_id) values ($1, $2, $3)`, [barberId, corte, orgId]);
  }
  return { ...u, barberId };
}

describe("horários livres", () => {
  it("grade de 15 min no funcionamento; a ocupação inteira cabe antes do almoço", async () => {
    const s = await slots(joao, [corte]);
    expect(s).toMatchObject({ durationMinutes: 30, totalPriceCents: 4500 });
    const times = s.slots.map((x) => x.time);
    expect(times[0]).toBe("09:00");
    expect(times).toContain("11:30");
    expect(times).not.toContain("11:45");
    expect(times).not.toContain("12:00");
    expect(times.at(-1)).toBe("18:30");
  });

  it("serviços em sequência somam duração; conta o intervalo do último", async () => {
    const s = await slots(joao, [corte, barba]);
    expect(s).toMatchObject({ durationMinutes: 50, totalPriceCents: 7500 });
    expect(s.slots.map((x) => x.time)).toContain("11:00");
    expect(s.slots.map((x) => x.time)).not.toContain("11:15");
  });

  it("profissional que não faz o serviço → 400 SERVICE_NOT_OFFERED", async () => {
    const res = await call("GET", `/slots?date=${DAY}&barberId=${pedro}&serviceIds=${barba}`, owner.cookie);
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("SERVICE_NOT_OFFERED");
  });

  it("jornada própria e folga reduzem os horários", async () => {
    await call("PUT", `/barbers/${pedro}/hours`, owner.cookie, { followBusinessHours: false, ranges: [{ weekday: new Date(`${DAY}T12:00:00Z`).getUTCDay(), start: "14:00", end: "16:00" }] });
    expect((await slots(pedro, [corte])).slots.map((x) => x.time)).toEqual(["14:00", "14:15", "14:30", "14:45", "15:00", "15:15", "15:30"]);
    const next = addDays(DAY, 1);
    await call("POST", "/time-off", owner.cookie, { barberId: joao, allDay: true, startDate: next });
    expect((await slots(joao, [corte], next)).slots).toEqual([]);
    await call("PUT", `/barbers/${pedro}/hours`, owner.cookie, { followBusinessHours: true });
  });
});

describe("agendamento manual", () => {
  it("cria com cliente novo, preço e duração do servidor; aparece na agenda e some dos livres", async () => {
    const res = await book(at("10:00"), { notes: "Prefere máquina 2" });
    expect(res.statusCode, res.body).toBe(201);
    const id = res.json().id;
    const a = await agenda();
    const j = a.barbers.find((b: { id: string }) => b.id === joao);
    const ap = j.appointments.find((x: { id: string }) => x.id === id);
    expect(ap).toMatchObject({
      status: "confirmed",
      source: "manual",
      startTime: "10:00",
      endTime: "10:30",
      customer: { name: "Carlos Mendes", phone: "+5511988887777" },
      services: [{ name: "Corte", durationMinutes: 30, priceCents: 4500 }],
      totalPriceCents: 4500,
      notes: "Prefere máquina 2",
    });
    expect(j.free).toEqual([
      { start: "09:00", end: "10:00" },
      { start: "10:30", end: "12:00" },
      { start: "13:00", end: "19:00" },
    ]);
    expect((await slots(joao, [corte])).slots.map((x) => x.time)).not.toContain("10:00");
    const { rows } = await su.query(`select action, metadata from audit_logs where entity_id = $1`, [id]);
    expect(rows[0]).toMatchObject({ action: "appointment.create", metadata: { source: "manual", services: 1, newCustomer: true } });
  });

  it("sobreposição → 409 SLOT_UNAVAILABLE; horário que só encosta passa", async () => {
    const dup = await book(at("10:15"));
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.code).toBe("SLOT_UNAVAILABLE");
    expect((await book(at("10:30"))).statusCode).toBe(201);
  });

  it("concorrência: 8 pedidos no mesmo horário → exatamente 1 sucesso", async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => book(at("15:00"))));
    const codes = results.map((r) => r.statusCode).sort();
    expect(codes.filter((c) => c === 201)).toHaveLength(1);
    expect(codes.filter((c) => c === 409)).toHaveLength(7);
  });

  it("fora do horário de trabalho (almoço, folga) → 400; no passado → 400", async () => {
    expect((await book(at("12:00"))).json().error.code).toBe("OUTSIDE_BUSINESS_HOURS");
    expect((await book(at("11:45"))).json().error.code).toBe("OUTSIDE_BUSINESS_HOURS");
    expect((await book(at("10:00", addDays(DAY, 1)))).json().error.code).toBe("OUTSIDE_BUSINESS_HOURS");
    expect((await book(new Date(Date.now() - 3_600_000).toISOString())).statusCode).toBe(400);
  });

  it("cliente existente por id; de outra barbearia → 404", async () => {
    const found = (await call("GET", "/customers?q=carlos", owner.cookie)).json().customers;
    expect(found[0]).toMatchObject({ fullName: "Carlos Mendes" });
    expect((await book(at("16:00"), { customer: { id: found[0].id } })).statusCode).toBe(201);
    const other = await signUp(app);
    const otherOrg = (await createOrg(app, other.cookie)).id;
    const { rows } = await su.query(`insert into customers (organization_id, full_name) values ($1, 'Alheio') returning id`, [otherOrg]);
    expect((await book(at("17:00"), { customer: { id: rows[0].id } })).statusCode).toBe(404);
  });

  it("o preço fica o do momento: mudar o serviço depois não altera o agendamento", async () => {
    await call("PATCH", `/services/${corte}`, owner.cookie, { priceCents: 9900 });
    const j = (await agenda()).barbers.find((b: { id: string }) => b.id === joao);
    expect(j.appointments.every((a: { totalPriceCents: number }) => a.totalPriceCents === 4500)).toBe(true);
    await call("PATCH", `/services/${corte}`, owner.cookie, { priceCents: 4500 });
  });

  it("validação: sem serviço, serviço repetido, cliente sem nome, telefone inválido → 400", async () => {
    for (const extra of [{ serviceIds: [] }, { serviceIds: [corte, corte] }, { customer: { fullName: "" } }, { customer: { fullName: "Ana", phone: "1199" } }]) {
      expect((await book(at("17:30"), extra)).statusCode).toBe(400);
    }
  });
});

describe("status e permissões", () => {
  it("concluir antes do início → 409; cancelar libera o horário; cancelado não volta", async () => {
    const id = (await book(at("13:00"))).json().id;
    const early = await call("POST", `/appointments/${id}/status`, owner.cookie, { status: "completed" });
    expect(early.json().error.code).toBe("APPOINTMENT_NOT_STARTED");
    expect((await call("POST", `/appointments/${id}/status`, owner.cookie, { status: "cancelled", reason: "Cliente pediu" })).statusCode).toBe(204);
    expect((await slots(joao, [corte])).slots.map((x) => x.time)).toContain("13:00");
    const back = await call("POST", `/appointments/${id}/status`, owner.cookie, { status: "confirmed" });
    expect(back.statusCode).toBe(409);
    const { rows } = await su.query(`select cancelled_by, cancellation_reason from appointments where id = $1`, [id]);
    expect(rows[0]).toEqual({ cancelled_by: owner.userId, cancellation_reason: "Cliente pediu" });
  });

  it("barbeiro: vê só a própria agenda, conclui o que já começou, não cancela nem agenda", async () => {
    const b = await member("barber", true);
    // Atendimento dele que já começou (gravado direto, como se fosse de ontem).
    const { rows: c } = await su.query(`insert into customers (organization_id, full_name) values ($1, 'Cliente Antigo') returning id`, [orgId]);
    const past = new Date(Date.now() - 2 * 3_600_000);
    const { rows } = await su.query(
      `insert into appointments (organization_id, barber_id, customer_id, source, status, starts_at, ends_at, blocked_until, total_price_cents)
       values ($1, $2, $3, 'manual', 'confirmed', $4, $5, $5, 4500) returning id`,
      [orgId, b.barberId, c[0].id, past, new Date(past.getTime() + 30 * 60_000)],
    );
    const today = localDate(past.getTime(), SP);
    const mine = await agenda(b.cookie, today);
    expect(mine.barbers.map((x: { id: string }) => x.id)).toEqual([b.barberId]);
    expect(mine.canCreate).toBe(false);
    expect(mine.barbers[0].appointments[0].allowedStatus).toEqual(["completed", "no_show"]);
    expect((await call("POST", `/appointments/${rows[0].id}/status`, b.cookie, { status: "cancelled" })).statusCode).toBe(403);
    expect((await call("POST", `/appointments/${rows[0].id}/status`, b.cookie, { status: "completed" })).statusCode).toBe(204);

    const joaoAppt = (await agenda()).barbers.find((x: { id: string }) => x.id === joao).appointments[0].id;
    expect((await call("POST", `/appointments/${joaoAppt}/status`, b.cookie, { status: "cancelled" })).statusCode).toBe(404);
    expect((await book(at("17:00"), {}, b.cookie)).statusCode).toBe(403);
    expect((await call("GET", "/customers?q=a", b.cookie)).statusCode).toBe(403);
    expect((await call("GET", `/slots?date=${DAY}&barberId=${joao}&serviceIds=${corte}`, b.cookie)).statusCode).toBe(403);
  });

  it("gerente agenda e cancela", async () => {
    const m = await member("manager");
    const id = (await book(at("18:00"), {}, m.cookie)).json().id;
    expect((await call("POST", `/appointments/${id}/status`, m.cookie, { status: "cancelled" })).statusCode).toBe(204);
  });
});

describe("busca de clientes", () => {
  it("por nome (sem diferenciar maiúsculas) e por parte do telefone", async () => {
    expect((await call("GET", "/customers?q=MENDES", owner.cookie)).json().customers).toHaveLength(1);
    expect((await call("GET", "/customers?q=8888-7777", owner.cookie)).json().customers[0].fullName).toBe("Carlos Mendes");
    expect((await call("GET", "/customers?q=%25", owner.cookie)).json().customers).toHaveLength(0);
  });
});

describe("isolamento entre barbearias", () => {
  it("outra barbearia não vê a agenda nem agenda nos profissionais daqui", async () => {
    const other = await signUp(app);
    const otherOrg = (await createOrg(app, other.cookie)).id;
    expect((await call("GET", `/agenda?date=${DAY}`, other.cookie)).statusCode).toBe(404);
    expect((await call("GET", `/slots?date=${DAY}&barberId=${joao}&serviceIds=${corte}`, other.cookie, undefined, otherOrg)).statusCode).toBe(404);
    const res = await call("POST", "/appointments", other.cookie, { barberId: joao, serviceIds: [corte], startsAt: at("09:00"), customer: { fullName: "X Y" } }, otherOrg);
    expect([400, 404]).toContain(res.statusCode);
    const anyAppt = (await agenda()).barbers.find((x: { id: string }) => x.id === joao).appointments[0].id;
    expect((await call("POST", `/appointments/${anyAppt}/status`, other.cookie, { status: "cancelled" }, otherOrg)).statusCode).toBe(404);
    expect((await call("GET", `/agenda?date=${DAY}`, other.cookie, undefined, otherOrg)).json().barbers).toEqual([]);
  });
});
