/**
 * Caixa (ADR-054): receber conclui e registra forma, desconto e gorjeta; não recebe duas vezes
 * nem antes do horário; barbeiro só os próprios; estorno; totais do dia; fechamento; isolamento.
 */
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localDate, zonedToInstant } from "../src/modules/scheduling/time.js";
import { buildTestApp, createOrg, signUp } from "./app-helpers.js";
import { superuserPool } from "./helpers.js";

type User = { cookie: string; userId: string; email: string };
let app: FastifyInstance;
let pool: pg.Pool;
let su: pg.Pool;
let owner: User;
let barberUser: User;
let orgId: string;
let joao: string;
let pedro: string;
let customer: string;
let corte: string;
const TZ = "America/Sao_Paulo";
const H = 3_600_000;
let slot = 0; // nome único dos profissionais de teste

const call = (
  u: User,
  method: "GET" | "POST" | "PUT",
  url: string,
  payload?: object,
  org = orgId,
) =>
  app.inject({
    method,
    url: `/v1/orgs/${org}${url}`,
    headers: { cookie: u.cookie },
    ...(payload ? { payload } : {}),
  });
async function appt(barberId: string, startsInH: number, status = "confirmed") {
  // A agenda não aceita sobreposição: fora do João (o barbeiro com conta), cada agendamento
  // de teste vai para um profissional novo, no mesmo horário de "agora há pouco".
  if (barberId !== joao)
    barberId = (
      await su.query(
        `insert into barbers (organization_id, display_name) values ($1, $2) returning id`,
        [orgId, `Pedro ${slot++}`],
      )
    ).rows[0].id;
  // Já começou, mas sempre "hoje" no fuso da barbearia (perto da meia-noite, não cai no dia anterior).
  const startMs = Date.now() + startsInH * H;
  const start = new Date(startsInH < 0 ? Math.max(startMs, zonedToInstant(today(), 0, TZ)) : startMs);
  const end = new Date(start.getTime() + 30 * 60_000);
  const { rows } = await su.query(
    `insert into appointments (organization_id, barber_id, customer_id, status, source, starts_at, ends_at, blocked_until, total_price_cents)
     values ($1, $2, $3, $4, 'manual', $5, $6, $6, 4500) returning id`,
    [orgId, barberId, customer, status, start.toISOString(), end.toISOString()],
  );
  await su.query(
    `insert into appointment_services (appointment_id, organization_id, service_id, position, service_name, duration_minutes, buffer_after_minutes, price_cents) values ($1, $2, $3, 0, 'Corte', 30, 0, 4500)`,
    [rows[0].id, orgId, corte],
  );
  return rows[0].id as string;
}
const receive = (u: User, id: string, body: object = { method: "pix" }) =>
  call(u, "POST", `/appointments/${id}/checkout`, body);
