import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  ErrorCode,
  INVITE_TTL_DAYS,
  PHOTO_MAX_BYTES,
  type UploadPhotoInput,
  type CreateBarberInput,
  type CreateInvitationInput,
  type InvitationPreview,
  type OrgRole,
  type TeamOutput,
  type UpdateBarberInput,
  type UpdateMemberInput,
} from "@barber/shared";
import type { Database } from "../../infra/db/client.js";
import { withDbContext, type Tx } from "../../infra/db/context.js";
import {
  auditLogs,
  barberServices,
  barbers,
  mediaFiles,
  organizationInvitations,
  organizationMembers,
  organizations,
  services,
  users,
} from "../../infra/db/schema/index.js";
import { AppError, errors } from "../../shared/errors.js";
import { enqueueEmail } from "../../shared/outbox.js";

type Ctx = { orgId: string; userId: string; role: OrgRole };
const DAY = 24 * 60 * 60 * 1000;
const roleLabel: Record<"manager" | "barber", string> = { manager: "gerente", barber: "barbeiro" };

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Quem pode o quê na equipe (PRODUCT §3, P-19):
 * - dono: tudo;
 * - gerente: barbeiros, se `managers_can_manage_staff`; nunca outros gerentes nem o dono;
 * - barbeiro: nada.
 */
async function permissions(tx: Tx, ctx: Ctx) {
  if (ctx.role === "owner") return { barbers: true, managers: true };
  if (ctx.role !== "manager") return { barbers: false, managers: false };
  const [org] = await tx
    .select({ flag: organizations.managersCanManageStaff })
    .from(organizations)
    .where(eq(organizations.id, ctx.orgId));
  return { barbers: !!org?.flag, managers: false };
}

function deny(msg = "Sem permissão para gerenciar esta pessoa da equipe"): never {
  throw errors.forbidden(msg);
}

async function audit(tx: Tx, ctx: Ctx, action: string, entityType: string, entityId: string, metadata: Record<string, unknown> = {}) {
  await tx.insert(auditLogs).values({ organizationId: ctx.orgId, actorUserId: ctx.userId, action, entityType, entityId, metadata });
}

/** Função do membro ligado ao perfil de profissional (para o gerente não mexer em perfis do dono/gerentes). */
async function linkedRole(tx: Tx, barberUserId: string | null, orgId: string): Promise<OrgRole | null> {
  if (!barberUserId) return null;
  const [m] = await tx
    .select({ role: organizationMembers.role })
    .from(organizationMembers)
    .where(and(eq(organizationMembers.organizationId, orgId), eq(organizationMembers.userId, barberUserId)));
  return m?.role ?? null;
}

async function assertCanEditBarber(tx: Tx, ctx: Ctx, barber: { userId: string | null }) {
  const perm = await permissions(tx, ctx);
  if (!perm.barbers) deny();
  if (ctx.role === "manager" && barber.userId !== ctx.userId) {
    const r = await linkedRole(tx, barber.userId, ctx.orgId);
    if (r === "owner" || r === "manager") deny();
  }
}

async function assertServicesInOrg(tx: Tx, orgId: string, ids: string[]) {
  if (ids.length === 0) return;
  const found = await tx.select({ id: services.id }).from(services).where(and(eq(services.organizationId, orgId), inArray(services.id, ids)));
  if (found.length !== new Set(ids).size) throw new AppError(ErrorCode.VALIDATION_ERROR, 400, "Serviço inválido para esta barbearia");
}

async function replaceServices(tx: Tx, orgId: string, barberId: string, ids: string[]) {
  const unique = [...new Set(ids)];
  await assertServicesInOrg(tx, orgId, unique);
  await tx.delete(barberServices).where(eq(barberServices.barberId, barberId));
  if (unique.length) {
    await tx.insert(barberServices).values(unique.map((serviceId) => ({ barberId, serviceId, organizationId: orgId })));
  }
}

// ---------------------------------------------------------------- leitura

