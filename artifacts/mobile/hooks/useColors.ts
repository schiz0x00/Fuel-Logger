import { useColorScheme } from "react-native";

import colors from "@/constants/colors";

export interface ColorPalette {
  text: string;
  tint: string;
  background: string;
  foreground: string;
  card: string;
  cardForeground: string;
  primary: string;
  primaryForeground: string;
  secondary: string;
  secondaryForeground: string;
  muted: string;
  mutedForeground: string;
  accent: string;
  accentForeground: string;
  destructive: string;
  destructiveForeground: string;
  border: string;
  input: string;
}

interface Theme {
  light: ColorPalette;
  dark?: ColorPalette;
  radius: number;
}

/**
 * Returns the design tokens for the current color scheme.
 *
 * The returned object contains all color tokens for the active palette
 * plus scheme-independent values like `radius`.
 *
 * Falls back to the light palette when no dark key is defined in
 * constants/colors.ts (the scaffold ships light-only by default).
 * When a sibling web artifact's dark tokens are synced into a `dark`
 * key, this hook will automatically switch palettes based on the
 * device's appearance setting.
 */
export function useColors(): ColorPalette & { radius: number } {
  const scheme = useColorScheme();
  const theme: Theme = colors;
  const palette = scheme === "dark" && theme.dark ? theme.dark : theme.light;
  return { ...palette, radius: theme.radius };
}
