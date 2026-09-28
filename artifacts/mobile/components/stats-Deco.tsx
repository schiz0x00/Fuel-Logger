import React from "react";
import { View } from "react-native";

import { Icon } from "@/components/ui";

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
      <Icon name={name} size={size} color={color} />
    </View>
  );
}