export async function getTeam(db: Database, ctx: Ctx): Promise<TeamOutput> {
  return withDbContext(db, { scope: "tenant", orgId: ctx.orgId, userId: ctx.userId }, async (tx) => {
    const perm = await permissions(tx, ctx);
    const members = await tx
      .select({
        memberId: organizationMembers.id,
        userId: organizationMembers.userId,
        role: organizationMembers.role,
        status: organizationMembers.status,
        name: users.name,
        email: users.email,
      })
      .from(organizationMembers)
      .innerJoin(users, eq(users.id, organizationMembers.userId))
      .where(eq(organizationMembers.organizationId, ctx.orgId))
      .orderBy(asc(users.name));
    const barberRows = await tx.select().from(barbers).where(eq(barbers.organizationId, ctx.orgId)).orderBy(asc(barbers.displayName));
    const links = await tx
      .select({ barberId: barberServices.barberId, serviceId: barberServices.serviceId })
      .from(barberServices)
      .where(eq(barberServices.organizationId, ctx.orgId));
    const invites = await tx
      .select()
      .from(organizationInvitations)
      .where(
        and(
          eq(organizationInvitations.organizationId, ctx.orgId),
          isNull(organizationInvitations.acceptedAt),
          isNull(organizationInvitations.revokedAt),
        ),
      )
      .orderBy(asc(organizationInvitations.createdAt));

    const barberByUser = new Map(barberRows.filter((b) => b.userId).map((b) => [b.userId!, b.id]));
    const now = Date.now();
    return {
      members: members.map((m) => ({ ...m, barberId: barberByUser.get(m.userId) ?? null, isMe: m.userId === ctx.userId })),
      barbers: barberRows.map((b) => ({
        id: b.id,
        displayName: b.displayName,
        bio: b.bio,
        isActive: b.isActive,
        acceptsOnlineBooking: b.acceptsOnlineBooking,
        hasAccount: !!b.userId,
        photoId: b.photoMediaId,
        serviceIds: links.filter((l) => l.barberId === b.id).map((l) => l.serviceId),
      })),
      invitations: invites.map((i) => ({
        id: i.id,
        name: i.name,
        email: i.email,
        role: i.role as "manager" | "barber",
        barberId: i.barberId,
        expiresAt: i.expiresAt.toISOString(),
        status: i.expiresAt.getTime() > now ? ("pending" as const) : ("expired" as const),
      })),
      canManageBarbers: perm.barbers,
      canManageManagers: perm.managers,
    };
  });
}

// ---------------------------------------------------------------- profissionais

export async function createBarber(db: Database, ctx: Ctx, input: CreateBarberInput) {
  return withDbContext(db, { scope: "tenant", orgId: ctx.orgId, userId: ctx.userId }, async (tx) => {
    const perm = await permissions(tx, ctx);
    // Dono/gerente pode criar o próprio perfil ("eu também atendo") mesmo sem a permissão de equipe.
    if (!input.linkSelf && !perm.barbers) deny();
    if (input.linkSelf) {
      const [existing] = await tx
        .select({ id: barbers.id })
        .from(barbers)
        .where(and(eq(barbers.organizationId, ctx.orgId), eq(barbers.userId, ctx.userId)));
      if (existing) throw new AppError(ErrorCode.CONFLICT, 409, "Você já tem um perfil de profissional nesta barbearia");
    }
    const [row] = await tx
      .insert(barbers)
      .values({ organizationId: ctx.orgId, displayName: input.displayName, bio: input.bio ?? null, userId: input.linkSelf ? ctx.userId : null })
      .returning();
    if (!row) throw new Error("insert de profissional sem retorno");
    await replaceServices(tx, ctx.orgId, row.id, input.serviceIds ?? []);
    await audit(tx, ctx, "barber.create", "barber", row.id, { withAccount: !!input.linkSelf });
    return row.id;
  });
}

