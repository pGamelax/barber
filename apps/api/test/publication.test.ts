/**
 * Publicação da página de agendamento (ADR-048): checklist, bloqueio quando falta algo
 * obrigatório, só o dono publica, despublicar sempre pode; link compartilhado com prévia.
 */
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildTestApp, createOrg, signUp } from "./app-helpers.js";
import { superuserPool } from "./helpers.js";

let app: FastifyInstance;
let pool: pg.Pool;
let su: pg.Pool;
let owner: { cookie: string; userId: string };
let orgId: string;
let slug: string;

const staff = (
  method: "GET" | "POST" | "PUT" | "PATCH",
  path: string,
  payload?: object,
  cookie = owner.cookie,
) =>
  app.inject({
    method,
    url: `/v1/orgs/${orgId}${path}`,
    headers: { cookie },
    ...(payload ? { payload } : {}),
  });
const publication = async () => {
  const res = await staff("GET", "/publication");
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as {
    isPublished: boolean;
    ready: boolean;
    slug: string;
    checks: { key: string; ok: boolean; required: boolean }[];
  };
};
const ok = (p: Awaited<ReturnType<typeof publication>>) =>
  Object.fromEntries(p.checks.map((c) => [c.key, c.ok]));
const publish = (published: boolean, cookie?: string) =>
  staff("PUT", "/publication", { published }, cookie);

beforeAll(async () => {
  ({ app, pool } = await buildTestApp());
  su = superuserPool();
  owner = await signUp(app);
  ({ id: orgId, slug } = await createOrg(app, owner.cookie));
});
afterAll(async () => {
  await app.close();
  await pool.end();
  await su.end();
});

describe("publicar a página", () => {
  it("barbearia nova não está pronta: publicar → 409 com o que falta", async () => {
    const p = await publication();
    expect(p).toMatchObject({ isPublished: false, ready: false, slug });
    expect(ok(p)).toEqual({
      address: false,
      services: false,
      barbers: false,
      business_hours: false,
      location: false,
    });
    expect(p.checks.find((c) => c.key === "location")?.required).toBe(false);

    const res = await publish(true);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({
      error: {
        code: "PUBLISH_NOT_READY",
        details: {
          missing: ["address", "services", "barbers", "business_hours"],
        },
      },
    });
    expect((await publication()).isPublished).toBe(false);
  });

  it("profissional que não aceita agendamento online, ou sem serviço ativo, não conta", async () => {
    const svc = (
      await staff("POST", "/services", {
        name: "Corte",
        durationMinutes: 30,
        priceCents: 4500,
      })
    ).json().id as string;
    const b = (
      await staff("POST", "/barbers", {
        displayName: "João",
        serviceIds: [svc],
      })
    ).json().id as string;
    await su.query(
      `update barbers set accepts_online_booking = false where id = $1`,
      [b],
    );
    expect(ok(await publication())).toMatchObject({
      services: true,
      barbers: false,
    });
    await su.query(
      `update barbers set accepts_online_booking = true where id = $1`,
      [b],
    );
    expect(ok(await publication()).barbers).toBe(true);
  });

  it("com endereço e horários fica pronta (localização é só aviso); só o dono publica", async () => {
    expect(
      (
        await staff("PATCH", "", {
          addressLine: "Rua Augusta",
          addressNumber: "100",
          city: "São Paulo",
          state: "SP",
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await staff("PUT", "/business-hours", {
          ranges: [{ weekday: 1, start: "09:00", end: "18:00" }],
        })
      ).statusCode,
    ).toBe(204);
    const p = await publication();
    expect(p.ready).toBe(true);
    expect(ok(p).location).toBe(false);

    const stranger = await signUp(app);
    expect(
      (await publish(true, stranger.cookie)).statusCode,
    ).toBeGreaterThanOrEqual(403);
    expect(
      (await staff("GET", "/publication", undefined, stranger.cookie))
        .statusCode,
    ).toBeGreaterThanOrEqual(403);

    expect(
      (await app.inject({ url: `/v1/public/orgs/${slug}` })).statusCode,
    ).toBe(404);
    const res = await publish(true);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().isPublished).toBe(true);
    expect(
      (await app.inject({ url: `/v1/public/orgs/${slug}` })).statusCode,
    ).toBe(200);
    expect((await publish(true)).statusCode).toBe(200); // repetir não faz mal
    const audit = await su.query(
      `select action from audit_logs where organization_id = $1 and action like 'organization.%publish'`,
      [orgId],
    );
    expect(audit.rows.map((r) => r.action)).toEqual(["organization.publish"]);
  });

  it("tirar do ar sempre pode, mesmo se a configuração ficou incompleta", async () => {
    await su.query(
      `update services set is_active = false where organization_id = $1`,
      [orgId],
    );
    expect((await publication()).ready).toBe(false);
    const res = await publish(false);
    expect(res.statusCode).toBe(200);
    expect(res.json().isPublished).toBe(false);
    expect(
      (await app.inject({ url: `/v1/public/orgs/${slug}` })).statusCode,
    ).toBe(404);
    expect((await publish(true)).statusCode).toBe(409);
    await su.query(
      `update services set is_active = true where organization_id = $1`,
      [orgId],
    );
    expect((await publish(true)).statusCode).toBe(200);
  });
});

describe("link compartilhado /s/:slug", () => {
  it("prévia (Open Graph) com nome escapado e leva ao app do cliente", async () => {
    await su.query(
      `update organizations set name = $2, district = 'Consolação' where id = $1`,
      [orgId, `Navalha "<script>alert(1)</script>"`],
    );
    const res = await app.inject({ url: `/s/${slug}` });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("text/html");
    expect(res.headers["content-security-policy"]).toContain(
      "default-src 'none'",
    );
    expect(res.body).not.toContain("<script>");
    expect(res.body).toContain(
      `<meta property="og:title" content="Navalha &quot;&lt;script&gt;alert(1)&lt;/script&gt;&quot;">`,
    );
    expect(res.body).toContain(
      "Agende seu horário online · Consolação, São Paulo. A partir de R$",
    );
    expect(res.body).toContain(`url=http://localhost:8082/b/${slug}"`);
  });

  it("em desenvolvimento, pelo IP da rede local, leva ao app no mesmo IP (celular)", async () => {
    const res = await app.inject({
      url: `/s/${slug}`,
      headers: { host: "192.168.0.20:3333" },
    });
    expect(res.body).toContain(`url=http://192.168.0.20:8082/b/${slug}"`);
  });

  it("barbearia fora do ar ou inexistente → 404 sem dados", async () => {
    expect(
      (await app.inject({ url: `/s/nao-existe-${Date.now()}` })).statusCode,
    ).toBe(404);
    await publish(false);
    const res = await app.inject({ url: `/s/${slug}` });
    expect(res.statusCode).toBe(404);
    expect(res.body).not.toContain("Navalha");
  });
});
