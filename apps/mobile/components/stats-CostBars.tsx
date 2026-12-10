import React, { memo, useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";

import { BarChart, type BarDatum, ChartFrame } from "@/components/charts";
import { Card } from "@/components/ui";
import { useMoney } from "@/hooks/useMoney";
import { useTheme } from "@/theme";

/**
 * "What does a fill-up cost me?"
 *
 * Bars, not a line: spend is a magnitude per period, and a line implies a value
 * between the periods that nobody measured. Values sit above the bar on tap and
 * in the readout below rather than inside it — white text on a filled bar is
 * how five of six month labels ended up at 1.8:1 in the version this replaced.
 */
function CostBarsImpl({
  title,
  caption,
  data,
  captionValue,
  emptyMessage,
}: {
  title: string;
  caption: string;
  data: BarDatum[];
  /** The honest answer when there is nothing to plot, e.g. "across 3 months". */
  captionValue: string;
  emptyMessage: string;
}) {
  const theme = useTheme();
  const { format, formatCompact } = useMoney();

  const total = useMemo(
    () => data.reduce((sum, d) => sum + d.value, 0),
    [data],
  );
  const peak = useMemo(
    () => data.reduce<BarDatum | null>((best, d) => (best === null || d.value > best.value ? d : best), null),
    [data],
  );

  return (
    <Card>
      <ChartFrame title={title} caption={caption} height={190}>
        <BarChart
          data={data}
          color={theme.colors.primary}
          emptyMessage={emptyMessage}
          format={formatCompact}
        />
      </ChartFrame>
      <View style={styles.readout}>
        <Text
          style={[theme.type.micro, { color: theme.colors.textTertiary }]}
        >
          {captionValue.toUpperCase()}
        </Text>
        <Text style={[theme.type.title3, { color: theme.colors.text }]}>
          {total > 0 ? format(total) : "No spend recorded"}
        </Text>
        <Text
          style={[theme.type.caption, { color: theme.colors.textSecondary }]}
        >
          {peak && peak.value > 0
            ? `Busiest: ${peak.label}, ${format(peak.value)}.`
            : "Once you log a fill-up, each period gets a bar here."}
        </Text>
      </View>
    </Card>
  );
}

export const CostBars = memo(CostBarsImpl);

const styles = StyleSheet.create({
  readout: { marginTop: 12, paddingTop: 12, gap: 2 },
});
