/**
 * Assinatura pelo Asaas (ADR-053): status e preço (base + por profissional), assinar (só o
 * dono, idempotente), webhook (token, reentrega), processamento no worker (ativa, atrasada com
 * carência, sem regredir), painel só leitura sem assinatura (P-12), valor acompanha a equipe.
 */
import { isValidCpfCnpj } from "@barber/shared";
import type { FastifyInstance } from "fastify";
import pg from "pg";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AsaasError, HttpAsaasClient, type AsaasClient, type AsaasPayment } from "../src/infra/billing/asaas.js";
import { processBillingEvent, syncBillingValues } from "../src/modules/billing/worker.js";
import { localDate } from "../src/modules/scheduling/time.js";
import { buildTestApp, createOrg, signUp } from "./app-helpers.js";
import { testUrls } from "./env.js";
import { superuserPool } from "./helpers.js";

class FakeAsaas implements AsaasClient {
  calls: { op: string; input: unknown }[] = [];
  fail: AsaasError | null = null;
  n = 0;
  async createCustomer(input: { name: string; cpfCnpj: string; email: string; externalReference: string }) {
    this.calls.push({ op: "customer", input });
    if (this.fail) throw this.fail;
    return { id: `cus_${++this.n}` };
  }
  async createSubscription(input: { customer: string; valueCents: number; nextDueDate: string; description: string; externalReference: string }) {
    this.calls.push({ op: "subscription", input });
    return { id: `sub_${Date.now()}_${++this.n}` };
  }
  async listSubscriptionPayments(id: string): Promise<AsaasPayment[]> {
    this.calls.push({ op: "payments", input: id });
    return [{ id: "pay_1", status: "PENDING", dueDate: "2027-01-01", invoiceUrl: `https://sandbox.asaas.com/i/${id}` }];
  }
  async updateSubscriptionValue(id: string, valueCents: number, description: string) {
    this.calls.push({ op: "update", input: { id, valueCents, description } });
  }
}

const TOKEN = "webhook-token-de-teste-com-mais-de-32-caracteres";
const ENV = { ASAAS_API_KEY: "$aact_hmlg_teste", BILLING_BASE_CENTS: "4990", BILLING_PER_BARBER_CENTS: "1990", ASAAS_WEBHOOK_TOKEN: TOKEN };
const CPF = "529.982.247-25";
let app: FastifyInstance;
let pool: pg.Pool;
let bare: FastifyInstance;
let barePool: pg.Pool;
let su: pg.Pool;
let worker: pg.Pool;
const fake = new FakeAsaas();
const log = pino({ level: "silent" });

const call = (cookie: string, method: "GET" | "POST", url: string, payload?: object, a = app) => a.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
const hook = (body: object, token: string | null = TOKEN, a = app) =>
  a.inject({ method: "POST", url: "/v1/webhooks/asaas", headers: token ? { "asaas-access-token": token } : {}, payload: body });
async function setup() {
  const owner = await signUp(app);
  const { id: orgId, slug } = await createOrg(app, owner.cookie);
  return { owner, orgId, slug };
}
const sub = async (orgId: string) => (await su.query(`select * from subscriptions where organization_id = $1`, [orgId])).rows[0];

beforeAll(async () => {
  ({ app, pool } = await buildTestApp({ asaas: fake }, ENV));
  ({ app: bare, pool: barePool } = await buildTestApp());
  su = superuserPool();
  worker = new pg.Pool({ connectionString: testUrls.worker, max: 3 });
});
afterAll(async () => {
  await app.close();
  await bare.close();
  await pool.end();
  await barePool.end();
  await worker.end();
  await su.end();
});

describe("status e preço", () => {
  it("teste grátis: dias restantes, acesso liberado, preço base + por profissional (mínimo 1)", async () => {
    const { owner, orgId } = await setup();
    let b = (await call(owner.cookie, "GET", `/v1/orgs/${orgId}/billing`)).json();
    expect(b).toMatchObject({ configured: true, status: "trialing", access: "ok", daysLeft: 14, subscribed: false, canManage: true });
    expect(b.price).toEqual({ baseCents: 4990, perBarberCents: 1990, barbers: 1, totalCents: 6980 });
    for (const n of ["João", "Pedro"]) await call(owner.cookie, "POST", `/v1/orgs/${orgId}/barbers`, { displayName: n });
    b = (await call(owner.cookie, "GET", `/v1/orgs/${orgId}/billing`)).json();
    expect(b.price).toMatchObject({ barbers: 2, totalCents: 8970 });
  });

  it("sem Asaas/preços configurados: 'em breve', sem preço; assinar → 503", async () => {
    const owner = await signUp(bare);
    const { id } = await createOrg(bare, owner.cookie);
    const b = (await call(owner.cookie, "GET", `/v1/orgs/${id}/billing`, undefined, bare)).json();
    expect(b).toMatchObject({ configured: false, price: null });
    const res = await call(owner.cookie, "POST", `/v1/orgs/${id}/billing/subscribe`, { cpfCnpj: CPF }, bare);
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe("BILLING_NOT_CONFIGURED");
  });
});

