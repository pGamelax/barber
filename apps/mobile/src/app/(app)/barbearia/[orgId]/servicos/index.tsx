import { formatBRL, type ServiceOutput } from "@barber/shared";
import { Link, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useOrganization } from "@/features/organizations";
import { durationLabel, useReorderServices, useServices } from "@/features/services";
import { Banner, Brand, Button, Card, colors, radius, Screen, space, Text, ToggleRow } from "@/ui";

export default function ServicesList() {
  const { orgId } = useLocalSearchParams<{ orgId: string }>();
  const org = useOrganization(orgId);
  const services = useServices(orgId);
  const reorder = useReorderServices(orgId);
  const [showInactive, setShowInactive] = useState(false);
  const canManage = org.data?.myRole === "owner" || org.data?.myRole === "manager";

  const all = services.data ?? [];
  const visible = showInactive ? all : all.filter((s) => s.isActive);
  const inactiveCount = all.length - all.filter((s) => s.isActive).length;

  /** Move um serviço entre os visíveis e salva a ordem completa (inclui desativados). */
  function move(s: ServiceOutput, dir: -1 | 1) {
    const i = visible.findIndex((v) => v.id === s.id);
    const neighbor = visible[i + dir];
    if (!neighbor) return;
    const ids = all.map((x) => x.id);
    const a = ids.indexOf(s.id);
    const b = ids.indexOf(neighbor.id);
    [ids[a], ids[b]] = [ids[b]!, ids[a]!];
    reorder.mutate(ids);
  }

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
          <Text variant="display">Serviços</Text>
        </View>
        {canManage ? (
          <Button
            testID="new-service"
            label="Novo serviço"
            onPress={() => router.push({ pathname: "/barbearia/[orgId]/servicos/novo", params: { orgId } })}
          />
        ) : null}
      </View>
      <Text variant="small">A ordem aqui é a ordem em que os clientes veem os serviços.</Text>

      {services.isError ? <Banner tone="error">Não foi possível carregar os serviços.</Banner> : null}
      {reorder.isError ? <Banner tone="error">Não foi possível salvar a nova ordem.</Banner> : null}
      {services.isPending ? <Text>Carregando…</Text> : null}

      {services.data && all.length === 0 ? (
        <Card testID="services-empty">
          <Text variant="title">Nenhum serviço ainda</Text>
          <Text variant="small">Cadastre o que você oferece: corte, barba, combos. Cada um com preço e duração.</Text>
        </Card>
      ) : null}

      <View style={{ gap: space.md }} testID="services-list">
        {visible.map((s, i) => (
          <View key={s.id} style={[styles.item, !s.isActive && { opacity: 0.6 }]} testID={`service-${s.name}`}>
            {/* minWidth faz os botões descerem para baixo do texto em tela estreita. */}
            <View style={{ flex: 1, minWidth: 220, gap: 2 }}>
              <View style={styles.nameRow}>
                <Text variant="title" style={{ fontSize: 18, lineHeight: 24 }}>
                  {s.name}
                </Text>
                {!s.isActive ? (
                  <View style={styles.badge}>
                    <Text variant="small" style={{ fontWeight: "700" }}>
                      Desativado
                    </Text>
                  </View>
                ) : null}
              </View>
              <Text variant="small" testID={`service-meta-${s.name}`}>
                {/* Espaços inseparáveis: "R$ 30,00" e "20 min" não quebram no meio. */}
                {durationLabel(s.durationMinutes).replace(/ /g, "\u00A0")} · {formatBRL(s.priceCents).replace(" ", "\u00A0")}
                {s.bufferAfterMinutes ? ` · +${s.bufferAfterMinutes}\u00A0min de intervalo` : ""}
              </Text>
              {s.description ? <Text variant="small">{s.description}</Text> : null}
            </View>
            {canManage ? (
              <View style={styles.actions}>
                <Arrow label={`Subir ${s.name}`} glyph="↑" disabled={i === 0 || reorder.isPending} onPress={() => move(s, -1)} testID={`up-${s.name}`} />
                <Arrow label={`Descer ${s.name}`} glyph="↓" disabled={i === visible.length - 1 || reorder.isPending} onPress={() => move(s, 1)} testID={`down-${s.name}`} />
                <Button
                  variant="secondary"
                  label="Editar"
                  testID={`edit-${s.name}`}
                  onPress={() => router.push({ pathname: "/barbearia/[orgId]/servicos/[serviceId]", params: { orgId, serviceId: s.id } })}
                />
              </View>
            ) : null}
          </View>
        ))}
      </View>

      {inactiveCount > 0 ? (
        <ToggleRow label={`Mostrar desativados (${inactiveCount})`} value={showInactive} onChange={setShowInactive} testID="show-inactive" />
      ) : null}
    </Screen>
  );
}

function Arrow({ glyph, label, onPress, disabled, testID }: { glyph: string; label: string; onPress: () => void; disabled?: boolean; testID?: string }) {
  return (
    <Pressable
      testID={testID}
      role="button"
      aria-label={label}
      aria-disabled={!!disabled}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.arrow, disabled && { opacity: 0.3 }, pressed && { backgroundColor: colors.surfaceRaised }]}
    >
      <Text style={{ fontSize: 18, color: colors.text }}>{glyph}</Text>
    </Pressable>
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
  nameRow: { flexDirection: "row", alignItems: "center", gap: space.sm, flexWrap: "wrap" },
  badge: { backgroundColor: colors.surfaceRaised, borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 1 },
  actions: { flexDirection: "row", alignItems: "center", gap: space.xs },
  arrow: { width: 40, height: 40, borderRadius: radius.md, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.lineStrong },
});
