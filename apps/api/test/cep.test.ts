/** Busca de CEP: provedores, reserva, cache, erros e rota. Sem internet: respostas simuladas. */
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CepService, CepUnavailableError, brasilApi, viaCep } from "../src/modules/address/cep.js";
import { buildTestApp, signUp } from "./app-helpers.js";

type Route = (url: string) => { status: number; body?: unknown } | "network-error";

function fakeFetch(route: Route) {
  return vi.fn(async (input: string | URL | Request) => {
    const r = route(String(input));
    if (r === "network-error") throw new TypeError("fetch failed");
    return new Response(r.body === undefined ? "" : JSON.stringify(r.body), { status: r.status });
  }) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

const VIACEP_OK = { cep: "01310-100", logradouro: "Avenida Paulista", bairro: "Bela Vista", localidade: "São Paulo", uf: "SP" };
const BRASILAPI_OK = { cep: "01310100", street: "Avenida Paulista", neighborhood: "Bela Vista", city: "São Paulo", state: "SP" };
const EXPECTED = { cep: "01310-100", street: "Avenida Paulista", district: "Bela Vista", city: "São Paulo", state: "SP" };

describe("CepService", () => {
  it("usa o ViaCEP e normaliza os campos", async () => {
    const f = fakeFetch((u) => (u.includes("viacep") ? { status: 200, body: VIACEP_OK } : { status: 500 }));
    await expect(new CepService([viaCep, brasilApi], f).lookup("01310100")).resolves.toEqual({ found: true, address: EXPECTED });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("ViaCEP fora do ar → usa a BrasilAPI", async () => {
    for (const viaFailure of ["network-error", { status: 503 }] as const) {
      const f = fakeFetch((u) => (u.includes("viacep") ? viaFailure : { status: 200, body: BRASILAPI_OK }));
      await expect(new CepService([viaCep, brasilApi], f).lookup("01310100")).resolves.toEqual({ found: true, address: EXPECTED });
    }
  });

  it("ViaCEP não conhece o CEP (base desatualizada) → confirma na BrasilAPI", async () => {
    const f = fakeFetch((u) => (u.includes("viacep") ? { status: 200, body: { erro: "true" } } : { status: 200, body: BRASILAPI_OK }));
    await expect(new CepService([viaCep, brasilApi], f).lookup("01310100")).resolves.toMatchObject({ found: true });
  });

  it("os dois dizem que não existe → não encontrado", async () => {
    const f = fakeFetch((u) => (u.includes("viacep") ? { status: 200, body: { erro: true } } : { status: 404, body: { message: "not found" } }));
    await expect(new CepService([viaCep, brasilApi], f).lookup("99999999")).resolves.toEqual({ found: false });
  });

  it("os dois fora do ar → CepUnavailableError (e não fica em cache)", async () => {
    let up = false;
    const f = fakeFetch(() => (up ? { status: 200, body: VIACEP_OK } : "network-error"));
    const svc = new CepService([viaCep, brasilApi], f);
    await expect(svc.lookup("01310100")).rejects.toBeInstanceOf(CepUnavailableError);
    up = true;
    await expect(svc.lookup("01310100")).resolves.toMatchObject({ found: true });
  });

  it("resposta em formato inesperado conta como falha do serviço", async () => {
    const f = fakeFetch((u) => (u.includes("viacep") ? { status: 200, body: { foo: 1 } } : { status: 200, body: BRASILAPI_OK }));
    await expect(new CepService([viaCep, brasilApi], f).lookup("01310100")).resolves.toMatchObject({ found: true });
  });

  it("cache: segunda busca do mesmo CEP não chama os serviços; expira em 24 h", async () => {
    let now = 1_000_000;
    const f = fakeFetch(() => ({ status: 200, body: VIACEP_OK }));
    const svc = new CepService([viaCep, brasilApi], f, () => now);
    await svc.lookup("01310100");
    await svc.lookup("01310100");
    expect(f).toHaveBeenCalledTimes(1);
    now += 25 * 60 * 60 * 1000;
    await svc.lookup("01310100");
    expect(f).toHaveBeenCalledTimes(2);
  });
});

describe("GET /v1/cep/:cep", () => {
  let app: FastifyInstance;
  let pool: pg.Pool;
  let cookie: string;
  let mode: "ok" | "missing" | "down" = "ok";

  beforeAll(async () => {
    const f = fakeFetch(() => (mode === "ok" ? { status: 200, body: BRASILAPI_OK } : mode === "missing" ? { status: 404 } : "network-error"));
    // Só a BrasilAPI aqui, para o 404 significar "não existe".
    ({ app, pool } = await buildTestApp({ cep: new CepService([brasilApi], f) }));
    cookie = (await signUp(app)).cookie;
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it("exige login", async () => {
    expect((await app.inject({ url: "/v1/cep/01310100" })).statusCode).toBe(401);
  });

  it("aceita CEP com ou sem hífen e devolve o endereço", async () => {
    mode = "ok";
    const res = await app.inject({ url: "/v1/cep/01310-100", headers: { cookie } });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ city: "São Paulo", state: "SP" });
  });

  it("formato inválido → 400; inexistente → 404 CEP_NOT_FOUND; serviços fora → 503", async () => {
    expect((await app.inject({ url: "/v1/cep/123", headers: { cookie } })).statusCode).toBe(400);
    mode = "missing";
    const missing = await app.inject({ url: "/v1/cep/99999999", headers: { cookie } });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe("CEP_NOT_FOUND");
    mode = "down";
    const down = await app.inject({ url: "/v1/cep/88888888", headers: { cookie } });
    expect(down.statusCode).toBe(503);
    expect(down.json().error.code).toBe("CEP_SERVICE_UNAVAILABLE");
  });

  it("limite de 30 buscas por minuto", async () => {
    mode = "ok";
    const statuses: number[] = [];
    for (let i = 0; i < 35; i++) {
      statuses.push((await app.inject({ url: "/v1/cep/01310100", headers: { cookie }, remoteAddress: "10.99.0.1" })).statusCode);
    }
    expect(statuses.filter((s) => s === 200).length).toBe(30);
    expect(statuses).toContain(429);
  });
});
