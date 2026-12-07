import { and, count, desc, eq } from "drizzle-orm";
import { ErrorCode, type BillingOutput, type OrgRole } from "@barber/shared";
import type { Env } from "../../config/env.js";
import { AsaasError, type AsaasClient } from "../../infra/billing/asaas.js";
import type { Database } from "../../infra/db/client.js";
import { withDbContext, type Tx } from "../../infra/db/context.js";
import { auditLogs, barbers, organizations, subscriptions } from "../../infra/db/schema/index.js";
import { AppError, errors } from "../../shared/errors.js";
import { localDate } from "../scheduling/index.js";
import { describe, priceOf, subscriptionAccess } from "./access.js";

type Ctx = { orgId: string; userId: string; role: OrgRole; email: string };
const DAY = 86_400_000;

export function billingConfig(env: Env) {
  if (!env.ASAAS_API_KEY || env.BILLING_BASE_CENTS === undefined || env.BILLING_PER_BARBER_CENTS === undefined) return null;
  return { baseCents: env.BILLING_BASE_CENTS, perBarberCents: env.BILLING_PER_BARBER_CENTS };
}

async function current(tx: Tx, orgId: string, lock = false) {
  const q = tx.select().from(subscriptions).where(eq(subscriptions.organizationId, orgId)).orderBy(desc(subscriptions.createdAt)).limit(1);
  const [s] = lock ? await q.for("update") : await q;
  if (!s) throw errors.notFound("Assinatura não encontrada");
  return s;
}

async function activeBarbers(tx: Tx, orgId: string) {
  const [r] = await tx.select({ n: count() }).from(barbers).where(and(eq(barbers.organizationId, orgId), eq(barbers.isActive, true)));
  return Number(r?.n ?? 0);
}

export async function getBilling(db: Database, env: Env, ctx: Ctx): Promise<BillingOutput> {
  const cfg = billingConfig(env);
  return withDbContext(db, { scope: "tenant", orgId: ctx.orgId, userId: ctx.userId }, async (tx) => {
    const s = await current(tx, ctx.orgId);
    const n = await activeBarbers(tx, ctx.orgId);
    const now = Date.now();
    return {
      configured: !!cfg,
      status: s.status,
      access: subscriptionAccess(s, now),
      trialEndsAt: s.trialEndsAt?.toISOString() ?? null,
      daysLeft: s.status === "trialing" && s.trialEndsAt ? Math.max(0, Math.ceil((s.trialEndsAt.getTime() - now) / DAY)) : null,
      graceUntil: s.graceUntil?.toISOString() ?? null,
      price: cfg ? priceOf(cfg, n) : null,
      subscribed: !!s.asaasSubscriptionId,
      nextDueDate: s.nextDueDate ?? null,
      invoiceUrl: s.pendingInvoiceUrl ?? null,
      canManage: ctx.role === "owner",
    };
  });
}

function providerError(e: unknown): never {
  if (e instanceof AsaasError) {
    // 400 do Asaas é dado recusado (ex.: CPF/CNPJ); o resto é falha do serviço.
    if (e.status === 400) throw new AppError(ErrorCode.VALIDATION_ERROR, 400, e.message);
    throw new AppError(ErrorCode.BILLING_PROVIDER_ERROR, 502, "O serviço de pagamento não respondeu. Tente de novo em instantes.");
  }
  throw e;
}

/**
 * Assinar (só o dono): cria o cliente e a assinatura mensal no Asaas e devolve a página de
 * pagamento da primeira cobrança (vence no fim do teste grátis). Repetir não cria outra:
 * devolve a cobrança em aberto. Cada passo no Asaas é gravado antes do próximo.
 */
export async function subscribe(db: Database, env: Env, asaas: AsaasClient | undefined, ctx: Ctx, input: { cpfCnpj: string; billingName?: string }): Promise<{ invoiceUrl: string | null }> {
  if (ctx.role !== "owner") throw errors.forbidden("Só o proprietário cuida da assinatura");
  const cfg = billingConfig(env);
  if (!cfg || !asaas) throw new AppError(ErrorCode.BILLING_NOT_CONFIGURED, 503, "A assinatura ainda não está disponível");
  const scope = { scope: "tenant" as const, orgId: ctx.orgId, userId: ctx.userId };

  // 1) Cliente no Asaas.
  await withDbContext(db, scope, async (tx) => {
    const s = await current(tx, ctx.orgId, true);
    if (s.asaasCustomerId) return;
    const [org] = await tx.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, ctx.orgId));
    const c = await asaas.createCustomer({ name: input.billingName ?? org!.name, cpfCnpj: input.cpfCnpj, email: ctx.email, externalReference: ctx.orgId }).catch(providerError);
    await tx.update(subscriptions).set({ asaasCustomerId: c.id, updatedAt: new Date() }).where(eq(subscriptions.id, s.id));
  });

  // 2) Assinatura e página da primeira cobrança.
  return withDbContext(db, scope, async (tx) => {
    const s = await current(tx, ctx.orgId, true);
    if (s.asaasSubscriptionId) {
      if (s.pendingInvoiceUrl) return { invoiceUrl: s.pendingInvoiceUrl };
      const pays = await asaas.listSubscriptionPayments(s.asaasSubscriptionId).catch(providerError);
      const open = pays.find((p) => p.status === "PENDING" || p.status === "OVERDUE");
      if (open?.invoiceUrl) await tx.update(subscriptions).set({ pendingInvoiceUrl: open.invoiceUrl, updatedAt: new Date() }).where(eq(subscriptions.id, s.id));
      return { invoiceUrl: open?.invoiceUrl ?? null };
    }
    const [org] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, ctx.orgId));
    const tz = org!.tz;
    const n = await activeBarbers(tx, ctx.orgId);
    const price = priceOf(cfg, n);
    const now = Date.now();
    const due = s.status === "trialing" && s.trialEndsAt && s.trialEndsAt.getTime() > now ? localDate(s.trialEndsAt.getTime(), tz) : localDate(now, tz);
    const sub = await asaas
      .createSubscription({ customer: s.asaasCustomerId!, valueCents: price.totalCents, nextDueDate: due, description: describe(price.barbers), externalReference: ctx.orgId })
      .catch(providerError);
    const pays = await asaas.listSubscriptionPayments(sub.id).catch(() => []);
    const first = pays.find((p) => p.status === "PENDING" || p.status === "OVERDUE") ?? pays[0];
    await tx
      .update(subscriptions)
      .set({ asaasSubscriptionId: sub.id, valueCents: price.totalCents, quantity: price.barbers, nextDueDate: due, pendingInvoiceUrl: first?.invoiceUrl ?? null, updatedAt: new Date() })
      .where(eq(subscriptions.id, s.id));
    await tx.insert(auditLogs).values({
      organizationId: ctx.orgId,
      actorUserId: ctx.userId,
      action: "billing.subscribe",
      entityType: "subscription",
      entityId: s.id,
      metadata: { valueCents: price.totalCents, barbers: price.barbers, firstDueDate: due },
    });
    return { invoiceUrl: first?.invoiceUrl ?? null };
  });
}
