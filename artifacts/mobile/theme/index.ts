import { useMemo } from "react";
import { useColorScheme } from "react-native";

import {
  colorRoles,
  type ColorRoles,
  duration,
  HIT_SLOP,
  overline,
  palette,
  platform,
  radius,
  space,
  type,
} from "@/theme/tokens";

export interface Theme {
  colors: ColorRoles;
  space: typeof space;
  radius: typeof radius;
  type: typeof type;
  overline: typeof overline;
  duration: typeof duration;
  platform: typeof platform;
  hitSlop: typeof HIT_SLOP;
  isDark: boolean;
  /** Categorical series colours, ordered so adjacent entries stay distinct. */
  series: string[];
  isIOS: boolean;
  isAndroid: boolean;
  isWeb: boolean;
}

function build(isDark: boolean, scheme: "light" | "dark" | null | undefined): Theme {
  // An explicit user preference wins over the OS setting; Appearance.setColorScheme
  // makes the OS follow the app, but the first paint before that lands can still
  // disagree, so both are honoured here.
  const resolved = scheme === "light" || scheme === "dark" ? scheme : isDark ? "dark" : "light";
  return {
    colors: colorRoles[resolved],
    space,
    radius,
    type,
    overline,
    duration,
    platform,
    hitSlop: HIT_SLOP,
    isDark: resolved === "dark",
    series: [
      colorRoles[resolved].primary,
      palette.blue[500],
      palette.teal[500],
      palette.violet[500],
      palette.orange[500],
      palette.green[500],
    ],
    isIOS: platform.isIOS,
    isAndroid: platform.isAndroid,
    isWeb: platform.isWeb,
  };
}

const lightTheme = build(false, "light");
const darkTheme = build(true, "dark");

/**
 * The theme for the current appearance. Memoised per scheme so it is a stable
 * object identity across renders — depending on it must not defeat the memo on
 * every component.
 */
export function useTheme(): Theme {
  const scheme = useColorScheme();
  return useMemo(
    () => (scheme === "dark" ? darkTheme : lightTheme),
    [scheme],
  );
}

export { colorRoles, palette, space, radius, type, overline, duration, platform, HIT_SLOP };
export type { ColorRoles };
