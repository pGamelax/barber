import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { colors, radius, space, type } from "./theme";
import { Text } from "./Text";
import { useDense } from "./dense";

type Variant = "primary" | "secondary" | "ghost" | "danger";

interface Props {
  label: string;
  onPress?: () => void;
  variant?: Variant;
  loading?: boolean;
  disabled?: boolean;
  testID?: string;
}

const palette: Record<Variant, { bg: string; fg: string; border: string }> = {
  primary: { bg: colors.accent, fg: colors.onAccent, border: colors.accent },
  secondary: { bg: "transparent", fg: colors.text, border: colors.lineStrong },
  ghost: { bg: "transparent", fg: colors.accent, border: "transparent" },
  danger: { bg: colors.danger, fg: colors.bg, border: colors.danger },
};

export function Button({ label, onPress, variant = "primary", loading, disabled, testID }: Props) {
  const p = palette[variant];
  const inactive = disabled || loading;
  const dense = useDense();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-disabled={!!inactive}
      aria-busy={!!loading}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.base,
        { backgroundColor: p.bg, borderColor: p.border },
        dense && styles.dense,
        variant === "ghost" && styles.ghost,
        variant === "ghost" && dense && { minHeight: 34 },
        (pressed || hovered) && !inactive && styles.pressed,
        inactive && styles.inactive,
      ]}
    >
      <View style={styles.row}>
        {loading ? <ActivityIndicator color={p.fg} size="small" /> : null}
        <Text style={[type.label, styles.label, { color: p.fg }]}>{label}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 48,
    borderRadius: radius.pill,
    borderWidth: 1,
    paddingHorizontal: space.xl,
    alignItems: "center",
    justifyContent: "center",
  },
  ghost: { minHeight: 40, paddingHorizontal: space.sm },
  dense: { minHeight: 40, paddingHorizontal: space.lg },
  row: { flexDirection: "row", alignItems: "center", gap: space.sm },
  label: { fontSize: 15 },
  pressed: { opacity: 0.85 },
  inactive: { opacity: 0.5 },
});