export async function updateBarber(db: Database, ctx: Ctx, barberId: string, input: UpdateBarberInput) {
  return withDbContext(db, { scope: "tenant", orgId: ctx.orgId, userId: ctx.userId }, async (tx) => {
    const [b] = await tx.select().from(barbers).where(eq(barbers.id, barberId)).for("no key update");
    if (!b) throw errors.notFound("Profissional não encontrado");
    await assertCanEditBarber(tx, ctx, b);
    const changes = Object.fromEntries(Object.entries(input).filter(([k, v]) => v !== undefined && b[k as keyof typeof b] !== v));
    if (Object.keys(changes).length) {
      await tx.update(barbers).set(changes).where(eq(barbers.id, barberId));
      await audit(tx, ctx, "barber.update", "barber", barberId, { changed: Object.keys(changes) });
    }
  });
}

export async function setBarberServices(db: Database, ctx: Ctx, barberId: string, serviceIds: string[]) {
  return withDbContext(db, { scope: "tenant", orgId: ctx.orgId, userId: ctx.userId }, async (tx) => {
    const [b] = await tx.select().from(barbers).where(eq(barbers.id, barberId)).for("no key update");
    if (!b) throw errors.notFound("Profissional não encontrado");
    await assertCanEditBarber(tx, ctx, b);
    await replaceServices(tx, ctx.orgId, barberId, serviceIds);
    await audit(tx, ctx, "barber.services", "barber", barberId, { count: new Set(serviceIds).size });
  });
}

// ---------------------------------------------------------------- membros

export async function updateMember(db: Database, ctx: Ctx, memberId: string, input: UpdateMemberInput) {
  return withDbContext(db, { scope: "tenant", orgId: ctx.orgId, userId: ctx.userId }, async (tx) => {
    const [m] = await tx.select().from(organizationMembers).where(eq(organizationMembers.id, memberId)).for("update");
    if (!m) throw errors.notFound("Pessoa não encontrada na equipe");
    if (m.userId === ctx.userId) deny("Você não pode alterar a própria função ou acesso");
    if (m.role === "owner") deny("O proprietário não é alterado por aqui");
    const perm = await permissions(tx, ctx);
    const touchesManager = m.role === "manager" || input.role === "manager";
    if (touchesManager ? !perm.managers : !perm.barbers) deny();

    const changes: Partial<typeof m> = {};
    if (input.role && input.role !== m.role) changes.role = input.role;
    if (input.status && input.status !== m.status) changes.status = input.status;
    if (!Object.keys(changes).length) return;
    await tx.update(organizationMembers).set(changes).where(eq(organizationMembers.id, memberId));
    // Desativar a pessoa tira o perfil dela da agenda; reativar devolve.
    if (changes.status) {
      await tx
        .update(barbers)
        .set({ isActive: changes.status === "active" })
        .where(and(eq(barbers.organizationId, ctx.orgId), eq(barbers.userId, m.userId)));
    }
    await audit(tx, ctx, "member.update", "member", memberId, { changed: Object.keys(changes), role: changes.role, status: changes.status });
  });
}

// ---------------------------------------------------------------- convites

