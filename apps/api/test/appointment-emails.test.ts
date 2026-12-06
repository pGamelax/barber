/**
 * E-mails de agendamento ao cliente (ADR-049): pedido recebido, confirmado, cancelado pela
 * barbearia ou pelo cliente; só para quem tem conta; tudo pelo outbox, na mesma transação.
 */
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { emailJobSchema, renderEmail } from "../src/infra/mail/templates.js";
import { whenLabel } from "../src/modules/notifications/index.js";
import {
  addDays,
  localDate,
  zonedToInstant,
} from "../src/modules/scheduling/time.js";
import { buildTestApp, createOrg, signUp } from "./app-helpers.js";
import { superuserPool } from "./helpers.js";

type User = { cookie: string; userId: string; email: string };
const SP = "America/Sao_Paulo";
let app: FastifyInstance;
let pool: pg.Pool;
let su: pg.Pool;
let owner: User;
let client: User;
let orgId: string;
let slug: string;
let corte: string;
let barba: string;
let joao: string;
const DAY = addDays(localDate(Date.now(), SP), 4);
const at = (hhmm: string) =>
  new Date(
    zonedToInstant(
      DAY,
      Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)),
      SP,
    ),
  ).toISOString();
let seq = 0;

const staff = (
  method: "GET" | "POST" | "PUT" | "PATCH",
  path: string,
  payload?: object,
) =>
  app.inject({
    method,
    url: `/v1/orgs/${orgId}${path}`,
    headers: { cookie: owner.cookie },
    ...(payload ? { payload } : {}),
  });
const book = (u: User, startsAt: string, serviceIds = [corte]) =>
  app.inject({
    method: "POST",
    url: `/v1/public/orgs/${slug}/appointments`,
    remoteAddress: `10.7.${seq % 250}.${(seq += 1) % 250}`,
    headers: {
      cookie: u.cookie,
      "idempotency-key": `email-teste-${Date.now()}-${seq}`,
    },
    payload: { serviceIds, barberId: joao, startsAt },
  });
type Mail = { template: string; to: string; data: Record<string, unknown> };
async function mailsTo(email: string): Promise<Mail[]> {
  const r = await su.query(
    `select payload from outbox_events where event_type = 'email.send' and payload->>'to' = $1 and payload->>'template' like 'appointment_%' order by id`,
    [email],
  );
  return r.rows.map((x) => x.payload);
}

beforeAll(async () => {
  ({ app, pool } = await buildTestApp());
  su = superuserPool();
  owner = await signUp(app);
  ({ id: orgId, slug } = await createOrg(app, owner.cookie));
  corte = (
    await staff("POST", "/services", {
      name: "Corte",
      durationMinutes: 30,
      priceCents: 4500,
    })
  ).json().id;
  barba = (
    await staff("POST", "/services", {
      name: "Barba <b>",
      durationMinutes: 20,
      priceCents: 3000,
    })
  ).json().id;
  joao = (
    await staff("POST", "/barbers", {
      displayName: "João",
      serviceIds: [corte, barba],
    })
  ).json().id;
  expect(
    (
      await staff("PUT", "/business-hours", {
        ranges: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          start: "08:00",
          end: "20:00",
        })),
      })
    ).statusCode,
  ).toBe(204);
  await su.query(
    `update organizations set is_published = true, auto_confirm_appointments = false, cancellation_window_minutes = 120,
       address_line = 'Rua Augusta', address_number = '100', district = 'Consolação', city = 'São Paulo', state = 'SP', phone = '+5511999990000' where id = $1`,
    [orgId],
  );
  client = await signUp(app);
  await su.query(`update users set email_verified = true where id = $1`, [
    client.userId,
  ]);
});
afterAll(async () => {
  await app.close();
  await pool.end();
  await su.end();
});

