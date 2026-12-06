import type { TeamBarber, TeamMember } from "@barber/shared";
import { Link, router, useLocalSearchParams } from "expo-router";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { roleLabel, useOrganization } from "@/features/organizations";
import { useServices } from "@/features/services";
import { inviteRoleLabel, useRevokeInvitation, useTeam, useUpdateMember } from "@/features/team";
import { Banner, Brand, Button, Card, colors, radius, Screen, space, Text } from "@/ui";

export default function TeamScreen() {
  const { orgId, enviado } = useLocalSearchParams<{ orgId: string; enviado?: string }>();
  const org = useOrganization(orgId);
  const team = useTeam(orgId);
  const services = useServices(orgId);
  const updateMember = useUpdateMember(orgId);
  const revoke = useRevokeInvitation(orgId);

  const t = team.data;
  const me = t?.members.find((m) => m.isMe);
  const serviceName = new Map((services.data ?? []).map((s) => [s.id, s.name]));
  const memberOf = (b: TeamBarber) => t?.members.find((m) => m.barberId === b.id);

  const canEditBarber = (b: TeamBarber) => {
    if (!t?.canManageBarbers) return false;
    const m = memberOf(b);
    // Gerente não mexe no perfil do dono nem de outros gerentes (a API confere de novo).
    return !m || m.isMe || t.canManageManagers || m.role === "barber";
  };
  const canManageMember = (m: TeamMember) =>
    !!t && !m.isMe && m.role !== "owner" && (m.role === "manager" ? t.canManageManagers : t.canManageBarbers);

  const go = (pathname: string, params: Record<string, string> = {}) => router.push({ pathname: pathname as never, params: { orgId, ...params } });
  const error = updateMember.error ?? revoke.error;

  return (
    <Screen width="wide">
      <View style={styles.header}>
        <Brand />
        <Link href={{ pathname: "/barbearia/[orgId]", params: { orgId } }} asChild>
          <Button variant="ghost" label="Voltar ao painel" testID="back-panel" />
        </Link>
      </View>
      <View style={styles.titleRow}>
        <View style={{ gap: 4, flexShrink: 1 }}>
          <Text variant="eyebrow">{org.data?.name ?? ""}</Text>
          <Text variant="display">Equipe</Text>
        </View>
        <View style={styles.actions}>
          {me && !me.barberId ? (
            <Button testID="self-barber" variant="secondary" label="Eu também atendo" onPress={() => go("/barbearia/[orgId]/equipe/profissional/novo", { eu: "1" })} />
          ) : null}
          {t?.canManageBarbers ? (
            <>
              <Button testID="new-barber" variant="secondary" label="Profissional sem app" onPress={() => go("/barbearia/[orgId]/equipe/profissional/novo")} />
              <Button testID="invite" label="Convidar" onPress={() => go("/barbearia/[orgId]/equipe/convidar")} />
            </>
          ) : null}
        </View>
      </View>

      {enviado && t?.invitations.some((i) => i.email === enviado && i.status === "pending") ? <Banner tone="success" testID="invite-sent">Convite enviado para {enviado}.</Banner> : null}
      {t && !t.canManageBarbers ? (
        <Banner tone="info">Você pode consultar a equipe. Para alterar, o proprietário precisa ligar “Gerentes cuidam da equipe” em Dados e regras.</Banner>
      ) : null}
      {team.isError ? <Banner tone="error">Não foi possível carregar a equipe.</Banner> : null}
      {error ? <Banner tone="error">{error.message}</Banner> : null}
      {team.isPending ? <Text>Carregando…</Text> : null}

      {t ? (
        <>
          <Group title="Profissionais" hint="Quem atende. Cada um tem a própria agenda e os serviços que faz.">
            {t.barbers.length === 0 ? (
              <Card testID="barbers-empty">
                <Text variant="title">Nenhum profissional ainda</Text>
                <Text variant="small">Convide quem vai usar o app, cadastre quem não vai, ou use “Eu também atendo”.</Text>
              </Card>
            ) : null}
            {t.barbers.map((b) => {
              const m = memberOf(b);
              const names = b.serviceIds.map((id) => serviceName.get(id)).filter(Boolean);
              return (
                <Row key={b.id} testID={`barber-${b.displayName}`} dim={!b.isActive}>
                  <View style={styles.info}>
                    <View style={styles.nameRow}>
                      <Text variant="title" style={styles.name}>{b.displayName}</Text>
                      {m?.isMe ? <Badge>Você</Badge> : null}
                      <Badge testID={`barber-status-${b.displayName}`}>{!b.isActive ? "Desativado" : b.hasAccount ? "Com app" : "Sem app"}</Badge>
                    </View>
                    <Text variant="small">{names.length ? names.join(" · ") : "Nenhum serviço marcado"}</Text>
                  </View>
                  <View style={styles.actions}>
                    {!b.hasAccount && b.isActive && t.canManageBarbers ? (
                      <Button
                        variant="ghost"
                        label="Convidar para o app"
                        testID={`invite-${b.displayName}`}
                        onPress={() => go("/barbearia/[orgId]/equipe/convidar", { barberId: b.id, name: b.displayName })}
                      />
                    ) : null}
                    {canEditBarber(b) ? (
                      <Button variant="secondary" label="Editar" testID={`edit-${b.displayName}`} onPress={() => go("/barbearia/[orgId]/equipe/profissional/[barberId]", { barberId: b.id })} />
                    ) : null}
                  </View>
                </Row>
              );
            })}
          </Group>

          <Group title="Acesso ao app" hint="Quem entra no painel desta barbearia e com qual função.">
            {t.members.map((m) => (
              <Row key={m.memberId} testID={`member-${m.email}`} dim={m.status !== "active"}>
                <View style={styles.info}>
                  <View style={styles.nameRow}>
                    <Text variant="title" style={styles.name}>{m.name}</Text>
                    <Badge testID={`member-role-${m.email}`}>{roleLabel[m.role]}</Badge>
                    {m.status === "disabled" ? <Badge>Desativado</Badge> : null}
                  </View>
                  <Text variant="small">{m.email}</Text>
                </View>
                {canManageMember(m) ? (
                  <View style={styles.actions}>
                    {t.canManageManagers && m.status === "active" ? (
                      <Button
                        variant="ghost"
                        testID={`role-${m.email}`}
                        label={m.role === "manager" ? "Tornar barbeiro" : "Tornar gerente"}
                        disabled={updateMember.isPending}
                        onPress={() => updateMember.mutate({ id: m.memberId, input: { role: m.role === "manager" ? "barber" : "manager" } })}
                      />
                    ) : null}
                    <Button
                      variant="secondary"
                      testID={`status-${m.email}`}
                      label={m.status === "active" ? "Desativar acesso" : "Reativar"}
                      disabled={updateMember.isPending}
                      onPress={() => updateMember.mutate({ id: m.memberId, input: { status: m.status === "active" ? "disabled" : "active" } })}
                    />
                  </View>
                ) : null}
              </Row>
            ))}
          </Group>

          {t.invitations.length ? (
            <Group title="Convites" hint="Pendentes até a pessoa aceitar. Expirados podem ser enviados de novo.">
              {t.invitations.map((i) => (
                <Row key={i.id} testID={`invitation-${i.email}`} dim={i.status === "expired"}>
                  <View style={styles.info}>
                    <View style={styles.nameRow}>
                      <Text variant="title" style={styles.name}>{i.name}</Text>
                      <Badge>{inviteRoleLabel[i.role]}</Badge>
                    </View>
                    <Text variant="small">
                      {i.email} · {i.status === "expired" ? "expirou" : `vale até ${new Date(i.expiresAt).toLocaleDateString("pt-BR")}`}
                    </Text>
                  </View>
                  {(i.role === "manager" ? t.canManageManagers : t.canManageBarbers) ? (
                    <View style={styles.actions}>
                      <Button variant="secondary" testID={`revoke-${i.email}`} label="Cancelar convite" disabled={revoke.isPending} onPress={() => revoke.mutate(i.id)} />
                    </View>
                  ) : null}
                </Row>
              ))}
            </Group>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

function Group({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.md }}>
      <View style={{ gap: 2 }}>
        <Text variant="title">{title}</Text>
        <Text variant="small">{hint}</Text>
      </View>
      {children}
    </View>
  );
}

function Row({ children, dim, testID }: { children: ReactNode; dim?: boolean; testID?: string }) {
  return (
    <View style={[styles.item, dim && { opacity: 0.6 }]} testID={testID}>
      {children}
    </View>
  );
}

function Badge({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <View style={styles.badge}>
      <Text variant="small" style={{ fontWeight: "700" }} testID={testID}>
        {children}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  titleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", gap: space.lg, flexWrap: "wrap" },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.lg,
    flexWrap: "wrap",
  },
  info: { flex: 1, minWidth: 220, gap: 2 },
  name: { fontSize: 18, lineHeight: 24 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: space.sm, flexWrap: "wrap" },
  badge: { backgroundColor: colors.surfaceRaised, borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 1 },
  actions: { flexDirection: "row", alignItems: "center", gap: space.xs, flexWrap: "wrap" },
});
