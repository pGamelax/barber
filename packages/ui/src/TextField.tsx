import { useState } from "react";
import { StyleSheet, TextInput, View, type TextInputProps } from "react-native";
import { colors, fonts, radius, space } from "./theme";
import { Text } from "./Text";
import { useDense } from "./dense";

interface Props extends Omit<TextInputProps, "style"> {
  label: string;
  error?: string | null;
  hint?: string;
}

export function TextField({ label, error, hint, testID, ...input }: Props) {
  const [focused, setFocused] = useState(false);
  const dense = useDense();
  return (
    <View style={styles.wrap}>
      <Text variant="label">{label}</Text>
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        {...input}
        onFocus={(e) => {
          setFocused(true);
          input.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          input.onBlur?.(e);
        }}
        style={[styles.input, dense && input.multiline !== true && styles.dense, focused && styles.focused, !!error && styles.invalid]}
      />
      {error ? (
        <Text variant="small" style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : hint ? (
        <Text variant="small">{hint}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.xs + 2 },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    paddingHorizontal: space.lg,
    fontSize: 16,
    fontFamily: fonts.body,
    color: colors.text,
    outlineStyle: "none",
  } as object,
  dense: { minHeight: 40, fontSize: 15 },
  focused: { borderColor: colors.focus, borderWidth: 2, paddingHorizontal: space.lg - 1 },
  invalid: { borderColor: colors.danger },
  error: { color: colors.danger },
});
