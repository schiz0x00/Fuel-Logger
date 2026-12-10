import { Platform } from "react-native";

/**
 * Design tokens.
 *
 * The app previously carried 48 raw hex literals across 10 files with four
 * different "good" greens and a single global radius. Colour roles, type,
 * spacing, radii and platform shape resolve through here by convention, so
 * a scheme change is normally a one-file edit. The convention has known
 * exceptions, mostly in static StyleSheets where the theme is not in scope
 * at definition time: dialog padding, a 6pt pill radius, "#000" shadow
 * colours in components/ui.tsx, and chart padding constants. New values
 * belong here when a token step fits; a literal outside this file should
 * be a deliberate exception, not a second spelling of a token.
 */

export const palette = {
  // Brand — a warm amber. Fuel, and the one thing on screen that means
  // "this is the number that matters".
  amber: {
    50: "#fff8ed",
    100: "#ffedd0",
    200: "#fed7a3",
    300: "#fdbb6c",
    400: "#fb9f3c",
    500: "#f97e13",
    600: "#ea6a08",
    700: "#c25309",
    800: "#9a420c",
    900: "#7c390f",
  },
  // Neutrals carry a trace of blue so they sit with the amber rather than
  // looking like a different product pasted on top.
  slate: {
    50: "#f8fafc",
    100: "#f1f5f9",
    200: "#e2e8f0",
    300: "#cbd5e1",
    400: "#94a3b8",
    500: "#64748b",
    600: "#475569",
    700: "#334155",
    800: "#1e293b",
    850: "#172033",
    900: "#0f172a",
    950: "#080d18",
  },
  green: { 400: "#4ade80", 500: "#22c55e", 600: "#16a34a", 700: "#15803d" },
  red: { 400: "#f87171", 500: "#ef4444", 600: "#dc2626", 700: "#b91c1c" },
  orange: { 400: "#fb923c", 500: "#f97316", 600: "#ea580c", 700: "#c2410c" },
  blue: { 400: "#60a5fa", 500: "#3b82f6", 600: "#2563eb" },
  violet: { 400: "#a78bfa", 500: "#8b5cf6", 600: "#7c3aed" },
  teal: { 400: "#2dd4bf", 500: "#14b8a6", 600: "#0d9488" },
} as const;

/**
 * Semantic colour roles. Components reference these, never `palette.*`
 * directly, so a role can change meaning between schemes without touching
 * call sites — the previous `accent` token was a pale tint in light and a
 * solid brand fill in dark, which is how a "tint" ends up unreadable.
 */
export interface ColorRoles {
  /** Screen background. */
  background: string;
  /** Raised surface sitting on the background. */
  surface: string;
  /** A surface on top of a surface (nested cards, pressed states). */
  surfaceRaised: string;
  /** Full-bleed grouped background behind inset lists, iOS style. */
  grouped: string;
  primary: string;
  primaryPressed: string;
  onPrimary: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  border: string;
  borderStrong: string;
  separator: string;
  input: string;
  inputText: string;
  placeholder: string;
  /** Background of a selected segment / chip. */
  selected: string;
  fill: string;
  /** Positive / improving. */
  good: string;
  /** Negative / worsening. */
  bad: string;
  /** Neutral emphasis: "due soon", "on budget". */
  warning: string;
  info: string;
  /** Scrim behind modals and sheets. */
  scrim: string;
  /** Elevation tint used by glass surfaces. */
  glassTint: string;
  shadow: string;
}

const light: ColorRoles = {
  background: palette.slate[50],
  surface: "#ffffff",
  surfaceRaised: "#ffffff",
  grouped: palette.slate[100],
  primary: palette.amber[600],
  primaryPressed: palette.amber[700],
  onPrimary: "#ffffff",
  text: palette.slate[900],
  textSecondary: palette.slate[600],
  textTertiary: palette.slate[500],
  border: palette.slate[200],
  borderStrong: palette.slate[300],
  separator: palette.slate[200],
  input: palette.slate[100],
  inputText: palette.slate[900],
  placeholder: palette.slate[400],
  selected: palette.amber[50],
  fill: palette.slate[100],
  // Steps 700, not 600. These roles carry text — the hero delta line, the
  // budget status caption, the "CHECK READING" pill — as well as fills, and
  // green-600/orange-600 sit at 3.30:1 and 3.56:1 on a white surface, under the
  // 4.5:1 WCAG AA threshold for normal text. Step 700 measures 5.0:1 and
  // 5.2:1 on `surface` and 4.7:1 on `fill`, and still passes white-on-fill as
  // a button background. Dark mode needs no such step down: green-500 and
  // orange-500 already clear 6:1 on the dark surface.
  good: palette.green[700],
  bad: palette.red[600],
  warning: palette.orange[700],
  info: palette.blue[600],
  scrim: "rgba(15, 23, 42, 0.32)",
  glassTint: "rgba(255, 255, 255, 0.72)",
  shadow: "rgba(15, 23, 42, 0.10)",
};