describe("e-mails do agendamento", () => {
  let first: string;

  it("cliente agenda (barbearia confirma na mão) → 'pedido recebido' com os detalhes", async () => {
    const res = await book(client, at("10:00"), [corte, barba]);
    expect(res.statusCode, res.body).toBe(201);
    first = res.json().id;
    const mails = await mailsTo(client.email);
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({
      template: "appointment_received",
      to: client.email,
      data: {
        organizationName: expect.any(String),
        slug,
        barberName: "João",
        services: ["Corte", "Barba <b>"],
        totalCents: 7500,
        address: "Rua Augusta, 100 · Consolação · São Paulo/SP",
        when: whenLabel(new Date(at("10:00")), SP),
        cancelUntil: whenLabel(
          new Date(Date.parse(at("10:00")) - 120 * 60_000),
          SP,
        ),
      },
    });
    expect(emailJobSchema.safeParse(mails[0]).success).toBe(true);
  });

  it("equipe confirma → 'confirmado' (uma vez só)", async () => {
    expect(
      (
        await staff("POST", `/appointments/${first}/status`, {
          status: "confirmed",
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await staff("POST", `/appointments/${first}/status`, {
          status: "confirmed",
        })
      ).statusCode,
    ).toBe(204); // repetir não duplica
    const mails = await mailsTo(client.email);
    expect(mails.map((m) => m.template)).toEqual([
      "appointment_received",
      "appointment_confirmed",
    ]);
  });

  it("cliente cancela → 'cancelado' como pediu", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/v1/me/appointments/${first}/cancel`,
      headers: { cookie: client.cookie },
    });
    expect(res.statusCode, res.body).toBeLessThan(300);
    const last = (await mailsTo(client.email)).at(-1)!;
    expect(last).toMatchObject({
      template: "appointment_cancelled",
      data: { by: "customer", reason: null },
    });
  });

  it("barbearia cancela com motivo → 'cancelado pela barbearia'", async () => {
    await su.query(
      `update organizations set auto_confirm_appointments = true where id = $1`,
      [orgId],
    );
    const res = await book(client, at("14:00"));
    expect(res.statusCode, res.body).toBe(201);
    expect((await mailsTo(client.email)).at(-1)!.template).toBe(
      "appointment_confirmed",
    ); // confirmação automática
    expect(
      (
        await staff("POST", `/appointments/${res.json().id}/status`, {
          status: "cancelled",
          reason: "Barbeiro doente",
        })
      ).statusCode,
    ).toBe(204);
    expect((await mailsTo(client.email)).at(-1)).toMatchObject({
      template: "appointment_cancelled",
      data: { by: "barbershop", reason: "Barbeiro doente" },
    });
  });

  it("agendamento pela equipe: cliente com conta recebe; cliente sem conta (mesmo com e-mail digitado) não", async () => {
    const before = (await mailsTo(client.email)).length;
    const [c] = (
      await su.query(
        `select id from customers where organization_id = $1 and user_id = $2`,
        [orgId, client.userId],
      )
    ).rows;
    const res = await staff("POST", "/appointments", {
      barberId: joao,
      serviceIds: [corte],
      startsAt: at("16:00"),
      customer: { id: c.id },
    });
    expect(res.statusCode, res.body).toBe(201);
    expect((await mailsTo(client.email)).length).toBe(before + 1);

    const typed = `digitado.${Date.now()}@teste.dev`;
    const res2 = await staff("POST", "/appointments", {
      barberId: joao,
      serviceIds: [corte],
      startsAt: at("17:00"),
      customer: { fullName: "Sem Conta", email: typed },
    });
    expect(res2.statusCode, res2.body).toBe(201);
    expect(await mailsTo(typed)).toHaveLength(0);
  });

  it("falha ao agendar (horário ocupado) não deixa e-mail para trás", async () => {
    const before = (await mailsTo(client.email)).length;
    const other = await signUp(app);
    await su.query(`update users set email_verified = true where id = $1`, [
      other.userId,
    ]);
    expect((await book(other, at("16:00"))).statusCode).toBe(409);
    expect(await mailsTo(other.email)).toHaveLength(0);
    expect((await mailsTo(client.email)).length).toBe(before);
  });
});

describe("modelos", () => {
  const data = {
    name: "Joana Silva",
    organizationName: "Navalha <Centro>",
    slug: "navalha-centro",
    when: "sábado, 12/12 às 10:00",
    barberName: "João",
    services: ["Corte", "Barba"],
    totalCents: 7500,
    address: "Rua Augusta, 100",
    phone: null,
    cancelUntil: "sábado, 12/12 às 08:00",
  };

  it("confirmado: assunto, HTML escapado, versão em texto e link de Meus horários", () => {
    const m = renderEmail(
      { template: "appointment_confirmed", to: "j@x.dev", data },
      "Barber",
      { clientUrl: "https://app.exemplo.com/" },
    );
    expect(m.subject).toBe(
      "Horário confirmado: Navalha <Centro>, sábado, 12/12 às 10:00",
    );
    expect(m.html).not.toContain("<Centro>");
    expect(m.html).toContain("Navalha &lt;Centro&gt;");
    expect(m.text).toMatch(/Total: R\$\s75,00 \(pagamento na barbearia\)/);
    expect(m.html).toContain('href="https://app.exemplo.com/horarios"');
    expect(m.text).toContain("Serviços: Corte + Barba");
    expect(m.text).toContain("até sábado, 12/12 às 08:00");
  });

  it("cancelado pela barbearia mostra o motivo e leva a marcar de novo", () => {
    const m = renderEmail(
      {
        template: "appointment_cancelled",
        to: "j@x.dev",
        data: {
          ...data,
          cancelUntil: null,
          by: "barbershop",
          reason: "Fechado <hoje>",
        },
      },
      "Barber",
      { clientUrl: "https://app.exemplo.com" },
    );
    expect(m.html).toContain("cancelou seu horário");
    expect(m.html).toContain("Motivo: Fechado &lt;hoje&gt;");
    expect(m.html).toContain('href="https://app.exemplo.com/b/navalha-centro"');
    const mine = renderEmail(
      {
        template: "appointment_cancelled",
        to: "j@x.dev",
        data: { ...data, by: "customer", reason: null },
      },
      "Barber",
      { clientUrl: "https://a.b" },
    );
    expect(mine.text).toContain("como você pediu");
  });

  it("payload sem serviços é inválido (erro permanente, não tenta de novo)", () => {
    expect(
      emailJobSchema.safeParse({
        template: "appointment_confirmed",
        to: "j@x.dev",
        data: { ...data, services: [] },
      }).success,
    ).toBe(false);
  });

  it("data por extenso no fuso da barbearia", () => {
    expect(whenLabel(new Date("2026-12-12T13:00:00Z"), SP)).toBe(
      "sábado, 12/12 às 10:00",
    );
  });
});
