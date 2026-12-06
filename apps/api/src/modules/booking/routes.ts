import {
  customerBookingInput,
  customerBookingOutput,
  myAppointment,
  nearbyOutput,
  nearbyQuery,
  publicOrganizationOutput,
  publicSlotsOutput,
  publicSlotsQuery,
} from "@barber/shared";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { AppDeps } from "../../app.js";
import { requireActor, type Guards } from "../../auth/guards.js";
import { clientBase, notFoundPage, sharePage } from "./share.js";
import {
  cancelMyAppointment,
  createCustomerBooking,
  findNearby,
  getPublicOrganization,
  getPublicSlots,
  listMyAppointments,
} from "./service.js";

const slug = z.object({ slug: z.string().min(2).max(60) });

/** Página pública da barbearia, agendamento pelo cliente e "Meus horários" (ADR-045). */
export function bookingRoutes(deps: AppDeps, guards: Guards) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    // Link compartilhado: prévia para WhatsApp/redes + redirecionamento ao app do cliente (ADR-048).
    r.get(
      "/s/:slug",
      {
        config: { rateLimit: { max: 120, timeWindow: "1 minute" } },
        schema: { params: slug },
      },
      async (req, reply) => {
        const sec = {
          "content-type": "text/html; charset=utf-8",
          "x-content-type-options": "nosniff",
          "content-security-policy":
            "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
          "referrer-policy": "no-referrer",
        };
        let org;
        try {
          org = await getPublicOrganization(deps.db, req.params.slug);
        } catch (e) {
          if ((e as { statusCode?: number }).statusCode === 404)
            return reply
              .status(404)
              .headers({ ...sec, "cache-control": "no-store" })
              .send(notFoundPage());
          throw e;
        }
        const base = clientBase(
          deps.env.CLIENT_PUBLIC_URL,
          req.hostname,
          deps.env.NODE_ENV === "production",
        );
        const target = `${base}/b/${encodeURIComponent(org.slug)}`;
        const selfUrl = `${req.protocol}://${req.host}/s/${encodeURIComponent(org.slug)}`;
        return reply
          .headers({ ...sec, "cache-control": "public, max-age=300" })
          .send(sharePage({ org, target, selfUrl }));
      },
    );

    // Rota fixa antes de "/:slug" ("nearby" é endereço reservado).
    r.get(
      "/v1/public/orgs/nearby",
      {
        config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
        schema: { querystring: nearbyQuery, response: { 200: nearbyOutput } },
      },
      async (req) => ({ items: await findNearby(deps.db, req.query) }),
    );

    r.get(
      "/v1/public/orgs/:slug",
      {
        config: { rateLimit: { max: 120, timeWindow: "1 minute" } },
        schema: { params: slug, response: { 200: publicOrganizationOutput } },
      },
      async (req) => getPublicOrganization(deps.db, req.params.slug),
    );

    r.get(
      "/v1/public/orgs/:slug/slots",
      {
        config: { rateLimit: { max: 90, timeWindow: "1 minute" } },
        schema: {
          params: slug,
          querystring: publicSlotsQuery,
          response: { 200: publicSlotsOutput },
        },
      },
      async (req) => getPublicSlots(deps.db, req.params.slug, req.query),
    );

    r.post(
      "/v1/public/orgs/:slug/appointments",
      {
        onRequest: guards.requireSession,
        config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
        schema: {
          params: slug,
          body: customerBookingInput,
          response: { 201: customerBookingOutput },
        },
      },
      async (req, reply) => {
        const key = req.headers["idempotency-key"];
        const result = await createCustomerBooking(
          deps.db,
          requireActor(req),
          req.params.slug,
          typeof key === "string" ? key : undefined,
          req.body,
        );
        return reply.status(201).send(result);
      },
    );

    r.get(
      "/v1/me/appointments",
      {
        onRequest: guards.requireSession,
        schema: {
          response: { 200: z.object({ items: z.array(myAppointment) }) },
        },
      },
      async (req) => ({
        items: await listMyAppointments(deps.db, requireActor(req).userId),
      }),
    );

    r.post(
      "/v1/me/appointments/:id/cancel",
      {
        onRequest: guards.requireSession,
        config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
        schema: { params: z.object({ id: z.uuid() }) },
      },
      async (req, reply) => {
        await cancelMyAppointment(
          deps.db,
          requireActor(req).userId,
          req.params.id,
        );
        return reply.status(204).send();
      },
    );
  };
}
