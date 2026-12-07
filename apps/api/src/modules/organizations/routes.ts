import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  createOrganizationInput,
  organizationDetailsOutput,
  organizationOutput,
  publicationOutput,
  setPublicationInput,
  updateOrganizationInput,
  type OrgRole,
} from "@barber/shared";
import type { AppDeps } from "../../app.js";
import { requireActor, requireTenant, type Guards } from "../../auth/guards.js";
import {
  createOrganization,
  getOrganization,
  getPublication,
  setPublication,
  updateOrganization,
} from "./service.js";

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

function toDetails(org: Org, myRole: OrgRole) {
  return {
    ...toOutput(org),
    description: org.description,
    phone: org.phone,
    email: org.email,
    addressLine: org.addressLine,
    addressNumber: org.addressNumber,
    addressComplement: org.addressComplement,
    district: org.district,
    city: org.city,
    state: org.state,
    postalCode: org.postalCode,
    latitude: org.latitude,
    longitude: org.longitude,
    country: org.country,
    bookingRules: {
      bookingSlotIntervalMinutes: org.bookingSlotIntervalMinutes,
      minBookingNoticeMinutes: org.minBookingNoticeMinutes,
      maxBookingDaysAhead: org.maxBookingDaysAhead,
      cancellationWindowMinutes: org.cancellationWindowMinutes,
      autoConfirmAppointments: org.autoConfirmAppointments,
      noShowBlockThreshold: org.noShowBlockThreshold,
    },
    permissions: {
      managersCanManageStaff: org.managersCanManageStaff,
      barbersCanManageOwnAvailability: org.barbersCanManageOwnAvailability,
      barbersCanBlockTime: org.barbersCanBlockTime,
    },
    myRole,
  };
}

export function organizationsRoutes(deps: AppDeps, guards: Guards) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    r.post(
      "/v1/organizations",
      {
        onRequest: guards.requireSession,
        schema: {
          body: createOrganizationInput,
          response: { 201: organizationOutput },
        },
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
        schema: {
          params: z.object({ orgId: z.string() }),
          response: { 200: organizationDetailsOutput },
        },
      },
      async (request) => {
        const actor = requireActor(request);
        const tenant = requireTenant(request);
        const org = await getOrganization(deps.db, {
          orgId: tenant.orgId,
          userId: actor.userId,
        });
        return toDetails(org, tenant.role);
      },
    );

    /** Dados, regras de agendamento e permissões da equipe: exclusivo do proprietário. */
    r.patch(
      "/v1/orgs/:orgId",
      {
        onRequest: guards.requireOrgMember(["owner"]),
        schema: {
          params: z.object({ orgId: z.string() }),
          body: updateOrganizationInput,
          response: { 200: organizationDetailsOutput },
        },
      },
      async (request) => {
        const actor = requireActor(request);
        const tenant = requireTenant(request);
        const org = await updateOrganization(deps.db, {
          orgId: tenant.orgId,
          userId: actor.userId,
          input: request.body,
        });
        return toDetails(org, tenant.role);
      },
    );

    /** Página de agendamento: checklist (qualquer membro vê) e publicar/tirar do ar (só o dono). */
    r.get(
      "/v1/orgs/:orgId/publication",
      {
        onRequest: guards.requireOrgMember(),
        schema: {
          params: z.object({ orgId: z.string() }),
          response: { 200: publicationOutput },
        },
      },
      async (request) =>
        getPublication(deps.db, {
          orgId: requireTenant(request).orgId,
          userId: requireActor(request).userId,
        }),
    );
    r.put(
      "/v1/orgs/:orgId/publication",
      {
        onRequest: guards.requireOrgMember(["owner"]),
        schema: {
          params: z.object({ orgId: z.string() }),
          body: setPublicationInput,
          response: { 200: publicationOutput },
        },
      },
      async (request) =>
        setPublication(deps.db, {
          orgId: requireTenant(request).orgId,
          userId: requireActor(request).userId,
          published: request.body.published,
        }),
    );
  };
}
