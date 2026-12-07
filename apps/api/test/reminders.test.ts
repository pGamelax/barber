/**
 * Lembretes ao cliente (ADR-051): 24 h e 2 h antes, só confirmados, sem lembrete colado à
 * marcação, sem duplicar; cliente sem conta não recebe; a API não enxerga a tabela.
 */
import type { FastifyInstance } from "fastify";
import pg from "pg";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { renderEmail } from "../src/infra/mail/templates.js";
import { runReminders } from "../src/modules/notifications/reminder-job.js";
import { buildTestApp, createOrg, signUp } from "./app-helpers.js";
import { testUrls } from "./env.js";
import { appPool, superuserPool } from "./helpers.js";

let app: FastifyInstance;
let pool: pg.Pool;
let su: pg.Pool;
let worker: pg.Pool;
let orgId: string;
let withAccount: string;
let noAccount: string;
let clientEmail: string;
let clientId: string;
const log = pino({ level: "silent" });
const H = 3_600_000;

async function appt(
  customerId: string,
  startsInH: number,
  createdAgoH: number,
  status = "confirmed",
) {
  const start = new Date(Date.now() + startsInH * H);
  const end = new Date(start.getTime() + 30 * 60_000);
  // Um profissional por agendamento de teste: a agenda não aceita sobreposição.
  const barber = (
    await su.query(
      `insert into barbers (organization_id, display_name) values ($1, $2) returning id`,
      [orgId, `B${hour++}`],
    )
  ).rows[0].id;
  const { rows } = await su.query(
    `insert into appointments (organization_id, barber_id, customer_id, status, source, starts_at, ends_at, blocked_until, total_price_cents, created_at)
     values ($1, $2, $3, $4, 'direct_link', $5, $6, $6, 4500, now() - make_interval(mins => $7)) returning id`,
    [
      orgId,
      barber,
      customerId,
      status,
      start.toISOString(),
      end.toISOString(),
      Math.round(createdAgoH * 60),
    ],
  );
  const svc = (
    await su.query(
      `select id from services where organization_id = $1 limit 1`,
      [orgId],
    )
  ).rows[0].id;
  await su.query(
    `insert into appointment_services (appointment_id, organization_id, service_id, position, service_name, duration_minutes, buffer_after_minutes, price_cents)
     values ($1, $2, $3, 0, 'Corte', 30, 0, 4500)`,
    [rows[0].id, orgId, svc],
  );
  return rows[0].id as string;
}
const reminders = async (id: string) =>
  (
    await su.query(
      `select kind from appointment_reminders where appointment_id = $1 order by kind`,
      [id],
    )
  ).rows.map((r) => r.kind);
const mails = async () =>
  (
    await su.query(
      `select payload from outbox_events where payload->>'template' = 'appointment_reminder' and payload->>'to' = $1 order by id`,
      [clientEmail],
    )
  ).rows.map((r) => r.payload);

let hour = 0;
beforeAll(async () => {
  ({ app, pool } = await buildTestApp());
  su = superuserPool();
  worker = new pg.Pool({ connectionString: testUrls.worker, max: 3 });
  const owner = await signUp(app);
  ({ id: orgId } = await createOrg(app, owner.cookie));
  await app.inject({
    method: "POST",
    url: `/v1/orgs/${orgId}/services`,
    headers: { cookie: owner.cookie },
    payload: { name: "Corte", durationMinutes: 30, priceCents: 4500 },
  });
  const client = await signUp(app);
  clientEmail = client.email;
  clientId = client.userId;
  withAccount = (
    await su.query(
      `insert into customers (organization_id, user_id, full_name, email) values ($1, $2, 'Joana Lima', $3) returning id`,
      [orgId, client.userId, client.email],
    )
  ).rows[0].id;
  noAccount = (
    await su.query(
      `insert into customers (organization_id, full_name, phone) values ($1, 'Sem Conta', '+5511900001111') returning id`,
      [orgId],
    )
  ).rows[0].id;
  hour = 0;
});
afterAll(async () => {
  await app.close();
  await pool.end();
  await worker.end();
  await su.end();
});

