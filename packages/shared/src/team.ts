import { z } from "zod";

/** Equipe (Fase 2, entrega 3). */
export const INVITE_TTL_DAYS = 7;

const name = z.string().trim().min(2, "informe o nome").max(80);
const bio = z
  .string()
  .trim()
  .max(300)
  .transform((v) => (v === "" ? null : v))
  .nullable();

export const inviteRoleSchema = z.enum(["manager", "barber"]);
export type InviteRole = z.infer<typeof inviteRoleSchema>;

export const createInvitationInput = z.object({
  name,
  email: z.email("e-mail inválido").trim().toLowerCase(),
  role: inviteRoleSchema,
  /** Opcional: liga a conta a um profissional já cadastrado sem app (P-13). */
  barberId: z.uuid().optional(),
});
export type CreateInvitationInput = z.infer<typeof createInvitationInput>;

export const createBarberInput = z.object({
  displayName: name,
  bio: bio.optional().default(null),
  /** true = o próprio usuário (dono/gerente que também atende). */
  linkSelf: z.boolean().optional().default(false),
  serviceIds: z.array(z.uuid()).max(100).optional().default([]),
});
export type CreateBarberInput = z.input<typeof createBarberInput>;

export const updateBarberInput = z
  .object({ displayName: name, bio, isActive: z.boolean(), acceptsOnlineBooking: z.boolean() })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "nada para alterar");
export type UpdateBarberInput = z.infer<typeof updateBarberInput>;

export const setBarberServicesInput = z.object({ serviceIds: z.array(z.uuid()).max(100) });

export const updateMemberInput = z
  .object({ role: inviteRoleSchema, status: z.enum(["active", "disabled"]) })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "nada para alterar");
export type UpdateMemberInput = z.infer<typeof updateMemberInput>;

export const acceptInvitationInput = z.object({ token: z.string().min(20).max(200) });

export const teamMemberOutput = z.object({
  memberId: z.uuid(),
  userId: z.uuid(),
  name: z.string(),
  email: z.string(),
  role: z.enum(["owner", "manager", "barber"]),
  status: z.enum(["invited", "active", "disabled"]),
  barberId: z.uuid().nullable(),
  isMe: z.boolean(),
});

export const teamBarberOutput = z.object({
  id: z.uuid(),
  displayName: z.string(),
  bio: z.string().nullable(),
  isActive: z.boolean(),
  acceptsOnlineBooking: z.boolean(),
  /** Tem conta no app (ligada a um usuário)? */
  hasAccount: z.boolean(),
  /** Foto (GET /v1/media/:id); nula = iniciais. */
  photoId: z.uuid().nullable(),
  serviceIds: z.array(z.uuid()),
});

export const teamInvitationOutput = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  role: inviteRoleSchema,
  barberId: z.uuid().nullable(),
  expiresAt: z.iso.datetime({ offset: true }),
  status: z.enum(["pending", "expired"]),
});

export const teamOutput = z.object({
  members: z.array(teamMemberOutput),
  barbers: z.array(teamBarberOutput),
  invitations: z.array(teamInvitationOutput),
  /** O que quem pediu pode fazer (o app esconde botões; a API confere de novo). */
  canManageBarbers: z.boolean(),
  canManageManagers: z.boolean(),
});
export type TeamOutput = z.infer<typeof teamOutput>;
export type TeamBarber = z.infer<typeof teamBarberOutput>;
export type TeamMember = z.infer<typeof teamMemberOutput>;
export type TeamInvitation = z.infer<typeof teamInvitationOutput>;

export const invitationPreviewOutput = z.object({
  organizationId: z.uuid(),
  organizationName: z.string(),
  role: inviteRoleSchema,
  email: z.string(),
  inviterName: z.string(),
  expiresAt: z.iso.datetime({ offset: true }),
  status: z.enum(["pending", "expired", "accepted", "revoked"]),
});
export type InvitationPreview = z.infer<typeof invitationPreviewOutput>;

/** Foto do profissional (ADR-046): imagem já reduzida pelo app, em base64. */
export const PHOTO_MAX_BYTES = 400_000;
export const uploadPhotoInput = z
  .object({
    contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    /** Base64 sem o prefixo "data:". */
    data: z.string().min(100).max(Math.ceil((PHOTO_MAX_BYTES * 4) / 3) + 8),
  })
  .strict();
export type UploadPhotoInput = z.infer<typeof uploadPhotoInput>;
