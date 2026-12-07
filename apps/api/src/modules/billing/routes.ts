import { createHash, timingSafeEqual } from "node:crypto";
import { billingOutput, subscribeInput } from "@barber/shared";
import { sql } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { AppDeps } from "../../app.js";
import { requireActor, requireTenant, type Guards } from "../../auth/guards.js";
import { HttpAsaasClient } from "../../infra/billing/asaas.js";
import { getBilling, subscribe } from "./service.js";

const org = z.object({ orgId: z.string() });
const sameToken = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

/** Assinatura (ADR-053): status e assinar pela gestão; webhook do Asaas. */
export function billingRoutes(deps: AppDeps, guards: Guards) {
  const asaas = deps.asaas ?? (deps.env.ASAAS_API_KEY ? new HttpAsaasClient(deps.env.ASAAS_API_KEY, deps.env.ASAAS_ENV) : undefined);
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();
    const ctx = (req: FastifyRequest) => {
      const t = requireTenant(req);
      const a = requireActor(req);
      return { orgId: t.orgId, role: t.role, userId: a.userId, email: a.email };
    };

    r.get("/v1/orgs/:orgId/billing", { onRequest: guards.requireOrgMember(), schema: { params: org, response: { 200: billingOutput } } }, async (req) =>
      getBilling(deps.db, deps.env, ctx(req)),
    );
    r.post(
      "/v1/orgs/:orgId/billing/subscribe",
      {
        onRequest: guards.requireOrgMember(["owner"]),
        config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
        schema: { params: org, body: subscribeInput, response: { 200: z.object({ invoiceUrl: z.string().nullable() }) } },
      },
      async (req) => subscribe(deps.db, deps.env, asaas, ctx(req), req.body),
    );

    // Webhook do Asaas: sem assinatura criptográfica; o Asaas manda o token combinado no
    // cabeçalho asaas-access-token. Sem token configurado, recusa (falha fechada).
    r.post(
      "/v1/webhooks/asaas",
      {
        config: { rateLimit: { max: 600, timeWindow: "1 minute" } },
        schema: { body: z.object({ id: z.string().min(1).max(120), event: z.string().min(1).max(80) }).passthrough() },
      },
      async (req, reply) => {
        const expected = deps.env.ASAAS_WEBHOOK_TOKEN;
        if (!expected) return reply.status(503).send({ error: { code: "BILLING_NOT_CONFIGURED", message: "Webhook não configurado" } });
        const got = req.headers["asaas-access-token"];
        if (typeof got !== "string" || !sameToken(got, expected)) return reply.status(401).send({ error: { code: "UNAUTHENTICATED", message: "Token inválido" } });
        await deps.db.execute(sql`select app.billing_record_event(${req.body.id}, ${req.body.event}, ${JSON.stringify(req.body)}::jsonb)`);
        return reply.status(200).send({ received: true });
      },
    );
  };
}