describe("assinar", () => {
  it("só o dono; CPF/CNPJ validado; cria cliente e assinatura vencendo no fim do teste; repetir não duplica", async () => {
    const { owner, orgId } = await setup();
    await call(owner.cookie, "POST", `/v1/orgs/${orgId}/barbers`, { displayName: "João" });
    const manager = await signUp(app);
    await su.query(`insert into organization_members (organization_id, user_id, role) values ($1, $2, 'manager')`, [orgId, manager.userId]);
    expect((await call(manager.cookie, "POST", `/v1/orgs/${orgId}/billing/subscribe`, { cpfCnpj: CPF })).statusCode).toBe(403);
    expect((await call(owner.cookie, "POST", `/v1/orgs/${orgId}/billing/subscribe`, { cpfCnpj: "111.111.111-11" })).statusCode).toBe(400);

    const before = fake.calls.length;
    const res = await call(owner.cookie, "POST", `/v1/orgs/${orgId}/billing/subscribe`, { cpfCnpj: CPF });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().invoiceUrl).toMatch(/^https:\/\/sandbox\.asaas\.com\/i\/sub_/);
    const mine = fake.calls.slice(before);
    expect(mine[0]).toMatchObject({ op: "customer", input: { cpfCnpj: "52998224725", email: owner.email, externalReference: orgId } });
    const s0 = await sub(orgId);
    expect(mine[1]).toMatchObject({
      op: "subscription",
      input: { valueCents: 6980, nextDueDate: localDate(new Date(s0.trial_ends_at).getTime(), "America/Sao_Paulo"), description: "Barber · 1 profissional", externalReference: orgId },
    });
    expect(s0).toMatchObject({ value_cents: 6980, quantity: 1, status: "trialing" });

    const again = await call(owner.cookie, "POST", `/v1/orgs/${orgId}/billing/subscribe`, { cpfCnpj: CPF });
    expect(again.json().invoiceUrl).toBe(res.json().invoiceUrl);
    expect(fake.calls.slice(before).filter((c) => c.op === "customer" || c.op === "subscription")).toHaveLength(2);
    const b = (await call(owner.cookie, "GET", `/v1/orgs/${orgId}/billing`)).json();
    expect(b).toMatchObject({ subscribed: true, invoiceUrl: res.json().invoiceUrl });
  });

  it("erro do Asaas: dado recusado → 400 com a mensagem; fora do ar → 502", async () => {
    const { owner, orgId } = await setup();
    fake.fail = new AsaasError(400, "O CPF/CNPJ informado é inválido.");
    let res = await call(owner.cookie, "POST", `/v1/orgs/${orgId}/billing/subscribe`, { cpfCnpj: CPF });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toBe("O CPF/CNPJ informado é inválido.");
    fake.fail = new AsaasError(503, "indisponível");
    res = await call(owner.cookie, "POST", `/v1/orgs/${orgId}/billing/subscribe`, { cpfCnpj: CPF });
    expect(res.statusCode).toBe(502);
    expect(res.json().error.code).toBe("BILLING_PROVIDER_ERROR");
    fake.fail = null;
  });
});

describe("webhook", () => {
  it("sem token ou token errado → 401; sem token configurado → 503; reentrega é ignorada", async () => {
    const id = `evt_${Date.now()}`;
    const body = { id, event: "PAYMENT_CREATED", payment: { id: "pay_x", subscription: "sub_x" } };
    expect((await hook(body, null)).statusCode).toBe(401);
    expect((await hook(body, "outro-token-qualquer-com-mais-de-32-caracteres")).statusCode).toBe(401);
    expect((await hook(body, TOKEN, bare)).statusCode).toBe(503);
    const first = await hook(body);
    expect(first.statusCode, first.body).toBe(200);
    expect((await hook(body)).statusCode).toBe(200);
    expect((await su.query(`select count(*)::int as n from billing_events where event_id = $1`, [id])).rows[0].n).toBe(1);
    expect((await su.query(`select count(*)::int as n from outbox_events where event_type = 'billing.asaas_event' and payload->>'billingEventId' = $1`, [id])).rows[0].n).toBe(1);
  });
});

