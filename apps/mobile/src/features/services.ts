import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CreateServiceInput, ServiceOutput, UpdateServiceInput } from "@barber/shared";
import { api } from "@/lib/api";

const key = (orgId: string) => ["services", orgId] as const;

/** Sempre traz os desativados também: a ordem é salva com todos os serviços. */
export function useServices(orgId: string | undefined) {
  return useQuery({
    queryKey: key(orgId ?? ""),
    queryFn: async () => (await api<{ services: ServiceOutput[] }>(`/v1/orgs/${orgId}/services?includeInactive=true`)).services,
    enabled: !!orgId,
  });
}

export function useCreateService(orgId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateServiceInput) => api<ServiceOutput>(`/v1/orgs/${orgId}/services`, { method: "POST", body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(orgId) }),
  });
}

export function useUpdateService(orgId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateServiceInput }) =>
      api<ServiceOutput>(`/v1/orgs/${orgId}/services/${id}`, { method: "PATCH", body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(orgId) }),
  });
}

export function useReorderServices(orgId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) =>
      api<{ services: ServiceOutput[] }>(`/v1/orgs/${orgId}/services/order`, { method: "PUT", body: { ids } }),
    // Mostra a nova ordem na hora; se a API recusar, recarrega.
    onMutate: async (ids) => {
      await qc.cancelQueries({ queryKey: key(orgId) });
      const prev = qc.getQueryData<ServiceOutput[]>(key(orgId));
      if (prev) {
        const byId = new Map(prev.map((s) => [s.id, s]));
        qc.setQueryData(key(orgId), ids.map((id, position) => ({ ...byId.get(id)!, position })));
      }
      return { prev };
    },
    onError: (_e, _ids, c) => {
      if (c?.prev) qc.setQueryData(key(orgId), c.prev);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: key(orgId) }),
  });
}

export function durationLabel(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
