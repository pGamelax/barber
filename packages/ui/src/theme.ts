import { Platform } from "react-native";

/**
 * Tema do app (ADR-037), regra 60-30-10 definida pelo responsável pelo produto:
 *   60% grafite  #15171C — fundo e superfícies
 *   30% creme    #E6DCC8 — textos, chips selecionados, elementos secundários
 *   10% verde    #3BE38B — ação principal, foco, estado ativo, marca
 *
 * Contraste (WCAG): texto ≥ 4,5:1 em qualquer superfície; bordas de campos ≥ 3:1.
 * Verde nunca vai sobre fundo claro (1,67:1).
 */
const BASE = { graphite: "#15171C", cream: "#E6DCC8", green: "#3BE38B" } as const;

export const colors = {
  /** 60% */
  bg: BASE.graphite,
  surface: "#1F2125", // cartões e campos (grafite + 5% creme)
  surfaceRaised: "#28292B", // hover, menus, selos
  line: "#363738", // divisões decorativas
  lineStrong: "#716E68", // borda de campo: 3,17:1 sobre o cartão
  /** 30% */
  text: BASE.cream, // 11,9:1 sobre o cartão
  textSoft: "#C7BEAE", // texto corrido, 8,8:1
  muted: "#979187", // apoio, 5,2:1
  cream: BASE.cream,
  /** 10% */
  accent: BASE.green, // 9,6:1 sobre o cartão
  onAccent: BASE.graphite, // texto sobre verde, 10,7:1
  accentSoft: "#1A2F29",
  /** estados */
  danger: "#FF8A80", // 6,3:1 sobre o fundo de erro
  dangerSoft: "#3A2427",
  success: BASE.green,
  successSoft: "#1A342C",
  focus: BASE.green,
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;
export const radius = { sm: 8, md: 12, lg: 20, xl: 24, pill: 999 } as const;

/**
 * Títulos e números em Space Grotesk (ADR-041), carregada no _layout raiz; texto corrido na
 * fonte do sistema. Com fonte própria, o peso vem no nome da família (não use fontWeight).
 */
export const fonts = {
  display: "SpaceGrotesk_700Bold",
  displayMedium: "SpaceGrotesk_600SemiBold",
  body: Platform.select({ ios: "System", android: "sans-serif", default: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' }),
} as const;

export const type = {
  display: { fontFamily: fonts.display, fontSize: 32, lineHeight: 38, letterSpacing: -0.5, color: colors.text },
  title: { fontFamily: fonts.display, fontSize: 20, lineHeight: 26, letterSpacing: -0.2, color: colors.text },
  body: { fontFamily: fonts.body, fontSize: 16, lineHeight: 24, color: colors.textSoft },
  small: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.muted },
  label: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, fontWeight: "600" as const, color: colors.text, letterSpacing: 0.2 },
  eyebrow: { fontFamily: fonts.body, fontSize: 12, lineHeight: 16, fontWeight: "700" as const, color: colors.accent, letterSpacing: 1.6, textTransform: "uppercase" as const },
} as const;

/** Largura a partir da qual a gestão usa layout de computador (ADR-034). */
export const WIDE_BREAKPOINT = 900;
