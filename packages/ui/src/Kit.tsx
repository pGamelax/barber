import type { ReactNode } from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { colors, fonts, radius, space } from "./theme";
import { Text } from "./Text";
import { useDense } from "./dense";

// ------------------------------------------------------------------ ícones

const ICONS = {
  cash: (
    <>
      <Rect x={2.5} y={6} width={19} height={12} rx={2} />
      <Circle cx={12} cy={12} r={2.5} />
      <Path d="M6 9.5v5M18 9.5v5" />
    </>
  ),
  home: <Path d="M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z" />,
  calendar: (
    <>
      <Rect x={3} y={5} width={18} height={16} rx={2} />
      <Path d="M3 10h18M8 3v4M16 3v4" />
    </>
  ),
  user: (
    <>
      <Circle cx={12} cy={8} r={4} />
      <Path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
    </>
  ),
  users: (
    <>
      <Circle cx={9} cy={8} r={3.5} />
      <Circle cx={17} cy={9} r={2.5} />
      <Path d="M2.5 20c1-3.5 3.5-5 6.5-5s5.5 1.5 6.5 5M15.5 14.5c2.5 0 4.5 1.5 5.5 4.5" />
    </>
  ),
  more: (
    <>
      <Circle cx={5} cy={12} r={1.5} />
      <Circle cx={12} cy={12} r={1.5} />
      <Circle cx={19} cy={12} r={1.5} />
    </>
  ),
  plus: <Path d="M12 5v14M5 12h14" />,
  back: <Path d="M15 6l-6 6 6 6" />,
  chevron: <Path d="M9 6l6 6-6 6" />,
  down: <Path d="M6 9l6 6 6-6" />,
  check: <Path d="M5 12.5l4.5 4.5L19 7.5" />,
  scissors: (
    <>
      <Circle cx={6} cy={6} r={3} />
      <Circle cx={6} cy={18} r={3} />
      <Path d="M20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12" />
    </>
  ),
  store: <Path d="M4 9l1.5-5h13L20 9M4 9v11h16V9M4 9h16M9 20v-6h6v6" />,
  logout: <Path d="M15 4h4a1 1 0 011 1v14a1 1 0 01-1 1h-4M10 16l-4-4 4-4M6 12h11" />,
} as const;
export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 22, color = colors.text, strokeWidth = 2 }: { name: IconName; size?: number; color?: string; strokeWidth?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICONS[name]}
    </Svg>
  );
}

// ------------------------------------------------------------------ botões redondos

/** Botão só com ícone (44 px): sempre com rótulo para leitores de tela. */
export function IconButton({
  icon,
  label,
  onPress,
  tone = "surface",
  testID,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  tone?: "surface" | "accent";
  testID?: string;
}) {
  const accent = tone === "accent";
  return (
    <Pressable
      testID={testID}
      role="button"
      aria-label={label}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.iconButton,
        { backgroundColor: accent ? colors.accent : colors.surface },
        (pressed || hovered) && { opacity: 0.85 },
      ]}
    >
      <Icon name={icon} size={20} color={accent ? colors.onAccent : colors.text} strokeWidth={accent ? 2.6 : 2.2} />
    </Pressable>
  );
}

/** Ação principal flutuante ("+"), acima da barra de abas. */
export function Fab({ label, onPress, testID, showLabel = true }: { label: string; onPress: () => void; testID?: string; showLabel?: boolean }) {
  return (
    <Pressable
      testID={testID}
      role="button"
      aria-label={label}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [styles.fab, !showLabel && styles.fabRound, (pressed || hovered) && { opacity: 0.9 }]}
    >
      <Icon name="plus" size={22} color={colors.onAccent} strokeWidth={2.6} />
      {showLabel ? <Text style={styles.fabLabel}>{label}</Text> : null}
    </Pressable>
  );
}

// ------------------------------------------------------------------ cabeçalho de tela

