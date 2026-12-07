import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  CashDayOutput,
  CheckoutInput,
  CloseCashInput,
  PaymentSummary,
} from "@barber/shared";
import { api } from "@/lib/api";

/** Caixa (ADR-054). */
function useCashMutation<V, R>(orgId: string, fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["agenda", orgId] }),
        qc.invalidateQueries({ queryKey: ["cash", orgId] }),
        qc.invalidateQueries({ queryKey: ["customer", orgId] }),
      ]),
  });
}

export const useCheckout = (orgId: string) =>
  useCashMutation(
    orgId,
    ({ id, input }: { id: string; input: CheckoutInput }) =>
      api<PaymentSummary>(`/v1/orgs/${orgId}/appointments/${id}/checkout`, {
        method: "POST",
        body: input,
      }),
  );

export const useVoidPayment = (orgId: string) =>
  useCashMutation(orgId, ({ id, reason }: { id: string; reason: string }) =>
    api(`/v1/orgs/${orgId}/payments/${id}/void`, {
      method: "POST",
      body: { reason },
    }),
  );

export const useCloseCash = (orgId: string) =>
  useCashMutation(
    orgId,
    ({ date, input }: { date: string; input: CloseCashInput }) =>
      api<CashDayOutput>(`/v1/orgs/${orgId}/cash/${date}/closing`, {
        method: "PUT",
        body: input,
      }),
  );

export function useCashDay(
  orgId: string | undefined,
  date: string | undefined,
) {
  return useQuery({
    queryKey: ["cash", orgId, date],
    queryFn: () => api<CashDayOutput>(`/v1/orgs/${orgId}/cash/${date}`),
    enabled: !!orgId && !!date,
  });
}
