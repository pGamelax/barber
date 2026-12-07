/**
 * Verificação de e-mail (outbox), exclusão de conta (LGPD, P-31) e bootstrap de SUPER_ADMIN.
 */
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createAuth } from "../src/auth/auth.js";
import { grantPlatformAdmin } from "../src/cli/grant-admin.js";
import { loadEnv } from "../src/config/env.js";
import { createDb, createPool } from "../src/infra/db/client.js";
import { testUrls } from "./env.js";
import { superuserPool } from "./helpers.js";

let app: FastifyInstance;
let pool: pg.Pool;
let su: pg.Pool;
let ip = 50;

beforeAll(async () => {
  const env = loadEnv({
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    DATABASE_URL: testUrls.app,
    API_PUBLIC_URL: "http://localhost:3333",
    BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-123",
    TRUSTED_ORIGINS: "http://localhost:3000",
    REQUIRE_EMAIL_VERIFICATION: "true",
  });
  pool = createPool(env.DATABASE_URL, 10);
  const db = createDb(pool);
  app = await buildApp({ env, pool, db, auth: createAuth(env, db) });
  su = superuserPool();
});

afterAll(async () => {
  await app.close();
  await pool.end();
  await su.end();
});

const cookieFrom = (res: { headers: Record<string, unknown> }) => {
  const sc = res.headers["set-cookie"];
  return (Array.isArray(sc) ? sc : [String(sc ?? "")]).map((c) => c.split(";")[0]).join("; ");
};

async function signUp(email = `u${Date.now()}${ip}@teste.dev`) {
  const res = await app.inject({
    method: "POST",
    url: "/v1/auth/sign-up/email",
    remoteAddress: `10.1.0.${ip++}`,
    payload: { name: "Maria Lima", email, password: "senha-forte-123" },
  });
  expect(res.statusCode, res.body).toBe(200);
  return { email, userId: res.json().user.id as string };
}

async function signIn(email: string) {
  return app.inject({
    method: "POST",
    url: "/v1/auth/sign-in/email",
    remoteAddress: `10.2.0.${ip++}`,
    payload: { email, password: "senha-forte-123" },
  });
}

async function verifyEmail(email: string) {
  const { rows } = await su.query(
    `select payload from outbox_events where event_type = 'email.send' and payload->>'to' = $1 and payload->>'template' = 'verify_email'`,
    [email],
  );
  expect(rows).toHaveLength(1);
  const url = new URL(rows[0].payload.data.url as string);
  const res = await app.inject({ method: "GET", url: url.pathname + url.search });
  expect([200, 302]).toContain(res.statusCode);
}

async function verifiedSession() {
  const { email, userId } = await signUp();
  await verifyEmail(email);
  const res = await signIn(email);
  expect(res.statusCode, res.body).toBe(200);
  return { email, userId, cookie: cookieFrom(res) };
}

describe("verificação de e-mail", () => {
  it("cadastro grava o e-mail de verificação no outbox, com link para a API", async () => {
    const { email } = await signUp();
    const { rows } = await su.query(`select payload from outbox_events where payload->>'to' = $1`, [email]);
    expect(rows).toHaveLength(1);
    expect(rows[0].payload).toMatchObject({ template: "verify_email", data: { name: "Maria Lima" } });
    expect(rows[0].payload.data.url).toMatch(/^http:\/\/localhost:3333\/v1\/auth\/verify-email\?token=/);
  });

  it("login é recusado até confirmar o e-mail; depois do link, funciona", async () => {
    const { email } = await signUp();
    const before = await signIn(email);
    expect(before.statusCode).toBe(403);
    await verifyEmail(email);
    expect((await signIn(email)).statusCode).toBe(200);
  });

  it("pedido de nova senha grava o e-mail de redefinição; e-mail inexistente não revela nada", async () => {
    const { email } = await verifiedSession();
    const ok = await app.inject({
      method: "POST",
      url: "/v1/auth/request-password-reset",
      remoteAddress: `10.3.0.${ip++}`,
      payload: { email, redirectTo: "http://localhost:3000/nova-senha" },
    });
    const ghost = await app.inject({
      method: "POST",
      url: "/v1/auth/request-password-reset",
      remoteAddress: `10.3.0.${ip++}`,
      payload: { email: "ninguem-aqui@teste.dev", redirectTo: "http://localhost:3000/nova-senha" },
    });
    expect(ok.statusCode).toBe(200);
    expect(ghost.statusCode).toBe(ok.statusCode);
    expect(ghost.json()).toEqual(ok.json());
    const { rows } = await su.query(`select payload->>'template' t from outbox_events where payload->>'to' = $1 order by id`, [email]);
    expect(rows.map((r) => r.t)).toEqual(["verify_email", "reset_password"]);
  });
});

