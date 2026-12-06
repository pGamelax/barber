import {
  acceptInvitationInput,
  createBarberInput,
  createInvitationInput,
  invitationPreviewOutput,
  setBarberServicesInput,
  teamOutput,
  updateBarberInput,
  uploadPhotoInput,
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
  getMedia,
  getTeam,
  removeBarberPhoto,
  setBarberPhoto,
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

    // Foto: dono/gerente (mesma regra de editar o perfil) ou o próprio profissional.
    r.put(
      "/v1/orgs/:orgId/barbers/:barberId/photo",
      {
        onRequest: guards.requireOrgMember(),
        bodyLimit: 600 * 1024,
        config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
        schema: { params: withId("barberId"), body: uploadPhotoInput, response: { 200: z.object({ photoId: z.uuid() }) } },
      },
      async (req) => ({ photoId: await setBarberPhoto(deps.db, ctx(req), (req.params as { barberId: string }).barberId, req.body) }),
    );

    r.delete(
      "/v1/orgs/:orgId/barbers/:barberId/photo",
      { onRequest: guards.requireOrgMember(), schema: { params: withId("barberId") } },
      async (req, reply) => {
        await removeBarberPhoto(deps.db, ctx(req), (req.params as { barberId: string }).barberId);
        return reply.status(204).send();
      },
    );

    // Imagem pública (id aleatório, trocado a cada foto): cache longo no navegador e no app.
    r.get(
      "/v1/media/:id",
      { config: { rateLimit: { max: 300, timeWindow: "1 minute" } }, schema: { params: z.object({ id: z.uuid() }) } },
      async (req, reply) => {
        const m = await getMedia(deps.db, req.params.id);
        if (!m) return reply.status(404).send({ error: { code: "NOT_FOUND", message: "Imagem não encontrada", requestId: req.id } });
        return reply
          .header("Content-Type", m.content_type)
          .header("Cache-Control", "public, max-age=31536000, immutable")
          .header("ETag", `"${m.sha256}"`)
          .header("X-Content-Type-Options", "nosniff")
          // Exibida pelos apps e pela página pública, que ficam em outros endereços.
          .header("Cross-Origin-Resource-Policy", "cross-origin")
          .header("Content-Security-Policy", "default-src 'none'")
          .send(m.bytes);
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
