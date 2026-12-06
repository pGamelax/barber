import { router } from "expo-router";
import { Tabs, type BottomTabBarProps } from "expo-router/js-tabs";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, Icon, radius, space, TabBarInsetContext, Text, type IconName } from "@/ui";

const TABS: { name: string; label: string; icon: IconName; path: string }[] = [
  { name: "index", label: "Perto de você", icon: "store", path: "/" },
  { name: "horarios", label: "Meus horários", icon: "calendar", path: "/horarios" },
  { name: "conta", label: "Conta", icon: "user", path: "/conta" },
];
const BAR_HEIGHT = 72;

/** Abas do app do cliente (ADR-047): pílula flutuante, como no app de gestão (ADR-041). */
export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  return (
    <TabBarInsetContext.Provider value={BAR_HEIGHT + Math.max(insets.bottom, space.md)}>
      <Tabs tabBar={(p) => <Bar {...p} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.bg } }}>
        {TABS.map((t) => (
          <Tabs.Screen key={t.name} name={t.name} options={{ title: t.label }} />
        ))}
      </Tabs>
    </TabBarInsetContext.Provider>
  );
}

function Bar({ state }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const current = state.routes[state.index]?.name;
  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: Math.max(insets.bottom, space.md) }]}>
      <View style={styles.pill} role="navigation" aria-label="Navegação">
        {TABS.map((t) => {
          const on = current === t.name;
          return (
            <Pressable
              key={t.name}
              testID={`tab-${t.name}`}
              role="link"
              aria-label={t.label}
              aria-current={on ? "page" : undefined}
              onPress={() => router.navigate(t.path as never)}
              style={[styles.item, on && styles.itemOn]}
            >
              <Icon name={t.icon} size={20} color={on ? colors.onAccent : colors.textSoft} strokeWidth={on ? 2.2 : 2} />
              {on ? <Text style={{ fontWeight: "700", fontSize: 14, color: colors.onAccent }}>{t.label}</Text> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: space.lg, right: space.lg, alignItems: "center" },
  pill: {
    width: "100%",
    maxWidth: 440,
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
  item: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 48, minWidth: 56, paddingHorizontal: space.md, borderRadius: radius.pill },
  itemOn: { backgroundColor: colors.accent },
});
