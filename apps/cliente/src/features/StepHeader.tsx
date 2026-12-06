import { StyleSheet, View } from "react-native";
import { colors, fonts, Text } from "@/ui";

/** "Passo 2 de 4" com barra de progresso e o título do passo (agendamento do cliente). */
export function StepHeader({ step, total, title }: { step: number; total: number; title: string }) {
  return (
    <View style={{ gap: 8 }}>
      <View style={styles.bars} role="progressbar" aria-valuenow={step} aria-valuemin={1} aria-valuemax={total}>
        {Array.from({ length: total }, (_, i) => (
          <View key={i} style={[styles.bar, i < step - 1 && styles.done, i === step - 1 && styles.now]} />
        ))}
      </View>
      <Text variant="label" style={{ color: colors.muted }} testID="step-label">
        Passo {step} de {total}
      </Text>
      <Text style={{ fontFamily: fonts.display, fontSize: 26, lineHeight: 32, color: colors.text }} role="heading">
        {title}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bars: { flexDirection: "row", gap: 6 },
  bar: { flex: 1, height: 5, borderRadius: 3, backgroundColor: colors.surfaceRaised },
  done: { backgroundColor: colors.accent },
  now: { backgroundColor: colors.cream },
});
