import { PgBoss } from "pg-boss";
import { pino } from "pino";
import { loadWorkerEnv } from "./config/worker-env.js";
import { createPool } from "./infra/db/client.js";
import { LogMailSender } from "./infra/mail/dev.js";
import { ResendMailSender } from "./infra/mail/resend.js";
import type { MailSender } from "./infra/mail/types.js";
import { startOutboxRelay } from "./infra/queue/outbox-relay.js";
import { PGBOSS_SCHEMA, QUEUES } from "./infra/queue/queues.js";
import {
  makeEmailHandler,
  type EmailJobData,
} from "./modules/notifications/email-job.js";
import { runMaintenance } from "./modules/notifications/maintenance-job.js";
import { runReminders } from "./modules/notifications/reminder-job.js";
import { makePushHandler, type PushJobData } from "./modules/notifications/push-job.js";
import { ExpoPushSender } from "./infra/push/expo.js";
import { HttpAsaasClient } from "./infra/billing/asaas.js";
import { makeBillingHandler, syncBillingValues } from "./modules/billing/worker.js";

/**
 * Processo worker (ADR-019, ADR-028): relay do outbox + consumidores das filas pg-boss.
 * Mesma imagem da API, iniciado com outro comando. Conecta como barber_worker.
 */
const env = loadWorkerEnv();
const log = pino({ level: env.LOG_LEVEL, base: { process: "worker" } });
const pool = createPool(env.DATABASE_URL, env.DATABASE_POOL_MAX);

const sender: MailSender =
  env.RESEND_API_KEY && env.EMAIL_FROM
    ? new ResendMailSender(env.RESEND_API_KEY, env.EMAIL_FROM)
    : new LogMailSender(log);
if (sender instanceof LogMailSender)
  log.warn("RESEND_API_KEY ausente: e-mails só no log (modo desenvolvimento)");

// O schema e as filas são criados pelo migrator; o worker não tem permissão de DDL.
const boss = new PgBoss({
  connectionString: env.DATABASE_URL,
  schema: PGBOSS_SCHEMA,
  migrate: false,
  createSchema: false,
  max: env.DATABASE_POOL_MAX,
  // REINDEX exige ser dono das tabelas; o worker não é (sem DDL). Volume baixo dispensa.
  reindex: false,
});
boss.on("error", (err) => log.error({ err }, "pg-boss"));
try {
  await boss.start();
} catch (err) {
  if (err instanceof Error && /not installed/i.test(err.message)) {
    log.fatal(
      "Fila não instalada no banco. Rode as migrations antes: MIGRATOR_DATABASE_URL=... pnpm db:migrate",
    );
    process.exit(1);
  }
  throw err;
}

await boss.work<EmailJobData>(
  QUEUES.email.name,
  { batchSize: 10, pollingIntervalSeconds: 1 },
  makeEmailHandler({
    sender,
    appName: env.APP_NAME,
    links: { clientUrl: env.CLIENT_PUBLIC_URL },
    log,
  }),
);
await boss.work<PushJobData>(
  QUEUES.push.name,
  { batchSize: 10, pollingIntervalSeconds: 1 },
  makePushHandler({ sender: new ExpoPushSender(env.EXPO_ACCESS_TOKEN), pool, log }),
);
await boss.work<{ billingEventId?: string }>(QUEUES.billing.name, { batchSize: 5, pollingIntervalSeconds: 2 }, makeBillingHandler({ pool, log }));
if (env.ASAAS_API_KEY && env.BILLING_BASE_CENTS !== undefined && env.BILLING_PER_BARBER_CENTS !== undefined) {
  const asaas = new HttpAsaasClient(env.ASAAS_API_KEY, env.ASAAS_ENV);
  const cfg = { baseCents: env.BILLING_BASE_CENTS, perBarberCents: env.BILLING_PER_BARBER_CENTS };
  await boss.work(QUEUES.billingSync.name, async () => {
    await syncBillingValues(pool, asaas, cfg, log);
  });
  await boss.schedule(QUEUES.billingSync.name, "23 5 * * *", {}, { tz: env.TZ_MAINTENANCE });
}
await boss.work(QUEUES.reminders.name, async () => {
  await runReminders(pool, log);
});
await boss.schedule(QUEUES.reminders.name, "*/5 * * * *", {});
await boss.work(QUEUES.maintenance.name, async () => {
  await runMaintenance(pool, log);
});
await boss.schedule(
  QUEUES.maintenance.name,
  "17 4 * * *",
  {},
  { tz: env.TZ_MAINTENANCE },
);

const relay = startOutboxRelay(pool, boss, log);
log.info("worker iniciado");

const shutdown = async (signal: string) => {
  log.info({ signal }, "encerrando worker");
  await relay.stop();
  await boss.stop({ graceful: true, timeout: 20_000 });
  await pool.end();
  process.exit(0);
};
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
