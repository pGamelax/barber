import { registerPushTokenInput, removePushTokenInput } from "@barber/shared";
import { sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import type { AppDeps } from "../../app.js";
import { requireActor, type Guards } from "../../auth/guards.js";
import { withDbContext } from "../../infra/db/context.js";

/** Aparelhos para push (ADR-052): registrar ao entrar/abrir o app e remover ao sair da conta. */
export function pushRoutes(deps: AppDeps, guards: Guards) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();
    r.post(
      "/v1/me/push-tokens",
      { onRequest: guards.requireSession, config: { rateLimit: { max: 20, timeWindow: "1 minute" } }, schema: { body: registerPushTokenInput } },
      async (req, reply) => {
        const { userId } = requireActor(req);
        await withDbContext(deps.db, { scope: "self", userId }, (tx) =>
          tx.execute(sql`select app.claim_push_token(${req.body.token}, ${req.body.app}, ${req.body.platform})`),
        );
        return reply.status(204).send();
      },
    );
    r.delete("/v1/me/push-tokens", { onRequest: guards.requireSession, schema: { body: removePushTokenInput } }, async (req, reply) => {
      const { userId } = requireActor(req);
      // RLS (self): só apaga se o aparelho for desta conta.
      await withDbContext(deps.db, { scope: "self", userId }, (tx) => tx.execute(sql`delete from push_tokens where token = ${req.body.token}`));
      return reply.status(204).send();
    });
  };
}
