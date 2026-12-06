import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  CepLocation,
  CustomerBookingInput,
  NearbyOrganization,
  MyAppointment,
  PublicOrganization,
  PublicSlots,
} from "@barber/shared";
import { api } from "@/lib/api";
import { getItem, removeItem, setItem } from "@/lib/device-store";

export function usePublicOrg(slug: string | undefined) {
  return useQuery({
    queryKey: ["org", slug],
    queryFn: () => api<PublicOrganization>(`/v1/public/orgs/${slug}`),
    enabled: !!slug,
    retry: false,
  });
}

export function usePublicSlots(
  slug: string,
  q: { date: string; serviceIds: string[]; barberId: string | null },
) {
  return useQuery({
    queryKey: ["slots", slug, q.date, q.serviceIds.join(","), q.barberId],
    queryFn: () =>
      api<PublicSlots>(
        `/v1/public/orgs/${slug}/slots?date=${q.date}&serviceIds=${q.serviceIds.join(",")}${q.barberId ? `&barberId=${q.barberId}` : ""}`,
      ),
    enabled: q.serviceIds.length > 0,
    staleTime: 0,
  });
}

export function useBook(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      key,
      input,
    }: {
      key: string;
      input: CustomerBookingInput;
    }) =>
      api<{
        id: string;
        status: "pending" | "confirmed";
        barberName: string;
        startsAt: string;
      }>(`/v1/public/orgs/${slug}/appointments`, {
        method: "POST",
        body: input,
        headers: { "Idempotency-Key": key },
      }),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["mine"] }),
        qc.invalidateQueries({ queryKey: ["slots", slug] }),
      ]),
  });
}

export function useMyAppointments(enabled: boolean) {
  return useQuery({
    queryKey: ["mine"],
    queryFn: async () =>
      (await api<{ items: MyAppointment[] }>("/v1/me/appointments")).items,
    enabled,
  });
}

export function useCancelMine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api(`/v1/me/appointments/${id}/cancel`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["mine"] }),
  });
}

/** Chave única por tentativa de agendamento (repetir o envio não duplica). */
export const newIdempotencyKey = () =>
  `bk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;

/** Para onde voltar depois de entrar ou criar a conta (ex.: a confirmação do agendamento). */
const RETURN_KEY = "barber.cliente.voltar";
export const saveReturnTo = (path: string) => setItem(RETURN_KEY, path);
export async function takeReturnTo(): Promise<string | null> {
  const v = await getItem(RETURN_KEY);
  if (v) await removeItem(RETURN_KEY);
  // Só caminhos internos (nada de redirecionar para fora do app).
  return v && v.startsWith("/") && !v.startsWith("//") ? v : null;
}

// ------------------------------------------------------------------ datas no fuso da barbearia
export const todayIn = (tz?: string) =>
  new Date().toLocaleDateString("en-CA", { timeZone: tz });
export function addDays(date: string, n: number) {
  const t = new Date(`${date}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
const fmt = (date: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T12:00:00Z`)
    .toLocaleDateString("pt-BR", { ...opts, timeZone: "UTC" })
    .replace(/\./g, "");
export const weekdayShort = (date: string) => fmt(date, { weekday: "short" });
export const dayNumber = (date: string) => Number(date.slice(8, 10));
export function dayLabel(date: string) {
  const s = fmt(date, { weekday: "long", day: "numeric", month: "long" });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ------------------------------------------------------------------ perto de você (ADR-047)
export function useNearby(
  where: { lat: number; lng: number } | null,
  radiusKm: number,
) {
  return useQuery({
    queryKey: ["nearby", where?.lat, where?.lng, radiusKm],
    queryFn: async () =>
      (
        await api<{ items: NearbyOrganization[] }>(
          `/v1/public/orgs/nearby?lat=${where!.lat}&lng=${where!.lng}&radiusKm=${radiusKm}`,
        )
      ).items,
    enabled: !!where,
  });
}
export const locateCep = (cep: string) =>
  api<CepLocation>(`/v1/public/cep/${cep.replace(/\D/g, "")}/location`);
