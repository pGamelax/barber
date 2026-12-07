import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CreateCustomerInput, CustomerDetail, CustomerInsightsOutput, CustomerListOutput, UpdateCustomerInput } from "@barber/shared";
import { api } from "@/lib/api";

/** Aba Clientes (ADR-050). */
export function useCustomerList(orgId: string | undefined, q: string, order: "recent" | "name") {
  return useInfiniteQuery({
    queryKey: ["customers-list", orgId, q, order],
    queryFn: ({ pageParam }) =>
      api<CustomerListOutput>(`/v1/orgs/${orgId}/customers/list?q=${encodeURIComponent(q)}&order=${order}&offset=${pageParam}`),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.hasMore ? pages.reduce((n, p) => n + p.items.length, 0) : undefined),
    enabled: !!orgId,
  });
}

export function useCustomer(orgId: string | undefined, id: string | undefined | null) {
  return useQuery({
    queryKey: ["customer", orgId, id],
    queryFn: () => api<CustomerDetail>(`/v1/orgs/${orgId}/customers/${id}`),
    enabled: !!orgId && !!id,
  });
}

function useCustomerMutation<V>(orgId: string, fn: (v: V) => Promise<CustomerDetail>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (c) => {
      qc.setQueryData(["customer", orgId, c.id], c);
      await Promise.all([qc.invalidateQueries({ queryKey: ["customers-list", orgId] }), qc.invalidateQueries({ queryKey: ["customers", orgId] })]);
    },
  });
}

export const useCreateCustomer = (orgId: string) =>
  useCustomerMutation(orgId, (input: CreateCustomerInput) => api<CustomerDetail>(`/v1/orgs/${orgId}/customers`, { method: "POST", body: input }));

export const useUpdateCustomer = (orgId: string) =>
  useCustomerMutation(orgId, ({ id, input }: { id: string; input: UpdateCustomerInput }) =>
    api<CustomerDetail>(`/v1/orgs/${orgId}/customers/${id}`, { method: "PATCH", body: input }),
  );

/** Relacionamento (entrega E): sumidos há `days` dias e aniversariantes da semana. */
export function useCustomerInsights(orgId: string | undefined, days: number, enabled: boolean) {
  return useQuery({
    queryKey: ["customers-insights", orgId, days],
    queryFn: () => api<CustomerInsightsOutput>(`/v1/orgs/${orgId}/customers/insights?days=${days}`),
    enabled: !!orgId && enabled,
  });
}
