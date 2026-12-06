import { createTimeOffInput, scheduleOutput, timeOffOutput, updateBarberHoursInput, updateBusinessHoursInput } from "@barber/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { AppDeps } from "../../app.js";
import { requireActor, requireTenant, type Guards } from "../../auth/guards.js";
import { createTimeOff, deleteTimeOff, getSchedule, listTimeOff, setBarberHours, setBusinessHours } from "./service.js";

const org = z.object({ orgId: z.string() });

/** Horários: qualquer pessoa da equipe consulta; quem altera o quê é decidido no serviço (P-19). */
export function scheduleRoutes(deps: AppDeps, guards: Guards) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();
    const member = guards.requireOrgMember();
    const ctx = (req: FastifyRequest) => {
      const t = requireTenant(req);
      return { orgId: t.orgId, role: t.role, userId: requireActor(req).userId };
    };

    r.get("/v1/orgs/:orgId/schedule", { onRequest: member, schema: { params: org, response: { 200: scheduleOutput } } }, async (req) =>
      getSchedule(deps.db, ctx(req)),
    );

    r.put("/v1/orgs/:orgId/business-hours", { onRequest: member, schema: { params: org, body: updateBusinessHoursInput } }, async (req, reply) => {
      await setBusinessHours(deps.db, ctx(req), req.body.ranges);
      return reply.status(204).send();
    });

    r.put(
      "/v1/orgs/:orgId/barbers/:barberId/hours",
      { onRequest: member, schema: { params: z.object({ orgId: z.string(), barberId: z.uuid() }), body: updateBarberHoursInput } },
      async (req, reply) => {
        await setBarberHours(deps.db, ctx(req), req.params.barberId, req.body);
        return reply.status(204).send();
      },
    );

    r.get("/v1/orgs/:orgId/time-off", { onRequest: member, schema: { params: org, response: { 200: z.object({ items: z.array(timeOffOutput) }) } } }, async (req) => ({
      items: await listTimeOff(deps.db, ctx(req)),
    }));

    r.post(
      "/v1/orgs/:orgId/time-off",
      { onRequest: member, schema: { params: org, body: createTimeOffInput, response: { 201: z.object({ id: z.uuid() }) } } },
      async (req, reply) => reply.status(201).send({ id: await createTimeOff(deps.db, ctx(req), req.body) }),
    );

    r.delete(
      "/v1/orgs/:orgId/time-off/:id",
      { onRequest: member, schema: { params: z.object({ orgId: z.string(), id: z.uuid() }) } },
      async (req, reply) => {
        await deleteTimeOff(deps.db, ctx(req), req.params.id);
        return reply.status(204).send();
      },
    );
  };
}
