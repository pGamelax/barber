import type { BottomTabBarProps } from "expo-router/js-tabs";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Brand, colors, Icon, radius, space, Text, type IconName } from "@/ui";

export const TABS: { name: string; label: string; icon: IconName; path: string }[] = [
  { name: "index", label: "Hoje", icon: "home", path: "" },
  { name: "agenda", label: "Agenda", icon: "calendar", path: "/agenda" },
  { name: "clientes", label: "Clientes", icon: "user", path: "/clientes" },
  { name: "financeiro", label: "Financeiro", icon: "cash", path: "/financeiro" },
  { name: "equipe", label: "Equipe", icon: "users", path: "/equipe" },
  { name: "mais", label: "Mais", icon: "more", path: "/mais" },
];

/** Altura reservada para a barra flutuante no celular (pílula + margem). */
export const FLOATING_BAR_HEIGHT = 72;

/**
 * Barra das abas da barbearia (ADR-041): pílula flutuante no celular, menu lateral no
 * computador. Navega por endereço para manter o id da barbearia na URL.
 */
export function OrgTabBar({
  state,
  orgId,
  orgName,
  hidden,
  wide,
}: BottomTabBarProps & { orgId: string; orgName?: string; hidden: string[]; wide: boolean }) {
  const insets = useSafeAreaInsets();
  const current = state.routes[state.index]?.name;
  const tabs = TABS.filter((t) => !hidden.includes(t.name));
  const go = (path: string) => router.navigate(`/barbearia/${orgId}${path}` as never);

  if (wide) {
    return (
      <View style={styles.side} role="navigation" aria-label="Navegação da barbearia">
        <View style={{ gap: space.lg, paddingHorizontal: space.sm }}>
          <Brand />
          <Pressable
            role="button"
            aria-label={`Trocar de barbearia (atual: ${orgName ?? ""})`}
            onPress={() => router.push("/barbearias")}
            style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [styles.sideOrg, (hovered || pressed) && { backgroundColor: colors.surfaceRaised }]}
          >
            <Text numberOfLines={1} style={{ flex: 1, fontWeight: "600", color: colors.text }}>
              {orgName ?? " "}
            </Text>
            <Icon name="down" size={16} color={colors.muted} />
          </Pressable>
        </View>
        <View style={{ gap: 4 }}>
          {tabs.map((t) => {
            const on = current === t.name;
            return (
              <Pressable
                key={t.name}
                testID={`tab-${t.name}`}
                role="link"
                aria-current={on ? "page" : undefined}
                onPress={() => go(t.path)}
                style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [styles.sideItem, on ? styles.itemOn : (hovered || pressed) && { backgroundColor: colors.surface }]}
              >
                <Icon name={t.icon} size={20} color={on ? colors.onAccent : colors.textSoft} />
                <Text style={{ fontWeight: on ? "700" : "500", fontSize: 15, color: on ? colors.onAccent : colors.textSoft }}>{t.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  }

  return (
    <View pointerEvents="box-none" style={[styles.floatWrap, { bottom: Math.max(insets.bottom, space.md) }]}>
      <View style={styles.pill} role="navigation" aria-label="Navegação da barbearia">
        {tabs.map((t) => {
          const on = current === t.name;
          return (
            <Pressable
              key={t.name}
              testID={`tab-${t.name}`}
              role="link"
              aria-label={t.label}
              aria-current={on ? "page" : undefined}
              onPress={() => go(t.path)}
              style={[styles.pillItem, on && styles.itemOn]}
            >
              <Icon name={t.icon} size={on ? 20 : 22} color={on ? colors.onAccent : colors.textSoft} strokeWidth={on ? 2.2 : 2} />
              {on ? <Text style={{ fontWeight: "700", fontSize: 14, color: colors.onAccent }}>{t.label}</Text> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  side: {
    width: 248,
    backgroundColor: colors.bg,
    borderRightWidth: 1,
    borderRightColor: colors.line,
    paddingVertical: space.xl,
    paddingHorizontal: space.md,
    gap: space.xl,
  },
  sideOrg: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: 44,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  sideItem: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 46, paddingHorizontal: space.lg, borderRadius: radius.pill },
  itemOn: { backgroundColor: colors.accent },
  floatWrap: { position: "absolute", left: space.lg, right: space.lg, alignItems: "center" },
  pill: {
    width: "100%",
    maxWidth: 480,
    flexDirection: "row",
    justifyContent: "space-between",
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.pill,
    padding: 6,
    shadowColor: "#000",
    shadowOpacity: 0.4,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  pillItem: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 48, minWidth: 48, paddingHorizontal: space.md, borderRadius: radius.pill },
});
