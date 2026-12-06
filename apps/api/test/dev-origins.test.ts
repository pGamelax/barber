/** Desenvolvimento no celular: origens da rede local aceitas fora de produção (dev-origins.ts). */
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { trustedOriginsFor } from "../src/auth/auth.js";
import { isDevLanOrigin } from "../src/auth/dev-origins.js";
import { buildTestApp } from "./app-helpers.js";

describe("isDevLanOrigin", () => {
  it.each([
    "exp://192.168.0.10:8081",
    "exp://10.0.0.5:8081",
    "exp://172.20.1.2:8081",
    "http://192.168.1.50:8081",
    "http://localhost:8081",
  ])("aceita %s", (o) => expect(isDevLanOrigin(o)).toBe(true));

  it.each([
    "exp://8.8.8.8:8081",
    "http://172.32.0.1:8081",
    "https://192.168.0.10:8081",
    "http://192.168.0.10.evil.com",
    "http://evil.com",
    "barber://",
    "",
    null,
    "não é url",
  ])("recusa %s", (o) => expect(isDevLanOrigin(o as string | null)).toBe(false));
});

describe("API em desenvolvimento", () => {
  let app: FastifyInstance;
  let pool: pg.Pool;
  beforeAll(async () => {
    ({ app, pool } = await buildTestApp());
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it("CORS libera o app aberto pelo IP da rede local, e só ele", async () => {
    const lan = await app.inject({
      method: "OPTIONS",
      url: "/v1/me/contexts",
      headers: { origin: "http://192.168.0.10:8081", "access-control-request-method": "GET" },
    });
    expect(lan.headers["access-control-allow-origin"]).toBe("http://192.168.0.10:8081");
    const outside = await app.inject({
      method: "OPTIONS",
      url: "/v1/me/contexts",
      headers: { origin: "https://evil.com", "access-control-request-method": "GET" },
    });
    expect(outside.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("Better Auth confia no Expo Go da rede local só fora de produção", async () => {
    const list = ["http://localhost:8081", "barber://"];
    const req = (origin: string) => new Request("http://localhost:3333/v1/auth/sign-in/email", { headers: { origin } });
    const dev = trustedOriginsFor({ NODE_ENV: "development", TRUSTED_ORIGINS: list });
    if (typeof dev !== "function") throw new Error("em desenvolvimento a lista deveria ser dinâmica");
    expect(await dev(req("exp://192.168.0.10:8081"))).toEqual([...list, "exp://192.168.0.10:8081"]);
    expect(await dev(req("exp://8.8.8.8:8081"))).toEqual(list);
    expect(await dev(new Request("http://x/", { headers: { "expo-origin": "exp://10.0.0.7:8081" } }))).toContain("exp://10.0.0.7:8081");
    // Link de confirmação de e-mail (navegação, sem Origin): vale o destino de volta.
    const verify = new Request("http://localhost:3333/v1/auth/verify-email?token=x&callbackURL=http%3A%2F%2Flocalhost%3A8082%2Fentrar%3Fverificado%3D1");
    expect(await dev(verify)).toContain("http://localhost:8082");
    const evil = new Request("http://localhost:3333/v1/auth/verify-email?token=x&callbackURL=https%3A%2F%2Fevil.com%2F");
    expect(await dev(evil)).toEqual(list);
    expect(trustedOriginsFor({ NODE_ENV: "production", TRUSTED_ORIGINS: list })).toEqual(list);
  });
});
