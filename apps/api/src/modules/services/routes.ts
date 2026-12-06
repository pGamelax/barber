import {
  createServiceInput,
  reorderServicesInput,
  serviceOutput,
  updateServiceInput,
} from "@barber/shared";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { AppDeps } from "../../app.js";
import { requireActor, requireTenant, type Guards } from "../../auth/guards.js";
import { createService, listServices, reorderServices, updateService } from "./service.js";

/** Proprietário e gerente cadastram serviços (PRODUCT §4); barbeiro só consulta. */
const MANAGERS = ["owner", "manager"] as const;
const orgParams = z.object({ orgId: z.string() });
const serviceParams = z.object({ orgId: z.string(), serviceId: z.uuid() });

export function servicesRoutes(deps: AppDeps, guards: Guards) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();
    const ctx = (request: Parameters<typeof requireActor>[0]) => ({
      orgId: requireTenant(request).orgId,
      userId: requireActor(request).userId,
    });

    r.get(
      "/v1/orgs/:orgId/services",
      {
        onRequest: guards.requireOrgMember(),
        schema: {
          params: orgParams,
          querystring: z.object({ includeInactive: z.enum(["true", "false"]).default("false") }),
          response: { 200: z.object({ services: z.array(serviceOutput) }) },
        },
      },
      async (request) => ({ services: await listServices(deps.db, ctx(request), request.query.includeInactive === "true") }),
    );

    r.post(
      "/v1/orgs/:orgId/services",
      {
        onRequest: guards.requireOrgMember(MANAGERS),
        schema: { params: orgParams, body: createServiceInput, response: { 201: serviceOutput } },
      },
      async (request, reply) => reply.status(201).send(await createService(deps.db, ctx(request), request.body)),
    );

    r.patch(
      "/v1/orgs/:orgId/services/:serviceId",
      {
        onRequest: guards.requireOrgMember(MANAGERS),
        schema: { params: serviceParams, body: updateServiceInput, response: { 200: serviceOutput } },
      },
      async (request) => updateService(deps.db, ctx(request), request.params.serviceId, request.body),
    );

    r.put(
      "/v1/orgs/:orgId/services/order",
      {
        onRequest: guards.requireOrgMember(MANAGERS),
        schema: { params: orgParams, body: reorderServicesInput, response: { 200: z.object({ services: z.array(serviceOutput) }) } },
      },
      async (request) => ({ services: await reorderServices(deps.db, ctx(request), request.body.ids) }),
    );
  };
}
