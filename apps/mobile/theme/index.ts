import { useMemo, useSyncExternalStore } from "react";
import { useColorScheme } from "react-native";

import {
  colorRoles,
  type ColorRoles,
  HIT_SLOP,
  overline,
  platform,
  radius,
  seriesColors,
  space,
  type,
} from "@/theme/tokens";

export interface Theme {
  colors: ColorRoles;
  space: typeof space;
  radius: typeof radius;
  type: typeof type;
  overline: typeof overline;
  platform: typeof platform;
  hitSlop: typeof HIT_SLOP;
  isDark: boolean;
  /** Categorical series colours, ordered so adjacent entries stay distinct. */
  series: string[];
  isIOS: boolean;
  isAndroid: boolean;
  isWeb: boolean;
}

// The builder only ever sees a final "light" or "dark": the choice between
// the user's preference and the system's scheme is made in useTheme below.
function build(scheme: "light" | "dark"): Theme {
  return {
    colors: colorRoles[scheme],
    space,
    radius,
    type,
    overline,
    platform,
    hitSlop: HIT_SLOP,
    isDark: scheme === "dark",
    series: seriesColors[scheme] as unknown as string[],
    isIOS: platform.isIOS,
    isAndroid: platform.isAndroid,
    isWeb: platform.isWeb,
  };
}

const lightTheme = build("light");
const darkTheme = build("dark");

/**
 * The user's explicit appearance choice, held here so the theme can honour
 * it directly.
 *
 * It used to be applied only by asking the operating system to follow the
 * app (Appearance.setColorScheme), with useColorScheme() then reporting the
 * result. The web has no such call: there the setting changed its own
 * selected segment and nothing else. Native still makes that call, because
 * system-drawn surfaces — alerts, pickers, the keyboard — take their scheme
 * from it; but the app's own colours no longer wait on it, on any platform.
 */
export type ThemePreference = "system" | "light" | "dark";

let preference: ThemePreference = "system";
const preferenceListeners = new Set<() => void>();

export function setThemePreference(next: ThemePreference): void {
  if (preference === next) return;
  preference = next;
  preferenceListeners.forEach((listener) => listener());
}

function subscribeToPreference(listener: () => void): () => void {
  preferenceListeners.add(listener);
  return () => {
    preferenceListeners.delete(listener);
  };
}

function currentPreference(): ThemePreference {
  return preference;
}

/**
 * The theme for the current appearance. Memoised per scheme so it is a stable
 * object identity across renders — depending on it must not defeat the memo on
 * every component.
 */
export function useTheme(): Theme {
  const system = useColorScheme();
  const chosen = useSyncExternalStore(
    subscribeToPreference,
    currentPreference,
    currentPreference,
  );
  const followed = system === "dark" ? "dark" : "light";
  const scheme = chosen === "system" ? followed : chosen;
  return useMemo(
    () => (scheme === "dark" ? darkTheme : lightTheme),
    [scheme],
  );
}

export { space, radius, type, overline, platform, HIT_SLOP };
export type { ColorRoles };
