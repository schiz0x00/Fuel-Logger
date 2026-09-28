import React, { memo, useCallback, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { Card } from "@/components/ui";
import {
  type Point,
  ChartFrame,
  LineChart,
} from "@/components/charts";
import { type SeriesPoint, longDate } from "@/components/stats-utils";
import { useTheme } from "@/theme";

/**
 * A time series with a value you can actually read.
 *
 * The chart primitive draws the crosshair; this puts a number next to it. On a
 * phone the line tells you the shape and the crosshair tells you roughly where,
 * but only a readout tells you "31.4 mpg on 12 March" — and the audit found the
 * old charts had no way to ask that question at all.
 *
 * The average shown at rest is passed in, not recomputed here. An arithmetic
 * mean of per-tank ratios is not the same number as computeStats'
 * distance-weighted one, and a screen that showed both would be lying twice.
 *
 * Memoised on stable props: `points`, `anomalies` and `reference` are built
 * once per data change by the screen, so a re-render that did not change the
 * data costs nothing here.
 */
function SeriesChartImpl({
  title,
  caption,
  points,
  color,
  unit,
  reference,
  anomalies,
  readingsLabel,
  averageText,
  emptyMessage,
  formatValue,
}: {
  title: string;
  caption: string;
  points: SeriesPoint[];
  color: string;
  /** Short unit, e.g. "mpg" — appended to values, not baked into them. */
  unit: string;
  reference: { value: number; label: string } | null;
  anomalies: Set<number>;
  /** "18 readings" — what is plotted, stated plainly. */
  readingsLabel: string;
  /** The screen's own average, pre-formatted. Null when there is not one. */
  averageText: string | null;
  emptyMessage: string;
  /**
   * Renders a plotted value inside the chart itself: the axis extremes, the
   * scrub tooltip and the range read out loud.
   *
   * Required, and passed the same formatter the screen used to build
   * `valueText`, because the chart and the readout beneath it describe the same
   * data point. Left to the chart's own default, a price series would draw
   * "3.500 per gal" on the line while the readout said "€3.500 per gal" — one
   * screen, two currencies, at the same instant. Use `formatUnit` for money
   * series and `formatTick` for the rest.
   */
  formatValue: (value: number) => string;
}) {
  const theme = useTheme();
  const [active, setActive] = useState<number | null>(null);

  const chartPoints: Point[] = useMemo(
    () => points.map((p) => ({ x: 0, y: p.value, label: p.label })),
    [points],
  );

  const handleScrub = useCallback((point: Point | null, index: number) => {
    setActive(index >= 0 && point !== null ? index : null);
  }, []);

  const activePoint =
    active !== null && active >= 0 && active < points.length
      ? points[active]
      : null;

  return (
    <Card>
      <ChartFrame title={title} caption={caption} height={190}>
        <LineChart
          points={chartPoints}
          color={color}
          unit={unit}
          format={formatValue}
          reference={reference}
          anomalyIndices={anomalies}
          onScrub={handleScrub}
          emptyMessage={emptyMessage}
        />
      </ChartFrame>

      {/* A readout is not a chart, so it is not inside the chart: it has to
          stay legible at rest, not only while a finger is down. */}
      <View style={styles.readout}>
        {activePoint ? (
          <>
            <Text
              style={[theme.type.micro, { color: theme.colors.textTertiary }]}
            >
              {longDate(activePoint.date).toUpperCase()}
            </Text>
            <Text
              style={[theme.type.title3, { color: theme.colors.text }]}
              numberOfLines={1}
            >
              {activePoint.valueText}
            </Text>
            <Text
              style={[theme.type.caption, { color: theme.colors.textSecondary }]}
              numberOfLines={2}
            >
              {activePoint.detail}
            </Text>
          </>
        ) : (
          <>
            <Text
              style={[theme.type.micro, { color: theme.colors.textTertiary }]}
            >
              {readingsLabel.toUpperCase()}
            </Text>
            <Text
              style={[theme.type.title3, { color: theme.colors.text }]}
              numberOfLines={1}
            >
              {averageText ?? "Not enough data yet"}
            </Text>
            <Text
              style={[theme.type.caption, { color: theme.colors.textSecondary }]}
              numberOfLines={2}
            >
              {averageText === null
                ? emptyMessage
                : "Touch and drag across the line for the exact figure on any date."}
            </Text>
          </>
        )}
      </View>
    </Card>
  );
}

export const SeriesChart = memo(SeriesChartImpl);

const styles = StyleSheet.create({
  readout: {
    marginTop: 12,
    paddingTop: 12,
    gap: 2,
  },
});
