import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { betterAuth } from "better-auth";
import { expo } from "@better-auth/expo";
import { twoFactor } from "better-auth/plugins";
import type { Env } from "../config/env.js";
import type { Database } from "../infra/db/client.js";
import * as schema from "../infra/db/schema/index.js";
import { enqueueEmail } from "../shared/outbox.js";
import { isDevLanOrigin } from "./dev-origins.js";

/**
 * Better Auth apenas para autenticação (ADR-020): contas, sessões, OAuth, verificação de e-mail,
 * redefinição de senha e 2FA. Organizações e funções são do domínio.
 * Sessões no PostgreSQL, sem Redis (ADR-028).
 */
/** Origens confiáveis: a lista do .env; fora de produção, também o app na rede local (dev-origins.ts). */
export function trustedOriginsFor(env: Pick<Env, "NODE_ENV" | "TRUSTED_ORIGINS">) {
  if (env.NODE_ENV === "production") return env.TRUSTED_ORIGINS;
  return (request?: Request) => {
    // Origem da chamada (navegador/Expo Go) e o destino de volta dos links de e-mail
    // (callbackURL): a confirmação de e-mail é uma navegação, sem cabeçalho Origin.
    const candidates = [request?.headers.get("origin"), request?.headers.get("expo-origin")];
    try {
      const cb = request ? new URL(request.url).searchParams.get("callbackURL") : null;
      if (cb) candidates.push(new URL(cb).origin);
    } catch {
      /* URL inválida: ignora */
    }
    const extra = [...new Set(candidates.filter(isDevLanOrigin))];
    return [...env.TRUSTED_ORIGINS, ...extra];
  };
}

export function createAuth(env: Env, db: Database) {
  const socialProviders: Record<string, { clientId: string; clientSecret: string }> = {};
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    socialProviders.google = { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET };
  }
  if (env.APPLE_CLIENT_ID && env.APPLE_CLIENT_SECRET) {
    socialProviders.apple = { clientId: env.APPLE_CLIENT_ID, clientSecret: env.APPLE_CLIENT_SECRET };
  }

  return betterAuth({
    appName: "Barber",
    baseURL: env.API_PUBLIC_URL,
    basePath: "/v1/auth",
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: trustedOriginsFor(env),
    database: drizzleAdapter(db, { provider: "pg", schema, usePlural: true }),
    advanced: {
      database: { generateId: "uuid" },
      // A ponte Fastify → Better Auth (plugin.ts) sobrescreve este cabeçalho com o IP visto pelo
      // Fastify; o valor enviado pelo cliente nunca chega aqui.
      ipAddress: { ipAddressHeaders: ["x-forwarded-for"] },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      requireEmailVerification: env.REQUIRE_EMAIL_VERIFICATION,
      resetPasswordTokenExpiresIn: 60 * 60, // 1 h
      revokeSessionsOnPasswordReset: true,
      // E-mails passam pelo outbox → worker → Resend (ADR-028, P-27). Aqui só gravamos o evento.
      sendResetPassword: async ({ user, url }) => {
        await enqueueEmail(db, { template: "reset_password", to: user.email, data: { name: user.name, url } });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      expiresIn: 60 * 60, // 1 h
      sendVerificationEmail: async ({ user, url }) => {
        await enqueueEmail(db, { template: "verify_email", to: user.email, data: { name: user.name, url } });
      },
    },
    socialProviders,
    session: {
      expiresIn: 60 * 60 * 24 * 30, // 30 dias
      updateAge: 60 * 60 * 24, // renovação deslizante diária
    },
    user: {
      additionalFields: {
        phone: { type: "string", required: false },
      },
    },
    rateLimit: {
      enabled: true,
      storage: "memory", // instância única da API (ADR-028)
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 60, max: 5 },
        "/request-password-reset": { window: 60, max: 3 },
        "/two-factor/*": { window: 60, max: 5 },
      },
    },
    // expo(): aceita o app nativo (esquema barber://) e devolve a sessão em cabeçalho para o SecureStore.
    plugins: [expo(), twoFactor({ issuer: "Barber" })],
  });
}

export type Auth = ReturnType<typeof createAuth>;
