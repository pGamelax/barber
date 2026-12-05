/**
 * Worker (ADR-028): relay do outbox → pg-boss e fila de e-mail, com PostgreSQL real e o papel
 * barber_worker (sem DDL). Critérios: evento confirmado vira exatamente 1 job; rollback não gera
 * job; relays concorrentes não duplicam; e-mail usa chave de idempotência do evento.
 */
import { PgBoss } from "pg-boss";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pino } from "pino";
import { LogMailSender } from "../src/infra/mail/dev.js";
import { PermanentMailError, type MailMessage, type MailSender } from "../src/infra/mail/types.js";
import { relayOutboxOnce } from "../src/infra/queue/outbox-relay.js";
import { PGBOSS_SCHEMA, QUEUES } from "../src/infra/queue/queues.js";
import { makeEmailHandler, type EmailJobData } from "../src/modules/notifications/email-job.js";
import { runMaintenance } from "../src/modules/notifications/maintenance-job.js";
import { testUrls } from "./env.js";
import { appPool, superuserPool } from "./helpers.js";

const log = pino({ level: "silent" });
let workerPool: pg.Pool;
let app: pg.Pool;
let su: pg.Pool;
let boss: PgBoss;

beforeAll(async () => {
  workerPool = new pg.Pool({ connectionString: testUrls.worker, max: 10 });
  app = appPool(5);
  su = superuserPool();
  boss = new PgBoss({
    connectionString: testUrls.worker,
    schema: PGBOSS_SCHEMA,
    migrate: false,
    createSchema: false,
    reindex: false,
    supervise: false,
    schedule: false,
  });
  boss.on("error", () => undefined);
  await boss.start();
});

afterAll(async () => {
  await boss.stop({ graceful: false });
  await workerPool.end();
  await app.end();
  await su.end();
});

const emailPayload = (to = "cliente@teste.dev") => ({
  template: "verify_email",
  to,
  data: { name: "Ana Souza", url: "https://api.clashdata.pro/v1/auth/verify-email?token=abc" },
});

/** Grava um evento como a API faz: conexão barber_app, sem contexto RLS (outbox não é tabela de tenant). */
async function insertEvent(eventType: string, payload: object): Promise<string> {
  const { rows } = await app.query<{ id: string }>(
    `insert into outbox_events (event_type, payload) values ($1, $2) returning id::text`,
    [eventType, payload],
  ).catch(async (err: unknown) => {
    // barber_app não tem SELECT no outbox; use RETURNING apenas via superusuário nos testes.
    throw err;
  });
  return rows[0]!.id;
}

async function insertEventSu(eventType: string, payload: object): Promise<string> {
  const { rows } = await su.query<{ id: string }>(
    `insert into outbox_events (event_type, payload) values ($1, $2) returning id::text`,
    [eventType, payload],
  );
  return rows[0]!.id;
}

async function jobsForEvent(eventId: string) {
  const { rows } = await su.query(`select name, data from ${PGBOSS_SCHEMA}.job where data->>'eventId' = $1`, [eventId]);
  return rows;
}

async function drain() {
  while ((await relayOutboxOnce(workerPool, boss, log)) > 0) {
    /* drena tudo */
  }
}

describe("permissões", () => {
  it("barber_app só insere no outbox (não lê nem altera eventos)", async () => {
    await expect(insertEvent("email.send", emailPayload())).rejects.toMatchObject({ code: "42501" }); // RETURNING exige SELECT
    await expect(app.query(`insert into outbox_events (event_type, payload) values ('email.send', '{}')`)).resolves.toBeTruthy();
    await expect(app.query(`select * from outbox_events`)).rejects.toMatchObject({ code: "42501" });
    await su.query(`delete from outbox_events`);
  });

  it("barber_worker não pode criar tabelas (sem DDL)", async () => {
    await expect(workerPool.query(`create table ${PGBOSS_SCHEMA}.x (id int)`)).rejects.toMatchObject({ code: "42501" });
    await expect(workerPool.query(`create table public.x (id int)`)).rejects.toMatchObject({ code: "42501" });
  });
});

