/** Funções puras de horário usadas pelos apps: intervalo de almoço e ocupação da agenda. */
import { applyBreak, occupancy } from "@barber/shared";
import { describe, expect, it } from "vitest";

describe("applyBreak (intervalo de almoço)", () => {
  it("corta as faixas que cruzam o intervalo e mantém as outras", () => {
    const week = [
      { weekday: 1, start: "09:00", end: "19:00" },
      { weekday: 2, start: "09:00", end: "12:00" },
      { weekday: 2, start: "14:00", end: "18:00" },
      { weekday: 6, start: "12:30", end: "17:00" },
    ];
    expect(applyBreak(week, "12:00", "13:00")).toEqual([
      { weekday: 1, start: "09:00", end: "12:00" },
      { weekday: 1, start: "13:00", end: "19:00" },
      { weekday: 2, start: "09:00", end: "12:00" },
      { weekday: 2, start: "14:00", end: "18:00" },
      { weekday: 6, start: "13:00", end: "17:00" },
    ]);
  });
  it("faixa inteira dentro do intervalo some; intervalo inválido não muda nada", () => {
    const week = [{ weekday: 3, start: "12:00", end: "13:00" }];
    expect(applyBreak(week, "11:00", "14:00")).toEqual([]);
    expect(applyBreak(week, "14:00", "13:00")).toEqual(week);
  });
});

describe("occupancy", () => {
  it("minutos agendados sobre minutos de trabalho, sem cancelados e faltas", () => {
    const o = occupancy([
      {
        working: [
          { start: "09:00", end: "12:00" },
          { start: "13:00", end: "18:00" },
        ],
        appointments: [
          { status: "confirmed", startTime: "09:00", endTime: "10:00" },
          { status: "completed", startTime: "13:00", endTime: "13:30" },
          { status: "cancelled", startTime: "10:00", endTime: "11:00" },
          { status: "no_show", startTime: "11:00", endTime: "12:00" },
        ],
      },
      { working: [], appointments: [] },
    ]);
    expect(o).toEqual({ workMinutes: 480, bookedMinutes: 90, rate: 90 / 480 });
    expect(occupancy([]).rate).toBe(0);
  });
});