describe("eventos no worker", () => {
  it("pago → ativa; vencido antigo não regride; novo vencido → atrasada com 7 dias de carência; pago de novo → ativa; removida → cancelada", async () => {
    const { owner, orgId } = await setup();
    await call(owner.cookie, "POST", `/v1/orgs/${orgId}/billing/subscribe`, { cpfCnpj: CPF });
    const asaasSub = (await sub(orgId)).asaas_subscription_id as string;
    let n = 0;
    const event = async (type: string, payment: object) => {
      const id = `evt_w_${Date.now()}_${n++}`;
      expect((await hook({ id, event: type, payment: { subscription: asaasSub, ...payment } })).statusCode).toBe(200);
      return processBillingEvent(worker, id, log);
    };
    expect(await event("PAYMENT_CONFIRMED", { id: "p1", dueDate: "2027-01-15", status: "CONFIRMED" })).toBe("active");
    let s = await sub(orgId);
    expect(s).toMatchObject({ status: "active", pending_invoice_url: null, grace_until: null });
    expect(localDate(new Date(s.current_period_end).getTime(), "UTC")).toBe("2027-02-15");
    expect(await event("PAYMENT_OVERDUE", { id: "p1", dueDate: "2027-01-15", status: "OVERDUE" })).toBe("ignored"); // fora de ordem
    expect((await sub(orgId)).status).toBe("active");
    expect(await event("PAYMENT_CREATED", { id: "p2", dueDate: "2027-02-15", status: "PENDING", invoiceUrl: "https://sandbox.asaas.com/i/p2" })).toBe("pending");
    expect(await event("PAYMENT_OVERDUE", { id: "p2", dueDate: "2027-02-15", status: "OVERDUE", invoiceUrl: "https://sandbox.asaas.com/i/p2" })).toBe("past_due");
    s = await sub(orgId);
    expect(s.status).toBe("past_due");
    expect(s.pending_invoice_url).toBe("https://sandbox.asaas.com/i/p2");
    expect(new Date(s.grace_until).toISOString().slice(0, 10)).toBe("2027-02-23");
    expect(await event("PAYMENT_RECEIVED", { id: "p2", dueDate: "2027-02-15", status: "RECEIVED" })).toBe("active");
    expect(await event("SUBSCRIPTION_DELETED", {})).toBe("canceled");
    expect((await sub(orgId)).status).toBe("canceled");
    const audits = await su.query(`select action from audit_logs where organization_id = $1 and action like 'billing.%' order by created_at`, [orgId]);
    expect(audits.rows.map((r) => r.action)).toEqual(["billing.subscribe", "billing.active", "billing.pending", "billing.past_due", "billing.active", "billing.canceled"]);
  });

  it("evento já processado não roda de novo; evento de assinatura desconhecida é marcado e ignorado", async () => {
    const id = `evt_unk_${Date.now()}`;
    await hook({ id, event: "PAYMENT_RECEIVED", payment: { subscription: "sub_desconhecida", dueDate: "2027-01-01" } });
    expect(await processBillingEvent(worker, id, log)).toBe("ignored");
    expect(await processBillingEvent(worker, id, log)).toBe("already");
  });
});

