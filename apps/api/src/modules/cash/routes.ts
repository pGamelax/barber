import {
  cashDayOutput,
  checkoutInput,
  closeCashInput,
  paymentSummary,
  voidPaymentInput,
} from "@barber/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { AppDeps } from "../../app.js";
import { requireActor, requireTenant, type Guards } from "../../auth/guards.js";
import { checkout, closeCash, getCashDay, voidPayment } from "./service.js";

const day = z.object({ orgId: z.string(), date: z.iso.date() });

/** Caixa (ADR-054): receber, estornar, ver o dia e fechar. */
export function cashRoutes(deps: AppDeps, guards: Guards) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();
    const member = guards.requireOrgMember();
    const ctx = (req: FastifyRequest) => {
      const t = requireTenant(req);
      return { orgId: t.orgId, role: t.role, userId: requireActor(req).userId };
    };
    r.post(
      "/v1/orgs/:orgId/appointments/:id/checkout",
      {
        onRequest: member,
        schema: {
          params: z.object({ orgId: z.string(), id: z.uuid() }),
          body: checkoutInput,
          response: { 201: paymentSummary },
        },
      },
      async (req, reply) =>
        reply
          .status(201)
          .send(await checkout(deps.db, ctx(req), req.params.id, req.body)),
    );
    r.post(
      "/v1/orgs/:orgId/payments/:id/void",
      {
        onRequest: member,
        schema: {
          params: z.object({ orgId: z.string(), id: z.uuid() }),
          body: voidPaymentInput,
        },
      },
      async (req, reply) => {
        await voidPayment(deps.db, ctx(req), req.params.id, req.body.reason);
        return reply.status(204).send();
      },
    );
    r.get(
      "/v1/orgs/:orgId/cash/:date",
      {
        onRequest: member,
        schema: { params: day, response: { 200: cashDayOutput } },
      },
      async (req) => getCashDay(deps.db, ctx(req), req.params.date),
    );
    r.put(
      "/v1/orgs/:orgId/cash/:date/closing",
      {
        onRequest: member,
        schema: {
          params: day,
          body: closeCashInput,
          response: { 200: cashDayOutput },
        },
      },
      async (req) => closeCash(deps.db, ctx(req), req.params.date, req.body),
    );
  };
}
