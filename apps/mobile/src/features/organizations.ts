import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  CreateOrganizationInput,
  OrganizationDetailsOutput,
  OrganizationOutput,
  OrgRole,
  Publication,
  UpdateOrganizationInput,
} from "@barber/shared";
import { api } from "@/lib/api";

export interface UserContext {
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  role: OrgRole;
}

export const roleLabel: Record<OrgRole, string> = {
  owner: "Proprietário",
  manager: "Gerente",
  barber: "Barbeiro",
};

export function useContexts() {
  return useQuery({
    queryKey: ["me", "contexts"],
    queryFn: () => api<{ organizations: UserContext[] }>("/v1/me/contexts"),
  });
}

export function useOrganization(orgId: string | undefined) {
  return useQuery({
    queryKey: ["org", orgId],
    queryFn: () => api<OrganizationDetailsOutput>(`/v1/orgs/${orgId}`),
    enabled: !!orgId,
  });
}

export function useCreateOrganization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateOrganizationInput) =>
      api<OrganizationOutput>("/v1/organizations", {
        method: "POST",
        body: input,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me", "contexts"] }),
  });
}

export function useUpdateOrganization(orgId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateOrganizationInput) =>
      api<OrganizationDetailsOutput>(`/v1/orgs/${orgId}`, {
        method: "PATCH",
        body: input,
      }),
    onSuccess: (org) => {
      qc.setQueryData(["org", orgId], org);
      void qc.invalidateQueries({ queryKey: ["me", "contexts"] });
    },
  });
}

/** "Barbearia do Zé Ávila" → "barbearia-do-ze-avila" */
export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}

export function deviceTimezone(): string {
  try {
    return (
      Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo"
    );
  } catch {
    return "America/Sao_Paulo";
  }
}

/** Página de agendamento: checklist e publicar/tirar do ar (ADR-048). */
export function usePublication(orgId: string | undefined) {
  return useQuery({
    queryKey: ["org", orgId, "publication"],
    queryFn: () => api<Publication>(`/v1/orgs/${orgId}/publication`),
    enabled: !!orgId,
  });
}

export function useSetPublication(orgId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (published: boolean) =>
      api<Publication>(`/v1/orgs/${orgId}/publication`, {
        method: "PUT",
        body: { published },
      }),
    onSuccess: (p) => {
      qc.setQueryData(["org", orgId, "publication"], p);
      void qc.invalidateQueries({ queryKey: ["org", orgId] });
      void qc.invalidateQueries({ queryKey: ["me", "contexts"] });
    },
  });
}
