/**
 * Conexões dos testes. Em CI e localmente, o PostgreSQL de teste é criado do zero pelo global-setup.
 *   TEST_SUPERUSER_URL  superusuário (cria/derruba o banco e semeia dados ignorando RLS)
 */
const host = process.env.TEST_PGHOST ?? "localhost";
const port = process.env.TEST_PGPORT ?? "5432";
export const TEST_DB = process.env.TEST_DB ?? "barber_test";

export const testUrls = {
  superuserAdmin: process.env.TEST_SUPERUSER_URL ?? `postgres://postgres:postgres@${host}:${port}/postgres`,
  superuser: `postgres://postgres:postgres@${host}:${port}/${TEST_DB}`,
  migrator: `postgres://barber_migrator:migrator@${host}:${port}/${TEST_DB}`,
  app: `postgres://barber_app:app@${host}:${port}/${TEST_DB}`,
  worker: `postgres://barber_worker:worker@${host}:${port}/${TEST_DB}`,
};