describe("sem assinatura válida (P-12)", () => {
  it("teste vencido: página sai do ar, painel só leitura (402), assinatura continua acessível", async () => {
    const { owner, orgId, slug } = await setup();
    await su.query(`update organizations set is_published = true where id = $1`, [orgId]);
    expect((await app.inject({ url: `/v1/public/orgs/${slug}` })).statusCode).toBe(200);
    await su.query(`update subscriptions set trial_ends_at = now() - interval '1 day' where organization_id = $1`, [orgId]);
    const b = (await call(owner.cookie, "GET", `/v1/orgs/${orgId}/billing`)).json();
    expect(b).toMatchObject({ access: "blocked", daysLeft: 0 });
    const write = await call(owner.cookie, "POST", `/v1/orgs/${orgId}/services`, { name: "Corte", durationMinutes: 30, priceCents: 4500 });
    expect(write.statusCode).toBe(402);
    expect(write.json().error.code).toBe("SUBSCRIPTION_REQUIRED");
    expect((await call(owner.cookie, "GET", `/v1/orgs/${orgId}/services`)).statusCode).toBe(200);
    expect((await app.inject({ url: `/v1/public/orgs/${slug}` })).statusCode).toBe(404);
    expect((await call(owner.cookie, "POST", `/v1/orgs/${orgId}/billing/subscribe`, { cpfCnpj: CPF })).statusCode).toBe(200);
  });

  it("atrasada dentro da carência continua liberada; depois bloqueia", async () => {
    const { owner, orgId } = await setup();
    await su.query(`update subscriptions set status = 'past_due', grace_until = now() + interval '2 days' where organization_id = $1`, [orgId]);
    expect((await call(owner.cookie, "POST", `/v1/orgs/${orgId}/barbers`, { displayName: "Ana" })).statusCode).toBe(201);
    await su.query(`update subscriptions set grace_until = now() - interval '1 minute' where organization_id = $1`, [orgId]);
    expect((await call(owner.cookie, "POST", `/v1/orgs/${orgId}/barbers`, { displayName: "Bia" })).statusCode).toBe(402);
  });
});

describe("valor acompanha a equipe", () => {
  it("atualiza no Asaas quando muda o número de profissionais ativos; sem mudança, não chama", async () => {
    const { owner, orgId } = await setup();
    await call(owner.cookie, "POST", `/v1/orgs/${orgId}/billing/subscribe`, { cpfCnpj: CPF });
    const subId = (await sub(orgId)).asaas_subscription_id;
    await call(owner.cookie, "POST", `/v1/orgs/${orgId}/barbers`, { displayName: "João" });
    await call(owner.cookie, "POST", `/v1/orgs/${orgId}/barbers`, { displayName: "Pedro" });
    const cfg = { baseCents: 4990, perBarberCents: 1990 };
    await syncBillingValues(worker, fake, cfg, log);
    const upd = fake.calls.filter((c) => c.op === "update" && (c.input as { id: string }).id === subId);
    expect(upd).toEqual([{ op: "update", input: { id: subId, valueCents: 8970, description: "Barber · 2 profissionais" } }]);
    expect(await sub(orgId)).toMatchObject({ value_cents: 8970, quantity: 2 });
    await syncBillingValues(worker, fake, cfg, log);
    expect(fake.calls.filter((c) => c.op === "update" && (c.input as { id: string }).id === subId)).toHaveLength(1);
  });
});

describe("unidades", () => {
  it("CPF e CNPJ com dígitos verificadores", () => {
    expect(isValidCpfCnpj("529.982.247-25")).toBe(true);
    expect(isValidCpfCnpj("529.982.247-24")).toBe(false);
    expect(isValidCpfCnpj("111.111.111-11")).toBe(false);
    expect(isValidCpfCnpj("11.222.333/0001-81")).toBe(true);
    expect(isValidCpfCnpj("11.222.333/0001-80")).toBe(false);
    expect(isValidCpfCnpj("123")).toBe(false);
  });

  it("cliente HTTP do Asaas: base do sandbox, cabeçalhos, valor em reais e erro com a descrição", async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const ok = (async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return new Response(JSON.stringify({ id: "sub_1" }), { status: 200 });
    }) as typeof fetch;
    await new HttpAsaasClient("$aact_hmlg_k", "sandbox", ok).createSubscription({ customer: "cus_1", valueCents: 8970, nextDueDate: "2027-01-15", description: "d", externalReference: "o" });
    expect(seen[0]!.url).toBe("https://api-sandbox.asaas.com/v3/subscriptions");
    const h = seen[0]!.init.headers as Record<string, string>;
    expect(h.access_token).toBe("$aact_hmlg_k");
    expect(h["user-agent"]).toMatch(/^Barber\//);
    expect(JSON.parse(String(seen[0]!.init.body))).toMatchObject({ value: 89.7, billingType: "UNDEFINED", cycle: "MONTHLY" });
    const bad = (async () => new Response(JSON.stringify({ errors: [{ code: "invalid_cpfCnpj", description: "CPF inválido" }] }), { status: 400 })) as unknown as typeof fetch;
    await expect(new HttpAsaasClient("k", "production", bad).createCustomer({ name: "a", cpfCnpj: "1", email: "a@b.c", externalReference: "x" })).rejects.toMatchObject({ status: 400, message: "CPF inválido" });
  });
});