describe("exclusão de conta", () => {
  it("exige login recente (15 min)", async () => {
    const u = await verifiedSession();
    await su.query(`update sessions set created_at = now() - interval '20 minutes' where user_id = $1`, [u.userId]);
    const res = await app.inject({ method: "DELETE", url: "/v1/me", headers: { cookie: u.cookie } });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("RECENT_LOGIN_REQUIRED");
  });

  it("único proprietário de barbearia não pode excluir a conta", async () => {
    const u = await verifiedSession();
    const org = await app.inject({
      method: "POST",
      url: "/v1/organizations",
      headers: { cookie: u.cookie },
      payload: { name: "Barbearia X", slug: `del-${Date.now()}` },
    });
    expect(org.statusCode).toBe(201);
    const res = await app.inject({ method: "DELETE", url: "/v1/me", headers: { cookie: u.cookie } });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("ACCOUNT_OWNS_ORGANIZATION");
    const user = await su.query(`select deleted_at from users where id = $1`, [u.userId]);
    expect(user.rows[0].deleted_at).toBeNull();
  });

  it("anonimiza o usuário e os registros de cliente, apaga credenciais e sessões, mantém o histórico", async () => {
    const u = await verifiedSession();
    // Ele é cliente de uma barbearia de outra pessoa e barbeiro em outra.
    const owner = await verifiedSession();
    const orgId = (
      await app.inject({
        method: "POST",
        url: "/v1/organizations",
        headers: { cookie: owner.cookie },
        payload: { name: "Barbearia Y", slug: `y-${Date.now()}` },
      })
    ).json().id as string;
    await su.query(`insert into customers (organization_id, user_id, full_name, phone, internal_notes) values ($1, $2, 'Maria Lima', '+5511999990000', 'gosta de máquina 2')`, [orgId, u.userId]);
    await su.query(`insert into barbers (organization_id, user_id, display_name) values ($1, $2, 'Maria')`, [orgId, u.userId]);
    await su.query(`insert into organization_members (organization_id, user_id, role) values ($1, $2, 'barber')`, [orgId, u.userId]);

    const res = await app.inject({ method: "DELETE", url: "/v1/me", headers: { cookie: u.cookie } });
    expect(res.statusCode, res.body).toBe(204);

    const user = (await su.query(`select name, email, phone, deleted_at from users where id = $1`, [u.userId])).rows[0];
    expect(user.name).toBe("Conta excluída");
    expect(user.email).toBe(`deleted-${u.userId}@deleted.invalid`);
    expect(user.deleted_at).not.toBeNull();

    const counts = (
      await su.query(
        `select (select count(*) from sessions where user_id = $1)::int s,
                (select count(*) from accounts where user_id = $1)::int a,
                (select count(*) from customers where user_id = $1)::int c,
                (select count(*) from barbers where user_id = $1)::int b,
                (select count(*) from organization_members where user_id = $1 and status = 'active')::int m`,
        [u.userId],
      )
    ).rows[0];
    expect(counts).toEqual({ s: 0, a: 0, c: 0, b: 0, m: 0 });

    const customer = (await su.query(`select full_name, phone, internal_notes from customers where organization_id = $1 and full_name = 'Cliente removido'`, [orgId])).rows;
    expect(customer).toEqual([{ full_name: "Cliente removido", phone: null, internal_notes: null }]);
    const barber = (await su.query(`select display_name from barbers where organization_id = $1 and display_name = 'Maria'`, [orgId])).rows;
    expect(barber).toHaveLength(1); // perfil profissional fica, sem conta

    // A sessão morreu e o login antigo não funciona mais.
    expect((await app.inject({ url: "/v1/me", headers: { cookie: u.cookie } })).statusCode).toBe(401);
    expect((await signIn(u.email)).statusCode).toBe(401);

    const audit = await su.query(`select action from audit_logs where actor_user_id = $1`, [u.userId]);
    expect(audit.rows.map((r) => r.action)).toContain("account.delete");
  });

  it("barber_app não consegue chamar a exclusão para outro usuário (só age sobre app.user_id)", async () => {
    const victim = await verifiedSession();
    const c = await pool.connect();
    try {
      await c.query("begin");
      // sem contexto de usuário
      await expect(c.query(`select app.delete_my_account()`)).rejects.toMatchObject({ code: "42501" });
      await c.query("rollback");
    } finally {
      c.release();
    }
    const user = await su.query(`select deleted_at from users where id = $1`, [victim.userId]);
    expect(user.rows[0].deleted_at).toBeNull();
  });
});

