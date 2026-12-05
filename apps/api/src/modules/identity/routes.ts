import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { userContextOutput } from "@barber/shared";
import type { AppDeps } from "../../app.js";
import { requireActor, type Guards } from "../../auth/guards.js";
import { withDbContext } from "../../infra/db/context.js";
import { organizationMembers, organizations, users } from "../../infra/db/schema/index.js";
import { errors } from "../../shared/errors.js";

const meOutput = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  emailVerified: z.boolean(),
  phone: z.string().nullable(),
  twoFactorEnabled: z.boolean(),
});

export function identityRoutes(deps: AppDeps, guards: Guards) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    r.get("/v1/me", { onRequest: guards.requireSession, schema: { response: { 200: meOutput } } }, async (request) => {
      const actor = requireActor(request);
      const user = await deps.db
        .select()
        .from(users)
        .where(eq(users.id, actor.userId))
        .then((rows) => rows[0]);
      if (!user) throw errors.unauthenticated();
      return {
        id: user.id,
        name: user.name,
        email: user.email,
        emailVerified: user.emailVerified,
        phone: user.phone,
        twoFactorEnabled: user.twoFactorEnabled,
      };
    });

    /** Contextos do usuário (organizações onde atua) para o seletor do app. */
    r.get(
      "/v1/me/contexts",
      {
        onRequest: guards.requireSession,
        schema: { response: { 200: z.object({ organizations: z.array(userContextOutput) }) } },
      },
      async (request) => {
        const actor = requireActor(request);
        const rows = await withDbContext(deps.db, { scope: "self", userId: actor.userId }, (tx) =>
          tx
            .select({
              organizationId: organizations.id,
              organizationName: organizations.name,
              organizationSlug: organizations.slug,
              role: organizationMembers.role,
            })
            .from(organizationMembers)
            .innerJoin(organizations, eq(organizations.id, organizationMembers.organizationId))
            .where(eq(organizationMembers.status, "active"))
            .orderBy(organizations.name),
        );
        return { organizations: rows };
      },
    );
  };
}
