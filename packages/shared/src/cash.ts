import { z } from "zod";

/** Caixa (Fase 5, ADR-054). Valores em centavos. */
export const PAYMENT_METHODS = [
  "cash",
  "pix",
  "debit",
  "credit",
  "other",
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: "Dinheiro",
  pix: "Pix",
  debit: "Débito",
  credit: "Crédito",
  other: "Outro",
};

const cents = z.number().int().min(0);

export const checkoutInput = z
  .object({
    method: z.enum(PAYMENT_METHODS),
    discountCents: cents.max(1_000_000).default(0),
    tipCents: cents.max(100_000).default(0),
    note: z.string().trim().max(200).optional(),
  })
  .strict();
export type CheckoutInput = z.input<typeof checkoutInput>;

export const paymentSummary = z.object({
  id: z.uuid(),
  method: z.enum(PAYMENT_METHODS),
  grossCents: z.number().int(),
  discountCents: z.number().int(),
  amountCents: z.number().int(),
  tipCents: z.number().int(),
  receivedAt: z.iso.datetime({ offset: true }),
});
export type PaymentSummary = z.infer<typeof paymentSummary>;

export const voidPaymentInput = z
  .object({ reason: z.string().trim().min(3, "informe o motivo").max(200) })
  .strict();

export const cashTotals = z.object({
  /** Faturamento (serviços já com desconto) por forma de pagamento. */
  byMethod: z.record(z.enum(PAYMENT_METHODS), z.number().int()),
  amountCents: z.number().int(),
  tipCents: z.number().int(),
  discountCents: z.number().int(),
  count: z.number().int(),
  /** Dinheiro que deve estar na gaveta: valor + gorjeta pagos em dinheiro. */
  expectedCashCents: z.number().int(),
});
export type CashTotals = z.infer<typeof cashTotals>;

export const cashDayOutput = z.object({
  date: z.iso.date(),
  totals: cashTotals,
  payments: z.array(
    paymentSummary.extend({
      appointmentId: z.uuid(),
      time: z.string(),
      customerName: z.string(),
      barberName: z.string(),
      services: z.array(z.string()),
      voided: z.boolean(),
      voidReason: z.string().nullable(),
    }),
  ),
  /** Atendimentos concluídos no dia ainda sem recebimento. */
  unpaid: z.array(
    z.object({
      appointmentId: z.uuid(),
      time: z.string(),
      customerName: z.string(),
      barberName: z.string(),
      totalPriceCents: z.number().int(),
    }),
  ),
  closing: z
    .object({
      countedCashCents: z.number().int(),
      expectedCashCents: z.number().int(),
      differenceCents: z.number().int(),
      note: z.string().nullable(),
      closedAt: z.iso.datetime({ offset: true }),
      closedByName: z.string(),
    })
    .nullable(),
});
export type CashDayOutput = z.infer<typeof cashDayOutput>;

export const closeCashInput = z
  .object({
    countedCashCents: cents.max(100_000_000),
    note: z.string().trim().max(300).optional(),
  })
  .strict();
export type CloseCashInput = z.input<typeof closeCashInput>;
