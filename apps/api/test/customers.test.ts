/**
 * Aba Clientes (ADR-050): lista com busca e números, ficha com histórico, cadastro e edição
 * pela equipe; barbeiro só vê quem atendeu, sem e-mail e sem editar (P-21); isolamento entre
 * barbearias.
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
let barberUser: User;
let orgId: string;
let corte: string;
let joao: string; // tem conta (barberUser)
let pedro: string;
const FUT = addDays(localDate(Date.now(), SP), 3);
const at = (day: string, hhmm: string) => new Date(zonedToInstant(day, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)), SP)).toISOString();

const call = (u: User, method: "GET" | "POST" | "PATCH", path: string, payload?: object, org = orgId) =>
  app.inject({ method, url: `/v1/orgs/${org}${path}`, headers: { cookie: u.cookie }, ...(payload ? { payload } : {}) });
const list = async (u: User, qs = "") => {
  const res = await call(u, "GET", `/customers/list${qs}`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as { items: { id: string; fullName: string; visits: number; lastVisitAt: string | null; nextAt: string | null; hasAccount: boolean }[]; hasMore: boolean; canEdit: boolean };
};
const newCustomer = async (fullName: string, phone?: string, email?: string) => {
  const res = await call(owner, "POST", "/customers", { fullName, phone, email });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id as string;
};
/** Agendamento direto no banco (passado ou futuro), com o serviço. */
async function appt(customerId: string, barberId: string, startsAt: string, status: string) {
  const end = new Date(Date.parse(startsAt) + 30 * 60_000).toISOString();
  const { rows } = await su.query(
    `insert into appointments (organization_id, barber_id, customer_id, status, source, starts_at, ends_at, blocked_until, total_price_cents)
     values ($1, $2, $3, $4, 'manual', $5, $6, $6, 4500) returning id`,
    [orgId, barberId, customerId, status, startsAt, end],
  );
  await su.query(
    `insert into appointment_services (appointment_id, organization_id, service_id, position, service_name, duration_minutes, buffer_after_minutes, price_cents)
     values ($1, $2, $3, 0, 'Corte', 30, 0, 4500)`,
    [rows[0].id, orgId, corte],
  );
}

let ana: string;
let bruno: string;
let carla: string;

beforeAll(async () => {
  ({ app, pool } = await buildTestApp());
  su = superuserPool();
  owner = await signUp(app);
  ({ id: orgId } = await createOrg(app, owner.cookie));
  corte = (await call(owner, "POST", "/services", { name: "Corte", durationMinutes: 30, priceCents: 4500 })).json().id;
  joao = (await call(owner, "POST", "/barbers", { displayName: "João", serviceIds: [corte] })).json().id;
  pedro = (await call(owner, "POST", "/barbers", { displayName: "Pedro", serviceIds: [corte] })).json().id;
  barberUser = await signUp(app);
  await su.query(`insert into organization_members (organization_id, user_id, role) values ($1, $2, 'barber')`, [orgId, barberUser.userId]);
  await su.query(`update barbers set user_id = $2 where id = $1`, [joao, barberUser.userId]);

  ana = await newCustomer("Ana Souza", "+5511988887777", "ana@teste.dev");
  bruno = await newCustomer("Bruno Reis", "+5511977776666");
  carla = await newCustomer("Carla Dias");
  // Ana: duas visitas com João (uma faltou), um futuro com Pedro. Bruno: só com Pedro.
  const past = (n: number) => at(addDays(localDate(Date.now(), SP), -n), "10:00");
  await appt(ana, joao, past(20), "completed");
  await appt(ana, joao, past(10), "completed");
  await appt(ana, joao, past(5), "no_show");
  await appt(ana, pedro, at(FUT, "15:00"), "confirmed");
  await appt(bruno, pedro, past(2), "completed");
});
afterAll(async () => {
  await app.close();
  await pool.end();
  await su.end();
});

