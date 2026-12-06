import { z } from "zod";

/** Serviços da barbearia (Fase 2, entrega 2). Dinheiro sempre em centavos inteiros. */
export const MAX_SERVICES_PER_ORG = 100;

export const serviceFields = z.object({
  name: z.string().trim().min(2, "informe o nome").max(80),
  description: z
    .string()
    .trim()
    .max(300)
    .transform((v) => (v === "" ? null : v))
    .nullable(),
  durationMinutes: z.number().int().min(5, "mínimo de 5 minutos").max(480, "máximo de 8 horas").multipleOf(5, "use múltiplos de 5 minutos"),
  /** Intervalo depois do atendimento (limpeza, preparo), bloqueia a agenda (P-08). */
  bufferAfterMinutes: z.number().int().min(0).max(120).multipleOf(5, "use múltiplos de 5 minutos"),
  priceCents: z.number().int().min(0).max(1_000_000, "máximo de R$ 10.000"),
});

export const createServiceInput = serviceFields.extend({
  description: serviceFields.shape.description.optional().default(null),
  bufferAfterMinutes: serviceFields.shape.bufferAfterMinutes.optional().default(0),
});
export type CreateServiceInput = z.input<typeof createServiceInput>;

export const updateServiceInput = serviceFields
  .extend({ isActive: z.boolean() })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "nada para alterar");
export type UpdateServiceInput = z.infer<typeof updateServiceInput>;

/** Nova ordem: todos os serviços da barbearia, na ordem desejada. */
export const reorderServicesInput = z.object({ ids: z.array(z.uuid()).min(1).max(MAX_SERVICES_PER_ORG) });

export const serviceOutput = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  durationMinutes: z.number(),
  bufferAfterMinutes: z.number(),
  priceCents: z.number(),
  currency: z.string(),
  isActive: z.boolean(),
  position: z.number(),
});
export type ServiceOutput = z.infer<typeof serviceOutput>;

/** 4500 → "R$ 45,00" */
export function formatBRL(cents: number): string {
  return `R$ ${(cents / 100).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
}

/** "45", "45,5", "R$ 1.234,56" → centavos; inválido → null. */
export function parseBRL(text: string): number | null {
  const clean = text.replace(/[^\d,.]/g, "");
  if (!clean) return null;
  // Ponto como milhar, vírgula como decimal (pt-BR). "45.50" sem vírgula também é aceito como decimal.
  const normalized = clean.includes(",") ? clean.replace(/\./g, "").replace(",", ".") : clean;
  if (!/^\d+(\.\d{0,2})?$/.test(normalized)) return null;
  return Math.round(Number(normalized) * 100);
}
