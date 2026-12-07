import { z } from "zod";

export const SLUG_REGEX = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const RESERVED_SLUGS = new Set([
  "nearby",
  "perto",
  "admin",
  "api",
  "app",
  "www",
  "cdn",
  "auth",
  "login",
  "cadastro",
  "barbearia",
  "barbearias",
  "suporte",
  "ajuda",
  "termos",
  "privacidade",
  "static",
  "assets",
  "v1",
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
    .regex(
      /^\+[1-9]\d{7,14}$/,
      "telefone no formato internacional, ex.: +5511999999999",
    )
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

// ---------------------------------------------------------------- Fase 2: dados e regras da barbearia

/** Fusos do Brasil (P-22: lançamento só no Brasil). A API aceita qualquer fuso IANA válido. */
export const BR_TIMEZONES = [
  {
    value: "America/Sao_Paulo",
    label: "Brasília (SP, RJ, MG, Sul, GO, DF, BA…)",
  },
  { value: "America/Manaus", label: "Amazonas (Manaus)" },
  { value: "America/Cuiaba", label: "Mato Grosso (Cuiabá)" },
  { value: "America/Campo_Grande", label: "Mato Grosso do Sul" },
  { value: "America/Porto_Velho", label: "Rondônia" },
  { value: "America/Boa_Vista", label: "Roraima" },
  { value: "America/Rio_Branco", label: "Acre" },
  { value: "America/Belem", label: "Pará / Amapá (Belém)" },
  { value: "America/Fortaleza", label: "Ceará, RN, PB, PI, MA" },
  { value: "America/Recife", label: "Pernambuco" },
  { value: "America/Maceio", label: "Alagoas / Sergipe" },
  { value: "America/Araguaina", label: "Tocantins" },
  { value: "America/Noronha", label: "Fernando de Noronha" },
] as const;

export const BR_STATES = [
  "AC",
  "AL",
  "AP",
  "AM",
  "BA",
  "CE",
  "DF",
  "ES",
  "GO",
  "MA",
  "MT",
  "MS",
  "MG",
  "PA",
  "PB",
  "PR",
  "PE",
  "PI",
  "RJ",
  "RN",
  "RS",
  "RO",
  "RR",
  "SC",
  "SP",
  "SE",
  "TO",
] as const;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullable();

export const bookingRulesSchema = z.object({
  /** Passo da grade de horários oferecidos ao cliente. */
  bookingSlotIntervalMinutes: z.number().int().min(5).max(120).multipleOf(5),
  /** Antecedência mínima para o cliente agendar (0 = a qualquer momento). Até 7 dias. */
  minBookingNoticeMinutes: z
    .number()
    .int()
    .min(0)
    .max(7 * 24 * 60),
  /** Até quantos dias à frente o cliente pode agendar. */
  maxBookingDaysAhead: z.number().int().min(1).max(365),
  /** Até quanto tempo antes o cliente pode cancelar sozinho (0 = até a hora). Até 7 dias. */
  cancellationWindowMinutes: z
    .number()
    .int()
    .min(0)
    .max(7 * 24 * 60),
  autoConfirmAppointments: z.boolean(),
  /** Faltas nos últimos 90 dias que bloqueiam o agendamento online; 0 = não bloqueia (P-35). */
  noShowBlockThreshold: z.number().int().min(0).max(20),
});

/** Permissões configuráveis da equipe (P-19). */
export const staffPermissionsSchema = z.object({
  managersCanManageStaff: z.boolean(),
  barbersCanManageOwnAvailability: z.boolean(),
  barbersCanBlockTime: z.boolean(),
});

export const organizationProfileSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: slugSchema,
  description: optionalText(500),
  phone: z
    .string()
    .regex(
      /^\+[1-9]\d{7,14}$/,
      "telefone no formato internacional, ex.: +5511999999999",
    )
    .nullable(),
  email: z
    .email("e-mail inválido")
    .nullable()
    .or(z.literal("").transform(() => null)),
  timezone: z.string().min(3).max(64),
  addressLine: optionalText(160),
  addressNumber: optionalText(20),
  addressComplement: optionalText(80),
  district: optionalText(80),
  city: optionalText(80),
  state: z.enum(BR_STATES).nullable(),
  postalCode: z
    .string()
    .transform((v) => v.replace(/\D/g, ""))
    .pipe(z.string().regex(/^(\d{8})?$/, "CEP com 8 dígitos"))
    .transform((v) => (v === "" ? null : v))
    .nullable(),
});

/** PATCH: qualquer subconjunto dos campos editáveis, ao menos um. Campos desconhecidos são recusados. */
/** Localização da barbearia (ADR-047): as duas juntas, ou as duas nulas. */
export const locationSchema = z.object({
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
});

export const updateOrganizationInput = organizationProfileSchema
  .extend(bookingRulesSchema.shape)
  .extend(staffPermissionsSchema.shape)
  .extend(locationSchema.shape)
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "nada para alterar")
  .refine(
    (v) =>
      (v.latitude === undefined) === (v.longitude === undefined) &&
      (v.latitude === null) === (v.longitude === null),
    {
      message: "envie latitude e longitude juntas",
      path: ["latitude"],
    },
  );
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationInput>;

export const organizationDetailsOutput = organizationOutput.extend({
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  description: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  addressLine: z.string().nullable(),
  addressNumber: z.string().nullable(),
  addressComplement: z.string().nullable(),
  district: z.string().nullable(),
  city: z.string().nullable(),
  state: z.string().nullable(),
  postalCode: z.string().nullable(),
  country: z.string(),
  bookingRules: bookingRulesSchema,
  permissions: staffPermissionsSchema,
  /** Função de quem está pedindo; o app usa para mostrar só leitura. */
  myRole: orgRoleSchema,
});
export type OrganizationDetailsOutput = z.infer<
  typeof organizationDetailsOutput
>;

/** Endereço encontrado pelo CEP (GET /v1/cep/:cep). Campos podem vir vazios em CEP geral de cidade. */
export const cepLookupOutput = z.object({
  cep: z.string(),
  street: z.string(),
  district: z.string(),
  city: z.string(),
  state: z.string(),
});

/** Coordenadas aproximadas de um CEP (para o cliente que não liberou a localização). */
export const cepLocationOutput = z.object({
  cep: z.string(),
  city: z.string(),
  state: z.string(),
  latitude: z.number(),
  longitude: z.number(),
});
export type CepLocation = z.infer<typeof cepLocationOutput>;
export type CepLookupOutput = z.infer<typeof cepLookupOutput>;

/**
 * Publicação da página de agendamento (Fase 3, entrega 3; ADR-048). Itens obrigatórios
 * bloqueiam a publicação; "location" só avisa (sem ela a barbearia não aparece em "Perto de você").
 */
export const PUBLISH_CHECKS = [
  "address",
  "services",
  "barbers",
  "business_hours",
  "location",
] as const;
export type PublishCheck = (typeof PUBLISH_CHECKS)[number];
export const publicationOutput = z.object({
  isPublished: z.boolean(),
  slug: z.string(),
  ready: z.boolean(),
  checks: z.array(
    z.object({
      key: z.enum(PUBLISH_CHECKS),
      ok: z.boolean(),
      required: z.boolean(),
    }),
  ),
});
export type Publication = z.infer<typeof publicationOutput>;
export const setPublicationInput = z
  .object({ published: z.boolean() })
  .strict();
