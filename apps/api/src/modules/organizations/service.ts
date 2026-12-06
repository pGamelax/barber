import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import {
  ErrorCode,
  type CreateOrganizationInput,
  type Publication,
  type PublishCheck,
  type UpdateOrganizationInput,
} from "@barber/shared";
import type { Database } from "../../infra/db/client.js";
import { withDbContext, type Tx } from "../../infra/db/context.js";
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
  return withDbContext(
    db,
    { scope: "tenant", orgId, userId: params.userId },
    async (tx) => {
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
    },
  );
}

export async function getOrganization(
  db: Database,
  params: { orgId: string; userId: string },
) {
  const org = await withDbContext(
    db,
    { scope: "tenant", orgId: params.orgId, userId: params.userId },
    (tx) =>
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
    throw new AppError(
      ErrorCode.VALIDATION_ERROR,
      400,
      "Fuso horário inválido",
      { field: "timezone" },
    );
  }
  return withDbContext(
    db,
    { scope: "tenant", orgId: params.orgId, userId: params.userId },
    async (tx) => {
      const [current] = await tx
        .select()
        .from(organizations)
        .where(eq(organizations.id, params.orgId))
        .for("update");
      if (!current) throw errors.notFound();

      const changes: Partial<OrgRow> = {};
      for (const [key, value] of Object.entries(input) as [
        keyof UpdateOrganizationInput,
        unknown,
      ][]) {
        if (value !== undefined && current[key] !== value)
          (changes as Record<string, unknown>)[key] = value;
      }
      const changed = Object.keys(changes);
      if (changed.length === 0) return current;

      const [updated] = await tx
        .update(organizations)
        .set(changes)
        .where(eq(organizations.id, params.orgId))
        .returning();
      if (!updated) throw errors.notFound();

      await tx.insert(auditLogs).values({
        organizationId: params.orgId,
        actorUserId: params.userId,
        action: "organization.update",
        entityType: "organization",
        entityId: params.orgId,
        metadata: {
          changed,
          ...(changes.slug
            ? { slugFrom: current.slug, slugTo: changes.slug }
            : {}),
        },
      });
      return updated;
    },
  );
}

// ---------------------------------------------------------------- publicação (ADR-048)

type OrgRowT = typeof organizations.$inferSelect;

/** O que falta para a página receber clientes. Mesmas regras que a página pública usa. */
async function publicationOf(tx: Tx, org: OrgRowT): Promise<Publication> {
  const one = async (q: ReturnType<typeof sql>) =>
    ((await tx.execute<{ ok: boolean }>(q)).rows[0]?.ok ?? false) as boolean;
  const [services, barbers, hours] = await Promise.all([
    one(
      sql`select exists (select 1 from services where organization_id = ${org.id} and is_active) as ok`,
    ),
    one(sql`select exists (
      select 1 from barbers b
      join barber_services bs on bs.barber_id = b.id and bs.organization_id = b.organization_id
      join services s on s.id = bs.service_id and s.organization_id = bs.organization_id and s.is_active
      where b.organization_id = ${org.id} and b.is_active and b.accepts_online_booking) as ok`),
    one(
      sql`select exists (select 1 from business_hours where organization_id = ${org.id}) as ok`,
    ),
  ]);
  const checks: { key: PublishCheck; ok: boolean; required: boolean }[] = [
    {
      key: "address",
      ok: !!(org.addressLine?.trim() && org.city?.trim()),
      required: true,
    },
    { key: "services", ok: services, required: true },
    { key: "barbers", ok: barbers, required: true },
    { key: "business_hours", ok: hours, required: true },
    {
      key: "location",
      ok: org.latitude !== null && org.longitude !== null,
      required: false,
    },
  ];
  return {
    isPublished: org.isPublished,
    slug: org.slug,
    ready: checks.every((c) => c.ok || !c.required),
    checks,
  };
}

export async function getPublication(
  db: Database,
  params: { orgId: string; userId: string },
): Promise<Publication> {
  return withDbContext(
    db,
    { scope: "tenant", orgId: params.orgId, userId: params.userId },
    async (tx) => {
      const [org] = await tx
        .select()
        .from(organizations)
        .where(eq(organizations.id, params.orgId));
      if (!org) throw errors.notFound();
      return publicationOf(tx, org);
    },
  );
}

/** Publica (se tudo obrigatório estiver pronto) ou tira do ar. Despublicar nunca é bloqueado. */
export async function setPublication(
  db: Database,
  params: { orgId: string; userId: string; published: boolean },
): Promise<Publication> {
  return withDbContext(
    db,
    { scope: "tenant", orgId: params.orgId, userId: params.userId },
    async (tx) => {
      const [org] = await tx
        .select()
        .from(organizations)
        .where(eq(organizations.id, params.orgId))
        .for("update");
      if (!org) throw errors.notFound();
      const current = await publicationOf(tx, org);
      if (org.isPublished === params.published) return current;
      if (params.published && !current.ready) {
        const missing = current.checks
          .filter((c) => c.required && !c.ok)
          .map((c) => c.key);
        throw new AppError(
          ErrorCode.PUBLISH_NOT_READY,
          409,
          "Complete a configuração antes de publicar",
          { missing },
        );
      }
      const [updated] = await tx
        .update(organizations)
        .set({ isPublished: params.published })
        .where(eq(organizations.id, params.orgId))
        .returning();
      await tx.insert(auditLogs).values({
        organizationId: params.orgId,
        actorUserId: params.userId,
        action: params.published
          ? "organization.publish"
          : "organization.unpublish",
        entityType: "organization",
        entityId: params.orgId,
        metadata: {},
      });
      return { ...current, isPublished: updated!.isPublished };
    },
  );
}
