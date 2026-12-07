import { and, desc, eq, ne } from "drizzle-orm";
import type { FastifyRequest } from "fastify";
import { z } from "zod";
import type { OrgRole } from "@barber/shared";
import { withDbContext } from "../infra/db/context.js";
import { accounts, organizationMembers, platformAdmins, subscriptions } from "../infra/db/schema/index.js";
import { subscriptionAccess } from "../modules/billing/access.js";
import { AppError, errors } from "../shared/errors.js";
import type { AppDeps } from "../app.js";
import { ErrorCode } from "@barber/shared";
import { getSessionFromRequest } from "./plugin.js";

export interface Actor {
  userId: string;
  email: string;
  name: string;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  sessionCreatedAt: Date;
}

export interface TenantContext {
  orgId: string;
  role: OrgRole;
}

declare module "fastify" {
  interface FastifyRequest {
    actor?: Actor;
    tenant?: TenantContext;
  }
}

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** Sessão de administrador precisa ser recente (ARCHITECTURE §5). */
export const ADMIN_MAX_SESSION_AGE_MS = 12 * 60 * 60 * 1000;

export function requireActor(request: FastifyRequest): Actor {
  if (!request.actor) throw errors.unauthenticated();
  return request.actor;
}

export function requireTenant(request: FastifyRequest): TenantContext {
  if (!request.tenant) throw errors.forbidden();
  return request.tenant;
}

export function makeGuards(deps: AppDeps) {
  async function requireSession(request: FastifyRequest): Promise<void> {
    const result = await getSessionFromRequest(deps.auth, request);
    if (!result) throw errors.unauthenticated();
    // Sessão de conta sem e-mail confirmado (aberta quando a exigência estava desligada, ou por
    // um provedor que não confirma o e-mail): nada além do próprio login funciona.
    if (deps.env.REQUIRE_EMAIL_VERIFICATION && !result.user.emailVerified) {
      throw new AppError(ErrorCode.EMAIL_NOT_VERIFIED, 403, "Confirme seu e-mail pelo link que enviamos para continuar");
    }
    request.actor = {
      userId: result.user.id,
      email: result.user.email,
      name: result.user.name,
      emailVerified: Boolean(result.user.emailVerified),
      twoFactorEnabled: Boolean((result.user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled),
      sessionCreatedAt: new Date(result.session.createdAt),
    };
  }

  const orgIdParam = z.object({ orgId: z.uuid() });

  /**
   * Vínculo ativo com a organização da rota, lido do banco a cada requisição (ADR-014).
   * Sem vínculo → 404 (não revela que a organização existe). Função insuficiente → 403.
   */
  function requireOrgMember(allowed?: readonly OrgRole[]) {
    return async (request: FastifyRequest): Promise<void> => {
      await requireSession(request);
      const actor = requireActor(request);
      const parsed = orgIdParam.safeParse(request.params);
      if (!parsed.success) throw errors.notFound();
      const { orgId } = parsed.data;

      const member = await withDbContext(deps.db, { scope: "self", userId: actor.userId }, (tx) =>
        tx
          .select({ role: organizationMembers.role })
          .from(organizationMembers)
          .where(
            and(
              eq(organizationMembers.organizationId, orgId),
              eq(organizationMembers.userId, actor.userId),
              eq(organizationMembers.status, "active"),
            ),
          )
          .then((rows) => rows[0]),
      );
      if (!member) throw errors.notFound();
      if (allowed && !allowed.includes(member.role)) throw errors.forbidden();
      // P-12 / ADR-053: sem assinatura válida o painel fica só leitura (dados preservados);
      // a própria assinatura continua acessível para regularizar.
      if (!READ_METHODS.has(request.method) && !request.url.includes(`/v1/orgs/${orgId}/billing`)) {
        const [s] = await withDbContext(deps.db, { scope: "tenant", orgId, userId: actor.userId }, (tx) =>
          tx
            .select({ status: subscriptions.status, trialEndsAt: subscriptions.trialEndsAt, graceUntil: subscriptions.graceUntil })
            .from(subscriptions)
            .where(eq(subscriptions.organizationId, orgId))
            .orderBy(desc(subscriptions.createdAt))
            .limit(1),
        );
        if (subscriptionAccess(s) === "blocked") {
          throw new AppError(ErrorCode.SUBSCRIPTION_REQUIRED, 402, "Assinatura vencida: regularize em Mais › Assinatura para voltar a editar.");
        }
      }
      request.tenant = { orgId, role: member.role };
    };
  }

  /** SUPER_ADMIN: registro em platform_admins + 2FA ativo + sessão com menos de 12 h. */
  async function requirePlatformAdmin(request: FastifyRequest): Promise<void> {
    await requireSession(request);
    const actor = requireActor(request);
    const admin = await deps.db
      .select({ userId: platformAdmins.userId })
      .from(platformAdmins)
      .where(eq(platformAdmins.userId, actor.userId))
      .then((rows) => rows[0]);
    if (!admin) throw errors.notFound();
    if (!actor.twoFactorEnabled) {
      throw new AppError(ErrorCode.TWO_FACTOR_REQUIRED, 403, "Ative a verificação em duas etapas");
    }
    // O Better Auth só exige o código 2FA no login por e-mail/senha; login social (Google/Apple)
    // cria sessão sem pedir o código. Conta de administrador, portanto, não pode ter login social
    // vinculado: assim toda sessão dela passou pela senha + 2FA (ADR-035).
    const social = await deps.db
      .select({ provider: accounts.providerId })
      .from(accounts)
      .where(and(eq(accounts.userId, actor.userId), ne(accounts.providerId, "credential")))
      .limit(1);
    if (social.length > 0) {
      throw new AppError(
        ErrorCode.ADMIN_SOCIAL_LOGIN_NOT_ALLOWED,
        403,
        "Contas de administrador entram só com e-mail, senha e verificação em duas etapas. Desvincule o login social.",
      );
    }
    if (Date.now() - actor.sessionCreatedAt.getTime() > ADMIN_MAX_SESSION_AGE_MS) {
      throw new AppError(ErrorCode.RECENT_LOGIN_REQUIRED, 403, "Entre novamente para continuar");
    }
  }

  return { requireSession, requireOrgMember, requirePlatformAdmin };
}

export type Guards = ReturnType<typeof makeGuards>;
