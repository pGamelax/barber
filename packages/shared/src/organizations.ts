import { z } from "zod";

export const SLUG_REGEX = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const RESERVED_SLUGS = new Set([
  "admin", "api", "app", "www", "cdn", "auth", "login", "cadastro", "barbearia", "barbearias",
  "suporte", "ajuda", "termos", "privacidade", "static", "assets", "v1",
]);

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(60)
  .regex(SLUG_REGEX, "use letras minúsculas, números e hífens")
  .refine((s) => !RESERVED_SLUGS.has(s), "endereço reservado");

export const createOrganizationInput = z.object({
  name: z.string().trim().min(2).max(120),
  slug: slugSchema,
  timezone: z.string().default("America/Sao_Paulo"),
  phone: z
    .string()
    .regex(/^\+[1-9]\d{7,14}$/, "telefone no formato internacional, ex.: +5511999999999")
    .optional(),
});
export type CreateOrganizationInput = z.infer<typeof createOrganizationInput>;

export const orgRoleSchema = z.enum(["owner", "manager", "barber"]);
export type OrgRole = z.infer<typeof orgRoleSchema>;

export const organizationOutput = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  timezone: z.string(),
  status: z.enum(["active", "suspended"]),
  isPublished: z.boolean(),
  createdAt: z.iso.datetime({ offset: true }),
});
export type OrganizationOutput = z.infer<typeof organizationOutput>;

export const userContextOutput = z.object({
  organizationId: z.uuid(),
  organizationName: z.string(),
  organizationSlug: z.string(),
  role: orgRoleSchema,
});
