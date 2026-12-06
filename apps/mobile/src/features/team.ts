import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  CreateBarberInput,
  CreateInvitationInput,
  InvitationPreview,
  TeamOutput,
  UpdateBarberInput,
  UpdateMemberInput,
} from "@barber/shared";
import { api } from "@/lib/api";

const key = (orgId: string) => ["team", orgId] as const;

export function useTeam(orgId: string | undefined) {
  return useQuery({ queryKey: key(orgId ?? ""), queryFn: () => api<TeamOutput>(`/v1/orgs/${orgId}/team`), enabled: !!orgId });
}

function useTeamMutation<V>(orgId: string, fn: (v: V) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: key(orgId) });
      // O próprio perfil de profissional muda o painel (ex.: "eu também atendo").
      await qc.invalidateQueries({ queryKey: ["me", "contexts"] });
    },
  });
}

export const useCreateBarber = (orgId: string) =>
  useTeamMutation(orgId, (input: CreateBarberInput) => api<{ id: string }>(`/v1/orgs/${orgId}/barbers`, { method: "POST", body: input }));

export const useUpdateBarber = (orgId: string) =>
  useTeamMutation(orgId, ({ id, input }: { id: string; input: UpdateBarberInput }) =>
    api(`/v1/orgs/${orgId}/barbers/${id}`, { method: "PATCH", body: input }),
  );

export const useSetBarberServices = (orgId: string) =>
  useTeamMutation(orgId, ({ id, serviceIds }: { id: string; serviceIds: string[] }) =>
    api(`/v1/orgs/${orgId}/barbers/${id}/services`, { method: "PUT", body: { serviceIds } }),
  );

export const useUpdateMember = (orgId: string) =>
  useTeamMutation(orgId, ({ id, input }: { id: string; input: UpdateMemberInput }) =>
    api(`/v1/orgs/${orgId}/members/${id}`, { method: "PATCH", body: input }),
  );

export const useCreateInvitation = (orgId: string) =>
  useTeamMutation(orgId, (input: CreateInvitationInput) => api<{ id: string }>(`/v1/orgs/${orgId}/invitations`, { method: "POST", body: input }));

export const useRevokeInvitation = (orgId: string) =>
  useTeamMutation(orgId, (id: string) => api(`/v1/orgs/${orgId}/invitations/${id}/revoke`, { method: "POST" }));

export function useInvitationPreview(token: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["invitation", token],
    queryFn: () => api<InvitationPreview>(`/v1/invitations/preview?token=${encodeURIComponent(token!)}`),
    enabled: !!token && enabled,
    retry: false,
  });
}

export function useAcceptInvitation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (token: string) => api<{ organizationId: string }>(`/v1/invitations/accept`, { method: "POST", body: { token } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me", "contexts"] }),
  });
}

export const inviteRoleLabel = { manager: "Gerente", barber: "Barbeiro" } as const;
