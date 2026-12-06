import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Switch, View } from "react-native";
import { colors, radius, space } from "./theme";
import { Text } from "./Text";

/** Bloco de formulário com título e explicação curta. */
export function Section({ title, description, children, testID }: { title: string; description?: string; children: ReactNode; testID?: string }) {
  return (
    <View style={styles.section} testID={testID}>
      <View style={{ gap: 2 }}>
        <Text variant="title" style={{ fontSize: 19, lineHeight: 24 }}>
          {title}
        </Text>
        {description ? <Text variant="small">{description}</Text> : null}
      </View>
      <View style={{ gap: space.lg }}>{children}</View>
    </View>
  );
}

/** Linha com interruptor liga/desliga e explicação. */
export function ToggleRow({
  label,
  hint,
  value,
  onChange,
  disabled,
  testID,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  testID?: string;
}) {
  return (
    <View style={styles.toggleRow}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="label">{label}</Text>
        {hint ? <Text variant="small">{hint}</Text> : null}
      </View>
      <Switch
        testID={testID}
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ false: colors.lineStrong, true: colors.accent }}
        thumbColor={colors.cream}
        {...({ activeThumbColor: colors.cream } as object)}
      />
    </View>
  );
}

/** Escolha entre poucas opções, em pílulas (uma selecionada). */
export function ChoiceChips<T extends string | number>({
  label,
  hint,
  options,
  value,
  onChange,
  disabled,
  testID,
}: {
  label: string;
  hint?: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  disabled?: boolean;
  testID?: string;
}) {
  const known = options.some((o) => o.value === value);
  return (
    <View style={{ gap: space.sm }} testID={testID}>
      <View style={{ gap: 2 }}>
        <Text variant="label">{label}</Text>
        {hint ? <Text variant="small">{hint}</Text> : null}
      </View>
      <View style={styles.chips} role="radiogroup" aria-label={label}>
        {options.map((o) => {
          const selected = o.value === value;
          return (
            <Pressable
              key={String(o.value)}
              testID={testID ? `${testID}-${o.value}` : undefined}
              role="radio"
              aria-checked={selected}
              aria-disabled={!!disabled}
              disabled={disabled}
              onPress={() => onChange(o.value)}
              style={[styles.chip, selected && styles.chipOn, disabled && !selected && { opacity: 0.5 }]}
            >
              <Text variant="small" style={{ color: selected ? colors.bg : colors.text, fontWeight: "600" }}>
                {o.label}
              </Text>
            </Pressable>
          );
        })}
        {!known ? (
          <View style={[styles.chip, styles.chipOn]}>
            <Text variant="small" style={{ color: colors.bg, fontWeight: "600" }}>
              {String(value)} (personalizado)
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** Várias opções marcáveis em pílulas (ex.: serviços que o profissional faz). */
export function MultiChips({
  label,
  hint,
  options,
  value,
  onChange,
  disabled,
  testID,
}: {
  label: string;
  hint?: string;
  options: readonly { value: string; label: string }[];
  value: readonly string[];
  onChange: (v: string[]) => void;
  disabled?: boolean;
  testID?: string;
}) {
  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  return (
    <View style={{ gap: space.sm }} testID={testID}>
      <View style={{ gap: 2 }}>
        <Text variant="label">{label}</Text>
        {hint ? <Text variant="small">{hint}</Text> : null}
      </View>
      <View style={styles.chips} role="group" aria-label={label}>
        {options.map((o) => {
          const on = value.includes(o.value);
          return (
            <Pressable
              key={o.value}
              testID={testID ? `${testID}-${o.label}` : undefined}
              role="checkbox"
              aria-checked={on}
              aria-label={o.label}
              aria-disabled={!!disabled}
              disabled={disabled}
              onPress={() => toggle(o.value)}
              style={[styles.chip, on && styles.chipOn, disabled && { opacity: 0.5 }]}
            >
              <Text variant="small" style={{ color: on ? colors.bg : colors.text, fontWeight: "600" }}>
                {on ? "✓ " : ""}
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Lista de opções que abre no lugar (funciona igual no celular e no navegador). */
export function SelectField<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled,
  placeholder = "Selecione",
  testID,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T | null;
  onChange: (v: T) => void;
  disabled?: boolean;
  placeholder?: string;
  testID?: string;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  return (
    <View style={{ gap: space.xs + 2 }}>
      <Text variant="label">{label}</Text>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${current?.label ?? placeholder}`}
        aria-expanded={open}
        aria-disabled={!!disabled}
        disabled={disabled}
        onPress={() => setOpen((o) => !o)}
        style={[styles.select, disabled && { opacity: 0.6 }]}
      >
        <Text style={{ color: current ? colors.text : colors.muted, flex: 1 }}>{current?.label ?? placeholder}</Text>
        <Text style={{ color: colors.muted }}>{open ? "▴" : "▾"}</Text>
      </Pressable>
      {open ? (
        <View style={styles.menu} accessibilityRole="menu">
          {options.map((o) => (
            <Pressable
              key={o.value}
              testID={testID ? `${testID}-${o.value}` : undefined}
              accessibilityRole="menuitem"
              onPress={() => {
                onChange(o.value);
                setOpen(false);
              }}
              style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                styles.option,
                (hovered || pressed) && { backgroundColor: colors.surfaceRaised },
                o.value === value && { backgroundColor: colors.accentSoft },
              ]}
            >
              <Text>{o.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.xl,
    gap: space.xl,
  },
  toggleRow: { flexDirection: "row", alignItems: "center", gap: space.lg },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  chip: {
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: radius.pill,
    paddingHorizontal: space.md + 2,
    paddingVertical: space.sm,
    backgroundColor: colors.surface,
  },
  // Selecionado em creme (os 30%): o verde fica reservado para a ação principal.
  chipOn: { backgroundColor: colors.cream, borderColor: colors.cream },
  select: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    paddingHorizontal: space.lg,
    flexDirection: "row",
    alignItems: "center",
  },
  menu: { borderWidth: 1, borderColor: colors.lineStrong, borderRadius: radius.md, backgroundColor: colors.surface, overflow: "hidden" },
  option: { paddingHorizontal: space.lg, paddingVertical: space.md },
});
