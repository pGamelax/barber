import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AgendaOutput, CreateAppointmentInput, CustomerSummary, RescheduleInput, SlotsOutput } from "@barber/shared";
import { api } from "@/lib/api";

export function useAgenda(orgId: string | undefined, date: string | undefined) {
  return useQuery({
    queryKey: ["agenda", orgId, date],
    queryFn: () => api<AgendaOutput>(`/v1/orgs/${orgId}/agenda?date=${date}`),
    enabled: !!orgId && !!date,
    // A agenda muda com outras pessoas agendando: atualiza ao voltar para a tela e a cada minuto.
    refetchInterval: 60_000,
  });
}

export function useSlots(orgId: string, q: { date: string; barberId: string | null; serviceIds: string[]; fit?: boolean }) {
  return useQuery({
    queryKey: ["slots", orgId, q.date, q.barberId, q.serviceIds.join(","), !!q.fit],
    queryFn: () => api<SlotsOutput>(`/v1/orgs/${orgId}/slots?date=${q.date}&barberId=${q.barberId}&serviceIds=${q.serviceIds.join(",")}${q.fit ? "&fit=1" : ""}`),
    enabled: !!q.barberId && q.serviceIds.length > 0,
    staleTime: 0,
  });
}

export function useCustomerSearch(orgId: string, q: string) {
  return useQuery({
    queryKey: ["customers", orgId, q],
    queryFn: async () => (await api<{ customers: CustomerSummary[] }>(`/v1/orgs/${orgId}/customers?q=${encodeURIComponent(q)}`)).customers,
    enabled: q.trim().length >= 2,
  });
}

function useAgendaMutation<V>(orgId: string, fn: (v: V) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ["agenda", orgId] }), qc.invalidateQueries({ queryKey: ["slots", orgId] })]),
  });
}

export const useCreateAppointment = (orgId: string) =>
  useAgendaMutation(orgId, (input: CreateAppointmentInput) => api<{ id: string }>(`/v1/orgs/${orgId}/appointments`, { method: "POST", body: input }));

/** Remarcar (ADR-055): horários do profissional sem contar o próprio agendamento. */
export function useRescheduleSlots(orgId: string, id: string | undefined, q: { date: string; barberId: string | null; fit: boolean }) {
  return useQuery({
    queryKey: ["slots", orgId, "reschedule", id, q.date, q.barberId, q.fit],
    queryFn: () => api<SlotsOutput>(`/v1/orgs/${orgId}/appointments/${id}/slots?date=${q.date}&barberId=${q.barberId}${q.fit ? "&fit=1" : ""}`),
    enabled: !!id && !!q.barberId,
    staleTime: 0,
  });
}

export const useReschedule = (orgId: string) =>
  useAgendaMutation(orgId, ({ id, input }: { id: string; input: RescheduleInput }) => api(`/v1/orgs/${orgId}/appointments/${id}/reschedule`, { method: "POST", body: input }));

export const useAppointmentStatus = (orgId: string) =>
  useAgendaMutation(orgId, ({ id, status, reason }: { id: string; status: "confirmed" | "completed" | "no_show" | "cancelled"; reason?: string }) =>
    api(`/v1/orgs/${orgId}/appointments/${id}/status`, { method: "POST", body: { status, ...(reason ? { reason } : {}) } }),
  );

// ------------------------------------------------------------------ datas no fuso da barbearia

/** Data de hoje (AAAA-MM-DD) no fuso da barbearia. */
export const todayIn = (tz?: string) => new Date().toLocaleDateString("en-CA", { timeZone: tz });

export function addDays(date: string, n: number) {
  const t = new Date(`${date}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

const fmt = (date: string, opts: Intl.DateTimeFormatOptions) => new Date(`${date}T12:00:00Z`).toLocaleDateString("pt-BR", { ...opts, timeZone: "UTC" }).replace(/\./g, "");

/** "Ter, 16 de mar" (só a primeira letra maiúscula). */
export const dayLabel = (date: string) => {
  const s = fmt(date, { weekday: "short", day: "numeric", month: "short" });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
export const weekdayShort = (date: string) => fmt(date, { weekday: "short" });
export const dayNumber = (date: string) => Number(date.slice(8, 10));

/** Segunda-feira da semana da data. */
export function weekStart(date: string) {
  const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
  return addDays(date, wd === 0 ? -6 : 1 - wd);
}
