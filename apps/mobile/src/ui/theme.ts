import { Platform } from "react-native";

/**
 * Tokens do design system (ARCHITECTURE §15). Direção provisória até a identidade definitiva (P-10):
 * papel quente, tinta escura e latão — barbearia clássica, sem cara de template.
 */
export const colors = {
  bg: "#F4F1EC",
  surface: "#FFFFFF",
  ink: "#1F1D1A",
  inkSoft: "#3A3631",
  muted: "#6B665E",
  line: "#E3DDD3",
  brass: "#8A6A2F",
  brassSoft: "#EFE6D4",
  danger: "#A3362A",
  dangerSoft: "#F6E3E0",
  success: "#2F6B4F",
  successSoft: "#E1EFE7",
  focus: "#8A6A2F",
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;
export const radius = { sm: 6, md: 10, lg: 14, pill: 999 } as const;

export const fonts = {
  display: Platform.select({ ios: "Georgia", android: "serif", default: 'Georgia, "Times New Roman", serif' }),
  body: Platform.select({ ios: "System", android: "sans-serif", default: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' }),
} as const;

export const type = {
  display: { fontFamily: fonts.display, fontSize: 30, lineHeight: 36, color: colors.ink },
  title: { fontFamily: fonts.display, fontSize: 22, lineHeight: 28, color: colors.ink },
  body: { fontFamily: fonts.body, fontSize: 16, lineHeight: 24, color: colors.inkSoft },
  small: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.muted },
  label: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, fontWeight: "600" as const, color: colors.ink, letterSpacing: 0.2 },
  eyebrow: { fontFamily: fonts.body, fontSize: 12, lineHeight: 16, fontWeight: "700" as const, color: colors.brass, letterSpacing: 1.6, textTransform: "uppercase" as const },
} as const;

/** Largura a partir da qual a gestão usa layout de computador (ADR-034). */
export const WIDE_BREAKPOINT = 900;
