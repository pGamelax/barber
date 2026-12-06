/**
 * Barbearias perto do cliente (ADR-047): só publicadas e com localização, dentro do raio,
 * da mais perto para a mais longe; localização da barbearia pela gestão; CEP → coordenadas.
 */
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CepService } from "../src/modules/address/cep.js";
import { buildTestApp, createOrg, signUp } from "./app-helpers.js";
import { superuserPool } from "./helpers.js";

let app: FastifyInstance;
let pool: pg.Pool;
let su: pg.Pool;
let owner: { cookie: string };
// Praça da Sé (SP) e arredores.
const SE = { lat: -23.5505, lng: -46.6333 };
const IBIRAPUERA = { lat: -23.5874, lng: -46.6576 }; // ~4,8 km da Sé
const PERTO = { lat: -23.5512, lng: -46.6341 }; // cliente a ~100 m da Sé
const slugs: Record<string, string> = {};

async function shop(name: string, at: { lat: number; lng: number } | null, published: boolean, prices: number[] = []) {
  const o = await createOrg(app, owner.cookie);
  slugs[name] = o.slug;
  await su.query(`update organizations set name = $2, is_published = $3, latitude = $4, longitude = $5, district = 'Centro', city = 'São Paulo', state = 'SP' where id = $1`, [
    o.id,
    name,
    published,
    at?.lat ?? null,
    at?.lng ?? null,
  ]);
  for (const [i, p] of prices.entries()) {
    await app.inject({ method: "POST", url: `/v1/orgs/${o.id}/services`, headers: { cookie: owner.cookie }, payload: { name: `Serviço ${i}`, durationMinutes: 30, priceCents: p } });
  }
  return o.id;
}
const nearby = async (q: string) => {
  const res = await app.inject({ url: `/v1/public/orgs/nearby?${q}` });
  return res;
};

beforeAll(async () => {
  ({ app, pool } = await buildTestApp());
  su = superuserPool();
  owner = await signUp(app);
  await shop("Sé Barbearia", SE, true, [4500, 3000]);
  await shop("Ibirapuera Cortes", IBIRAPUERA, true, [6000]);
  await shop("Escondida", SE, false, [1000]);
  await shop("Sem Mapa", null, true, [1000]);
});
afterAll(async () => {
  await app.close();
  await pool.end();
  await su.end();
});

describe("perto de você", () => {
  it("dentro do raio, da mais perto para a mais longe; só publicadas e com localização", async () => {
    const one = await nearby(`lat=${PERTO.lat}&lng=${PERTO.lng}&radiusKm=1`);
    expect(one.statusCode, one.body).toBe(200);
    const names1 = one.json().items.map((i: { name: string }) => i.name);
    expect(names1).toContain("Sé Barbearia");
    expect(names1).not.toContain("Ibirapuera Cortes");
    expect(names1).not.toContain("Escondida");
    expect(names1).not.toContain("Sem Mapa");

    const items = (await nearby(`lat=${PERTO.lat}&lng=${PERTO.lng}&radiusKm=10`)).json().items.filter((i: { slug: string }) => Object.values(slugs).includes(i.slug));
    expect(items.map((i: { name: string }) => i.name)).toEqual(["Sé Barbearia", "Ibirapuera Cortes"]);
    expect(items[0]).toMatchObject({ slug: slugs["Sé Barbearia"], district: "Centro", city: "São Paulo", priceFromCents: 3000 });
    expect(items[0].distanceKm).toBeLessThan(0.3);
    expect(items[1].distanceKm).toBeGreaterThan(4);
    expect(items[1].distanceKm).toBeLessThan(5.5);
    expect(Object.keys(items[0]).sort()).toEqual(["city", "distanceKm", "district", "name", "priceFromCents", "slug", "state"]);
  });

  it("raio padrão de 5 km; raio e coordenadas fora do permitido → 400", async () => {
    expect((await nearby(`lat=${PERTO.lat}&lng=${PERTO.lng}`)).statusCode).toBe(200);
    expect((await nearby(`lat=${PERTO.lat}&lng=${PERTO.lng}&radiusKm=500`)).statusCode).toBe(400);
    expect((await nearby(`lat=200&lng=0`)).statusCode).toBe(400);
    expect((await nearby(`lng=0`)).statusCode).toBe(400);
  });

  it("'nearby' não pode ser endereço de barbearia", async () => {
    const res = await app.inject({ method: "POST", url: "/v1/organizations", headers: { cookie: owner.cookie }, payload: { name: "Nearby", slug: "nearby" } });
    expect(res.statusCode).toBe(400);
  });
});

describe("localização da barbearia pela gestão", () => {
  it("dono grava latitude e longitude juntas; só uma → 400; limpar tira da busca", async () => {
    const o = await createOrg(app, owner.cookie);
    const patch = (payload: object) => app.inject({ method: "PATCH", url: `/v1/orgs/${o.id}`, headers: { cookie: owner.cookie }, payload });
    expect((await patch({ latitude: -23.5 })).statusCode).toBe(400);
    expect((await patch({ latitude: -23.56, longitude: -46.64 })).statusCode).toBe(200);
    const details = (await app.inject({ url: `/v1/orgs/${o.id}`, headers: { cookie: owner.cookie } })).json();
    expect(details).toMatchObject({ latitude: -23.56, longitude: -46.64 });
    expect((await patch({ latitude: 95, longitude: 0 })).statusCode).toBe(400);
    expect((await patch({ latitude: null, longitude: null })).statusCode).toBe(200);
  });
});

describe("CEP → coordenadas (BrasilAPI v2)", () => {
  const fake = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

  it("com coordenadas devolve; sem coordenadas devolve nulo; falha do serviço lança", async () => {
    const ok = new CepService(undefined, fake(200, { city: "São Paulo", state: "SP", location: { coordinates: { latitude: "-23.5613", longitude: "-46.6565" } } }));
    expect(await ok.locate("01310100")).toEqual({ cep: "01310-100", city: "São Paulo", state: "SP", latitude: -23.5613, longitude: -46.6565 });
    const empty = new CepService(undefined, fake(200, { city: "Blumenau", state: "SC", location: { type: "Point", coordinates: {} } }));
    expect(await empty.locate("89010025")).toBeNull();
    const down = new CepService(undefined, fake(500, {}));
    await expect(down.locate("01310100")).rejects.toThrow();
  });
});
