/**
 * Mensagens em pt-BR para os códigos de erro do Better Auth (o servidor responde em inglês).
 * Códigos da nossa API já vêm com mensagem em português.
 */
const AUTH_ERRORS: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "E-mail ou senha incorretos.",
  USER_ALREADY_EXISTS: "Já existe uma conta com este e-mail.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "Já existe uma conta com este e-mail.",
  EMAIL_NOT_VERIFIED: "Confirme seu e-mail antes de entrar. Enviamos um link para sua caixa de entrada.",
  PASSWORD_TOO_SHORT: "A senha precisa de pelo menos 8 caracteres.",
  PASSWORD_TOO_LONG: "A senha é longa demais.",
  INVALID_EMAIL: "E-mail inválido.",
  INVALID_TOKEN: "Este link expirou ou já foi usado. Peça um novo.",
  TOO_MANY_REQUESTS: "Muitas tentativas. Aguarde um minuto e tente de novo.",
};

export function authErrorMessage(error: { code?: string; status?: number; message?: string } | null | undefined): string {
  if (!error) return "Algo deu errado. Tente de novo.";
  if (error.status === 429) return AUTH_ERRORS.TOO_MANY_REQUESTS!;
  if (error.code && AUTH_ERRORS[error.code]) return AUTH_ERRORS[error.code]!;
  return "Algo deu errado. Tente de novo.";
}
