/**
 * Prepara papéis e banco para os testes, em TypeScript (sem psql nem bash), para funcionar
 * igual em Linux, macOS e Windows. Faz o mesmo que infra/postgres/init/01-roles.sh, que
 * continua sendo o caminho do container Docker e da VPS. Ao mudar um, mude o outro.
 */
import pg from "pg";
import { isMain } from "../src/shared/is-main.js";

export interface RolePasswords {
  migrator: string;
  app: string;
  worker: string;
  backup?: string;
}

const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;
const literal = (s: string) => `'${s.replace(/'/g, "''")}'`;

export async function setupRolesAndDatabase(superuserUrl: string, db: string, pw: RolePasswords): Promise<void> {
  const admin = new pg.Client({ connectionString: superuserUrl });
  await admin.connect();
  try {
    const roles: [string, string | null, string][] = [
      ["barber_migrator", pw.migrator, "NOSUPERUSER NOCREATEROLE NOBYPASSRLS"],
      ["barber_app", pw.app, "NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS"],
      ["barber_worker", pw.worker, "NOSUPERUSER NOCREATEROLE NOCREATEDB BYPASSRLS"],
      ["barber_definer", null, "NOSUPERUSER NOCREATEROLE NOCREATEDB BYPASSRLS"],
      ["barber_backup", pw.backup ?? null, "NOSUPERUSER NOCREATEROLE NOCREATEDB BYPASSRLS"],
    ];
    for (const [name, password, attrs] of roles) {
      const exists = await admin.query(`select 1 from pg_roles where rolname = $1`, [name]);
      if (exists.rowCount) continue;
      const login = password === null ? "NOLOGIN" : `LOGIN PASSWORD ${literal(password)}`;
      await admin.query(`CREATE ROLE ${ident(name)} ${login} ${attrs}`);
    }
    await admin.query(`GRANT barber_definer TO barber_migrator`);
    await admin.query(`GRANT pg_read_all_data TO barber_backup`);
    const dbExists = await admin.query(`select 1 from pg_database where datname = $1`, [db]);
    if (!dbExists.rowCount) await admin.query(`CREATE DATABASE ${ident(db)} OWNER barber_migrator`);
  } finally {
    await admin.end();
  }

  const url = new URL(superuserUrl);
  url.pathname = `/${db}`;
  const inDb = new pg.Client({ connectionString: url.toString() });
  await inDb.connect();
  try {
    await inDb.query(`
      REVOKE ALL ON DATABASE ${ident(db)} FROM PUBLIC;
      GRANT CONNECT ON DATABASE ${ident(db)} TO barber_app, barber_worker, barber_backup;
      REVOKE CREATE ON SCHEMA public FROM PUBLIC;
      ALTER SCHEMA public OWNER TO barber_migrator;
    `);
  } finally {
    await inDb.end();
  }
}

// Uso direto (CI no Windows): TEST_SUPERUSER_URL=... tsx test/setup-roles.ts barber
if (isMain(import.meta.url)) {
  const superuser = process.env.TEST_SUPERUSER_URL ?? "postgres://postgres:postgres@localhost:5432/postgres";
  setupRolesAndDatabase(superuser, process.argv[2] ?? "barber", { migrator: "migrator", app: "app", worker: "worker", backup: "backup" })
    .then(() => console.log("papéis e banco prontos"))
    .catch((err: unknown) => {
      console.error(err);
      process.exit(1);
    });
}
