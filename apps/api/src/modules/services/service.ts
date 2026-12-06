import { and, asc, count, eq, sql } from "drizzle-orm";
import {
  ErrorCode,
  MAX_SERVICES_PER_ORG,
  type CreateServiceInput,
  type ServiceOutput,
  type UpdateServiceInput,
} from "@barber/shared";
import type { Database } from "../../infra/db/client.js";
import { withDbContext, type Tx } from "../../infra/db/context.js";
import { auditLogs, services } from "../../infra/db/schema/index.js";
import { AppError, errors, findPgError } from "../../shared/errors.js";

type Ctx = { orgId: string; userId: string };
type Row = typeof services.$inferSelect;

export function toServiceOutput(r: Row): ServiceOutput {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    durationMinutes: r.durationMinutes,
    bufferAfterMinutes: r.bufferAfterMinutes,
    priceCents: r.priceCents,
    currency: r.currency,
    isActive: r.isActive,
    position: r.position,
  };
}

/** Nome repetido entre os ativos vira erro de domínio (índice services_org_active_name_key). */
function mapNameTaken(err: unknown): never {
  const pg = findPgError(err);
  if (pg?.code === "23505" && pg.constraint === "services_org_active_name_key") {
    throw new AppError(ErrorCode.SERVICE_NAME_TAKEN, 409, "Já existe um serviço ativo com esse nome");
  }
  throw err;
}

async function audit(tx: Tx, ctx: Ctx, action: string, entityId: string, metadata: Record<string, unknown> = {}) {
  await tx.insert(auditLogs).values({ organizationId: ctx.orgId, actorUserId: ctx.userId, action, entityType: "service", entityId, metadata });
}

export async function listServices(db: Database, ctx: Ctx, includeInactive: boolean): Promise<ServiceOutput[]> {
  return withDbContext(db, { scope: "tenant", ...ctx }, async (tx) => {
    const rows = await tx
      .select()
      .from(services)
      .where(includeInactive ? eq(services.organizationId, ctx.orgId) : and(eq(services.organizationId, ctx.orgId), eq(services.isActive, true)))
      .orderBy(asc(services.position), asc(services.name));
    return rows.map(toServiceOutput);
  });
}

export async function createService(db: Database, ctx: Ctx, input: CreateServiceInput): Promise<ServiceOutput> {
  return withDbContext(db, { scope: "tenant", ...ctx }, async (tx) => {
    // Trava a barbearia para o limite e a posição não correrem em paralelo.
    await tx.execute(sql`select 1 from organizations where id = ${ctx.orgId} for update`);
    const [{ n } = { n: 0 }] = await tx.select({ n: count() }).from(services).where(eq(services.organizationId, ctx.orgId));
    if (n >= MAX_SERVICES_PER_ORG) {
      throw new AppError(ErrorCode.LIMIT_REACHED, 409, `Limite de ${MAX_SERVICES_PER_ORG} serviços por barbearia`);
    }
    const [row] = await tx
      .insert(services)
      .values({
        organizationId: ctx.orgId,
        name: input.name,
        description: input.description ?? null,
        durationMinutes: input.durationMinutes,
        bufferAfterMinutes: input.bufferAfterMinutes ?? 0,
        priceCents: input.priceCents,
        position: n,
      })
      .returning()
      .catch(mapNameTaken);
    if (!row) throw new Error("insert de serviço sem retorno");
    await audit(tx, ctx, "service.create", row.id);
    return toServiceOutput(row);
  });
}

export async function updateService(db: Database, ctx: Ctx, serviceId: string, input: UpdateServiceInput): Promise<ServiceOutput> {
  return withDbContext(db, { scope: "tenant", ...ctx }, async (tx) => {
    // RLS: serviço de outra barbearia não aparece aqui → 404.
    const [current] = await tx.select().from(services).where(eq(services.id, serviceId)).for("update");
    if (!current) throw errors.notFound("Serviço não encontrado");
    const changes = Object.fromEntries(
      Object.entries(input).filter(([k, v]) => v !== undefined && current[k as keyof Row] !== v),
    ) as Partial<Row>;
    const changed = Object.keys(changes);
    if (changed.length === 0) return toServiceOutput(current);
    const [row] = await tx.update(services).set(changes).where(eq(services.id, serviceId)).returning().catch(mapNameTaken);
    if (!row) throw errors.notFound("Serviço não encontrado");
    await audit(tx, ctx, changes.isActive === false ? "service.deactivate" : changes.isActive === true ? "service.activate" : "service.update", serviceId, { changed });
    return toServiceOutput(row);
  });
}

/** Recebe todos os ids da barbearia na nova ordem; qualquer diferença no conjunto é recusada. */
export async function reorderServices(db: Database, ctx: Ctx, ids: string[]): Promise<ServiceOutput[]> {
  return withDbContext(db, { scope: "tenant", ...ctx }, async (tx) => {
    const rows = await tx.select({ id: services.id }).from(services).where(eq(services.organizationId, ctx.orgId)).for("update");
    const existing = new Set(rows.map((r) => r.id));
    const unique = new Set(ids);
    if (unique.size !== ids.length || unique.size !== existing.size || ids.some((id) => !existing.has(id))) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, 400, "Envie todos os serviços da barbearia, cada um uma vez");
    }
    for (const [position, id] of ids.entries()) {
      await tx.update(services).set({ position }).where(eq(services.id, id));
    }
    await audit(tx, ctx, "service.reorder", ctx.orgId);
    const ordered = await tx.select().from(services).where(eq(services.organizationId, ctx.orgId)).orderBy(asc(services.position));
    return ordered.map(toServiceOutput);
  });
}
