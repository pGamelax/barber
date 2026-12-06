import { toMinutes } from "@barber/shared";
import { localMinutes, zonedToInstant } from "./time.js";

/** Intervalo de instantes (ms), fechado no início e aberto no fim: [start, end). */
export type Interval = { start: number; end: number };
type Clock = { start: string; end: string };

export interface SlotInput {
  /** Data de calendário no fuso da barbearia. */
  date: string;
  tz: string;
  /** Funcionamento da barbearia naquele dia da semana ("HH:MM"). Vazio = fechada. */
  business: Clock[];
  /** Jornada própria do profissional naquele dia; null = segue o funcionamento. */
  barber: Clock[] | null;
  /** Folgas, fechamentos e bloqueios (da barbearia e do profissional). */
  unavailable: Interval[];
  /** Agendamentos ativos do profissional: [início, fim + intervalo). */
  busy: Interval[];
  /** Duração dos serviços e ocupação total (duração + intervalo do último serviço). */
  durationMinutes: number;
  occupancyMinutes: number;
  /** Passo da grade, alinhado ao relógio local (ex.: 15 → 9:00, 9:15…). */
  stepMinutes: number;
  /** Primeiro início aceito (agora + antecedência) e último (horizonte). */
  notBefore?: number;
  notAfter?: number;
}

export interface Slot {
  startsAt: number;
  endsAt: number;
  blockedUntil: number;
}

/** Interseção de duas listas de intervalos (cada uma sem sobreposição interna). */
export function intersect(a: Interval[], b: Interval[]): Interval[] {
  const out: Interval[] = [];
  for (const x of a) for (const y of b) {
    const start = Math.max(x.start, y.start);
    const end = Math.min(x.end, y.end);
    if (start < end) out.push({ start, end });
  }
  return out.sort((p, q) => p.start - q.start);
}

/** Remove de `base` tudo o que estiver em `cut`. */
export function subtract(base: Interval[], cut: Interval[]): Interval[] {
  let free = base;
  for (const c of cut) {
    free = free.flatMap((f) => {
      if (c.end <= f.start || c.start >= f.end) return [f];
      const parts: Interval[] = [];
      if (c.start > f.start) parts.push({ start: f.start, end: c.start });
      if (c.end < f.end) parts.push({ start: c.end, end: f.end });
      return parts;
    });
  }
  return free;
}

const toInstants = (date: string, tz: string, ranges: Clock[]): Interval[] =>
  ranges.map((r) => ({ start: zonedToInstant(date, toMinutes(r.start), tz), end: zonedToInstant(date, toMinutes(r.end), tz) }));

/** Janelas livres do profissional no dia (antes de aplicar a grade). */
export function freeWindows(input: Pick<SlotInput, "date" | "tz" | "business" | "barber" | "unavailable" | "busy">): Interval[] {
  const business = toInstants(input.date, input.tz, input.business);
  const working = input.barber ? intersect(business, toInstants(input.date, input.tz, input.barber)) : business;
  return subtract(working, [...input.unavailable, ...input.busy]);
}

/**
 * Horários de início oferecidos (DATABASE §8.2, passos 3–7): funcionamento ∩ jornada,
 * menos folgas e agendamentos; inícios na grade do relógio local cuja ocupação inteira
 * (serviço + intervalo) cabe numa janela livre; dentro da antecedência e do horizonte.
 * Função pura: mesma entrada, mesma saída.
 */
export function computeSlots(input: SlotInput): Slot[] {
  const windows = freeWindows(input);
  if (!windows.length) return [];
  const out: Slot[] = [];
  const minute = 60_000;
  for (let m = 0; m < 24 * 60; m += input.stepMinutes) {
    const start = zonedToInstant(input.date, m, input.tz);
    // Hora que não existe no relógio local (salto do horário de verão) não é oferecida.
    if (localMinutes(start, input.tz) !== m) continue;
    if (input.notBefore !== undefined && start < input.notBefore) continue;
    if (input.notAfter !== undefined && start > input.notAfter) continue;
    const blockedUntil = start + input.occupancyMinutes * minute;
    if (windows.some((w) => w.start <= start && blockedUntil <= w.end)) {
      out.push({ startsAt: start, endsAt: start + input.durationMinutes * minute, blockedUntil });
    }
  }
  return out;
}
