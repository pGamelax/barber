import pg from "pg";
import { runMigrations } from "../src/infra/db/migrate.js";
import { TEST_DB, testUrls } from "./env.js";
import { setupRolesAndDatabase } from "./setup-roles.js";

/** Banco de teste do zero a cada execução: papéis → banco → migrations (critério "migrations aplicam do zero"). */
export default async function setup(): Promise<void> {
  const admin = new pg.Client({ connectionString: testUrls.superuserAdmin });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
  await admin.end();

  await setupRolesAndDatabase(testUrls.superuserAdmin, TEST_DB, { migrator: "migrator", app: "app", worker: "worker" });
  await runMigrations(testUrls.migrator);
}
