/**
 * Conexões dos testes. O banco de teste é recriado do zero pelo global-setup.
 *   TEST_SUPERUSER_URL  superusuário (cria/derruba o banco e semeia dados ignorando RLS)
 */
const superuserAdmin = process.env.TEST_SUPERUSER_URL ?? "postgres://postgres:postgres@localhost:5432/postgres";
const base = new URL(superuserAdmin);
export const TEST_DB = process.env.TEST_DB ?? "barber_test";

function as(user: string, password: string, db = TEST_DB): string {
  const u = new URL(base.toString());
  u.username = user;
  u.password = password;
  u.pathname = `/${db}`;
  return u.toString();
}

export const testUrls = {
  superuserAdmin,
  superuser: as(decodeURIComponent(base.username), decodeURIComponent(base.password)),
  migrator: as("barber_migrator", "migrator"),
  app: as("barber_app", "app"),
  worker: as("barber_worker", "worker"),
};
