import { formatBRL, type ServiceOutput } from "@barber/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useContext, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useOrganization } from "@/features/organizations";
import { durationLabel, useReorderServices, useServices } from "@/features/services";
import { goBack } from "@/features/session";
import { Banner, Button, colors, Fab, fonts, Icon, radius, Screen, ScreenHeader, Segmented, space, TabBarInsetContext, Tag, Text, useIsWide, LoadError } from "@/ui";

const nbsp = (s: string) => s.replace(/ /g, " ");

export default function ServicesList() {
  const { orgId } = useLocalSearchParams<{ orgId: string }>();
  const org = useOrganization(orgId);
  const services = useServices(orgId);
  const reorder = useReorderServices(orgId);
  const wide = useIsWide();
  const tabInset = useContext(TabBarInsetContext);
  const [show, setShow] = useState<"active" | "inactive">("active");
  const [ordering, setOrdering] = useState(false);
  const canManage = org.data?.myRole === "owner" || org.data?.myRole === "manager";

  const all = services.data ?? [];
  const active = all.filter((s) => s.isActive);
  const inactive = all.filter((s) => !s.isActive);
  const visible = show === "active" ? active : inactive;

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
  const edit = (s: ServiceOutput) => router.push(`/barbearia/${orgId}/mais/servicos/${s.id}` as never);
  const create = () => router.push(`/barbearia/${orgId}/mais/servicos/novo` as never);

  return (
    <View style={{ flex: 1 }}>
      <Screen width="wide">
        <ScreenHeader
          title="Serviços"
          onBack={() => goBack(`/barbearia/${orgId}/mais`)}
          backLabel="Voltar para Mais"
          right={
            canManage && show === "active" && active.length > 1 ? (
              <Button testID="toggle-order" variant={ordering ? "primary" : "secondary"} label={ordering ? "Concluir" : "Ordenar"} onPress={() => setOrdering((o) => !o)} />
            ) : null
          }
        />
        <Text variant="small">{ordering ? "Use as setas: esta é a ordem em que os clientes veem os serviços." : "Toque num serviço para editar."}</Text>

        {inactive.length ? (
          <Segmented
            testID="show"
            label="Mostrar serviços"
            value={show}
            onChange={(v) => {
              setShow(v);
              setOrdering(false);
            }}
            options={[
              { value: "active", label: `Ativos · ${active.length}` },
              { value: "inactive", label: `Desativados · ${inactive.length}` },
            ]}
          />
        ) : null}

        {services.isError ? <LoadError error={services.error} fallback="Não foi possível carregar os serviços." onRetry={() => void services.refetch()} /> : null}
        {reorder.isError ? <Banner tone="error">Não foi possível salvar a nova ordem.</Banner> : null}
        {services.isPending ? <Text>Carregando…</Text> : null}

        {services.data && all.length === 0 ? (
          <View style={styles.empty} testID="services-empty">
            <Icon name="scissors" size={30} color={colors.muted} />
            <Text variant="title">Nenhum serviço ainda</Text>
            <Text variant="small" style={{ textAlign: "center" }}>
              Cadastre o que você oferece: corte, barba, combos. Cada um com preço e duração.
            </Text>
          </View>
        ) : null}

        <View style={[styles.grid, wide && styles.gridWide]} testID="services-list">
          {visible.map((s, i) => (
            <View key={s.id} style={[styles.cell, wide && styles.cellWide]}>
              <Tappable testID={`service-${s.name}`} label={`Editar ${s.name}`} onPress={canManage && !ordering ? () => edit(s) : undefined}>
                <View style={styles.cardTop}>
                  <Text style={styles.name}>{s.name}</Text>
                  <Text style={styles.price} testID={`service-price-${s.name}`}>
                    {nbsp(formatBRL(s.priceCents))}
                  </Text>
                </View>
                {s.description ? <Text variant="small">{s.description}</Text> : null}
                <View style={styles.tags} testID={`service-meta-${s.name}`}>
                  <Tag>{nbsp(durationLabel(s.durationMinutes))}</Tag>
                  {s.bufferAfterMinutes ? <Tag>{nbsp(`+${s.bufferAfterMinutes} min de intervalo`)}</Tag> : null}
                </View>
                {ordering ? (
                  <View style={styles.arrows}>
                    <Arrow label={`Subir ${s.name}`} icon="up" disabled={i === 0 || reorder.isPending} onPress={() => move(s, -1)} testID={`up-${s.name}`} />
                    <Arrow label={`Descer ${s.name}`} icon="down" disabled={i === visible.length - 1 || reorder.isPending} onPress={() => move(s, 1)} testID={`down-${s.name}`} />
                  </View>
                ) : null}
              </Tappable>
            </View>
          ))}
        </View>
        {/* Espaço para o botão flutuante não cobrir o último cartão. */}
        {canManage ? <View style={{ height: 64 }} /> : null}
      </Screen>
      {canManage && !ordering ? (
        <View style={[styles.fab, { bottom: tabInset + space.lg }]} pointerEvents="box-none">
          <Fab testID="new-service" label="Novo serviço" onPress={create} />
        </View>
      ) : null}
    </View>
  );
}

/** Cartão tocável quando há ação; sem ação vira um bloco comum (nada de botão desativado em volta das setas). */
function Tappable({ children, onPress, label, testID }: { children: ReactNode; onPress?: () => void; label: string; testID: string }) {
  if (!onPress) return <View style={styles.card} testID={testID}>{children}</View>;
  return (
    <Pressable testID={testID} role="button" aria-label={label} onPress={onPress} style={({ pressed }) => [styles.card, pressed && { backgroundColor: colors.surfaceRaised }]}>
      {children}
    </Pressable>
  );
}

function Arrow({ icon, label, onPress, disabled, testID }: { icon: "up" | "down"; label: string; onPress: () => void; disabled?: boolean; testID?: string }) {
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
      <View style={icon === "up" ? { transform: [{ rotate: "180deg" }] } : undefined}>
        <Icon name="down" size={20} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  grid: { gap: space.md - 2 },
  gridWide: { flexDirection: "row", flexWrap: "wrap" },
  cell: {},
  cellWide: { flexBasis: 320, flexGrow: 1, maxWidth: "50%" },
  card: { backgroundColor: colors.surface, borderRadius: radius.xl - 2, padding: space.lg + 2, gap: space.sm + 2 },
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: space.md },
  name: { fontFamily: fonts.display, fontSize: 20, lineHeight: 26, color: colors.text, flexShrink: 1 },
  price: { fontFamily: fonts.display, fontSize: 20, lineHeight: 26, color: colors.text },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  arrows: { flexDirection: "row", gap: space.sm, marginTop: 2 },
  arrow: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.lineStrong },
  empty: { alignItems: "center", gap: space.sm, paddingVertical: 48, paddingHorizontal: space.xl, borderRadius: radius.xl, borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.lineStrong },
  fab: { position: "absolute", right: space.lg, alignItems: "flex-end" },
});
