import { createContext, useContext, type ReactNode } from "react";
import { Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { KeyboardScroll } from "./KeyboardScroll";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors, fonts, radius, space, WIDE_BREAKPOINT } from "./theme";
import { Text } from "./Text";

/**
 * Espaço que a barra de abas flutuante ocupa embaixo (0 fora das abas ou no computador,
 * onde o menu é lateral). As telas dentro das abas rolam por baixo dela sem esconder conteúdo.
 */
export const TabBarInsetContext = createContext(0);

/** Página com rolagem e conteúdo centralizado. `narrow` para formulários; `wide` para gestão. */
export function Screen({ children, width = "narrow" }: { children: ReactNode; width?: "narrow" | "wide" | "full" }) {
  const tabInset = useContext(TabBarInsetContext);
  return (
    <SafeAreaView style={styles.safe} edges={tabInset ? ["top"] : ["top", "bottom"]}>
      <KeyboardScroll contentContainerStyle={[styles.scroll, tabInset ? { paddingBottom: tabInset + space.xl } : null]}>
        <View style={[styles.content, { maxWidth: width === "narrow" ? 440 : width === "wide" ? 1120 : 1760 }]}>{children}</View>
      </KeyboardScroll>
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
      <Text style={{ fontFamily: fonts.display, fontSize: 15, letterSpacing: 1.5, color: colors.text, textTransform: "uppercase" }}>Barber</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { flexGrow: 1, paddingHorizontal: space.lg, paddingTop: space.xl, paddingBottom: space.xxl },
  content: { width: "100%", alignSelf: "center", gap: space.xl },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: "transparent",
    padding: space.xl - 4,
    gap: space.sm,
  },
  cardActive: { borderColor: colors.lineStrong, backgroundColor: colors.surfaceRaised },
  banner: { borderRadius: radius.lg, paddingHorizontal: space.lg, paddingVertical: space.md },
  brand: { flexDirection: "row", alignItems: "center", gap: space.sm },
  stripes: { flexDirection: "row", gap: 3 },
  stripe: { width: 4, height: 16, backgroundColor: colors.accent, borderRadius: 1, transform: [{ skewX: "-20deg" }] },
});

/**
 * Falha ao carregar uma tela: mostra a mensagem da API (ex.: "Banco de dados desatualizado:
 * rode pnpm db:migrate") e um botão para tentar de novo.
 */
export function LoadError({ error, fallback, onRetry }: { error: unknown; fallback: string; onRetry: () => void }) {
  const msg = error instanceof Error && error.message && error.message !== "Erro interno" ? error.message : fallback;
  return (
    <View style={{ gap: space.sm }} testID="load-error">
      <Banner tone="error">{msg}</Banner>
      <Pressable role="button" onPress={onRetry} style={{ alignSelf: "flex-start", minHeight: 40, justifyContent: "center", paddingHorizontal: space.lg, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.lineStrong }}>
        <Text style={{ color: colors.text, fontWeight: "700", fontSize: 14 }}>Tentar de novo</Text>
      </Pressable>
    </View>
  );
}
