import { sql } from "drizzle-orm";
import type { Database } from "./client.js";

/**
 * Escopos de acesso (DATABASE.md §3):
 * - tenant: equipe operando a organização da rota (exige orgId)
 * - self: o próprio usuário listando seus vínculos
 * - customer: cliente lendo os próprios dados
 * - public: leitura pública (somente organizações publicadas e operacionais)
 * - admin: SUPER_ADMIN, definido só depois de verificar platform_admins + 2FA
 */
export type DbScope = "tenant" | "self" | "customer" | "public" | "admin";

export interface DbContext {
  scope: DbScope;
  userId?: string | null;
  orgId?: string | null;
}

export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/**
 * Única forma de acessar tabelas de tenant (ADR-021). Abre uma transação e define o contexto
 * RLS com set_config(..., true): as variáveis valem só nesta transação e somem quando a
 * conexão volta ao pool, então uma requisição nunca herda o contexto de outra.
 */
export async function withDbContext<T>(db: Database, ctx: DbContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (ctx.scope === "tenant" && !ctx.orgId) {
    throw new Error("withDbContext: escopo 'tenant' exige orgId");
  }
  if ((ctx.scope === "self" || ctx.scope === "customer") && !ctx.userId) {
    throw new Error(`withDbContext: escopo '${ctx.scope}' exige userId`);
  }
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.user_id', ${ctx.userId ?? ""}, true),
                 set_config('app.org_id', ${ctx.orgId ?? ""}, true),
                 set_config('app.scope', ${ctx.scope}, true)`,
    );
    return fn(tx);
  });
}