const today = () => localDate(Date.now(), TZ);
const cash = async (u: User = owner, date = today()) => {
  const res = await call(u, "GET", `/cash/${date}`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};

beforeAll(async () => {
  ({ app, pool } = await buildTestApp());
  su = superuserPool();
  owner = await signUp(app);
  ({ id: orgId } = await createOrg(app, owner.cookie));
  corte = (
    await call(owner, "POST", "/services", {
      name: "Corte",
      durationMinutes: 30,
      priceCents: 4500,
    })
  ).json().id;
  joao = (
    await call(owner, "POST", "/barbers", {
      displayName: "João",
      serviceIds: [corte],
    })
  ).json().id;
  pedro = (
    await call(owner, "POST", "/barbers", {
      displayName: "Pedro",
      serviceIds: [corte],
    })
  ).json().id;
  barberUser = await signUp(app);
  await su.query(
    `insert into organization_members (organization_id, user_id, role) values ($1, $2, 'barber')`,
    [orgId, barberUser.userId],
  );
  await su.query(`update barbers set user_id = $2 where id = $1`, [
    joao,
    barberUser.userId,
  ]);
  customer = (
    await su.query(
      `insert into customers (organization_id, full_name) values ($1, 'Carlos Lima') returning id`,
      [orgId],
    )
  ).rows[0].id;
  // Agendamentos "de hoje" alguns minutos atrás (o caixa do dia conta pelo horário).
  await su.query(`update organizations set timezone = $2 where id = $1`, [
    orgId,
    TZ,
  ]);
});
afterAll(async () => {
  await app.close();
  await pool.end();
  await su.end();
});

describe("receber", () => {
  it("conclui e registra forma, desconto e gorjeta; a agenda mostra o recebimento", async () => {
    const id = await appt(pedro, -0.2);
    const res = await receive(owner, id, {
      method: "pix",
      discountCents: 500,
      tipCents: 1000,
      note: "cliente fiel",
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({
      method: "pix",
      grossCents: 4500,
      discountCents: 500,
      amountCents: 4000,
      tipCents: 1000,
    });
    expect(
      (await su.query(`select status from appointments where id = $1`, [id]))
        .rows[0].status,
    ).toBe("completed");
    const agenda = (
      await call(
        owner,
        "GET",
        `/agenda?date=${today()}`,
      )
    ).json();
    const a = agenda.barbers
      .flatMap((b: { appointments: { id: string }[] }) => b.appointments)
      .find((x: { id: string }) => x.id === id);
    expect(a).toMatchObject({
      status: "completed",
      canReceive: false,
      payment: { method: "pix", amountCents: 4000, tipCents: 1000 },
    });
  });

  it("não recebe duas vezes, antes do horário, cancelado, nem desconto maior que o valor", async () => {
    const id = await appt(pedro, -0.2);
    expect(
      (await receive(owner, id, { method: "cash", discountCents: 9999 }))
        .statusCode,
    ).toBe(400);
    expect((await receive(owner, id)).statusCode).toBe(201);
    expect((await receive(owner, id)).statusCode).toBe(409);
    const future = await appt(pedro, 5);
    const early = await receive(owner, future);
    expect(early.statusCode).toBe(409);
    expect(early.json().error.code).toBe("APPOINTMENT_NOT_STARTED");
    const cancelled = await appt(pedro, -0.2, "cancelled");
    expect((await receive(owner, cancelled)).statusCode).toBe(409);
  });

  it("barbeiro recebe os próprios; de outro profissional → 404; não vê o caixa", async () => {
    const mine = await appt(joao, -0.2);
    const other = await appt(pedro, -0.2);
    expect(
      (await receive(barberUser, mine, { method: "cash", tipCents: 500 }))
        .statusCode,
    ).toBe(201);
    expect((await receive(barberUser, other)).statusCode).toBe(404);
    expect((await call(barberUser, "GET", `/cash/${today()}`)).statusCode).toBe(
      403,
    );
  });
});

describe("caixa do dia", () => {
  it("totais por forma, gorjeta e desconto; dinheiro esperado na gaveta; concluído sem receber aparece 'a receber'", async () => {
    const before = await cash();
    const done = await appt(pedro, -0.2, "completed");
    let c = await cash();
    expect(
      c.unpaid.map((u: { appointmentId: string }) => u.appointmentId),
    ).toContain(done);
    expect(
      (
        await receive(owner, done, {
          method: "cash",
          discountCents: 0,
          tipCents: 300,
        })
      ).statusCode,
    ).toBe(201);
    c = await cash();
    expect(
      c.unpaid.map((u: { appointmentId: string }) => u.appointmentId),
    ).not.toContain(done);
    expect(c.totals.byMethod.cash - before.totals.byMethod.cash).toBe(4500);
    expect(c.totals.expectedCashCents - before.totals.expectedCashCents).toBe(
      4800,
    );
    expect(c.totals.tipCents - before.totals.tipCents).toBe(300);
    expect(c.totals.count - before.totals.count).toBe(1);
    expect(
      c.payments.find(
        (p: { appointmentId: string }) => p.appointmentId === done,
      ),
    ).toMatchObject({
      customerName: "Carlos Lima",
      services: ["Corte"],
      voided: false,
    });
  });

  it("estorno: só a equipe, sai dos totais, fica marcado com o motivo e o atendimento volta para 'a receber'", async () => {
    const id = await appt(pedro, -0.2);
    const pay = (await receive(owner, id, { method: "credit" })).json();
    const before = await cash();
    expect(
      (
        await call(barberUser, "POST", `/payments/${pay.id}/void`, {
          reason: "Cobrado errado",
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await call(owner, "POST", `/payments/${pay.id}/void`, {
          reason: "Cobrado errado",
        })
      ).statusCode,
    ).toBe(204);
    const c = await cash();
    expect(c.totals.byMethod.credit).toBe(before.totals.byMethod.credit - 4500);
    expect(
      c.payments.find((p: { id: string }) => p.id === pay.id),
    ).toMatchObject({ voided: true, voidReason: "Cobrado errado" });
    expect(
      c.unpaid.map((u: { appointmentId: string }) => u.appointmentId),
    ).toContain(id);
    expect((await receive(owner, id, { method: "debit" })).statusCode).toBe(
      201,
    ); // recebe de novo, certo
  });

  it("fechar o caixa: diferença entre contado e esperado; fechar de novo corrige", async () => {
    const c = await cash();
    let res = await call(owner, "PUT", `/cash/${today()}/closing`, {
      countedCashCents: c.totals.expectedCashCents - 200,
      note: "faltou troco",
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().closing).toMatchObject({
      expectedCashCents: c.totals.expectedCashCents,
      differenceCents: -200,
      note: "faltou troco",
    });
    res = await call(owner, "PUT", `/cash/${today()}/closing`, {
      countedCashCents: c.totals.expectedCashCents,
    });
    expect(res.json().closing.differenceCents).toBe(0);
    expect(
      (
        await call(barberUser, "PUT", `/cash/${today()}/closing`, {
          countedCashCents: 0,
        })
      ).statusCode,
    ).toBe(403);
  });
});

describe("isolamento", () => {
  it("outra barbearia não recebe, não estorna e não vê o caixa desta", async () => {
    const id = await appt(pedro, -0.2);
    const pay = (await receive(owner, id)).json();
    const other = await signUp(app);
    const { id: otherOrg } = await createOrg(app, other.cookie);
    expect(
      (
        await app.inject({
          method: "POST",
          url: `/v1/orgs/${otherOrg}/appointments/${id}/checkout`,
          headers: { cookie: other.cookie },
          payload: { method: "pix" },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: "POST",
          url: `/v1/orgs/${otherOrg}/payments/${pay.id}/void`,
          headers: { cookie: other.cookie },
          payload: { reason: "teste x" },
        })
      ).statusCode,
    ).toBe(404);
    const c = (
      await app.inject({
        url: `/v1/orgs/${otherOrg}/cash/${today()}`,
        headers: { cookie: other.cookie },
      })
    ).json();
    expect(c.totals.count).toBe(0);
    expect(
      (
        await app.inject({
          url: `/v1/orgs/${orgId}/cash/${today()}`,
          headers: { cookie: other.cookie },
        })
      ).statusCode,
    ).toBe(404);
  });
});