describe("bootstrap de SUPER_ADMIN", () => {
  it("concede pelo e-mail, é idempotente, audita e falha para e-mail inexistente", async () => {
    const u = await verifiedSession();
    await expect(grantPlatformAdmin(testUrls.migrator, u.email.toUpperCase())).resolves.toEqual({ userId: u.userId, created: true });
    await expect(grantPlatformAdmin(testUrls.migrator, u.email)).resolves.toEqual({ userId: u.userId, created: false });
    const audit = await su.query(`select count(*)::int n from audit_logs where action = 'platform_admin.grant' and entity_id = $1`, [u.userId]);
    expect(audit.rows[0].n).toBe(1);
    await expect(grantPlatformAdmin(testUrls.migrator, "nao-existe@teste.dev")).rejects.toThrow(/não encontrado/);
  });
});

describe("e-mail confirmado é obrigatório", () => {
  it("sessão de conta que perdeu a confirmação não acessa nada (403 EMAIL_NOT_VERIFIED)", async () => {
    const { email, userId } = await signUp();
    await verifyEmail(email);
    const login = await signIn(email);
    expect(login.statusCode, login.body).toBe(200);
    const cookie = cookieFrom(login);
    expect((await app.inject({ url: "/v1/me/contexts", headers: { cookie } })).statusCode).toBe(200);
    // Ex.: sessão aberta quando a exigência estava desligada no .env.
    await su.query(`update users set email_verified = false where id = $1`, [userId]);
    const res = await app.inject({ url: "/v1/me/contexts", headers: { cookie } });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("EMAIL_NOT_VERIFIED");
  });

  it("fora dos testes, REQUIRE_EMAIL_VERIFICATION=false no .env é ignorado", () => {
    const base = { DATABASE_URL: testUrls.app, API_PUBLIC_URL: "http://localhost:3333", BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-123", LOG_LEVEL: "silent" };
    const warn = console.warn;
    console.warn = () => undefined;
    try {
      expect(loadEnv({ ...base, NODE_ENV: "development", REQUIRE_EMAIL_VERIFICATION: "false" }).REQUIRE_EMAIL_VERIFICATION).toBe(true);
      expect(loadEnv({ ...base, NODE_ENV: "production", REQUIRE_EMAIL_VERIFICATION: "false" }).REQUIRE_EMAIL_VERIFICATION).toBe(true);
      expect(loadEnv({ ...base, NODE_ENV: "test", REQUIRE_EMAIL_VERIFICATION: "false" }).REQUIRE_EMAIL_VERIFICATION).toBe(false);
    } finally {
      console.warn = warn;
    }
  });
});
