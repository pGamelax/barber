import { z } from "zod";

/**
 * Aba Clientes da gestão (Fase 3, entrega 3c; ADR-050). Dono e gerente veem e editam todos;
 * o barbeiro vê só quem já teve horário com ele, sem e-mail e sem editar (P-21).
 */
const e164 = z.string().regex(/^\+[1-9]\d{7,14}$/, "telefone no formato +5511999999999");
const instant = z.iso.datetime({ offset: true });
const status = z.enum(["pending", "confirmed", "completed", "cancelled", "no_show"]);

export const customerListQuery = z.object({
  q: z.string().trim().max(80).default(""),
  order: z.enum(["recent", "name"]).default("recent"),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

export const customerListItem = z.object({
  id: z.uuid(),
  fullName: z.string(),
  phone: z.string().nullable(),
  hasAccount: z.boolean(),
  visits: z.number().int(),
  lastVisitAt: instant.nullable(),
  nextAt: instant.nullable(),
});
export type CustomerListItem = z.infer<typeof customerListItem>;

export const customerListOutput = z.object({
  items: z.array(customerListItem),
  hasMore: z.boolean(),
  /** Pode cadastrar e editar (dono e gerente). */
  canEdit: z.boolean(),
});
export type CustomerListOutput = z.infer<typeof customerListOutput>;

export const customerDetail = z.object({
  id: z.uuid(),
  fullName: z.string(),
  phone: z.string().nullable(),
  /** Oculto (null) para o barbeiro. */
  email: z.string().nullable(),
  internalNotes: z.string().nullable(),
  /** AAAA-MM-DD; ano 1904 = só dia e mês. */
  birthDate: z.iso.date().nullable(),
  hasAccount: z.boolean(),
  createdAt: instant,
  stats: z.object({
    visits: z.number().int(),
    noShows: z.number().int(),
    cancelled: z.number().int(),
    spentCents: z.number().int(),
  }),
  appointments: z.array(
    z.object({
      id: z.uuid(),
      startsAt: instant,
      date: z.iso.date(),
      time: z.string(),
      status,
      barberName: z.string(),
      services: z.array(z.string()),
      totalPriceCents: z.number().int(),
    }),
  ),
  canEdit: z.boolean(),
});
export type CustomerDetail = z.infer<typeof customerDetail>;

const name = z.string().trim().min(2, "informe o nome").max(120);
const notes = z
  .string()
  .trim()
  .max(1000, "até 1000 caracteres")
  .transform((v) => (v === "" ? null : v))
  .nullable();
const email = z
  .string()
  .trim()
  .toLowerCase()
  .transform((v) => (v === "" ? null : v))
  .pipe(z.email("e-mail inválido").nullable())
  .nullable();

/** Aniversário: data válida, no passado (ou ano 1904 quando só dia e mês). */
const birthDate = z.iso
  .date("data inválida")
  .refine((d) => d >= "1904-01-01" && d <= new Date().toISOString().slice(0, 10), "data inválida")
  .nullable();

export const createCustomerInput = z
  .object({ fullName: name, phone: e164.nullable().optional(), email: email.optional(), internalNotes: notes.optional(), birthDate: birthDate.optional() })
  .strict();
export type CreateCustomerInput = z.input<typeof createCustomerInput>;

export const updateCustomerInput = z
  .object({ fullName: name, phone: e164.nullable(), email, internalNotes: notes, birthDate })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "nada para alterar");
export type UpdateCustomerInput = z.input<typeof updateCustomerInput>;

/** Relacionamento (entrega E): clientes sumidos e aniversariantes, com quem chamar no WhatsApp. */
export const customerInsightsQuery = z.object({ days: z.coerce.number().int().min(15).max(365).default(45) });
export const customerInsightsOutput = z.object({
  lapsed: z.array(
    z.object({
      id: z.uuid(),
      fullName: z.string(),
      phone: z.string().nullable(),
      visits: z.number().int(),
      lastVisitAt: instant,
      daysAway: z.number().int(),
    }),
  ),
  birthdays: z.array(
    z.object({
      id: z.uuid(),
      fullName: z.string(),
      phone: z.string().nullable(),
      /** AAAA-MM-DD do próximo aniversário, no fuso da barbearia. */
      date: z.iso.date(),
      daysUntil: z.number().int(),
      /** Idade que faz (null quando o ano não foi informado). */
      turning: z.number().int().nullable(),
    }),
  ),
});
export type CustomerInsightsOutput = z.infer<typeof customerInsightsOutput>;
