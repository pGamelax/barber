import { ErrorCode } from "@barber/shared";

export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly statusCode: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const errors = {
  unauthenticated: () => new AppError(ErrorCode.UNAUTHENTICATED, 401, "Autenticação necessária"),
  forbidden: (msg = "Acesso negado") => new AppError(ErrorCode.FORBIDDEN, 403, msg),
  /** Recurso de outra organização responde 404, não 403, para não revelar que existe. */
  notFound: (msg = "Recurso não encontrado") => new AppError(ErrorCode.NOT_FOUND, 404, msg),
  conflict: (code: ErrorCode, msg: string) => new AppError(code, 409, msg),
};

interface PgErrorLike {
  code: string;
  constraint?: string;
  hint?: string;
}

/** Drizzle embrulha o erro do driver em `cause`; procura o erro do PostgreSQL na cadeia. */
export function findPgError(err: unknown): PgErrorLike | undefined {
  let current: unknown = err;
  for (let i = 0; i < 5 && current; i++) {
    if (typeof current === "object" && current !== null && "code" in current && "severity" in current) {
      return current as PgErrorLike;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

/** Converte violações de invariantes do banco em erros de domínio estáveis. */
export function mapDatabaseError(err: unknown): AppError | undefined {
  const pgErr = findPgError(err);
  if (!pgErr) return undefined;
  if (pgErr.code === "23P01" && pgErr.constraint === "appointments_no_overlap") {
    return errors.conflict(ErrorCode.SLOT_UNAVAILABLE, "Horário indisponível");
  }
  if (pgErr.code === "23514" && pgErr.hint === "LAST_OWNER") {
    return errors.conflict(ErrorCode.LAST_OWNER, "A barbearia precisa de pelo menos um proprietário ativo");
  }
  if (pgErr.code === "23514" && pgErr.hint === "OWNS_ORGANIZATION") {
    return errors.conflict(
      ErrorCode.ACCOUNT_OWNS_ORGANIZATION,
      "Você é o único proprietário de uma barbearia. Transfira a propriedade antes de excluir a conta",
    );
  }
  const inviteErrors: Record<string, [ErrorCode, number, string]> = {
    INVITE_INVALID: [ErrorCode.INVITE_INVALID, 404, "Convite não encontrado"],
    INVITE_EXPIRED: [ErrorCode.INVITE_EXPIRED, 410, "Este convite expirou. Peça um novo a quem convidou."],
    INVITE_USED: [ErrorCode.INVITE_USED, 409, "Este convite já foi usado ou cancelado."],
    INVITE_EMAIL_MISMATCH: [ErrorCode.INVITE_EMAIL_MISMATCH, 403, "Este convite foi enviado para outro e-mail. Entre com a conta desse e-mail."],
    ALREADY_MEMBER: [ErrorCode.ALREADY_MEMBER, 409, "Você já faz parte desta barbearia."],
    BARBER_TAKEN: [ErrorCode.BARBER_TAKEN, 409, "Este perfil de profissional já está ligado a outra conta."],
  };
  if (pgErr.code === "23514" && pgErr.hint && inviteErrors[pgErr.hint]) {
    const [code, status, message] = inviteErrors[pgErr.hint]!;
    return new AppError(code, status, message);
  }
  if (pgErr.code === "23514" && pgErr.hint === "INVALID_TRANSITION") {
    return errors.conflict(ErrorCode.INVALID_TRANSITION, "Mudança de status não permitida");
  }
  if (pgErr.code === "23505" && pgErr.constraint === "organizations_slug_unique") {
    return errors.conflict(ErrorCode.SLUG_TAKEN, "Este endereço já está em uso");
  }
  return undefined;
}
