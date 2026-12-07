import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BillingOutput, SubscribeInput } from "@barber/shared";
import { api } from "@/lib/api";

/** Assinatura da barbearia (ADR-053). */
export function useBilling(orgId: string | undefined) {
  return useQuery({ queryKey: ["billing", orgId], queryFn: () => api<BillingOutput>(`/v1/orgs/${orgId}/billing`), enabled: !!orgId });
}

export function useSubscribe(orgId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SubscribeInput) => api<{ invoiceUrl: string | null }>(`/v1/orgs/${orgId}/billing/subscribe`, { method: "POST", body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["billing", orgId] }),
  });
}

/** Rótulo curto da situação (selo no início). */
export function billingTag(b: BillingOutput): { text: string; tone: "accent" | "neutral" } | null {
  if (b.access === "blocked") return { text: "Assinatura vencida", tone: "neutral" };
  if (b.status === "past_due") return { text: "Pagamento atrasado", tone: "neutral" };
  if (b.status === "trialing") return { text: b.daysLeft === 1 ? "Teste grátis · 1 dia" : `Teste grátis · ${b.daysLeft ?? 0} dias`, tone: "accent" };
  return null;
}