describe("lembretes", () => {
  it("24 h antes: confirmado marcado com antecedência recebe um, uma vez só", async () => {
    const id = await appt(withAccount, 20, 72);
    await runReminders(worker, log);
    await runReminders(worker, log);
    expect(await reminders(id)).toEqual(["24h"]);
    const m = (await mails()).filter((x) => x.data.hoursBefore === 24);
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({
      to: clientEmail,
      data: { services: ["Corte"], totalCents: 4500 },
    });
    // Push junto do e-mail (ADR-052).
    const push = (
      await su.query(`select payload from outbox_events where event_type = 'push.send' and payload->'userIds' ? $1 and payload->>'title' = 'Lembrete do seu horário'`, [clientId])
    ).rows;
    expect(push).toHaveLength(1);
    expect(push[0].payload).toMatchObject({ app: "cliente", url: "/horarios" });
  });

  it("2 h antes: confirmado recebe; marcado há pouco não recebe o de 24 h nem o de 2 h", async () => {
    const soon = await appt(withAccount, 1.5, 48);
    const fresh = await appt(withAccount, 20, 1); // marcado há 1 h para daqui a 20 h
    const freshSoon = await appt(withAccount, 1.5, 0.5); // marcado há 30 min para daqui a 1h30
    await runReminders(worker, log);
    expect(await reminders(soon)).toEqual(["2h"]);
    expect(await reminders(fresh)).toEqual([]);
    expect(await reminders(freshSoon)).toEqual([]);
  });

  it("pendente, cancelado, já passado ou longe ainda: nada", async () => {
    const ids = [
      await appt(withAccount, 10, 72, "pending"),
      await appt(withAccount, 10, 72, "cancelled"),
      await appt(withAccount, -1, 72),
      await appt(withAccount, 30, 72),
    ];
    await runReminders(worker, log);
    for (const id of ids) expect(await reminders(id)).toEqual([]);
  });

  it("cliente sem conta: registra o lembrete (não repete), mas não manda e-mail", async () => {
    const before = (
      await su.query(
        `select count(*)::int as n from outbox_events where payload->>'template' = 'appointment_reminder'`,
      )
    ).rows[0].n;
    const id = await appt(noAccount, 21, 72);
    await runReminders(worker, log);
    expect(await reminders(id)).toEqual(["24h"]);
    const after = (
      await su.query(
        `select count(*)::int as n from outbox_events where payload->>'template' = 'appointment_reminder'`,
      )
    ).rows[0].n;
    // Só os e-mails de outros testes que estejam na janela; deste, nenhum.
    const mine = (
      await su.query(
        `select count(*)::int as n from outbox_events where payload->>'template' = 'appointment_reminder' and payload->'data'->>'name' = 'Sem Conta'`,
      )
    ).rows[0].n;
    expect(mine).toBe(0);
    expect(after).toBeGreaterThanOrEqual(before);
  });

  it("a API (barber_app) não lê nem grava a tabela de lembretes", async () => {
    const api = appPool(1);
    try {
      await expect(
        api.query(`select * from appointment_reminders`),
      ).rejects.toThrow(/permission denied/);
    } finally {
      await api.end();
    }
  });
});

describe("modelo do lembrete", () => {
  const data = {
    name: "Joana Lima",
    organizationName: "Navalha",
    slug: "navalha",
    when: "sábado, 12/12 às 10:00",
    barberName: "João",
    services: ["Corte"],
    totalCents: 4500,
    address: "Rua Augusta, 100",
    phone: null,
    cancelUntil: "sábado, 12/12 às 08:00",
  };
  it("24 h e 2 h têm assunto e texto próprios, com o prazo para cancelar", () => {
    const a = renderEmail(
      {
        template: "appointment_reminder",
        to: "j@x.dev",
        data: { ...data, hoursBefore: 24 },
      },
      "Barber",
      { clientUrl: "https://app.exemplo.com" },
    );
    expect(a.subject).toBe("Lembrete: Navalha, sábado, 12/12 às 10:00");
    expect(a.text).toContain("Cancele pelo app até sábado, 12/12 às 08:00");
    expect(a.html).toContain('href="https://app.exemplo.com/horarios"');
    const b = renderEmail(
      {
        template: "appointment_reminder",
        to: "j@x.dev",
        data: { ...data, hoursBefore: 2, cancelUntil: null },
      },
      "Barber",
      { clientUrl: "https://app.exemplo.com" },
    );
    expect(b.subject).toBe("Daqui a 2 horas: Navalha, sábado, 12/12 às 10:00");
    expect(b.text).toContain("Avise a barbearia");
  });
});
