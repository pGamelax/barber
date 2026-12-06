import {
  acceptInvitationInput,
  createBarberInput,
  createInvitationInput,
  invitationPreviewOutput,
  setBarberServicesInput,
  teamOutput,
  updateBarberInput,
  updateMemberInput,
} from "@barber/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { AppDeps } from "../../app.js";
import { requireActor, requireTenant, type Guards } from "../../auth/guards.js";
import {
  acceptInvitation,
  createBarber,
  createInvitation,
  getTeam,
  previewInvitation,
  revokeInvitation,
  setBarberServices,
  updateBarber,
  updateMember,
} from "./service.js";

const STAFF = ["owner", "manager"] as const;
const org = z.object({ orgId: z.string() });
const withId = (name: string) => z.object({ orgId: z.string(), [name]: z.uuid() });

export function staffRoutes(deps: AppDeps, guards: Guards) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();
    const ctx = (req: FastifyRequest) => {
      const t = requireTenant(req);
      return { orgId: t.orgId, role: t.role, userId: requireActor(req).userId };
    };

    r.get("/v1/orgs/:orgId/team", { onRequest: guards.requireOrgMember(STAFF), schema: { params: org, response: { 200: teamOutput } } }, async (req) =>
      getTeam(deps.db, ctx(req)),
    );

    r.post(
      "/v1/orgs/:orgId/barbers",
      { onRequest: guards.requireOrgMember(STAFF), schema: { params: org, body: createBarberInput, response: { 201: z.object({ id: z.uuid() }) } } },
      async (req, reply) => reply.status(201).send({ id: await createBarber(deps.db, ctx(req), req.body) }),
    );

    r.patch(
      "/v1/orgs/:orgId/barbers/:barberId",
      { onRequest: guards.requireOrgMember(STAFF), schema: { params: withId("barberId"), body: updateBarberInput } },
      async (req, reply) => {
        await updateBarber(deps.db, ctx(req), (req.params as { barberId: string }).barberId, req.body);
        return reply.status(204).send();
      },
    );

    r.put(
      "/v1/orgs/:orgId/barbers/:barberId/services",
      { onRequest: guards.requireOrgMember(STAFF), schema: { params: withId("barberId"), body: setBarberServicesInput } },
      async (req, reply) => {
        await setBarberServices(deps.db, ctx(req), (req.params as { barberId: string }).barberId, req.body.serviceIds);
        return reply.status(204).send();
      },
    );

    r.patch(
      "/v1/orgs/:orgId/members/:memberId",
      { onRequest: guards.requireOrgMember(STAFF), schema: { params: withId("memberId"), body: updateMemberInput } },
      async (req, reply) => {
        await updateMember(deps.db, ctx(req), (req.params as { memberId: string }).memberId, req.body);
        return reply.status(204).send();
      },
    );

    r.post(
      "/v1/orgs/:orgId/invitations",
      {
        onRequest: guards.requireOrgMember(STAFF),
        config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
        schema: { params: org, body: createInvitationInput, response: { 201: z.object({ id: z.uuid() }) } },
      },
      async (req, reply) => reply.status(201).send({ id: await createInvitation(deps.db, ctx(req), req.body, deps.env.APP_PUBLIC_URL) }),
    );

    r.post(
      "/v1/orgs/:orgId/invitations/:invitationId/revoke",
      { onRequest: guards.requireOrgMember(STAFF), schema: { params: withId("invitationId") } },
      async (req, reply) => {
        await revokeInvitation(deps.db, ctx(req), (req.params as { invitationId: string }).invitationId);
        return reply.status(204).send();
      },
    );

    // Aceite: qualquer pessoa logada; o banco confere token, validade e e-mail.
    r.get(
      "/v1/invitations/preview",
      {
        onRequest: guards.requireSession,
        config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
        schema: { querystring: acceptInvitationInput, response: { 200: invitationPreviewOutput } },
      },
      async (req) => previewInvitation(deps.db, requireActor(req).userId, req.query.token),
    );

    r.post(
      "/v1/invitations/accept",
      {
        onRequest: guards.requireSession,
        config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
        schema: { body: acceptInvitationInput, response: { 200: z.object({ organizationId: z.uuid() }) } },
      },
      async (req) => ({ organizationId: await acceptInvitation(deps.db, requireActor(req).userId, req.body.token) }),
    );
  };
}
