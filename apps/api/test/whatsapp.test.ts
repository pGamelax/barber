/** WhatsApp com mensagem pronta (P-34): textos, link e marca de lembrete enviado. */
import { whatsappLink, whatsappText } from "@barber/shared";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, localDate, zonedToInstant } from "../src/modules/scheduling/time.js";
import { buildTestApp, createOrg, signUp } from "./app-helpers.js";
import { superuserPool } from "./helpers.js";

describe("mensagens prontas", () => {
  const a = { customerName: "Ana Souza Lima", organizationName: "Navalha", when: "amanhã às 10:00", barberName: "João", services: ["Corte", "Barba"] };
  it("lembrete e confirmação com primeiro nome, quando, profissional e serviços", () => {
    expect(whatsappText.reminder(a)).toBe(
      "Oi, Ana! Passando para lembrar do seu horário na Navalha amanhã às 10:00, com João (Corte + Barba). Confirma pra gente? Se precisar remarcar, é só responder aqui.",
    );
    expect(whatsappText.confirmation(a)).toContain("está confirmado: amanhã às 10:00, com João");
    expect(whatsappText.comeBack({ customerName: "Ana", organizationName: "Navalha", bookingUrl: "https://x/b/navalha" })).toContain("https://x/b/navalha");
    expect(whatsappText.birthday({ customerName: "Ana", organizationName: "Navalha" })).toMatch(/^Feliz aniversário, Ana!/);
  });
  it("link wa.me só com dígitos e texto codificado", () => {
    expect(whatsappLink("+55 11 98888-7777", "Oi & tchau?")).toBe("https://wa.me/5511988887777?text=Oi%20%26%20tchau%3F");
    expect(whatsappLink("+5511988887777")).toBe("https://wa.me/5511988887777");
  });
});

type User = { cookie: string; userId: string; email: string };
const SP = "America/Sao_Paulo";
let app: FastifyInstance;
let pool: pg.Pool;
let su: pg.Pool;
let owner: User;
let orgId: string;
let corte: string;
let joao: string;
let pedro: string;
const DAY = addDays(localDate(Date.now(), SP), 1);
const at = (hhmm: string) => new Date(zonedToInstant(DAY, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)), SP)).toISOString();
const call = (method: "GET" | "POST" | "PUT", path: string, cookie = owner.cookie, payload?: object, id = orgId) =>
  app.inject({ method, url: `/v1/orgs/${id}${path}`, headers: { cookie }, ...(payload ? { payload } : {}) });

beforeAll(async () => {
  ({ app, pool } = await buildTestApp());
  su = superuserPool();
  owner = await signUp(app);
  orgId = (await createOrg(app, owner.cookie)).id;
  corte = (await call("POST", "/services", owner.cookie, { name: "Corte", durationMinutes: 30, priceCents: 4500 })).json().id;
  joao = (await call("POST", "/barbers", owner.cookie, { displayName: "João", serviceIds: [corte] })).json().id;
  pedro = (await call("POST", "/barbers", owner.cookie, { displayName: "Pedro", serviceIds: [corte] })).json().id;
  await call("PUT", "/business-hours", owner.cookie, { ranges: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: "08:00", end: "20:00" })) });
});
afterAll(async () => {
  await app.close();
  await pool.end();
  await su.end();
});

describe("lembrete enviado", () => {
  const book = async (barberId: string, time: string) =>
    (await call("POST", "/appointments", owner.cookie, { barberId, serviceIds: [corte], startsAt: at(time), customer: { fullName: `C ${time}`, phone: `+55119${Date.now().toString().slice(-8)}` } })).json().id as string;

  it("marca, aparece na agenda para a equipe e fica na auditoria", async () => {
    const id = await book(joao, "10:00");
    const res = await call("POST", `/appointments/${id}/whatsapp-reminded`);
    expect(res.statusCode, res.body).toBe(200);
    const agenda = (await call("GET", `/agenda?date=${DAY}`)).json();
    const a = agenda.barbers.flatMap((b: { appointments: object[] }) => b.appointments).find((x: { id: string }) => x.id === id);
    expect(a.whatsappRemindedAt).toBe(res.json().whatsappRemindedAt);
    expect((await su.query(`select 1 from audit_logs where action = 'appointment.whatsapp_reminder' and entity_id = $1`, [id])).rowCount).toBe(1);
  });

  it("barbeiro marca os próprios; de outro → 404; cancelado → 409; outra barbearia → 404", async () => {
    const mine = await book(joao, "11:00");
    const other = await book(pedro, "11:00");
    const barberUser = await signUp(app);
    await su.query(`insert into organization_members (organization_id, user_id, role) values ($1, $2, 'barber')`, [orgId, barberUser.userId]);
    await su.query(`update barbers set user_id = $2 where id = $1`, [joao, barberUser.userId]);
    expect((await call("POST", `/appointments/${mine}/whatsapp-reminded`, barberUser.cookie)).statusCode).toBe(200);
    expect((await call("POST", `/appointments/${other}/whatsapp-reminded`, barberUser.cookie)).statusCode).toBe(404);
    await su.query(`update appointments set status = 'cancelled', cancelled_at = now() where id = $1`, [other]);
    expect((await call("POST", `/appointments/${other}/whatsapp-reminded`)).statusCode).toBe(409);
    const stranger = await signUp(app);
    const { id: otherOrg } = await createOrg(app, stranger.cookie);
    expect((await call("POST", `/appointments/${mine}/whatsapp-reminded`, stranger.cookie, undefined, otherOrg)).statusCode).toBe(404);
  });
});
