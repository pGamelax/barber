import type { ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors, radius, space, WIDE_BREAKPOINT } from "./theme";
import { Text } from "./Text";

/** Página com rolagem e conteúdo centralizado. `narrow` para formulários; `wide` para gestão. */
export function Screen({ children, width = "narrow" }: { children: ReactNode; width?: "narrow" | "wide" }) {
  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={[styles.content, { maxWidth: width === "narrow" ? 440 : 1120 }]}>{children}</View>
      </ScrollView>
    </SafeAreaView>
  );
}

export function useIsWide(): boolean {
  return useWindowDimensions().width >= WIDE_BREAKPOINT;
}

export function Stack({ children, gap = space.lg }: { children: ReactNode; gap?: number }) {
  return <View style={{ gap }}>{children}</View>;
}

export function Card({ children, onPress, testID, accessibilityLabel }: { children: ReactNode; onPress?: () => void; testID?: string; accessibilityLabel?: string }) {
  if (!onPress) return <View style={styles.card} testID={testID}>{children}</View>;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [styles.card, (pressed || hovered) && styles.cardActive]}
    >
      {children}
    </Pressable>
  );
}

export function Banner({ tone, children, testID }: { tone: "error" | "info" | "success"; children: ReactNode; testID?: string }) {
  const bg = tone === "error" ? colors.dangerSoft : tone === "success" ? colors.successSoft : colors.surfaceRaised;
  const fg = tone === "error" ? colors.danger : tone === "success" ? colors.success : colors.textSoft;
  return (
    <View style={[styles.banner, { backgroundColor: bg }]} accessibilityRole="alert" testID={testID}>
      <Text variant="small" style={{ color: fg }}>
        {children}
      </Text>
    </View>
  );
}

/** Marca provisória: nome + três listras diagonais (motivo de poste de barbeiro). */
export function Brand() {
  return (
    <View style={styles.brand} accessibilityLabel="Barber">
      <View style={styles.stripes}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={styles.stripe} />
        ))}
      </View>
      <Text variant="eyebrow" style={{ color: colors.text }}>
        Barber
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { flexGrow: 1, paddingHorizontal: space.xl, paddingVertical: space.xxl },
  content: { width: "100%", alignSelf: "center", gap: space.xl },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.xl,
    gap: space.sm,
  },
  cardActive: { borderColor: colors.accent, backgroundColor: colors.surfaceRaised },
  banner: { borderRadius: radius.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  brand: { flexDirection: "row", alignItems: "center", gap: space.sm },
  stripes: { flexDirection: "row", gap: 3 },
  stripe: { width: 4, height: 16, backgroundColor: colors.accent, borderRadius: 1, transform: [{ skewX: "-20deg" }] },
});
