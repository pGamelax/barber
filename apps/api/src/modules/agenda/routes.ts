import {
  agendaOutput,
  agendaQuery,
  createAppointmentInput,
  rescheduleInput,
  rescheduleSlotsQuery,
  customerSearchQuery,
  customerSummary,
  slotsOutput,
  slotsQuery,
  updateAppointmentStatusInput,
} from "@barber/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { AppDeps } from "../../app.js";
import { requireActor, requireTenant, type Guards } from "../../auth/guards.js";
import { createManualAppointment, getAgenda, getRescheduleSlots, getSlots, rescheduleAppointment, searchCustomers, updateAppointmentStatus } from "./service.js";

const org = z.object({ orgId: z.string() });

/** Agenda da gestão: toda a equipe consulta (barbeiro só a própria); dono e gerente agendam. */
export function agendaRoutes(deps: AppDeps, guards: Guards) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();
    const member = guards.requireOrgMember();
    const ctx = (req: FastifyRequest) => {
      const t = requireTenant(req);
      return { orgId: t.orgId, role: t.role, userId: requireActor(req).userId };
    };

    r.get("/v1/orgs/:orgId/agenda", { onRequest: member, schema: { params: org, querystring: agendaQuery, response: { 200: agendaOutput } } }, async (req) =>
      getAgenda(deps.db, ctx(req), req.query.date, req.query.barberId),
    );

    r.get("/v1/orgs/:orgId/slots", { onRequest: member, schema: { params: org, querystring: slotsQuery, response: { 200: slotsOutput } } }, async (req) =>
      getSlots(deps.db, ctx(req), req.query),
    );

    r.post(
      "/v1/orgs/:orgId/appointments",
      {
        onRequest: member,
        config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
        schema: { params: org, body: createAppointmentInput, response: { 201: z.object({ id: z.uuid() }) } },
      },
      async (req, reply) => reply.status(201).send({ id: await createManualAppointment(deps.db, ctx(req), req.body) }),
    );

    r.post(
      "/v1/orgs/:orgId/appointments/:id/status",
      { onRequest: member, schema: { params: z.object({ orgId: z.string(), id: z.uuid() }), body: updateAppointmentStatusInput } },
      async (req, reply) => {
        await updateAppointmentStatus(deps.db, ctx(req), req.params.id, req.body.status, req.body.reason);
        return reply.status(204).send();
      },
    );

    // Remarcar (ADR-055).
    const apptParams = z.object({ orgId: z.string(), id: z.uuid() });
    r.get("/v1/orgs/:orgId/appointments/:id/slots", { onRequest: member, schema: { params: apptParams, querystring: rescheduleSlotsQuery, response: { 200: slotsOutput } } }, async (req) =>
      getRescheduleSlots(deps.db, ctx(req), req.params.id, req.query),
    );
    r.post(
      "/v1/orgs/:orgId/appointments/:id/reschedule",
      { onRequest: member, config: { rateLimit: { max: 60, timeWindow: "1 minute" } }, schema: { params: apptParams, body: rescheduleInput } },
      async (req, reply) => {
        await rescheduleAppointment(deps.db, ctx(req), req.params.id, req.body);
        return reply.status(204).send();
      },
    );

    r.get(
      "/v1/orgs/:orgId/customers",
      { onRequest: member, schema: { params: org, querystring: customerSearchQuery, response: { 200: z.object({ customers: z.array(customerSummary) }) } } },
      async (req) => ({ customers: await searchCustomers(deps.db, ctx(req), req.query.q) }),
    );
  };
}
