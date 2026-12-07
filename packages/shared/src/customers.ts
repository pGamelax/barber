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
  noShows: z.number().int(),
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
  hasAccount: z.boolean(),
  createdAt: instant,
  stats: z.object({
    visits: z.number().int(),
    noShows: z.number().int(),
    cancelled: z.number().int(),
    spentCents: z.number().int(),
  }),
  /** Bloqueio do agendamento online por faltas (P-35). Oculto (null) para o barbeiro. */
  bookingBlock: z
    .object({ threshold: z.number().int(), recentNoShows: z.number().int(), blocked: z.boolean(), forgivenAt: instant.nullable() })
    .nullable(),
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

export const createCustomerInput = z
  .object({ fullName: name, phone: e164.nullable().optional(), email: email.optional(), internalNotes: notes.optional() })
  .strict();
export type CreateCustomerInput = z.input<typeof createCustomerInput>;

export const updateCustomerInput = z
  .object({ fullName: name, phone: e164.nullable(), email, internalNotes: notes })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "nada para alterar");
export type UpdateCustomerInput = z.input<typeof updateCustomerInput>;
