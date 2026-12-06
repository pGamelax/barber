import type { TeamBarber, TeamMember } from "@barber/shared";
import { router, useLocalSearchParams } from "expo-router";
import { photoUrl } from "@/lib/config";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { roleLabel, useOrganization } from "@/features/organizations";
import { useServices } from "@/features/services";
import {
  inviteRoleLabel,
  useRevokeInvitation,
  useTeam,
  useUpdateMember,
} from "@/features/team";
import {
  Avatar,
  Banner,
  Button,
  colors,
  Icon,
  IconButton,
  radius,
  Screen,
  ScreenHeader,
  Segmented,
  space,
  Tag,
  Text,
  useIsWide,
  LoadError,
} from "@/ui";

type Section = "profissionais" | "acesso" | "convites";

export default function TeamScreen() {
  const { orgId, enviado } = useLocalSearchParams<{
    orgId: string;
    enviado?: string;
  }>();
  const org = useOrganization(orgId);
  const team = useTeam(orgId);
  const services = useServices(orgId);
  const updateMember = useUpdateMember(orgId);
  const revoke = useRevokeInvitation(orgId);
  const wide = useIsWide();
  const [section, setSection] = useState<Section>("profissionais");
  // Logo depois de convidar, mostra o convite na lista de pendentes.
  const justSent =
    !!enviado &&
    !!team.data?.invitations.some(
      (i) => i.email === enviado && i.status === "pending",
    );
  useEffect(() => {
    if (justSent) setSection("convites");
  }, [justSent]);

  const t = team.data;
  const me = t?.members.find((m) => m.isMe);
  const serviceName = new Map((services.data ?? []).map((s) => [s.id, s.name]));
  const memberOf = (b: TeamBarber) =>
    t?.members.find((m) => m.barberId === b.id);
  const go = (p: string) =>
    router.push(`/barbearia/${orgId}/equipe${p}` as never);

  const canEditBarber = (b: TeamBarber) => {
    if (!t?.canManageBarbers) return false;
    const m = memberOf(b);
    // Gerente não mexe no perfil do dono nem de outros gerentes (a API confere de novo).
    return !m || m.isMe || t.canManageManagers || m.role === "barber";
  };
  const canManageMember = (m: TeamMember) =>
    !!t &&
    !m.isMe &&
    m.role !== "owner" &&
    (m.role === "manager" ? t.canManageManagers : t.canManageBarbers);

  const error = updateMember.error ?? revoke.error;
  const activeBarbers = (t?.barbers ?? []).filter((b) => b.isActive);
  const inactiveBarbers = (t?.barbers ?? []).filter((b) => !b.isActive);
  const pendingInvites = t?.invitations ?? [];

  return (
    <Screen width="wide">
      <ScreenHeader
        title="Equipe"
        eyebrow={org.data?.name}
        right={
          t?.canManageBarbers ? (
            <IconButton
              testID="invite"
              tone="accent"
              icon="plus"
              label="Convidar para a equipe"
              onPress={() => go("/convidar")}
            />
          ) : null
        }
      />
      <Segmented
        testID="section"
        label="Seções da equipe"
        value={section}
        onChange={setSection}
        options={[
          { value: "profissionais", label: "Profissionais" },
          { value: "acesso", label: "Acesso" },
          {
            value: "convites",
            label: pendingInvites.length
              ? `Convites · ${pendingInvites.length}`
              : "Convites",
          },
        ]}
      />

      {justSent ? (
        <Banner tone="success" testID="invite-sent">
          Convite enviado para {enviado}.
        </Banner>
      ) : null}
      {t && !t.canManageBarbers ? (
        <Banner tone="info">
          Você pode consultar a equipe. Para alterar, o proprietário precisa
          ligar “Gerentes cuidam da equipe” em Dados e regras.
        </Banner>
      ) : null}
      {team.isError ? <LoadError error={team.error} fallback="Não foi possível carregar a equipe." onRetry={() => void team.refetch()} /> : null}
      {error ? <Banner tone="error">{error.message}</Banner> : null}
      {team.isPending ? <Text>Carregando…</Text> : null}

      {t && section === "profissionais" ? (
        <>
          {t.barbers.length === 0 ? (
            <Text variant="small" testID="barbers-empty">
              Nenhum profissional ainda. Convide quem vai usar o app, cadastre
              quem não vai, ou use “Eu também atendo”.
            </Text>
          ) : null}
          <View style={styles.grid}>
            {activeBarbers.map((b) => {
              const m = memberOf(b);
              const names = b.serviceIds
                .map((id) => serviceName.get(id))
                .filter(Boolean);
              const editable = canEditBarber(b);
              return (
                <Cell key={b.id} wide={wide}>
                  <View
                    style={[styles.person, !b.hasAccount && styles.dashed]}
                    testID={`barber-${b.displayName}`}
                  >
                    <Pressable
                      testID={`edit-${b.displayName}`}
                      role={editable ? "button" : undefined}
                      aria-label={
                        editable ? `Editar ${b.displayName}` : b.displayName
                      }
                      disabled={!editable}
                      onPress={() => go(`/profissional/${b.id}`)}
                      style={({ pressed }) => [
                        styles.personMain,
                        pressed && editable && { opacity: 0.75 },
                      ]}
                    >
                      <Avatar
                        name={b.displayName}
                        size={52}
                        tone={b.hasAccount ? "cream" : "muted"}
                        uri={photoUrl(b.photoId)}
                      />
                      <View style={{ gap: 2 }}>
                        <Text style={styles.personName} numberOfLines={2}>
                          {b.displayName}
                        </Text>
                        <Text
                          variant="small"
                          testID={`barber-status-${b.displayName}`}
                        >
                          {b.hasAccount ? "Com app" : "Sem app"}
                        </Text>
                        {m ? (
                          <Text variant="small">
                            {m.isMe
                              ? `${roleLabel[m.role]} · você`
                              : roleLabel[m.role]}
                          </Text>
                        ) : null}
                      </View>
                      <Tag>
                        {names.length
                          ? `${names.length} ${names.length === 1 ? "serviço" : "serviços"}`
                          : "Sem serviços"}
                      </Tag>
                    </Pressable>
                    {!b.hasAccount && t.canManageBarbers ? (
                      <Pressable
                        testID={`invite-${b.displayName}`}
                        role="button"
                        onPress={() =>
                          router.push(
                            `/barbearia/${orgId}/equipe/convidar?barberId=${b.id}&name=${encodeURIComponent(b.displayName)}` as never,
                          )
                        }
                        style={{ minHeight: 32, justifyContent: "center" }}
                      >
                        <Text
                          style={{
                            color: colors.accent,
                            fontWeight: "700",
                            fontSize: 13,
                          }}
                        >
                          Convidar para o app
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                </Cell>
              );
            })}
            {me && !me.barberId ? (
              <Cell wide={wide}>
                <AddCard
                  testID="self-barber"
                  label={"Eu também\natendo"}
                  onPress={() => go("/profissional/novo?eu=1")}
                />
              </Cell>
            ) : null}
            {t.canManageBarbers ? (
              <Cell wide={wide}>
                <AddCard
                  testID="new-barber"
                  label={"Profissional\nsem app"}
                  onPress={() => go("/profissional/novo")}
                />
              </Cell>
            ) : null}
          </View>
          {inactiveBarbers.length ? (
            <View style={{ gap: space.sm }}>
              <Text variant="label">Desativados</Text>
              {inactiveBarbers.map((b) => (
                <Row key={b.id} testID={`barber-${b.displayName}`} dim>
                  <Avatar name={b.displayName} size={40} tone="muted" uri={photoUrl(b.photoId)} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>{b.displayName}</Text>
                    <Text
                      variant="small"
                      testID={`barber-status-${b.displayName}`}
                    >
                      Desativado · fora da agenda
                    </Text>
                  </View>
                  {canEditBarber(b) ? (
                    <Button
                      variant="ghost"
                      label="Editar"
                      testID={`edit-${b.displayName}`}
                      onPress={() => go(`/profissional/${b.id}`)}
                    />
                  ) : null}
                </Row>
              ))}
            </View>
          ) : null}
        </>
      ) : null}

      {t && section === "acesso" ? (
        <View style={{ gap: space.sm }}>
          <Text variant="small">
            Quem entra no app desta barbearia e com qual função.
          </Text>
          {t.members.map((m) => (
            <Row
              key={m.memberId}
              testID={`member-${m.email}`}
              dim={m.status !== "active"}
            >
              <Avatar
                name={m.name}
                size={40}
                tone={m.status === "active" ? "cream" : "muted"}
                uri={photoUrl(t.barbers.find((x) => x.id === m.barberId)?.photoId)}
              />
              <View style={{ flex: 1, gap: 2, minWidth: 160 }}>
                <Text style={styles.rowTitle}>
                  {m.name}
                  {m.isMe ? " · você" : ""}
                </Text>
                <Text variant="small">{m.email}</Text>
                <View style={{ flexDirection: "row", gap: 6, marginTop: 4 }}>
                  <Tag testID={`member-role-${m.email}`}>
                    {roleLabel[m.role]}
                  </Tag>
                  {m.status === "disabled" ? <Tag>Desativado</Tag> : null}
                </View>
              </View>
              {canManageMember(m) ? (
                <View style={styles.actions}>
                  {t.canManageManagers && m.status === "active" ? (
                    <Button
                      variant="ghost"
                      testID={`role-${m.email}`}
                      label={
                        m.role === "manager"
                          ? "Tornar barbeiro"
                          : "Tornar gerente"
                      }
                      disabled={updateMember.isPending}
                      onPress={() =>
                        updateMember.mutate({
                          id: m.memberId,
                          input: {
                            role: m.role === "manager" ? "barber" : "manager",
                          },
                        })
                      }
                    />
                  ) : null}
                  <Button
                    variant="secondary"
                    testID={`status-${m.email}`}
                    label={m.status === "active" ? "Desativar" : "Reativar"}
                    disabled={updateMember.isPending}
                    onPress={() =>
                      updateMember.mutate({
                        id: m.memberId,
                        input: {
                          status: m.status === "active" ? "disabled" : "active",
                        },
                      })
                    }
                  />
                </View>
              ) : null}
            </Row>
          ))}
        </View>
      ) : null}

      {t && section === "convites" ? (
        <View style={{ gap: space.sm }}>
          {pendingInvites.length === 0 ? (
            <Text variant="small">
              Nenhum convite pendente. Convites valem 7 dias e só podem ser
              usados uma vez.
            </Text>
          ) : null}
          {pendingInvites.map((i) => (
            <Row
              key={i.id}
              testID={`invitation-${i.email}`}
              dim={i.status === "expired"}
            >
              <View
                style={[
                  styles.dot,
                  i.status === "expired" && {
                    backgroundColor: colors.lineStrong,
                  },
                ]}
              />
              <View style={{ flex: 1, gap: 2, minWidth: 160 }}>
                <Text style={styles.rowTitle}>
                  {i.name} · {inviteRoleLabel[i.role]}
                </Text>
                <Text variant="small">
                  {i.email} ·{" "}
                  {i.status === "expired"
                    ? "expirou, envie de novo"
                    : `vale até ${new Date(i.expiresAt).toLocaleDateString("pt-BR")}`}
                </Text>
              </View>
              {(
                i.role === "manager" ? t.canManageManagers : t.canManageBarbers
              ) ? (
                <Button
                  variant="secondary"
                  testID={`revoke-${i.email}`}
                  label="Cancelar"
                  disabled={revoke.isPending}
                  onPress={() => revoke.mutate(i.id)}
                />
              ) : null}
            </Row>
          ))}
        </View>
      ) : null}
    </Screen>
  );
}

function Cell({ children, wide }: { children: ReactNode; wide: boolean }) {
  return <View style={wide ? styles.cellWide : styles.cell}>{children}</View>;
}

function AddCard({
  label,
  onPress,
  testID,
}: {
  label: string;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      testID={testID}
      role="button"
      aria-label={label.replace("\n", " ")}
      onPress={onPress}
      style={({ pressed }) => [
        styles.person,
        styles.dashed,
        styles.add,
        pressed && { backgroundColor: colors.surface },
      ]}
    >
      <Icon name="plus" size={26} />
      <Text
        style={{
          fontWeight: "600",
          fontSize: 14,
          textAlign: "center",
          color: colors.text,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function Row({
  children,
  dim,
  testID,
}: {
  children: ReactNode;
  dim?: boolean;
  testID?: string;
}) {
  return (
    <View style={[styles.row, dim && { opacity: 0.6 }]} testID={testID}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.md - 2 },
  cell: { width: "48.5%", flexGrow: 1 },
  cellWide: { width: 220, flexGrow: 0 },
  person: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl - 2,
    padding: space.lg,
    gap: space.md,
    alignItems: "flex-start",
    minHeight: 170,
    height: "100%",
  },
  personMain: { gap: space.md, alignItems: "flex-start", alignSelf: "stretch" },
  personName: {
    fontWeight: "700",
    fontSize: 15,
    lineHeight: 20,
    color: colors.text,
  },
  dashed: {
    backgroundColor: "transparent",
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: colors.lineStrong,
  },
  add: { alignItems: "center", justifyContent: "center", gap: space.sm },
  row: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: space.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: space.md + 2,
  },
  rowTitle: { fontWeight: "600", fontSize: 15, color: colors.text },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: space.xs,
    alignItems: "center",
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.accent,
  },
});
