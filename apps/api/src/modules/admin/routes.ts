import { desc } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { organizationOutput } from "@barber/shared";
import type { AppDeps } from "../../app.js";
import { requireActor, type Guards } from "../../auth/guards.js";
import { withDbContext } from "../../infra/db/context.js";
import { organizations } from "../../infra/db/schema/index.js";

/** Lista somente leitura de organizações para o painel do SUPER_ADMIN (Fase 1.7). */
export function adminRoutes(deps: AppDeps, guards: Guards) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();
    r.get(
      "/v1/admin/organizations",
      {
        onRequest: guards.requirePlatformAdmin,
        schema: { response: { 200: z.object({ organizations: z.array(organizationOutput) }) } },
      },
      async (request) => {
        const actor = requireActor(request);
        const rows = await withDbContext(deps.db, { scope: "admin", userId: actor.userId }, (tx) =>
          tx.select().from(organizations).orderBy(desc(organizations.createdAt)).limit(100),
        );
        return {
          organizations: rows.map((o) => ({
            id: o.id,
            slug: o.slug,
            name: o.name,
            timezone: o.timezone,
            status: o.status,
            isPublished: o.isPublished,
            createdAt: o.createdAt.toISOString(),
          })),
        };
      },
    );
  };
}
