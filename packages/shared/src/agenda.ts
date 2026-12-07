import { paymentSummary } from "./cash.js";
import { z } from "zod";

/** Agenda (Fase 3, entrega 1). Horas exibidas no fuso da barbearia. */
const isoDate = z.iso.date("data inválida");
const instant = z.iso.datetime({ offset: true });
const e164 = z.string().regex(/^\+[1-9]\d{7,14}$/, "telefone no formato +5511999999999");

export const APPOINTMENT_STATUS_LABEL = {
  pending: "Aguardando confirmação",
  confirmed: "Confirmado",
  completed: "Concluído",
  cancelled: "Cancelado",
  no_show: "Não compareceu",
} as const;
export type AppointmentStatus = keyof typeof APPOINTMENT_STATUS_LABEL;
const status = z.enum(["pending", "confirmed", "completed", "cancelled", "no_show"]);

export const agendaQuery = z.object({ date: isoDate, barberId: z.uuid().optional() });

export const agendaAppointment = z.object({
  id: z.uuid(),
  barberId: z.uuid(),
  status,
  source: z.enum(["marketplace", "direct_link", "manual"]),
  startsAt: instant,
  endsAt: instant,
  startTime: z.string(),
  endTime: z.string(),
  customer: z.object({ id: z.uuid(), name: z.string(), phone: z.string().nullable() }),
  services: z.array(z.object({ serviceId: z.uuid(), name: z.string(), durationMinutes: z.number(), priceCents: z.number() })),
  totalPriceCents: z.number(),
  notes: z.string().nullable(),
  /** Status para os quais quem pediu pode mudar este agendamento agora. */
  allowedStatus: z.array(status),
  /** Recebimento válido no caixa (ADR-054), se houver. */
  payment: paymentSummary.nullable(),
  /** Quem pediu pode receber agora (concluir e receber, ou receber um concluído sem pagamento). */
  canReceive: z.boolean(),
  /** Dono/gerente, ainda não começou e não está encerrado (ADR-055). */
  canReschedule: z.boolean(),
});
export type AgendaAppointment = z.infer<typeof agendaAppointment>;

const clock = z.object({ start: z.string(), end: z.string() });

export const agendaOutput = z.object({
  date: isoDate,
  timezone: z.string(),
  barbers: z.array(
    z.object({
      id: z.uuid(),
      displayName: z.string(),
      photoId: z.uuid().nullable(),
      isMe: z.boolean(),
      /** Horário de trabalho no dia (já sem folgas e bloqueios). Vazio = não atende. */
      working: z.array(clock),
      /** Trechos livres (trabalho menos agendamentos). */
      free: z.array(clock),
      /** Folga/fechamento do dia, quando houver. */
      offReason: z.string().nullable(),
      appointments: z.array(agendaAppointment),
    }),
  ),
  canCreate: z.boolean(),
});
export type AgendaOutput = z.infer<typeof agendaOutput>;
export type AgendaBarber = AgendaOutput["barbers"][number];

/** Horários livres para um profissional e um conjunto de serviços. */
export const slotsQuery = z.object({
  date: isoDate,
  barberId: z.uuid(),
  serviceIds: z
    .string()
    .transform((v) => v.split(",").filter(Boolean))
    .pipe(z.array(z.uuid()).min(1, "escolha ao menos um serviço").max(5)),
  /** Encaixe (ADR-055): horários fora do expediente, do almoço e de bloqueios, nunca sobre outro cliente. */
  fit: z.enum(["0", "1"]).optional(),
});
export const slotsOutput = z.object({
  durationMinutes: z.number(),
  totalPriceCents: z.number(),
  slots: z.array(z.object({ startsAt: instant, time: z.string() })),
});
export type SlotsOutput = z.infer<typeof slotsOutput>;

const newCustomer = z.object({
  fullName: z.string().trim().min(2, "informe o nome").max(120),
  phone: e164.nullable().optional(),
  email: z.email("e-mail inválido").trim().toLowerCase().nullable().optional(),
});

export const createAppointmentInput = z
  .object({
    barberId: z.uuid(),
    serviceIds: z.array(z.uuid()).min(1, "escolha ao menos um serviço").max(5),
    startsAt: instant,
    /** Encaixe: aceita horário fora do expediente (ADR-055). */
    fit: z.boolean().optional(),
    customer: z.union([z.object({ id: z.uuid() }).strict(), newCustomer.strict()]),
    notes: z
      .string()
      .trim()
      .max(500)
      .transform((v) => (v === "" ? null : v))
      .nullable()
      .optional(),
  })
  .strict()
  .refine((v) => new Set(v.serviceIds).size === v.serviceIds.length, { message: "serviço repetido", path: ["serviceIds"] });
export type CreateAppointmentInput = z.input<typeof createAppointmentInput>;

/** Remarcar (ADR-055): novo profissional e/ou horário, mesmos serviços e preço. */
export const rescheduleInput = z
  .object({ barberId: z.uuid(), startsAt: instant, fit: z.boolean().optional() })
  .strict();
export type RescheduleInput = z.infer<typeof rescheduleInput>;
export const rescheduleSlotsQuery = z.object({ date: isoDate, barberId: z.uuid(), fit: z.enum(["0", "1"]).optional() });

export const updateAppointmentStatusInput = z
  .object({
    status: z.enum(["confirmed", "completed", "no_show", "cancelled"]),
    reason: z.string().trim().max(200).optional(),
  })
  .strict();

export const customerSearchQuery = z.object({ q: z.string().trim().max(80).default("") });
export const customerSummary = z.object({ id: z.uuid(), fullName: z.string(), phone: z.string().nullable(), email: z.string().nullable() });
export type CustomerSummary = z.infer<typeof customerSummary>;