describe("lista", () => {
  it("equipe vê todos, com visitas, última visita e próximo horário; mais recente primeiro", async () => {
    const l = await list(owner);
    expect(l.canEdit).toBe(true);
    const names = l.items.map((i) => i.fullName);
    expect(names).toEqual(["Ana Souza", "Carla Dias", "Bruno Reis"]); // Ana (horário futuro), Carla (cadastro agora), Bruno (visita há 2 dias)
    const a = l.items.find((i) => i.id === ana)!;
    expect(a).toMatchObject({ visits: 2, hasAccount: false });
    expect(a.nextAt).toBe(at(FUT, "15:00"));
    expect(a.lastVisitAt).not.toBeNull();
    expect((await list(owner, "?order=name")).items.map((i) => i.fullName)).toEqual(["Ana Souza", "Bruno Reis", "Carla Dias"]);
  });

  it("busca por nome, telefone (4+ dígitos) e e-mail", async () => {
    expect((await list(owner, "?q=souz")).items.map((i) => i.id)).toEqual([ana]);
    expect((await list(owner, "?q=7766")).items.map((i) => i.id)).toEqual([bruno]);
    expect((await list(owner, "?q=ana%40teste")).items.map((i) => i.id)).toEqual([ana]);
    expect((await list(owner, "?q=ninguem")).items).toEqual([]);
  });

  it("barbeiro vê só quem atendeu, com números só dos atendimentos dele, e não busca por e-mail", async () => {
    const l = await list(barberUser);
    expect(l.canEdit).toBe(false);
    expect(l.items.map((i) => i.id)).toEqual([ana]);
    expect(l.items[0]).toMatchObject({ visits: 2, nextAt: null }); // o futuro é com Pedro
    expect((await list(barberUser, "?q=ana%40teste")).items).toEqual([]);
  });
});

describe("ficha", () => {
  it("equipe vê contato, observações, números e histórico", async () => {
    const res = await call(owner, "GET", `/customers/${ana}`);
    expect(res.statusCode, res.body).toBe(200);
    const d = res.json();
    expect(d).toMatchObject({ fullName: "Ana Souza", phone: "+5511988887777", email: "ana@teste.dev", canEdit: true, stats: { visits: 2, noShows: 1, cancelled: 0, spentCents: 9000 } });
    expect(d.appointments).toHaveLength(4);
    expect(d.appointments[0]).toMatchObject({ status: "confirmed", barberName: "Pedro", services: ["Corte"], time: "15:00", date: FUT });
  });

  it("barbeiro: sem e-mail, só os atendimentos dele; ficha de quem não atendeu → 404", async () => {
    const d = (await call(barberUser, "GET", `/customers/${ana}`)).json();
    expect(d.email).toBeNull();
    expect(d.canEdit).toBe(false);
    expect(d.appointments.map((a: { barberName: string }) => a.barberName)).toEqual(["João", "João", "João"]);
    expect((await call(barberUser, "GET", `/customers/${bruno}`)).statusCode).toBe(404);
  });

  it("outra barbearia não vê (404)", async () => {
    const other = await signUp(app);
    const { id: otherOrg } = await createOrg(app, other.cookie);
    expect((await call(other, "GET", `/customers/${ana}`, undefined, otherOrg)).statusCode).toBe(404);
    expect((await call(other, "GET", `/customers/${ana}`)).statusCode).toBe(404); // não é membro
    expect((await call(other, "GET", "/customers/list", undefined, otherOrg)).json().items).toEqual([]);
  });
});

describe("cadastro e edição", () => {
  it("telefone repetido → 409 com o cliente que já tem", async () => {
    const res = await call(owner, "POST", "/customers", { fullName: "Outra Ana", phone: "+5511988887777" });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toMatchObject({ code: "CUSTOMER_PHONE_TAKEN", details: { id: ana } });
  });

  it("edita nome, telefone, e-mail e observações; auditoria sem dados pessoais", async () => {
    const res = await call(owner, "PATCH", `/customers/${carla}`, { fullName: "Carla Dias Lima", phone: "+5511966665555", email: "", internalNotes: "Prefere máquina 2" });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ fullName: "Carla Dias Lima", phone: "+5511966665555", email: null, internalNotes: "Prefere máquina 2" });
    const { rows } = await su.query(`select metadata from audit_logs where entity_id = $1 and action = 'customer.update'`, [carla]);
    expect(rows[0].metadata.changed.sort()).toEqual(["fullName", "internalNotes", "phone"]);
    expect(JSON.stringify(rows[0].metadata)).not.toContain("5511966665555");
    expect((await call(owner, "PATCH", `/customers/${carla}`, { phone: "+5511977776666" })).statusCode).toBe(409); // é do Bruno
    expect((await call(owner, "PATCH", `/customers/${carla}`, { phone: "123" })).statusCode).toBe(400);
  });

  it("barbeiro não cadastra nem edita (403)", async () => {
    expect((await call(barberUser, "POST", "/customers", { fullName: "Novo" })).statusCode).toBe(403);
    expect((await call(barberUser, "PATCH", `/customers/${ana}`, { internalNotes: "x" })).statusCode).toBe(403);
  });
});
