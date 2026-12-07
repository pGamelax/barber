import { z } from "zod";

/** Assinatura da barbearia (ADR-053): valor base + valor por profissional ativo (P-11). */
function cpfOk(d: string) {
  if (/^(\d)\1{10}$/.test(d)) return false;
  const calc = (n: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return calc(9) === Number(d[9]) && calc(10) === Number(d[10]);
}
function cnpjOk(d: string) {
  if (/^(\d)\1{13}$/.test(d)) return false;
  const calc = (n: number) => {
    const w = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const s = w.reduce((acc, wi, i) => acc + Number(d[i]) * wi, 0);
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
}
export function isValidCpfCnpj(value: string): boolean {
  const d = value.replace(/\D/g, "");
  return d.length === 11 ? cpfOk(d) : d.length === 14 ? cnpjOk(d) : false;
}

export const subscribeInput = z
  .object({
    cpfCnpj: z
      .string()
      .transform((v) => v.replace(/\D/g, ""))
      .refine(isValidCpfCnpj, "CPF ou CNPJ inválido"),
    /** Nome no boleto/nota (razão social ou nome do dono); padrão: nome da barbearia. */
    billingName: z.string().trim().min(2).max(120).optional(),
  })
  .strict();
export type SubscribeInput = z.input<typeof subscribeInput>;

export const billingOutput = z.object({
  /** Preços e Asaas configurados: dá para assinar. */
  configured: z.boolean(),
  status: z.enum(["trialing", "active", "past_due", "canceled", "expired"]),
  /** ok: tudo liberado; blocked: página fora do ar e painel só leitura (P-12). */
  access: z.enum(["ok", "blocked"]),
  trialEndsAt: z.iso.datetime({ offset: true }).nullable(),
  daysLeft: z.number().int().nullable(),
  graceUntil: z.iso.datetime({ offset: true }).nullable(),
  price: z.object({ baseCents: z.number().int(), perBarberCents: z.number().int(), barbers: z.number().int(), totalCents: z.number().int() }).nullable(),
  subscribed: z.boolean(),
  nextDueDate: z.iso.date().nullable(),
  /** Página de pagamento da cobrança em aberto (Pix, boleto ou cartão). */
  invoiceUrl: z.string().nullable(),
  canManage: z.boolean(),
});
export type BillingOutput = z.infer<typeof billingOutput>;