export async function createInvitation(db: Database, ctx: Ctx, input: CreateInvitationInput, appUrl: string) {
  const token = randomBytes(32).toString("base64url");
  return withDbContext(db, { scope: "tenant", orgId: ctx.orgId, userId: ctx.userId }, async (tx) => {
    const perm = await permissions(tx, ctx);
    if (input.role === "manager" ? !perm.managers : !perm.barbers) deny();
    if (input.barberId) {
      if (input.role !== "barber") throw new AppError(ErrorCode.VALIDATION_ERROR, 400, "Só convites de profissional podem ser ligados a um perfil");
      const [b] = await tx.select().from(barbers).where(eq(barbers.id, input.barberId));
      if (!b) throw errors.notFound("Profissional não encontrado");
      if (b.userId) throw new AppError(ErrorCode.BARBER_TAKEN, 409, "Este profissional já tem conta no app");
    }
    // Já é da equipe (ativo)?
    const [already] = await tx
      .select({ id: organizationMembers.id })
      .from(organizationMembers)
      .innerJoin(users, eq(users.id, organizationMembers.userId))
      .where(
        and(
          eq(organizationMembers.organizationId, ctx.orgId),
          sql`lower(${users.email}) = ${input.email}`,
          eq(organizationMembers.status, "active"),
        ),
      );
    if (already) throw new AppError(ErrorCode.ALREADY_MEMBER, 409, "Esta pessoa já faz parte da equipe");

    // Convite pendente para o mesmo e-mail: expirado é cancelado; válido bloqueia.
    const [pending] = await tx
      .select()
      .from(organizationInvitations)
      .where(
        and(
          eq(organizationInvitations.organizationId, ctx.orgId),
          eq(organizationInvitations.email, input.email),
          isNull(organizationInvitations.acceptedAt),
          isNull(organizationInvitations.revokedAt),
        ),
      )
      .for("update");
    if (pending && pending.expiresAt.getTime() > Date.now()) {
      throw new AppError(ErrorCode.INVITE_PENDING, 409, "Já existe um convite pendente para este e-mail. Cancele-o para enviar outro.");
    }
    if (pending) await tx.update(organizationInvitations).set({ revokedAt: new Date() }).where(eq(organizationInvitations.id, pending.id));

    const [inv] = await tx
      .insert(organizationInvitations)
      .values({
        organizationId: ctx.orgId,
        email: input.email,
        name: input.name,
        role: input.role,
        barberId: input.barberId ?? null,
        tokenHash: hashToken(token),
        invitedBy: ctx.userId,
        expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * DAY),
      })
      .returning();
    if (!inv) throw new Error("insert de convite sem retorno");

    const [org] = await tx.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, ctx.orgId));
    const [me] = await tx.select({ name: users.name }).from(users).where(eq(users.id, ctx.userId));
    await enqueueEmail(
      tx,
      {
        template: "team_invite",
        to: input.email,
        data: {
          name: input.name,
          inviterName: me?.name ?? "A equipe",
          organizationName: org?.name ?? "",
          roleLabel: roleLabel[input.role],
          url: `${appUrl.replace(/\/$/, "")}/convite?token=${token}`,
          expiresDays: INVITE_TTL_DAYS,
        },
      },
      ctx.orgId,
    );
    await audit(tx, ctx, "invitation.create", "invitation", inv.id, { role: input.role, linkedBarber: !!input.barberId });
    return inv.id;
  });
}

export async function revokeInvitation(db: Database, ctx: Ctx, invitationId: string) {
  return withDbContext(db, { scope: "tenant", orgId: ctx.orgId, userId: ctx.userId }, async (tx) => {
    const [inv] = await tx.select().from(organizationInvitations).where(eq(organizationInvitations.id, invitationId)).for("update");
    if (!inv) throw errors.notFound("Convite não encontrado");
    const perm = await permissions(tx, ctx);
    if (inv.role === "manager" ? !perm.managers : !perm.barbers) deny();
    if (inv.acceptedAt || inv.revokedAt) throw new AppError(ErrorCode.INVITE_USED, 409, "Este convite já foi usado ou cancelado");
    await tx.update(organizationInvitations).set({ revokedAt: new Date() }).where(eq(organizationInvitations.id, invitationId));
    await audit(tx, ctx, "invitation.revoke", "invitation", invitationId);
  });
}

export async function previewInvitation(db: Database, userId: string, token: string): Promise<InvitationPreview> {
  const rows = await withDbContext(db, { scope: "self", userId }, (tx) =>
    tx.execute<{
      organization_id: string;
      organization_name: string;
      role: "manager" | "barber";
      email: string;
      inviter_name: string;
      expires_at: string | Date;
      status: InvitationPreview["status"];
    }>(sql`select * from app.invitation_preview(${hashToken(token)})`),
  );
  const r = rows.rows[0];
  if (!r) throw new AppError(ErrorCode.INVITE_INVALID, 404, "Convite não encontrado");
  return {
    organizationId: r.organization_id,
    organizationName: r.organization_name,
    role: r.role,
    email: r.email,
    inviterName: r.inviter_name,
    expiresAt: new Date(r.expires_at).toISOString(),
    status: r.status,
  };
}

