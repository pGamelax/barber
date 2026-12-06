import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { ErrorCode, type CreateOrganizationInput, type UpdateOrganizationInput } from "@barber/shared";
import type { Database } from "../../infra/db/client.js";
import { withDbContext } from "../../infra/db/context.js";
import {
  auditLogs,
  organizationMembers,
  organizations,
  outboxEvents,
  subscriptions,
} from "../../infra/db/schema/index.js";
import { AppError, errors } from "../../shared/errors.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Cadastro self-service da barbearia pelo proprietário (P-24): organização + vínculo de owner +
 * trial (P-11) + evento no outbox, tudo numa transação. O id é gerado aqui para que o contexto
 * RLS 'tenant' já aponte para a nova organização desde o primeiro insert.
 */
export async function createOrganization(
  db: Database,
  params: { userId: string; input: CreateOrganizationInput; trialDays: number },
) {
  const orgId = randomUUID();
  return withDbContext(db, { scope: "tenant", orgId, userId: params.userId }, async (tx) => {
    const [org] = await tx
      .insert(organizations)
      .values({
        id: orgId,
        name: params.input.name,
        slug: params.input.slug,
        timezone: params.input.timezone,
        phone: params.input.phone,
      })
      .returning();
    if (!org) throw new Error("insert de organização não retornou linha");

    await tx.insert(organizationMembers).values({
      organizationId: orgId,
      userId: params.userId,
      role: "owner",
      status: "active",
    });

    await tx.insert(subscriptions).values({
      organizationId: orgId,
      status: "trialing",
      trialEndsAt: new Date(Date.now() + params.trialDays * DAY_MS),
    });

    await tx.insert(outboxEvents).values({
      organizationId: orgId,
      eventType: "organization.created",
      payload: { organizationId: orgId, ownerUserId: params.userId },
    });

    await tx.insert(auditLogs).values({
      organizationId: orgId,
      actorUserId: params.userId,
      action: "organization.create",
      entityType: "organization",
      entityId: orgId,
    });

    return org;
  });
}

export async function getOrganization(db: Database, params: { orgId: string; userId: string }) {
  const org = await withDbContext(db, { scope: "tenant", orgId: params.orgId, userId: params.userId }, (tx) =>
    tx
      .select()
      .from(organizations)
      .where(eq(organizations.id, params.orgId))
      .then((rows) => rows[0]),
  );
  if (!org) throw errors.notFound();
  return org;
}


/** Fuso IANA reconhecido pelo Node (o banco confere de novo no trigger). */
export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

type OrgRow = typeof organizations.$inferSelect;

/**
 * Edição dos dados e regras da barbearia (Fase 2, entrega 1). Só o OWNER chega aqui (guard da rota).
 * Grava apenas o que mudou e registra na auditoria os nomes dos campos alterados (sem valores,
 * exceto o endereço do link, que é público e útil para suporte).
 */
export async function updateOrganization(
  db: Database,
  params: { orgId: string; userId: string; input: UpdateOrganizationInput },
): Promise<OrgRow> {
  const { input } = params;
  if (input.timezone !== undefined && !isValidTimezone(input.timezone)) {
    throw new AppError(ErrorCode.VALIDATION_ERROR, 400, "Fuso horário inválido", { field: "timezone" });
  }
  return withDbContext(db, { scope: "tenant", orgId: params.orgId, userId: params.userId }, async (tx) => {
    const [current] = await tx.select().from(organizations).where(eq(organizations.id, params.orgId)).for("update");
    if (!current) throw errors.notFound();

    const changes: Partial<OrgRow> = {};
    for (const [key, value] of Object.entries(input) as [keyof UpdateOrganizationInput, unknown][]) {
      if (value !== undefined && current[key] !== value) (changes as Record<string, unknown>)[key] = value;
    }
    const changed = Object.keys(changes);
    if (changed.length === 0) return current;

    const [updated] = await tx.update(organizations).set(changes).where(eq(organizations.id, params.orgId)).returning();
    if (!updated) throw errors.notFound();

    await tx.insert(auditLogs).values({
      organizationId: params.orgId,
      actorUserId: params.userId,
      action: "organization.update",
      entityType: "organization",
      entityId: params.orgId,
      metadata: {
        changed,
        ...(changes.slug ? { slugFrom: current.slug, slugTo: changes.slug } : {}),
      },
    });
    return updated;
  });
}
