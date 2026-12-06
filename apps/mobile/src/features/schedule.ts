import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { WEEKDAYS_SHORT, type CreateTimeOffInput, type ScheduleOutput, type TimeOff, type UpdateBarberHoursInput, type WeekRange } from "@barber/shared";
import { api } from "@/lib/api";

const key = (orgId: string) => ["schedule", orgId] as const;
const offKey = (orgId: string) => ["time-off", orgId] as const;

export function useSchedule(orgId: string | undefined) {
  return useQuery({ queryKey: key(orgId ?? ""), queryFn: () => api<ScheduleOutput>(`/v1/orgs/${orgId}/schedule`), enabled: !!orgId });
}

export function useTimeOff(orgId: string | undefined) {
  return useQuery({
    queryKey: offKey(orgId ?? ""),
    queryFn: async () => (await api<{ items: TimeOff[] }>(`/v1/orgs/${orgId}/time-off`)).items,
    enabled: !!orgId,
  });
}

function useInvalidating<V>(orgId: string, fn: (v: V) => Promise<unknown>, which: "schedule" | "off") {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: which === "schedule" ? key(orgId) : offKey(orgId) }) });
}

export const useSetBusinessHours = (orgId: string) =>
  useInvalidating(orgId, (ranges: WeekRange[]) => api(`/v1/orgs/${orgId}/business-hours`, { method: "PUT", body: { ranges } }), "schedule");

export const useSetBarberHours = (orgId: string) =>
  useInvalidating(
    orgId,
    ({ barberId, input }: { barberId: string; input: UpdateBarberHoursInput }) => api(`/v1/orgs/${orgId}/barbers/${barberId}/hours`, { method: "PUT", body: input }),
    "schedule",
  );

export const useCreateTimeOff = (orgId: string) =>
  useInvalidating(orgId, (input: CreateTimeOffInput) => api<{ id: string }>(`/v1/orgs/${orgId}/time-off`, { method: "POST", body: input }), "off");

export const useDeleteTimeOff = (orgId: string) => useInvalidating(orgId, (id: string) => api(`/v1/orgs/${orgId}/time-off/${id}`, { method: "DELETE" }), "off");

/** Semana começando na segunda, como se lê no Brasil. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

/** "Seg a Sex 09:00–12:00, 13:00–19:00 · Sáb 09:00–14:00" (dias iguais juntos). */
export function summarizeWeek(ranges: readonly WeekRange[]): string {
  if (!ranges.length) return "Fechado todos os dias";
  const byDay = new Map<number, string>();
  for (const d of WEEK_ORDER) {
    const rs = ranges.filter((r) => r.weekday === d).sort((a, b) => a.start.localeCompare(b.start));
    if (rs.length) byDay.set(d, rs.map((r) => `${r.start}–${r.end}`).join(", "));
  }
  const groups: { days: number[]; text: string }[] = [];
  for (const d of WEEK_ORDER) {
    const text = byDay.get(d);
    if (!text) continue;
    const last = groups[groups.length - 1];
    const prevDay = last?.days[last.days.length - 1];
    const consecutive = prevDay !== undefined && WEEK_ORDER.indexOf(d as never) === WEEK_ORDER.indexOf(prevDay as never) + 1;
    if (last && last.text === text && consecutive) last.days.push(d);
    else groups.push({ days: [d], text });
  }
  return groups
    .map((g) => {
      const first = WEEKDAYS_SHORT[g.days[0]!];
      const lastD = WEEKDAYS_SHORT[g.days[g.days.length - 1]!];
      const label = g.days.length === 1 ? first : g.days.length === 2 ? `${first} e ${lastD}` : `${first} a ${lastD}`;
      return `${label} ${g.text}`;
    })
    .join(" · ");
}

/** "2027-03-10" → "10/03/2027" */
export const isoToBr = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
/** "10/03/2027" → "2027-03-10" (ou null se incompleta). */
export function brToIso(br: string): string | null {
  const m = br.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}
/** Digitação com máscara: "0930" → "09:30"; "10032027" → "10/03/2027". */
export const maskTime = (v: string) => {
  const d = v.replace(/\D/g, "").slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
};
export const maskDate = (v: string) => {
  const d = v.replace(/\D/g, "").slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join("/");
};
