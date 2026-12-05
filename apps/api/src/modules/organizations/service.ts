import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { CreateOrganizationInput } from "@barber/shared";
import type { Database } from "../../infra/db/client.js";
import { withDbContext } from "../../infra/db/context.js";
import {
  auditLogs,
  organizationMembers,
  organizations,
  outboxEvents,
  subscriptions,
} from "../../infra/db/schema/index.js";
import { errors } from "../../shared/errors.js";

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
