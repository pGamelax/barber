import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { expect } from "vitest";
import { buildApp, type AppDeps } from "../src/app.js";
import { createAuth } from "../src/auth/auth.js";
import { loadEnv } from "../src/config/env.js";
import { createDb, createPool } from "../src/infra/db/client.js";
import { testUrls } from "./env.js";

/** App completo para testes de rota (app.inject), conectando como barber_app. */
export async function buildTestApp(
  overrides: Partial<Pick<AppDeps, "cep" | "asaas">> = {},
  envExtra: Record<string, string> = {},
): Promise<{ app: FastifyInstance; pool: pg.Pool }> {
  const env = loadEnv({
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    DATABASE_URL: testUrls.app,
    API_PUBLIC_URL: "http://localhost:3333",
    BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-123",
    TRUSTED_ORIGINS: "http://localhost:3000",
    REQUIRE_EMAIL_VERIFICATION: "false",
    ...envExtra,
  });
  const pool = createPool(env.DATABASE_URL, 10);
  const db = createDb(pool);
  return { app: await buildApp({ env, pool, db, auth: createAuth(env, db), ...overrides }), pool };
}

let ipSeq = 0;
/** Cria conta e devolve o cookie de sessão. Cada conta vem de um IP diferente (rate limit). */
export async function signUp(app: FastifyInstance): Promise<{ cookie: string; userId: string; email: string }> {
  ipSeq++;
  const email = `t${Date.now()}${ipSeq}@teste.dev`;
  const res = await app.inject({
    method: "POST",
    url: "/v1/auth/sign-up/email",
    remoteAddress: `10.${(ipSeq >> 8) & 255}.${ipSeq & 255}.${(process.pid % 200) + 1}`,
    payload: { name: "Pessoa Teste", email, password: "senha-forte-123" },
  });
  expect(res.statusCode, res.body).toBe(200);
  const sc = res.headers["set-cookie"];
  const cookie = (Array.isArray(sc) ? sc : [String(sc ?? "")]).map((c) => c.split(";")[0]).join("; ");
  return { cookie, userId: res.json().user.id as string, email };
}

let slugSeq = 0;
export const uniqueSlug = (prefix = "barbearia") => `${prefix}-${Date.now().toString(36)}-${slugSeq++}`;

export async function createOrg(app: FastifyInstance, cookie: string, slug = uniqueSlug()): Promise<{ id: string; slug: string }> {
  const res = await app.inject({ method: "POST", url: "/v1/organizations", headers: { cookie }, payload: { name: "Barbearia Teste", slug } });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}
