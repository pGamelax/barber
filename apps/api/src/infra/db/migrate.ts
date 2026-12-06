/**
 * Aplica as migrations com o papel barber_migrator (ADR-022).
 * Uso: MIGRATOR_DATABASE_URL=postgres://barber_migrator@host/barber (senha via PGPASSWORD ou na URL do .env) pnpm db:migrate
 */
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { isMain } from "../../shared/is-main.js";
import { installQueues } from "../queue/install.js";

export async function runMigrations(connectionString: string): Promise<void> {
  const pool = new pg.Pool({ connectionString, max: 1 });
  try {
    const migrationsFolder = fileURLToPath(new URL("../../../drizzle", import.meta.url));
    await migrate(drizzle(pool), { migrationsFolder });
  } finally {
    await pool.end();
  }
  // Schema do pg-boss e filas (ADR-028), também com o papel migrator.
  await installQueues(connectionString);
}

if (isMain(import.meta.url)) {
  const url = process.env.MIGRATOR_DATABASE_URL;
  if (!url) {
    console.error("MIGRATOR_DATABASE_URL não definida");
    process.exit(1);
  }
  runMigrations(url)
    .then(() => console.log("migrations aplicadas"))
    .catch((err: unknown) => {
      console.error(err);
      process.exit(1);
    });
}
