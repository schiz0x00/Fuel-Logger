import React from "react";
import { Platform, View } from "react-native";

import { Icon } from "@/components/ui";

/**
 * Feather names are not SF Symbol names.
 *
 * `Icon` hands whatever it is given to `SymbolView` on iOS, which resolves it
 * through `UIImage(systemName:)` — so a Feather name that iOS has never heard
 * of renders as nothing at all, silently. "bar-chart-2" is `chart.bar`;
 * "map-pin" is `mappin.and.ellipse`; "tool" is `wrench.and.screwdriver`;
 * "alert-triangle" is `exclamationmark.triangle`.
 *
 * The right place for this table is inside `Icon` itself, which owns the
 * Feather-to-SymbolView decision. It lives here until then, and every glyph
 * this screen draws goes through it.
 */
const SF_SYMBOLS: Record<string, string> = {
  "alert-triangle": "exclamationmark.triangle",
  "bar-chart-2": "chart.bar",
  // Feather's fuel glyph is "droplet"; SF Symbols calls the same glyph
  // "fuelpump", which Feather has never heard of — handing it to Feather
  // renders a "?" box on Android and web.
  droplet: "fuelpump",
  "map-pin": "mappin.and.ellipse",
  tool: "wrench.and.screwdriver",
};

/** The same glyph, named the way the platform that will draw it names it. */
export function iconName(feather: string): string {
  if (Platform.OS !== "ios") return feather;
  return SF_SYMBOLS[feather] ?? feather;
}

/**
 * A decorative glyph.
 *
 * Wrapped so VoiceOver skips it: an icon beside a label is a repeat of that
 * label, and announcing "exclamation triangle" before every warning is noise.
 * Where the icon carries meaning on its own, the text beside it says the same
 * thing in words.
 */
export function DecoIcon({
  name,
  size = 16,
  color,
}: {
  name: string;
  size?: number;
  color: string;
}) {
  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Icon name={iconName(name)} size={size} color={color} />
    </View>
  );
}
