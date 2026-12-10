import React, { memo } from "react";
import { StyleSheet, Text, View } from "react-native";

import { RANGES, type RangeKey } from "@/components/stats-utils";
import { Touchable } from "@/components/ui";
import { useTheme } from "@/theme";

/**
 * The time range every figure and chart on this screen obeys.
 *
 * One row, above the charts, always visible rather than inside a menu: the
 * number the user is reading changes when they tap it, so the control has to be
 * in the same field of view as the number. Each segment reads out its full
 * meaning to VoiceOver — "3M" on its own is not a duration.
 */
function RangeControlImpl({
  value,
  onChange,
  summary,
}: {
  value: RangeKey;
  onChange: (key: RangeKey) => void;
  /** "6 of 24 fill-ups" — what the current selection is actually looking at. */
  summary: string;
}) {
  const theme = useTheme();
  return (
    <View style={styles.wrapper}>
      <View
        style={[
          styles.row,
          { backgroundColor: theme.colors.fill, borderRadius: theme.radius.sm },
        ]}
        accessibilityRole="tablist"
        accessibilityLabel="Time range"
      >
        {RANGES.map((option) => {
          const selected = option.key === value;
          return (
            <Touchable
              key={option.key}
              haptic="selection"
              scaleOnPress={false}
              onPress={() => onChange(option.key)}
              accessibilityRole="tab"
              accessibilityLabel={option.full}
              accessibilityState={{ selected }}
              style={[
                styles.segment,
                {
                  minHeight: theme.platform.minTouch,
                  borderRadius: theme.platform.controlRadius,
                  backgroundColor: selected ? theme.colors.surface : "transparent",
                },
              ]}
            >
              <Text
                numberOfLines={1}
                style={[
                  theme.type.footnote,
                  {
                    color: selected ? theme.colors.text : theme.colors.textSecondary,
                  },
                ]}
              >
                {option.label}
              </Text>
            </Touchable>
          );
        })}
      </View>
      <Text style={[theme.type.caption, { color: theme.colors.textTertiary }]}>
        {summary}
      </Text>
    </View>
  );
}

export const RangeControl = memo(RangeControlImpl);

const styles = StyleSheet.create({
  wrapper: { gap: 6 },
  row: {
    flexDirection: "row",
    gap: 2,
    padding: 2,
  },
  segment: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
    paddingVertical: 6,
  },
});