/** Título da tela, com voltar (telas internas) e ações à direita. */
export function ScreenHeader({
  title,
  eyebrow,
  onBack,
  backLabel = "Voltar",
  right,
}: {
  title: string;
  eyebrow?: string;
  onBack?: () => void;
  backLabel?: string;
  right?: ReactNode;
}) {
  return (
    <View style={styles.header}>
      {onBack ? <IconButton icon="back" label={backLabel} onPress={onBack} testID="back" /> : null}
      <View style={{ flex: 1, gap: 2 }}>
        {eyebrow ? <Text variant="small">{eyebrow}</Text> : null}
        <Text variant="display" style={onBack ? { fontSize: 26, lineHeight: 32 } : undefined}>
          {title}
        </Text>
      </View>
      {right ? <View style={styles.headerRight}>{right}</View> : null}
    </View>
  );
}

// ------------------------------------------------------------------ seleção em pílulas

/** Abas internas de uma tela (segmentos). */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  testID,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  testID?: string;
}) {
  return (
    <View style={styles.segmented} role="tablist" aria-label={label}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            testID={testID ? `${testID}-${o.value}` : undefined}
            role="tab"
            aria-selected={on}
            onPress={() => onChange(o.value)}
            style={[styles.segment, on && styles.segmentOn]}
          >
            <Text variant="small" numberOfLines={1} style={{ color: on ? colors.bg : colors.textSoft, fontWeight: "700" }}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// ------------------------------------------------------------------ pessoas e selos

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1]![0] : (parts[0]?.[1] ?? "");
  return (first + last).toUpperCase();
}

export function Avatar({ name, size = 48, tone = "cream", uri }: { name: string; size?: number; tone?: "cream" | "muted"; uri?: string | null }) {
  const cream = tone === "cream";
  if (uri) {
    return <Image source={{ uri }} accessibilityLabel={`Foto de ${name}`} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.surfaceRaised }} />;
  }
  return (
    <View
      aria-hidden
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: cream ? colors.cream : colors.surfaceRaised,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text style={{ fontFamily: fonts.display, fontSize: size * 0.36, color: cream ? colors.bg : colors.text }}>{initials(name)}</Text>
    </View>
  );
}

export function Tag({ children, tone = "neutral", testID }: { children: ReactNode; tone?: "neutral" | "accent"; testID?: string }) {
  return (
    <View style={[styles.tag, tone === "accent" && { backgroundColor: colors.accentSoft }]}>
      <Text variant="small" testID={testID} style={{ fontSize: 12, lineHeight: 16, fontWeight: "600", color: tone === "accent" ? colors.accent : colors.textSoft }}>
        {children}
      </Text>
    </View>
  );
}

/** Linha de menu (tela "Mais"): ícone, título, descrição curta e seta. */
export function MenuRow({ icon, title, hint, onPress, testID, danger }: { icon: IconName; title: string; hint?: string; onPress: () => void; testID?: string; danger?: boolean }) {
  const dense = useDense();
  return (
    <Pressable
      testID={testID}
      role="button"
      aria-label={title}
      onPress={onPress}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [styles.menuRow, dense && { minHeight: 52, padding: space.md }, (pressed || hovered) && { backgroundColor: colors.surfaceRaised }]}
    >
      <View style={styles.menuIcon}>
        <Icon name={icon} size={20} color={danger ? colors.danger : colors.text} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontSize: dense ? 15 : 16, lineHeight: 22, fontWeight: "600", color: danger ? colors.danger : colors.text }}>{title}</Text>
        {hint ? <Text variant="small">{hint}</Text> : null}
      </View>
      {danger ? null : <Icon name="chevron" size={18} color={colors.muted} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  iconButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  fab: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: 56,
    paddingHorizontal: space.xl - 4,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    shadowColor: "#000",
    shadowOpacity: 0.45,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  fabRound: { width: 60, height: 60, paddingHorizontal: 0, justifyContent: "center" },
  fabLabel: { color: colors.onAccent, fontWeight: "700", fontSize: 15 },
  header: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 44 },
  headerRight: { flexDirection: "row", alignItems: "center", gap: space.sm },
  segmented: { flexDirection: "row", gap: 6, backgroundColor: colors.surface, borderRadius: radius.pill, padding: 4 },
  segment: { flex: 1, minHeight: 40, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", paddingHorizontal: space.sm },
  segmentOn: { backgroundColor: colors.cream },
  tag: { backgroundColor: colors.surfaceRaised, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 3, alignSelf: "flex-start" },
  menuRow: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg, minHeight: 64, backgroundColor: colors.surface },
  menuIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surfaceRaised, alignItems: "center", justifyContent: "center" },
});
