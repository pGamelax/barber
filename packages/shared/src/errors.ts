/** Códigos de erro estáveis da API (ARCHITECTURE §3). Apps tratam pelo código, nunca pela mensagem. */
export const ErrorCode = {
  VALIDATION_ERROR: "VALIDATION_ERROR",
  UNAUTHENTICATED: "UNAUTHENTICATED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  CONFLICT: "CONFLICT",
  SLUG_TAKEN: "SLUG_TAKEN",
  SLOT_UNAVAILABLE: "SLOT_UNAVAILABLE",
  LAST_OWNER: "LAST_OWNER",
  ACCOUNT_OWNS_ORGANIZATION: "ACCOUNT_OWNS_ORGANIZATION",
  INVALID_TRANSITION: "INVALID_TRANSITION",
  TWO_FACTOR_REQUIRED: "TWO_FACTOR_REQUIRED",
  RECENT_LOGIN_REQUIRED: "RECENT_LOGIN_REQUIRED",
  RATE_LIMITED: "RATE_LIMITED",
  INTERNAL_ERROR: "INTERNAL_ERROR",
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export interface ApiErrorBody {
  error: { code: ErrorCode; message: string; requestId: string; details?: unknown };
}
