import { createCustomerInput, customerDetail, customerInsightsOutput, customerInsightsQuery, customerListOutput, customerListQuery, updateCustomerInput } from "@barber/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { AppDeps } from "../../app.js";
import { requireActor, requireTenant, type Guards } from "../../auth/guards.js";
import { createCustomer, customerInsights, getCustomer, listCustomers, updateCustomer } from "./service.js";

const org = z.object({ orgId: z.string() });
const one = z.object({ orgId: z.string(), id: z.uuid() });

/** Aba Clientes (ADR-050). A busca rápida do agendamento continua em GET /customers (agenda). */
export function customersRoutes(deps: AppDeps, guards: Guards) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();
    const member = guards.requireOrgMember();
    const ctx = (req: FastifyRequest) => {
      const t = requireTenant(req);
      return { orgId: t.orgId, role: t.role, userId: requireActor(req).userId };
    };

    // Rota fixa antes de "/:id".
    r.get("/v1/orgs/:orgId/customers/list", { onRequest: member, schema: { params: org, querystring: customerListQuery, response: { 200: customerListOutput } } }, async (req) =>
      listCustomers(deps.db, ctx(req), req.query),
    );
    // Relacionamento (entrega E): sumidos e aniversariantes.
    r.get("/v1/orgs/:orgId/customers/insights", { onRequest: member, schema: { params: org, querystring: customerInsightsQuery, response: { 200: customerInsightsOutput } } }, async (req) =>
      customerInsights(deps.db, ctx(req), req.query.days),
    );
    r.get("/v1/orgs/:orgId/customers/:id", { onRequest: member, schema: { params: one, response: { 200: customerDetail } } }, async (req) =>
      getCustomer(deps.db, ctx(req), req.params.id),
    );
    r.post("/v1/orgs/:orgId/customers", { onRequest: member, schema: { params: org, body: createCustomerInput, response: { 201: customerDetail } } }, async (req, reply) =>
      reply.status(201).send(await createCustomer(deps.db, ctx(req), req.body)),
    );
    r.patch("/v1/orgs/:orgId/customers/:id", { onRequest: member, schema: { params: one, body: updateCustomerInput, response: { 200: customerDetail } } }, async (req) =>
      updateCustomer(deps.db, ctx(req), req.params.id, req.body),
    );
  };
}
