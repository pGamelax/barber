/**
 * Fase 2, entrega 1: dados, regras de agendamento e permissões da barbearia.
 * Aceite: autorização por função (MANAGER não faz o que é exclusivo do OWNER), isolamento,
 * validação, auditoria.
 */
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildTestApp, createOrg, signUp, uniqueSlug } from "./app-helpers.js";
import { superuserPool } from "./helpers.js";

let app: FastifyInstance;
let pool: pg.Pool;
let su: pg.Pool;
let owner: { cookie: string; userId: string };
let orgId: string;

beforeAll(async () => {
  ({ app, pool } = await buildTestApp());
  su = superuserPool();
  owner = await signUp(app);
  orgId = (await createOrg(app, owner.cookie)).id;
});

afterAll(async () => {
  await app.close();
  await pool.end();
  await su.end();
});

const patch = (cookie: string, payload: unknown, id = orgId) =>
  app.inject({ method: "PATCH", url: `/v1/orgs/${id}`, headers: { cookie }, payload: payload as object });

async function member(role: "manager" | "barber") {
  const u = await signUp(app);
  await su.query(`insert into organization_members (organization_id, user_id, role) values ($1, $2, $3)`, [orgId, u.userId, role]);
  return u;
}

describe("leitura", () => {
  it("dono vê dados completos, regras padrão e a própria função", async () => {
    const res = await app.inject({ url: `/v1/orgs/${orgId}`, headers: { cookie: owner.cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      id: orgId,
      timezone: "America/Sao_Paulo",
      country: "BR",
      myRole: "owner",
      bookingRules: {
        bookingSlotIntervalMinutes: 15,
        minBookingNoticeMinutes: 60,
        maxBookingDaysAhead: 30,
        cancellationWindowMinutes: 120,
        autoConfirmAppointments: true,
      },
      permissions: { managersCanManageStaff: true, barbersCanManageOwnAvailability: true, barbersCanBlockTime: true },
    });
  });

  it("gerente e barbeiro leem (para o app mostrar só leitura)", async () => {
    for (const role of ["manager", "barber"] as const) {
      const u = await member(role);
      const res = await app.inject({ url: `/v1/orgs/${orgId}`, headers: { cookie: u.cookie } });
      expect(res.statusCode).toBe(200);
      expect(res.json().myRole).toBe(role);
    }
  });
});

describe("edição pelo proprietário", () => {
  it("altera dados, endereço, regras e permissões; normaliza CEP e textos vazios", async () => {
    const res = await patch(owner.cookie, {
      name: "Barbearia Central",
      description: "Cortes clássicos desde 1998.",
      phone: "+5511988887777",
      email: "contato@central.com.br",
      addressLine: "Rua Augusta",
      addressNumber: "1500",
      addressComplement: "",
      district: "Consolação",
      city: "São Paulo",
      state: "SP",
      postalCode: "01310-100",
      bookingSlotIntervalMinutes: 30,
      minBookingNoticeMinutes: 120,
      maxBookingDaysAhead: 60,
      cancellationWindowMinutes: 1440,
      autoConfirmAppointments: false,
      barbersCanBlockTime: false,
    });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({
      name: "Barbearia Central",
      postalCode: "01310100",
      addressComplement: null,
      state: "SP",
      bookingRules: { bookingSlotIntervalMinutes: 30, minBookingNoticeMinutes: 120, maxBookingDaysAhead: 60, cancellationWindowMinutes: 1440, autoConfirmAppointments: false },
      permissions: { barbersCanBlockTime: false, managersCanManageStaff: true },
    });
    const again = await app.inject({ url: `/v1/orgs/${orgId}`, headers: { cookie: owner.cookie } });
    expect(again.json().city).toBe("São Paulo");
  });

  it("auditoria registra os campos alterados (sem os valores)", async () => {
    await patch(owner.cookie, { description: "Nova descrição", minBookingNoticeMinutes: 30 });
    const { rows } = await su.query(
      `select metadata from audit_logs where organization_id = $1 and action = 'organization.update' order by id desc limit 1`,
      [orgId],
    );
    expect(rows[0].metadata.changed.sort()).toEqual(["description", "minBookingNoticeMinutes"]);
    expect(JSON.stringify(rows[0].metadata)).not.toContain("Nova descrição");
  });

  it("enviar os mesmos valores não gera auditoria", async () => {
    const before = await su.query(`select count(*)::int n from audit_logs where organization_id = $1`, [orgId]);
    const res = await patch(owner.cookie, { name: "Barbearia Central" });
    expect(res.statusCode).toBe(200);
    const after = await su.query(`select count(*)::int n from audit_logs where organization_id = $1`, [orgId]);
    expect(after.rows[0].n).toBe(before.rows[0].n);
  });

  it("troca do endereço do link: audita origem e destino; endereço de outra barbearia → 409", async () => {
    const other = await signUp(app);
    const taken = (await createOrg(app, other.cookie)).slug;
    const dup = await patch(owner.cookie, { slug: taken });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.code).toBe("SLUG_TAKEN");

    const newSlug = uniqueSlug("central");
    const ok = await patch(owner.cookie, { slug: newSlug });
    expect(ok.statusCode).toBe(200);
    const { rows } = await su.query(
      `select metadata from audit_logs where organization_id = $1 and metadata ? 'slugTo' order by id desc limit 1`,
      [orgId],
    );
    expect(rows[0].metadata.slugTo).toBe(newSlug);
  });

  it.each([
    ["campo desconhecido", { status: "suspended" }],
    ["corpo vazio", {}],
    ["fuso inexistente", { timezone: "Marte/Olympus" }],
    ["intervalo fora do passo de 5", { bookingSlotIntervalMinutes: 7 }],
    ["antecedência negativa", { minBookingNoticeMinutes: -10 }],
    ["UF inexistente", { state: "XX" }],
    ["CEP curto", { postalCode: "0131" }],
    ["telefone sem +55", { phone: "11988887777" }],
    ["endereço reservado", { slug: "admin" }],
    ["publicar por aqui não é permitido", { isPublished: true }],
  ])("recusa %s (400)", async (_label, payload) => {
    const res = await patch(owner.cookie, payload);
    expect(res.statusCode, res.body).toBe(400);
    expect(res.json().error.code).toBe("VALIDATION_ERROR");
  });
});

describe("autorização", () => {
  it("gerente e barbeiro não editam (403)", async () => {
    for (const role of ["manager", "barber"] as const) {
      const u = await member(role);
      const res = await patch(u.cookie, { name: "Tomada" });
      expect(res.statusCode).toBe(403);
    }
    const res = await app.inject({ url: `/v1/orgs/${orgId}`, headers: { cookie: owner.cookie } });
    expect(res.json().name).not.toBe("Tomada");
  });

  it("dono de outra barbearia recebe 404; sem login, 401", async () => {
    const outsider = await signUp(app);
    await createOrg(app, outsider.cookie);
    expect((await patch(outsider.cookie, { name: "Invasão" })).statusCode).toBe(404);
    expect((await app.inject({ url: `/v1/orgs/${orgId}`, headers: { cookie: outsider.cookie } })).statusCode).toBe(404);
    expect((await app.inject({ method: "PATCH", url: `/v1/orgs/${orgId}`, payload: { name: "x" } })).statusCode).toBe(401);
  });
});
