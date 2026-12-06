import { twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3333").replace(/\/$/, "");

/** Sessão em cookie httpOnly da API; este painel não guarda nenhum token. */
export const authClient = createAuthClient({
  baseURL: API_URL,
  basePath: "/v1/auth",
  fetchOptions: { credentials: "include" },
  plugins: [twoFactorClient()],
});

const AUTH_ERRORS: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "E-mail ou senha incorretos.",
  EMAIL_NOT_VERIFIED: "Confirme o e-mail da conta antes de entrar.",
  INVALID_CODE: "Código inválido. Confira o horário do celular e tente de novo.",
  INVALID_TWO_FACTOR_COOKIE: "A etapa de verificação expirou. Entre de novo.",
  INVALID_PASSWORD: "Senha incorreta.",
};

export function authError(err: { code?: string; status?: number } | null | undefined): string {
  if (err?.status === 429) return "Muitas tentativas. Aguarde um minuto.";
  return (err?.code && AUTH_ERRORS[err.code]) || "Não foi possível concluir. Tente de novo.";
}
