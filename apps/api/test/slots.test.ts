/** Motor de horários livres (DATABASE §8.2): função pura, sem banco. */
import { describe, expect, it } from "vitest";
import { computeSlots, freeWindows, intersect, subtract, type SlotInput } from "../src/modules/scheduling/slots.js";
import { addDays, localDate, localMinutes, weekdayOf, zonedToInstant } from "../src/modules/scheduling/time.js";

const SP = "America/Sao_Paulo";
const at = (iso: string) => Date.parse(iso);
const local = (t: number, tz = SP) => `${String(Math.floor(localMinutes(t, tz) / 60)).padStart(2, "0")}:${String(localMinutes(t, tz) % 60).padStart(2, "0")}`;

const base: SlotInput = {
  date: "2027-03-16", // terça
  tz: SP,
  business: [
    { start: "09:00", end: "12:00" },
    { start: "13:00", end: "19:00" },
  ],
  barber: null,
  unavailable: [],
  busy: [],
  durationMinutes: 30,
  occupancyMinutes: 30,
  stepMinutes: 30,
};
const starts = (i: Partial<SlotInput>) => computeSlots({ ...base, ...i }).map((s) => local(s.startsAt));

describe("fuso", () => {
  it("São Paulo é UTC−3 (sem horário de verão desde 2019)", () => {
    expect(new Date(zonedToInstant("2027-03-16", 9 * 60, SP)).toISOString()).toBe("2027-03-16T12:00:00.000Z");
    expect(new Date(zonedToInstant("2027-12-31", 24 * 60, SP)).toISOString()).toBe("2028-01-01T03:00:00.000Z");
  });

  it("horário de verão: hora que não existe anda para frente; hora repetida usa a primeira", () => {
    // Nova York, 2027-03-14: 02:00 → 03:00. 02:30 não existe.
    const ny = "America/New_York";
    expect(new Date(zonedToInstant("2027-03-14", 150, ny)).toISOString()).toBe("2027-03-14T07:30:00.000Z"); // 03:30 EDT
    expect(new Date(zonedToInstant("2027-03-14", 60, ny)).toISOString()).toBe("2027-03-14T06:00:00.000Z"); // 01:00 EST
    // 2027-11-07: 02:00 → 01:00. 01:30 existe duas vezes: a primeira é EDT (05:30Z).
    expect(new Date(zonedToInstant("2027-11-07", 90, ny)).toISOString()).toBe("2027-11-07T05:30:00.000Z");
    // Brasil em 2018: o horário de verão começava à meia-noite (00:00 → 01:00).
    expect(new Date(zonedToInstant("2018-11-04", 30, SP)).toISOString()).toBe("2018-11-04T03:30:00.000Z"); // 01:30 local
  });

  it("utilidades de calendário", () => {
    expect(weekdayOf("2027-03-16")).toBe(2);
    expect(addDays("2027-03-31", 1)).toBe("2027-04-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(localDate(at("2027-03-17T02:30:00Z"), SP)).toBe("2027-03-16");
  });
});

describe("intervalos", () => {
  it("interseção e subtração", () => {
    expect(intersect([{ start: 0, end: 10 }], [{ start: 5, end: 20 }])).toEqual([{ start: 5, end: 10 }]);
    expect(subtract([{ start: 0, end: 10 }], [{ start: 3, end: 5 }])).toEqual([
      { start: 0, end: 3 },
      { start: 5, end: 10 },
    ]);
    expect(subtract([{ start: 0, end: 10 }], [{ start: -5, end: 20 }])).toEqual([]);
  });
});

describe("horários livres", () => {
  it("grade dentro do funcionamento, respeitando o almoço", () => {
    expect(starts({})).toEqual(["09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "13:00", "13:30", "14:00", "14:30", "15:00", "15:30", "16:00", "16:30", "17:00", "17:30", "18:00", "18:30"]);
  });

  it("a ocupação inteira (serviço + intervalo) precisa caber antes da pausa e do fechamento", () => {
    const s = starts({ durationMinutes: 50, occupancyMinutes: 60 });
    expect(s).toContain("11:00");
    expect(s).not.toContain("11:30");
    expect(s.at(-1)).toBe("18:00");
  });

  it("jornada do profissional é cortada pelo funcionamento", () => {
    expect(starts({ barber: [{ start: "11:00", end: "14:00" }] })).toEqual(["11:00", "11:30", "13:00", "13:30"]);
  });

  it("fechado (sem funcionamento) não tem horários", () => {
    expect(starts({ business: [] })).toEqual([]);
  });

  it("folga e agendamentos tiram horários; agendamento adjacente não", () => {
    const d = "2027-03-16";
    const busy = [{ start: zonedToInstant(d, 600, SP), end: zonedToInstant(d, 660, SP) }]; // 10:00–11:00
    const unavailable = [{ start: zonedToInstant(d, 14 * 60, SP), end: zonedToInstant(d, 19 * 60, SP) }]; // tarde bloqueada
    expect(starts({ busy, unavailable })).toEqual(["09:00", "09:30", "11:00", "11:30", "13:00", "13:30"]);
  });

  it("folga de dia inteiro zera o dia", () => {
    const d = "2027-03-16";
    expect(starts({ unavailable: [{ start: zonedToInstant(d, 0, SP), end: zonedToInstant(addDays(d, 1), 0, SP) }] })).toEqual([]);
  });

  it("grade alinhada ao relógio, não ao início da janela", () => {
    expect(starts({ business: [{ start: "09:10", end: "11:00" }], stepMinutes: 30 })).toEqual(["09:30", "10:00", "10:30"]);
    expect(starts({ business: [{ start: "09:10", end: "10:00" }], stepMinutes: 15, durationMinutes: 15, occupancyMinutes: 15 })).toEqual([
      "09:15",
      "09:30",
      "09:45",
    ]);
  });

  it("antecedência mínima e horizonte", () => {
    const d = "2027-03-16";
    expect(starts({ notBefore: zonedToInstant(d, 16 * 60 + 10, SP) })).toEqual(["16:30", "17:00", "17:30", "18:00", "18:30"]);
    expect(starts({ notAfter: zonedToInstant(d, 10 * 60, SP) })).toEqual(["09:00", "09:30", "10:00"]);
  });

  it("devolve início, fim do serviço e fim da ocupação", () => {
    const [first] = computeSlots({ ...base, durationMinutes: 40, occupancyMinutes: 50 });
    expect(first).toEqual({ startsAt: at("2027-03-16T12:00:00Z"), endsAt: at("2027-03-16T12:40:00Z"), blockedUntil: at("2027-03-16T12:50:00Z") });
  });

  it("janelas livres expostas para a agenda", () => {
    const w = freeWindows({ ...base, busy: [{ start: at("2027-03-16T13:00:00Z"), end: at("2027-03-16T14:00:00Z") }] });
    expect(w.map((x) => `${local(x.start)}–${local(x.end)}`)).toEqual(["09:00–10:00", "11:00–12:00", "13:00–19:00"]);
  });

  it("dia com horário de verão (fuso de teste): sem horários duplicados nem inexistentes", () => {
    const ny = "America/New_York";
    const s = computeSlots({ ...base, tz: ny, date: "2027-03-14", business: [{ start: "00:00", end: "05:00" }] }).map((x) => local(x.startsAt, ny));
    expect(s).toEqual(["00:00", "00:30", "01:00", "01:30", "03:00", "03:30", "04:00", "04:30"]);
    const fall = computeSlots({ ...base, tz: ny, date: "2027-11-07", business: [{ start: "00:00", end: "03:00" }] });
    expect(new Set(fall.map((x) => x.startsAt)).size).toBe(fall.length);
  });
});
