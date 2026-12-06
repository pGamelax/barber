/**
 * Hora local ↔ instante, no fuso IANA da barbearia, sem dependências (Intl do Node).
 * O Brasil não tem horário de verão desde 2019, mas fusos e regras mudam: o cálculo é genérico.
 */
const formatters = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string) {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(tz, f);
  }
  return f;
}

/** Partes da hora local de um instante. */
export function localParts(instant: number, tz: string) {
  const p = Object.fromEntries(fmt(tz).formatToParts(new Date(instant)).map((x) => [x.type, x.value]));
  return { year: +p.year!, month: +p.month!, day: +p.day!, hour: +p.hour!, minute: +p.minute!, second: +p.second! };
}

/** Diferença (ms) entre a hora local e UTC naquele instante. */
function offsetAt(instant: number, tz: string): number {
  const p = localParts(instant, tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(instant / 1000) * 1000;
}

/**
 * Instante de "data às N minutos" na hora local (mesma regra do Temporal "compatible"):
 * hora que não existe (salto do horário de verão) anda para frente pelo tamanho do salto;
 * hora que existe duas vezes (volta do horário) usa a primeira ocorrência.
 */
export function zonedToInstant(date: string, minutes: number, tz: string): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const wall = Date.UTC(y, m - 1, d, 0, minutes);
  const before = offsetAt(wall - 86_400_000, tz);
  const after = offsetAt(wall + 86_400_000, tz);
  const valid = [...new Set([before, after])]
    .map((o) => wall - o)
    .filter((t) => offsetAt(t, tz) === wall - t)
    .sort((a, b) => a - b);
  return valid[0] ?? wall - before;
}

export function localDate(instant: number, tz: string): string {
  const p = localParts(instant, tz);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

export function localMinutes(instant: number, tz: string): number {
  const p = localParts(instant, tz);
  return p.hour * 60 + p.minute;
}

export const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** Dia da semana (0 = domingo) de uma data de calendário. */
export const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

/** Soma dias a uma data de calendário ("2027-03-31" + 1 = "2027-04-01"). */
export function addDays(date: string, days: number): string {
  const t = new Date(`${date}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
}
