import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { createOrganizationInput, organizationOutput } from "@barber/shared";
import type { AppDeps } from "../../app.js";
import { requireActor, type Guards } from "../../auth/guards.js";
import { createOrganization, getOrganization } from "./service.js";

type Org = Awaited<ReturnType<typeof getOrganization>>;

function toOutput(org: Org) {
  return {
    id: org.id,
    slug: org.slug,
    name: org.name,
    timezone: org.timezone,
    status: org.status,
    isPublished: org.isPublished,
    createdAt: org.createdAt.toISOString(),
  };
}

export function organizationsRoutes(deps: AppDeps, guards: Guards) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    r.post(
      "/v1/organizations",
      {
        onRequest: guards.requireSession,
        schema: { body: createOrganizationInput, response: { 201: organizationOutput } },
      },
      async (request, reply) => {
        const actor = requireActor(request);
        const org = await createOrganization(deps.db, {
          userId: actor.userId,
          input: request.body,
          trialDays: deps.env.TRIAL_DAYS,
        });
        return reply.status(201).send(toOutput(org));
      },
    );

    r.get(
      "/v1/orgs/:orgId",
      {
        onRequest: guards.requireOrgMember(),
        schema: { params: z.object({ orgId: z.string() }), response: { 200: organizationOutput } },
      },
      async (request) => {
        const actor = requireActor(request);
        const org = await getOrganization(deps.db, { orgId: request.params.orgId, userId: actor.userId });
        return toOutput(org);
      },
    );
  };
}
