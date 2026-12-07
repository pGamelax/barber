import { randomUUID } from "node:crypto";
import cors from "@fastify/cors";
import { isDevLanOrigin } from "./auth/dev-origins.js";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import {
  hasZodFastifySchemaValidationErrors,
  serializerCompiler,
  validatorCompiler,
} from "fastify-type-provider-zod";
import { sql } from "drizzle-orm";
import type pg from "pg";
import { ErrorCode, type ApiErrorBody } from "@barber/shared";
import type { Auth } from "./auth/auth.js";
import { makeGuards } from "./auth/guards.js";
import { registerAuthRoutes } from "./auth/plugin.js";
import type { Env } from "./config/env.js";
import type { Database } from "./infra/db/client.js";
import { CepService } from "./modules/address/cep.js";
import type { AsaasClient } from "./infra/billing/asaas.js";
import { addressRoutes } from "./modules/address/routes.js";
import { adminRoutes } from "./modules/admin/routes.js";
import { identityRoutes } from "./modules/identity/routes.js";
import { organizationsRoutes } from "./modules/organizations/routes.js";
import { servicesRoutes } from "./modules/services/routes.js";
import { staffRoutes } from "./modules/staff/routes.js";
import { scheduleRoutes } from "./modules/schedule/routes.js";
import { agendaRoutes } from "./modules/agenda/routes.js";
import { bookingRoutes } from "./modules/booking/routes.js";
import { customersRoutes } from "./modules/customers/routes.js";
import { pushRoutes } from "./modules/push/routes.js";
import { billingRoutes } from "./modules/billing/routes.js";
import { cashRoutes } from "./modules/cash/routes.js";
import { AppError, mapDatabaseError } from "./shared/errors.js";

export interface AppDeps {
  env: Env;
  pool: pg.Pool;
  db: Database;
  auth: Auth;
  /** Opcional para os testes injetarem provedores falsos. */
  cep?: CepService;
  /** Asaas (ADR-053); testes injetam um falso. */
  asaas?: AsaasClient;
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger:
      deps.env.LOG_LEVEL === "silent"
        ? false
        : {
            level: deps.env.LOG_LEVEL,
            // Nunca registrar credenciais nem dados pessoais (SECURITY.md).
            redact: ["req.headers.cookie", "req.headers.authorization", "res.headers['set-cookie']"],
          },
    genReqId: () => randomUUID(),
    requestIdHeader: false,
    // Atrás do Caddy na VPS (ADR-029): confia no X-Forwarded-For do proxy local.
    trustProxy: deps.env.NODE_ENV === "production" ? "127.0.0.1,::1,172.16.0.0/12" : false,
    bodyLimit: 256 * 1024,
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(helmet);
  await app.register(cors, {
    origin: (origin, cb) => {
      const listed = deps.env.TRUSTED_ORIGINS.filter((o) => o.startsWith("http"));
      // Fora de produção, aceita também o app aberto pelo IP da rede local (dev-origins.ts).
      const ok = !origin || listed.includes(origin) || (deps.env.NODE_ENV !== "production" && isDevLanOrigin(origin));
      cb(null, ok);
    },
    credentials: true,
    // O padrão do @fastify/cors libera só GET/HEAD/POST: PATCH e DELETE vindos do navegador
    // (salvar configurações, excluir conta) seriam bloqueados no preflight.
    methods: ["GET", "HEAD", "POST", "PATCH", "PUT", "DELETE"],
  });
  // Rate limit geral em memória (instância única, ADR-028). Rotas de auth têm limites próprios no Better Auth.
  await app.register(rateLimit, { max: 300, timeWindow: "1 minute" });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    const send = (status: number, code: ErrorCode, message: string, details?: unknown) => {
      const body: ApiErrorBody = { error: { code, message, requestId: request.id, ...(details ? { details } : {}) } };
      return reply.status(status).send(body);
    };

    if (error instanceof AppError) return send(error.statusCode, error.code, error.message, error.details);
    if (hasZodFastifySchemaValidationErrors(error)) {
      return send(400, ErrorCode.VALIDATION_ERROR, "Dados inválidos", error.validation);
    }
    const dbError = mapDatabaseError(error);
    if (dbError) return send(dbError.statusCode, dbError.code, dbError.message);
    if (error.statusCode === 429) return send(429, ErrorCode.RATE_LIMITED, "Muitas requisições, tente novamente em instantes");
    if (error.statusCode && error.statusCode >= 400 && error.statusCode < 500) {
      return send(error.statusCode, ErrorCode.VALIDATION_ERROR, error.message);
    }
    // Tabela/coluna inexistente = migration não aplicada (comum em dev depois de um git pull).
    const pg = (error as { code?: string; cause?: { code?: string } }).cause ?? (error as { code?: string });
    if (pg.code === "42P01" || pg.code === "42703") {
      request.log.error({ err: error }, "banco desatualizado: rode `pnpm db:migrate`");
      return send(
        503,
        ErrorCode.DATABASE_OUTDATED,
        deps.env.NODE_ENV === "production" ? "Serviço em atualização, tente novamente em instantes" : "Banco de dados desatualizado: rode `pnpm db:migrate` e reinicie a API",
      );
    }
    request.log.error({ err: error }, "erro não tratado");
    return send(500, ErrorCode.INTERNAL_ERROR, "Erro interno");
  });

  app.get("/health", async () => ({ status: "ok" }));
  app.get("/ready", async (_request, reply) => {
    try {
      await deps.db.execute(sql`select 1`);
      return { status: "ready" };
    } catch {
      return reply.status(503).send({ status: "unavailable" });
    }
  });

  registerAuthRoutes(app, deps.auth);
  const guards = makeGuards(deps);
  await app.register(identityRoutes(deps, guards));
  await app.register(organizationsRoutes(deps, guards));
  await app.register(servicesRoutes(deps, guards));
  await app.register(staffRoutes(deps, guards));
  await app.register(scheduleRoutes(deps, guards));
  await app.register(agendaRoutes(deps, guards));
  await app.register(bookingRoutes(deps, guards));
  await app.register(customersRoutes(deps, guards));
  await app.register(pushRoutes(deps, guards));
  await app.register(billingRoutes(deps, guards));
  await app.register(cashRoutes(deps, guards));
  await app.register(adminRoutes(deps, guards));
  await app.register(addressRoutes(deps.cep ?? new CepService(), guards));

  return app;
}