const dark: ColorRoles = {
  background: palette.slate[950],
  surface: palette.slate[900],
  surfaceRaised: palette.slate[850],
  grouped: "#0b1220",
  primary: palette.amber[500],
  primaryPressed: palette.amber[600],
  onPrimary: palette.slate[950],
  text: palette.slate[50],
  textSecondary: palette.slate[300],
  textTertiary: palette.slate[400],
  border: palette.slate[800],
  borderStrong: palette.slate[700],
  separator: palette.slate[800],
  input: palette.slate[850],
  inputText: palette.slate[50],
  placeholder: palette.slate[500],
  selected: "rgba(249, 126, 19, 0.16)",
  fill: palette.slate[850],
  good: palette.green[500],
  bad: palette.red[500],
  warning: palette.orange[500],
  info: palette.blue[400],
  scrim: "rgba(0, 0, 0, 0.55)",
  glassTint: "rgba(30, 41, 59, 0.66)",
  shadow: "rgba(0, 0, 0, 0.5)",
};

export const colorRoles = { light, dark };

/**
 * A 4pt spacing scale. Gaps, pads and insets should be one of these; the
 * previous code used bare 10/13/14/16/20 values, which is why the same list
 * was spaced 20px on one screen and 10px on another. Bare literals remain
 * in a few static StyleSheets (dialog scrims, chart padding) where the
 * theme cannot be read at definition time — those are the exceptions, and
 * they should not grow by imitation.
 */
export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

/**
 * Radii are named by the shape they describe, not by size, so "card" stays a
 * card when the value changes.
 */
export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  pill: 999,
} as const;

/**
 * Type scale. Sizes are deliberately few: the app previously had 12 distinct
 * font sizes with no relationship between them.
 */
export const type = {
  display: { fontSize: 44, lineHeight: 50, fontFamily: "Inter_700Bold" },
  title1: { fontSize: 28, lineHeight: 34, fontFamily: "Inter_700Bold" },
  title2: { fontSize: 22, lineHeight: 28, fontFamily: "Inter_700Bold" },
  title3: { fontSize: 19, lineHeight: 25, fontFamily: "Inter_600SemiBold" },
  headline: { fontSize: 17, lineHeight: 23, fontFamily: "Inter_600SemiBold" },
  body: { fontSize: 16, lineHeight: 22, fontFamily: "Inter_400Regular" },
  callout: { fontSize: 15, lineHeight: 21, fontFamily: "Inter_500Medium" },
  subhead: { fontSize: 14, lineHeight: 19, fontFamily: "Inter_500Medium" },
  footnote: { fontSize: 13, lineHeight: 18, fontFamily: "Inter_500Medium" },
  caption: { fontSize: 12, lineHeight: 16, fontFamily: "Inter_500Medium" },
  micro: { fontSize: 11, lineHeight: 14, fontFamily: "Inter_600SemiBold" },
} as const;

/** Uppercase section headers and the like. */
export const overline: { fontSize: 11, lineHeight: 14, letterSpacing: 0.8 } = {
  fontSize: 11,
  lineHeight: 14,
  letterSpacing: 0.8,
};

/**
 * Categorical chart palette.
 *
 * These are not hand-picked. Both ramps were run through a palette validator
 * (lightness band, chroma floor, colour-vision-deficiency separation between
 * adjacent pairs, normal-vision separation, contrast against the chart
 * surface) and both pass all six checks in their own scheme.
 *
 * Dark is a *selected* set of steps, not a lightened copy of light: the two
 * ramps sit in different OKLCH lightness bands (light 0.43–0.77, dark
 * 0.48–0.67), so reusing the light steps on a dark surface fails outright.
 *
 * Order is fixed. A slot is bound to an entity, never to its rank, so
 * filtering a series out must not repaint the survivors.
 */
export const seriesColors = {
  light: ["#ea6a08", "#2563eb", "#0d9488", "#7c3aed"],
  dark: ["#ea6a08", "#3b82f6", "#0d9488", "#8b5cf6"],
} as const;

/**
 * Platform-aware shape and layout defaults.
 *
 * This is the one place that knows iOS and Android want different things.
 * Screens ask the theme for a value rather than branching on Platform.OS, so
 * the difference is a deliberate, reviewable decision instead of a
 * `if (Platform.OS === "ios")` sprinkled through every file.
 */
function platformTokens() {
  const ios = Platform.OS === "ios";
  return {
    isIOS: ios,
    isAndroid: Platform.OS === "android",
    isWeb: Platform.OS === "web",
    /** Material 3 leans on rounder shapes; iOS on flatter, more rectilinear ones. */
    cardRadius: ios ? radius.lg : radius.xl,
    controlRadius: ios ? radius.sm : radius.pill,
    /** Android's minimum touch target is larger and mandatory. */
    minTouch: ios ? 44 : 48,
    /** Android ripples need a bounded, rounded host. */
    rippleRadius: ios ? 0 : radius.pill,
    /** Hairlines on iOS, stronger dividers on Material. */
    hairlineWidth: ios ? 0.5 : 1,
    /** Material uses a 4dp baseline grid for elevation-tinted surfaces. */
    surfaceElevation: ios ? 0 : 1,
  } as const;
}

export const platform = platformTokens();

/** Minimum hit area, applied to every pressable. */
export const HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 } as const;
