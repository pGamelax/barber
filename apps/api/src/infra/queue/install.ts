import { PgBoss } from "pg-boss";
import pg from "pg";
import { PGBOSS_SCHEMA, QUEUES } from "./queues.js";

/**
 * Instala/atualiza o schema do pg-boss e cria as filas com o papel barber_migrator, depois
 * concede ao barber_worker apenas leitura/escrita (sem DDL). Idempotente; roda em todo `db:migrate`.
 */
export async function installQueues(migratorUrl: string): Promise<void> {
  const boss = new PgBoss({ connectionString: migratorUrl, schema: PGBOSS_SCHEMA, supervise: false, schedule: false, max: 1 });
  boss.on("error", (err) => {
    throw err;
  });
  await boss.start();
  try {
    for (const q of Object.values(QUEUES)) {
      const existing = await boss.getQueue(q.name);
      if (existing) await boss.updateQueue(q.name, q.options);
      else await boss.createQueue(q.name, q.options);
    }
  } finally {
    await boss.stop({ graceful: false });
  }

  const client = new pg.Client({ connectionString: migratorUrl });
  await client.connect();
  try {
    await client.query(`
      GRANT USAGE ON SCHEMA ${PGBOSS_SCHEMA} TO barber_worker;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${PGBOSS_SCHEMA} TO barber_worker;
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ${PGBOSS_SCHEMA} TO barber_worker;
      GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA ${PGBOSS_SCHEMA} TO barber_worker;
    `);
  } finally {
    await client.end();
  }
}
