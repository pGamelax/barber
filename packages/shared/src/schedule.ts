import { z } from "zod";

/** Horários (Fase 2, entrega 4). Horas locais no fuso da barbearia, "HH:MM", passo de 5 min. */
export const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"] as const;
export const WEEKDAYS_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"] as const;

export const timeOfDay = z
  .string()
  .regex(/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/, "use o formato 09:30")
  .refine((v) => Number(v.slice(3)) % 5 === 0, "use minutos de 5 em 5");

export const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

export const weekRange = z
  .object({ weekday: z.number().int().min(0).max(6), start: timeOfDay, end: timeOfDay })
  .refine((r) => toMinutes(r.start) < toMinutes(r.end), { message: "o fim precisa ser depois do início", path: ["end"] });
export type WeekRange = z.infer<typeof weekRange>;

/** Faixas do mesmo dia não podem se sobrepor (encostar pode: 9–12 e 12–13). */
export function findOverlap(ranges: readonly WeekRange[]): WeekRange | null {
  const sorted = [...ranges].sort((a, b) => a.weekday - b.weekday || toMinutes(a.start) - toMinutes(b.start));
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    const cur = sorted[i]!;
    if (prev.weekday === cur.weekday && toMinutes(cur.start) < toMinutes(prev.end)) return cur;
  }
  return null;
}

const weekRanges = z
  .array(weekRange)
  .max(42)
  .refine((rs) => !findOverlap(rs), "há faixas que se sobrepõem no mesmo dia");

export const updateBusinessHoursInput = z.object({ ranges: weekRanges }).strict();
export type UpdateBusinessHoursInput = z.infer<typeof updateBusinessHoursInput>;

/** Jornada do profissional: segue o funcionamento da barbearia ou tem faixas próprias (dentro dele). */
export const updateBarberHoursInput = z
  .object({ followBusinessHours: z.boolean(), ranges: weekRanges.default([]) })
  .strict()
  .refine((v) => v.followBusinessHours || v.ranges.length > 0, "informe ao menos uma faixa ou siga o horário da barbearia");
export type UpdateBarberHoursInput = z.input<typeof updateBarberHoursInput>;

const isoDate = z.iso.date("data inválida");

/** Folga (dias inteiros) ou bloqueio (horário num dia). Sem profissional = barbearia inteira fechada. */
export const createTimeOffInput = z
  .object({
    barberId: z.uuid().nullable(),
    allDay: z.boolean(),
    startDate: isoDate,
    endDate: isoDate.optional(),
    startTime: timeOfDay.optional(),
    endTime: timeOfDay.optional(),
    reason: z
      .string()
      .trim()
      .max(120)
      .transform((v) => (v === "" ? null : v))
      .nullable()
      .optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.allDay) {
      const end = v.endDate ?? v.startDate;
      if (end < v.startDate) ctx.addIssue({ code: "custom", path: ["endDate"], message: "a data final é antes da inicial" });
      const days = (Date.parse(end) - Date.parse(v.startDate)) / 86_400_000;
      if (days > 365) ctx.addIssue({ code: "custom", path: ["endDate"], message: "no máximo 1 ano por vez" });
    } else {
      if (!v.startTime) ctx.addIssue({ code: "custom", path: ["startTime"], message: "informe o início" });
      if (!v.endTime) ctx.addIssue({ code: "custom", path: ["endTime"], message: "informe o fim" });
      if (v.startTime && v.endTime && toMinutes(v.startTime) >= toMinutes(v.endTime)) {
        ctx.addIssue({ code: "custom", path: ["endTime"], message: "o fim precisa ser depois do início" });
      }
    }
  });
export type CreateTimeOffInput = z.input<typeof createTimeOffInput>;

export const scheduleBarberOutput = z.object({
  id: z.uuid(),
  displayName: z.string(),
  photoId: z.uuid().nullable(),
  isActive: z.boolean(),
  isMe: z.boolean(),
  followsBusinessHours: z.boolean(),
  ranges: z.array(weekRange),
  canEdit: z.boolean(),
});

export const scheduleOutput = z.object({
  timezone: z.string(),
  businessHours: z.array(weekRange),
  barbers: z.array(scheduleBarberOutput),
  canEditBusiness: z.boolean(),
  /** Profissionais para quem a pessoa pode lançar folga (dia inteiro) e bloqueio (horário). */
  timeOff: z.object({ shop: z.boolean(), allDayFor: z.array(z.uuid()), blockFor: z.array(z.uuid()) }),
});
export type ScheduleOutput = z.infer<typeof scheduleOutput>;
export type ScheduleBarber = z.infer<typeof scheduleBarberOutput>;

export const timeOffOutput = z.object({
  id: z.uuid(),
  barberId: z.uuid().nullable(),
  barberName: z.string().nullable(),
  allDay: z.boolean(),
  startsAt: z.iso.datetime({ offset: true }),
  endsAt: z.iso.datetime({ offset: true }),
  /** No fuso da barbearia, para exibir sem conversão no aparelho. */
  startDate: z.string(),
  endDate: z.string(),
  startTime: z.string(),
  endTime: z.string(),
  reason: z.string().nullable(),
  canDelete: z.boolean(),
});
export type TimeOff = z.infer<typeof timeOffOutput>;

const fromMinutes = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/**
 * Intervalo fixo (ex.: almoço 12:00–13:00) aplicado a todos os dias: corta as faixas que o cruzam
 * e descarta pedaços vazios. Dias fechados continuam fechados. Faixas de outros formatos passam
 * intactas (o editor valida depois).
 */
export function applyBreak<R extends { weekday: number; start: string; end: string }>(ranges: readonly R[], start: string, end: string): R[] {
  const bs = toMinutes(start);
  const be = toMinutes(end);
  if (!(bs < be)) return [...ranges];
  return ranges.flatMap((r) => {
    if (!timeOfDay.safeParse(r.start).success || !timeOfDay.safeParse(r.end).success) return [r];
    const s = toMinutes(r.start);
    const e = toMinutes(r.end);
    if (e <= bs || s >= be) return [r];
    const parts: R[] = [];
    if (s < bs) parts.push({ ...r, end: fromMinutes(bs) });
    if (e > be) parts.push({ ...r, start: fromMinutes(be) });
    return parts;
  });
}

/** Ocupação: minutos agendados (sem cancelados e faltas) sobre minutos de trabalho, de 0 a 1. */
export function occupancy(
  barbers: readonly {
    working: readonly { start: string; end: string }[];
    appointments: readonly { status: string; startTime: string; endTime: string }[];
  }[],
): { workMinutes: number; bookedMinutes: number; rate: number } {
  let work = 0;
  let booked = 0;
  for (const b of barbers) {
    work += b.working.reduce((n, w) => n + toMinutes(w.end) - toMinutes(w.start), 0);
    booked += b.appointments
      .filter((a) => a.status !== "cancelled" && a.status !== "no_show")
      .reduce((n, a) => n + Math.max(0, (toMinutes(a.endTime) || 24 * 60) - toMinutes(a.startTime)), 0);
  }
  return { workMinutes: work, bookedMinutes: booked, rate: work ? Math.min(1, booked / work) : 0 };
}
