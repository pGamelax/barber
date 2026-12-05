import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { runMigrations } from "../src/infra/db/migrate.js";
import { TEST_DB, testUrls } from "./env.js";

/** Banco de teste do zero a cada execução: papéis → banco → migrations (critério "migrations aplicam do zero"). */
export default async function setup(): Promise<void> {
  const admin = new pg.Client({ connectionString: testUrls.superuserAdmin });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
  await admin.end();

  const url = new URL(testUrls.superuserAdmin);
  const script = fileURLToPath(new URL("../../../infra/postgres/init/01-roles.sh", import.meta.url));
  execFileSync(script, {
    env: {
      ...process.env,
      PGHOST: url.hostname,
      PGPORT: url.port || "5432",
      PGUSER: decodeURIComponent(url.username),
      PGPASSWORD: decodeURIComponent(url.password),
      POSTGRES_DB: url.pathname.slice(1) || "postgres",
      BARBER_DB: TEST_DB,
      BARBER_MIGRATOR_PASSWORD: "migrator",
      BARBER_APP_PASSWORD: "app",
      BARBER_WORKER_PASSWORD: "worker",
    },
    stdio: "pipe",
  });

  await runMigrations(testUrls.migrator);
}
