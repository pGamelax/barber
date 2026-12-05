import { buildApp } from "./app.js";
import { createAuth } from "./auth/auth.js";
import { loadEnv } from "./config/env.js";
import { createDb, createPool } from "./infra/db/client.js";

const env = loadEnv();
const pool = createPool(env.DATABASE_URL, env.DATABASE_POOL_MAX);
const db = createDb(pool);
const auth = createAuth(env, db);
const app = await buildApp({ env, pool, db, auth });

const shutdown = async (signal: string) => {
  app.log.info({ signal }, "encerrando");
  await app.close();
  await pool.end();
  process.exit(0);
};
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

await app.listen({ port: env.PORT, host: env.HOST });
