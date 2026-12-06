/**
 * Fluxos da API de ponta a ponta (app.inject + PostgreSQL real, conectando como barber_app):
 * cadastro/login, criação de barbearia com trial, guards 401/403/404, isolamento pela API,
 * contextos do usuário, guard de SUPER_ADMIN e rate limit das rotas de autenticação.
 */
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createAuth } from "../src/auth/auth.js";
import { loadEnv } from "../src/config/env.js";
import { createDb, createPool } from "../src/infra/db/client.js";
import { testUrls } from "./env.js";
import { superuserPool } from "./helpers.js";

let app: FastifyInstance;
let pool: pg.Pool;
let su: pg.Pool;
let ipCounter = 10;

beforeAll(async () => {
  const env = loadEnv({
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    DATABASE_URL: testUrls.app,
    API_PUBLIC_URL: "http://localhost:3333",
    BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-123",
    TRUSTED_ORIGINS: "http://localhost:3000",
    REQUIRE_EMAIL_VERIFICATION: "false",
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

/** Cada usuário de teste vem de um IP diferente para não esbarrar no rate limit de cadastro. */
async function signUp(): Promise<{ cookie: string; userId: string; email: string }> {
  const email = `user-${Date.now()}-${ipCounter}@teste.dev`;
  const res = await app.inject({
    method: "POST",
    url: "/v1/auth/sign-up/email",
    remoteAddress: `10.0.0.${ipCounter++}`,
    payload: { name: "Fulano", email, password: "senha-forte-123" },
  });
  expect(res.statusCode, res.body).toBe(200);
  const setCookie = res.headers["set-cookie"];
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie ?? ""];
  const cookie = cookies.map((c) => c.split(";")[0]).join("; ");
  expect(cookie).toContain("session_token");
  return { cookie, userId: res.json().user.id as string, email };
}

let slugN = 0;
const newSlug = () => `barbearia-${Date.now().toString(36)}-${slugN++}`;

async function createOrg(cookie: string, slug = newSlug()) {
  return app.inject({
    method: "POST",
    url: "/v1/organizations",
    headers: { cookie },
    payload: { name: "Barbearia do Zé", slug },
  });
}

describe("infraestrutura", () => {
  it("/health e /ready", async () => {
    expect((await app.inject({ url: "/health" })).json()).toEqual({ status: "ok" });
    expect((await app.inject({ url: "/ready" })).json()).toEqual({ status: "ready" });
  });

  it("CORS: navegador de origem confiável pode usar PATCH e DELETE; origem estranha não", async () => {
    for (const method of ["PATCH", "DELETE", "POST"]) {
      const res = await app.inject({
        method: "OPTIONS",
        url: "/v1/me",
        headers: { origin: "http://localhost:3000", "access-control-request-method": method },
      });
      expect(res.statusCode).toBe(204);
      expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:3000");
      expect(String(res.headers["access-control-allow-methods"])).toContain(method);
    }
    const evil = await app.inject({
      method: "OPTIONS",
      url: "/v1/me",
      headers: { origin: "https://site-malicioso.dev", "access-control-request-method": "DELETE" },
    });
    expect(evil.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("erros seguem o formato padrão com requestId", async () => {
    const res = await app.inject({ url: "/v1/me" });
    expect(res.statusCode).toBe(401);
    const body = res.json();
    expect(body.error.code).toBe("UNAUTHENTICATED");
    expect(body.error.requestId).toEqual(expect.any(String));
  });
});

describe("autenticação e identidade", () => {
  it("cadastro abre sessão e /v1/me devolve o usuário", async () => {
    const { cookie, email } = await signUp();
    const me = await app.inject({ url: "/v1/me", headers: { cookie } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ email, twoFactorEnabled: false });
  });

  it("IDs de usuário são UUID gerados pelo banco", async () => {
    const { userId } = await signUp();
    expect(userId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("senha é guardada como hash, nunca em texto", async () => {
    const { userId } = await signUp();
    const { rows } = await su.query(`select password from accounts where user_id = $1`, [userId]);
    expect(rows[0].password).not.toContain("senha-forte-123");
  });
});

describe("cadastro de barbearia (P-24, trial P-11)", () => {
  it("cria organização, vínculo de owner, trial de 14 dias, evento no outbox e auditoria", async () => {
    const { cookie, userId } = await signUp();
    const res = await createOrg(cookie);
    expect(res.statusCode, res.body).toBe(201);
    const org = res.json();
    expect(org).toMatchObject({ name: "Barbearia do Zé", status: "active", isPublished: false });

    const member = await su.query(`select role, status from organization_members where organization_id = $1 and user_id = $2`, [
      org.id,
      userId,
    ]);
    expect(member.rows[0]).toEqual({ role: "owner", status: "active" });

    const sub = await su.query(
      `select status, extract(epoch from (trial_ends_at - created_at)) / 86400 as days from subscriptions where organization_id = $1`,
      [org.id],
    );
    expect(sub.rows[0].status).toBe("trialing");
    expect(Math.round(Number(sub.rows[0].days))).toBe(14);

    const outbox = await su.query(`select event_type from outbox_events where organization_id = $1`, [org.id]);
    expect(outbox.rows.map((r) => r.event_type)).toEqual(["organization.created"]);
    const audit = await su.query(`select action from audit_logs where organization_id = $1`, [org.id]);
    expect(audit.rows.map((r) => r.action)).toEqual(["organization.create"]);
  });

  it("endereço (slug) repetido → 409 SLUG_TAKEN", async () => {
    const { cookie } = await signUp();
    const slug = newSlug();
    expect((await createOrg(cookie, slug)).statusCode).toBe(201);
    const dup = await createOrg(cookie, slug);
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.code).toBe("SLUG_TAKEN");
  });

  it("dados inválidos → 400 VALIDATION_ERROR; slug reservado é recusado", async () => {
    const { cookie } = await signUp();
    const bad = await createOrg(cookie, "Não Pode!");
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.code).toBe("VALIDATION_ERROR");
    expect((await createOrg(cookie, "admin")).statusCode).toBe(400);
  });

  it("sem login → 401", async () => {
    const res = await app.inject({ method: "POST", url: "/v1/organizations", payload: { name: "X", slug: newSlug() } });
    expect(res.statusCode).toBe(401);
  });
});

describe("isolamento entre barbearias pela API", () => {
  it("dono lê a própria barbearia; outro usuário recebe 404 (não 403)", async () => {
    const owner = await signUp();
    const intruder = await signUp();
    const org = (await createOrg(owner.cookie)).json();

    const own = await app.inject({ url: `/v1/orgs/${org.id}`, headers: { cookie: owner.cookie } });
    expect(own.statusCode).toBe(200);
    expect(own.json().id).toBe(org.id);

    const other = await app.inject({ url: `/v1/orgs/${org.id}`, headers: { cookie: intruder.cookie } });
    expect(other.statusCode).toBe(404);
    expect(other.json().error.code).toBe("NOT_FOUND");
  });

  it("orgId inválido → 404; vínculo desativado perde acesso imediatamente", async () => {
    const owner = await signUp();
    expect((await app.inject({ url: `/v1/orgs/nao-e-uuid`, headers: { cookie: owner.cookie } })).statusCode).toBe(404);

    const staff = await signUp();
    const org = (await createOrg(owner.cookie)).json();
    await su.query(`insert into organization_members (organization_id, user_id, role) values ($1, $2, 'barber')`, [
      org.id,
      staff.userId,
    ]);
    expect((await app.inject({ url: `/v1/orgs/${org.id}`, headers: { cookie: staff.cookie } })).statusCode).toBe(200);
    await su.query(`update organization_members set status = 'disabled' where user_id = $1`, [staff.userId]);
    expect((await app.inject({ url: `/v1/orgs/${org.id}`, headers: { cookie: staff.cookie } })).statusCode).toBe(404);
  });

  it("/v1/me/contexts lista só as barbearias do usuário, com a função em cada uma", async () => {
    const u = await signUp();
    const other = await signUp();
    const mine = (await createOrg(u.cookie)).json();
    const theirs = (await createOrg(other.cookie)).json();
    await su.query(`insert into organization_members (organization_id, user_id, role) values ($1, $2, 'barber')`, [
      theirs.id,
      u.userId,
    ]);

    const res = await app.inject({ url: "/v1/me/contexts", headers: { cookie: u.cookie } });
    expect(res.statusCode).toBe(200);
    const byOrg = Object.fromEntries(
      (res.json().organizations as { organizationId: string; role: string }[]).map((o) => [o.organizationId, o.role]),
    );
    expect(byOrg).toEqual({ [mine.id]: "owner", [theirs.id]: "barber" });
  });
});

describe("SUPER_ADMIN", () => {
  it("usuário comum → 404; admin sem 2FA → 403; admin com 2FA → 200", async () => {
    const u = await signUp();
    const url = "/v1/admin/organizations";
    expect((await app.inject({ url, headers: { cookie: u.cookie } })).statusCode).toBe(404);

    await su.query(`insert into platform_admins (user_id) values ($1)`, [u.userId]);
    const no2fa = await app.inject({ url, headers: { cookie: u.cookie } });
    expect(no2fa.statusCode).toBe(403);
    expect(no2fa.json().error.code).toBe("TWO_FACTOR_REQUIRED");

    await su.query(`update users set two_factor_enabled = true where id = $1`, [u.userId]);
    const ok = await app.inject({ url, headers: { cookie: u.cookie } });
    expect(ok.statusCode).toBe(200);
    expect(Array.isArray(ok.json().organizations)).toBe(true);
  });

  it("admin com login social vinculado (Google) → 403, mesmo com 2FA", async () => {
    const u = await signUp();
    await su.query(`insert into platform_admins (user_id) values ($1)`, [u.userId]);
    await su.query(`update users set two_factor_enabled = true where id = $1`, [u.userId]);
    await su.query(`insert into accounts (user_id, account_id, provider_id) values ($1, 'google-123', 'google')`, [u.userId]);
    const res = await app.inject({ url: "/v1/admin/organizations", headers: { cookie: u.cookie } });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("ADMIN_SOCIAL_LOGIN_NOT_ALLOWED");
  });

  it("sessão de admin com mais de 12 h → 403 RECENT_LOGIN_REQUIRED", async () => {
    const u = await signUp();
    await su.query(`insert into platform_admins (user_id) values ($1)`, [u.userId]);
    await su.query(`update users set two_factor_enabled = true where id = $1`, [u.userId]);
    await su.query(`update sessions set created_at = now() - interval '13 hours' where user_id = $1`, [u.userId]);
    const res = await app.inject({ url: "/v1/admin/organizations", headers: { cookie: u.cookie } });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("RECENT_LOGIN_REQUIRED");
  });
});

describe("rate limit de autenticação", () => {
  it("bloqueia tentativas de login em excesso vindas do mesmo IP", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 8; i++) {
      const res = await app.inject({
        method: "POST",
        url: "/v1/auth/sign-in/email",
        remoteAddress: "10.9.9.9",
        payload: { email: "ninguem@teste.dev", password: "errada-123456" },
      });
      statuses.push(res.statusCode);
    }
    expect(statuses.slice(0, 5).every((s) => s !== 429)).toBe(true);
    expect(statuses).toContain(429);
  });
});
