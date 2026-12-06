import { z } from "zod";
import { weekRange } from "./schedule.js";

/** Agendamento pelo cliente (Fase 3, entrega 2): página pública e "Meus horários". */
const isoDate = z.iso.date("data inválida");
const instant = z.iso.datetime({ offset: true });
const e164 = z.string().regex(/^\+[1-9]\d{7,14}$/, "telefone no formato +5511999999999");
const status = z.enum(["pending", "confirmed", "completed", "cancelled", "no_show"]);

export const publicOrganizationOutput = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  phone: z.string().nullable(),
  addressLine: z.string().nullable(),
  addressNumber: z.string().nullable(),
  district: z.string().nullable(),
  city: z.string().nullable(),
  state: z.string().nullable(),
  timezone: z.string(),
  businessHours: z.array(weekRange),
  services: z.array(z.object({ id: z.uuid(), name: z.string(), description: z.string().nullable(), durationMinutes: z.number(), priceCents: z.number() })),
  barbers: z.array(z.object({ id: z.uuid(), displayName: z.string(), bio: z.string().nullable(), photoId: z.uuid().nullable(), serviceIds: z.array(z.uuid()) })),
  rules: z.object({ maxBookingDaysAhead: z.number(), cancellationWindowMinutes: z.number(), autoConfirmAppointments: z.boolean() }),
});
export type PublicOrganization = z.infer<typeof publicOrganizationOutput>;

export const publicSlotsQuery = z.object({
  date: isoDate,
  /** Vazio = qualquer profissional que faça os serviços. */
  barberId: z.uuid().optional(),
  serviceIds: z
    .string()
    .transform((v) => v.split(",").filter(Boolean))
    .pipe(z.array(z.uuid()).min(1, "escolha ao menos um serviço").max(5)),
});
export const publicSlotsOutput = z.object({
  durationMinutes: z.number(),
  totalPriceCents: z.number(),
  slots: z.array(z.object({ startsAt: instant, time: z.string(), barberIds: z.array(z.uuid()) })),
});
export type PublicSlots = z.infer<typeof publicSlotsOutput>;

export const customerBookingInput = z
  .object({
    serviceIds: z.array(z.uuid()).min(1).max(5),
    /** Nulo = qualquer profissional disponível. */
    barberId: z.uuid().nullable(),
    startsAt: instant,
    phone: e164.nullable().optional(),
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
export type CustomerBookingInput = z.input<typeof customerBookingInput>;

export const customerBookingOutput = z.object({ id: z.uuid(), status, barberName: z.string(), startsAt: instant });

export const myAppointment = z.object({
  id: z.uuid(),
  organization: z.object({ id: z.uuid(), name: z.string(), slug: z.string(), timezone: z.string(), phone: z.string().nullable() }),
  barberName: z.string(),
  status,
  startsAt: instant,
  endsAt: instant,
  /** Data e horas no fuso da barbearia. */
  date: isoDate,
  startTime: z.string(),
  endTime: z.string(),
  services: z.array(z.object({ name: z.string(), durationMinutes: z.number(), priceCents: z.number() })),
  totalPriceCents: z.number(),
  /** Até quando o cliente pode cancelar sozinho (nulo = não pode mais). */
  cancelUntil: instant.nullable(),
});
export type MyAppointment = z.infer<typeof myAppointment>;

/** Barbearias perto do cliente (ADR-047). */
export const NEARBY_RADII_KM = [1, 3, 5, 10, 20] as const;
export const nearbyQuery = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  radiusKm: z.coerce.number().min(0.5).max(50).default(5),
});
export const nearbyOutput = z.object({
  items: z.array(
    z.object({
      slug: z.string(),
      name: z.string(),
      district: z.string().nullable(),
      city: z.string().nullable(),
      state: z.string().nullable(),
      distanceKm: z.number(),
      /** Menor preço entre os serviços ativos ("a partir de"). */
      priceFromCents: z.number().nullable(),
    }),
  ),
});
export type NearbyOrganization = z.infer<typeof nearbyOutput>["items"][number];