export async function acceptInvitation(db: Database, userId: string, token: string): Promise<string> {
  const res = await withDbContext(db, { scope: "self", userId }, (tx) =>
    tx.execute<{ org: string }>(sql`select app.accept_invitation(${hashToken(token)}) as org`),
  );
  return res.rows[0]!.org;
}

// ---------------------------------------------------------------- foto (ADR-046)

/** O conteúdo é mesmo uma imagem do tipo declarado? (não confia na extensão nem no cabeçalho) */
function sniff(bytes: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes.length > 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

/** Quem edita o perfil — ou o próprio profissional — troca a foto. */
async function assertCanChangePhoto(tx: Tx, ctx: Ctx, barber: { userId: string | null }) {
  if (barber.userId && barber.userId === ctx.userId) return;
  await assertCanEditBarber(tx, ctx, barber);
}

export async function setBarberPhoto(db: Database, ctx: Ctx, barberId: string, input: UploadPhotoInput) {
  const bytes = Buffer.from(input.data, "base64");
  if (bytes.length < 100 || bytes.length > PHOTO_MAX_BYTES) {
    throw new AppError(ErrorCode.VALIDATION_ERROR, 400, "A foto precisa ter até 400 KB");
  }
  const kind = sniff(bytes);
  if (!kind || kind !== input.contentType) throw new AppError(ErrorCode.VALIDATION_ERROR, 400, "Envie uma imagem JPG, PNG ou WebP");
  return withDbContext(db, { scope: "tenant", orgId: ctx.orgId, userId: ctx.userId }, async (tx) => {
    const [b] = await tx.select().from(barbers).where(eq(barbers.id, barberId)).for("no key update");
    if (!b) throw errors.notFound("Profissional não encontrado");
    await assertCanChangePhoto(tx, ctx, b);
    const [m] = await tx
      .insert(mediaFiles)
      .values({ organizationId: ctx.orgId, contentType: kind, bytes, sha256: createHash("sha256").update(bytes).digest("hex"), createdBy: ctx.userId })
      .returning({ id: mediaFiles.id });
    await tx.update(barbers).set({ photoMediaId: m!.id, updatedAt: new Date() }).where(eq(barbers.id, barberId));
    if (b.photoMediaId) await tx.delete(mediaFiles).where(eq(mediaFiles.id, b.photoMediaId));
    await audit(tx, ctx, "barber.photo", "barber", barberId, { bytes: bytes.length, type: kind });
    return m!.id;
  });
}

export async function removeBarberPhoto(db: Database, ctx: Ctx, barberId: string) {
  return withDbContext(db, { scope: "tenant", orgId: ctx.orgId, userId: ctx.userId }, async (tx) => {
    const [b] = await tx.select().from(barbers).where(eq(barbers.id, barberId)).for("no key update");
    if (!b) throw errors.notFound("Profissional não encontrado");
    await assertCanChangePhoto(tx, ctx, b);
    if (!b.photoMediaId) return;
    await tx.update(barbers).set({ photoMediaId: null, updatedAt: new Date() }).where(eq(barbers.id, barberId));
    await tx.delete(mediaFiles).where(eq(mediaFiles.id, b.photoMediaId));
    await audit(tx, ctx, "barber.photo_remove", "barber", barberId);
  });
}

/** Imagem por id (público: o id é aleatório e muda a cada foto). */
export async function getMedia(db: Database, id: string) {
  const res = await withDbContext(db, { scope: "public" }, (tx) =>
    tx.execute<{ content_type: string; bytes: Buffer; sha256: string }>(sql`select * from app.media_get(${id})`),
  );
  return res.rows[0] ?? null;
}