describe("relay do outbox", () => {
  it("evento confirmado vira exatamente 1 job e fica marcado como despachado", async () => {
    const id = await insertEventSu("email.send", emailPayload());
    await drain();
    await drain(); // rodar de novo não duplica
    const jobs = await jobsForEvent(id);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ name: QUEUES.email.name, data: { eventId: id, template: "verify_email" } });
    const ev = await su.query(`select dispatched_at from outbox_events where id = $1`, [id]);
    expect(ev.rows[0].dispatched_at).not.toBeNull();
  });

  it("transação de negócio desfeita não gera evento nem job", async () => {
    const c = await app.connect();
    await c.query("begin");
    await c.query(`insert into outbox_events (event_type, payload) values ('email.send', $1)`, [emailPayload("rollback@teste.dev")]);
    await c.query("rollback");
    c.release();
    await drain();
    const { rows } = await su.query(`select count(*)::int n from ${PGBOSS_SCHEMA}.job where data->>'to' = 'rollback@teste.dev'`);
    expect(rows[0].n).toBe(0);
  });

  it("3 relays em paralelo sobre 60 eventos → 60 jobs, nenhum duplicado", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 60; i++) ids.push(await insertEventSu("email.send", emailPayload(`p${i}@teste.dev`)));
    await Promise.all([0, 1, 2].map(() => drain()));
    const { rows } = await su.query<{ event_id: string; n: number }>(
      `select data->>'eventId' as event_id, count(*)::int as n from ${PGBOSS_SCHEMA}.job
        where data->>'eventId' = any($1) group by 1`,
      [ids],
    );
    expect(rows).toHaveLength(60);
    expect(rows.every((r) => r.n === 1)).toBe(true);
  });

  it("evento sem fila (organization.created) é só marcado; tipo desconhecido é adiado, não perdido", async () => {
    const known = await insertEventSu("organization.created", { organizationId: "x" });
    const unknown = await insertEventSu("tipo.inexistente", {});
    await relayOutboxOnce(workerPool, boss, log);
    expect(await jobsForEvent(known)).toHaveLength(0);
    const { rows } = await su.query(
      `select id::text, dispatched_at, available_at > now() + interval '50 minutes' as postponed from outbox_events where id = any($1)`,
      [[known, unknown]],
    );
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(byId[known].dispatched_at).not.toBeNull();
    expect(byId[unknown].dispatched_at).toBeNull();
    expect(byId[unknown].postponed).toBe(true);
  });
});

describe("fila de e-mail", () => {
  const job = (data: Partial<EmailJobData> & { eventId: string }) =>
    ({ id: `job-${data.eventId}`, data: { ...emailPayload(), ...data } }) as never;

  it("renderiza e envia com chave de idempotência do evento", async () => {
    const sender = new LogMailSender();
    await makeEmailHandler({ sender, appName: "Barber", log })([job({ eventId: "42" })]);
    expect(sender.sent).toHaveLength(1);
    const { message, idempotencyKey } = sender.sent[0]!;
    expect(idempotencyKey).toBe("outbox-42");
    expect(message.to).toBe("cliente@teste.dev");
    expect(message.subject).toBe("Confirme seu e-mail no Barber");
    expect(message.text).toContain("https://api.clashdata.pro/v1/auth/verify-email?token=abc");
    expect(message.html).toContain("Olá, Ana!");
  });

  it("escapa HTML vindo de dados do usuário", async () => {
    const sender = new LogMailSender();
    await makeEmailHandler({ sender, appName: "Barber", log })([
      job({ eventId: "43", data: { name: "<script>x</script>", url: "https://a.dev/x" } }),
    ]);
    expect(sender.sent[0]!.message.html).not.toContain("<script>");
  });

  it("payload inválido e erro permanente são descartados; erro temporário é repetido", async () => {
    const calls: string[] = [];
    const failing = (err: Error): MailSender => ({
      send: async (_m: MailMessage, key: string) => {
        calls.push(key);
        throw err;
      },
    });
    const invalid = job({ eventId: "44", to: "não-é-email" });
    await expect(makeEmailHandler({ sender: new LogMailSender(), appName: "B", log })([invalid])).resolves.toBeUndefined();
    await expect(
      makeEmailHandler({ sender: failing(new PermanentMailError("422")), appName: "B", log })([job({ eventId: "45" })]),
    ).resolves.toBeUndefined();
    await expect(
      makeEmailHandler({ sender: failing(new Error("503")), appName: "B", log })([job({ eventId: "46" })]),
    ).rejects.toThrow("503");
    expect(calls).toEqual(["outbox-45", "outbox-46"]);
  });

  it("de ponta a ponta: outbox → relay → fila → worker envia uma vez", async () => {
    const sender = new LogMailSender();
    const id = await insertEventSu("email.send", emailPayload("e2e@teste.dev"));
    await boss.work<EmailJobData>(QUEUES.email.name, { pollingIntervalSeconds: 0.5, batchSize: 100 }, makeEmailHandler({ sender, appName: "Barber", log }));
    await drain();
    const deadline = Date.now() + 10_000;
    while (!sender.sent.some((s) => s.message.to === "e2e@teste.dev") && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 100));
    }
    const mine = sender.sent.filter((s) => s.message.to === "e2e@teste.dev");
    expect(mine).toHaveLength(1);
    expect(mine[0]!.idempotencyKey).toBe(`outbox-${id}`);
    await boss.offWork(QUEUES.email.name);
  });
});

describe("manutenção", () => {
  it("apaga outbox despachado há mais de 30 dias, sessões e verificações vencidas; mantém o resto", async () => {
    const old = await insertEventSu("email.send", emailPayload());
    const recent = await insertEventSu("email.send", emailPayload());
    await su.query(`update outbox_events set dispatched_at = now() - interval '31 days' where id = $1`, [old]);
    await su.query(`update outbox_events set dispatched_at = now() - interval '1 day' where id = $1`, [recent]);
    await su.query(`insert into verifications (identifier, value, expires_at) values ('x', 'y', now() - interval '1 hour')`);

    const result = await runMaintenance(workerPool, log);
    expect(result.outboxEvents).toBeGreaterThanOrEqual(1);
    expect(result.verifications).toBeGreaterThanOrEqual(1);
    const left = await su.query(`select id::text from outbox_events where id = any($1)`, [[old, recent]]);
    expect(left.rows.map((r) => r.id)).toEqual([recent]);
  });
});
