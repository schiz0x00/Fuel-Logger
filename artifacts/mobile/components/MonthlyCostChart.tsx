import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { G, Line, Rect, Text as SvgText, Svg } from "react-native-svg";

import { FillUp } from "@/context/FuelContext";
import { useColors } from "@/hooks/useColors";

interface MonthBucket {
  key: string;
  label: string;
  year: number;
  month: number;
  cost: number;
  count: number;
}

interface Props {
  fillUps: FillUp[];
}

const PAD_LEFT = 52;
const PAD_RIGHT = 12;
const PAD_TOP = 16;
const PAD_BOTTOM = 32;
const NUM_MONTHS = 6;

function niceMax(val: number): number {
  if (!Number.isFinite(val) || val <= 0) return 100;
  const mag = Math.pow(10, Math.floor(Math.log10(val)));
  const norm = val / mag;
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  return nice * mag;
}

export default function MonthlyCostChart({ fillUps }: Props) {
  const colors = useColors();
  const [width, setWidth] = useState(320);

  const now = new Date();

  // Build last N months
  const months: MonthBucket[] = Array.from({ length: NUM_MONTHS }, (_, i) => {
    const d = new Date(
      now.getFullYear(),
      now.getMonth() - (NUM_MONTHS - 1 - i),
      1,
    );
    return {
      key: `${d.getFullYear()}-${d.getMonth()}`,
      label: d.toLocaleString("default", { month: "short" }),
      year: d.getFullYear(),
      month: d.getMonth(),
      cost: 0,
      count: 0,
    };
  });

  for (const f of fillUps) {
    const d = new Date(f.date);
    const bucket = months.find(
      (m) => m.year === d.getFullYear() && m.month === d.getMonth(),
    );
    if (bucket && Number.isFinite(f.totalCost)) {
      bucket.cost += f.totalCost;
      bucket.count += 1;
    }
  }

  const maxCost = niceMax(Math.max(...months.map((m) => m.cost), 1));
  const chartW = width - PAD_LEFT - PAD_RIGHT;
  const chartH = 140;
  const svgH = chartH + PAD_TOP + PAD_BOTTOM;

  const barW = Math.floor(chartW / NUM_MONTHS) - 6;
  const totalFillUps = months.reduce((s, m) => s + m.count, 0);

  if (totalFillUps === 0) return null;

  // Y-axis ticks: 0, half, max
  const ticks = [0, maxCost / 2, maxCost];

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.card, borderColor: colors.border },
      ]}
    >
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.foreground }]}>
          Monthly Spend
        </Text>
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
          last 6 months
        </Text>
      </View>

      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        <Svg width={width} height={svgH}>
          <G>
            {/* Y-axis gridlines + labels */}
            {ticks.map((tick) => {
              const y = PAD_TOP + chartH - (tick / maxCost) * chartH;
              return (
                <G key={tick}>
                  <Line
                    x1={PAD_LEFT}
                    y1={y}
                    x2={PAD_LEFT + chartW}
                    y2={y}
                    stroke={colors.border}
                    strokeWidth={1}
                    strokeDasharray={tick === 0 ? "0" : "3,3"}
                  />
                  <SvgText
                    x={PAD_LEFT - 6}
                    y={y + 4}
                    fontSize={9}
                    fill={colors.mutedForeground}
                    textAnchor="end"
                    fontFamily="Inter_400Regular"
                  >
                    {tick === 0
                      ? "0"
                      : tick >= 1000
                        ? `$${(tick / 1000).toFixed(1)}k`
                        : `$${tick.toFixed(0)}`}
                  </SvgText>
                </G>
              );
            })}

            {/* Bars */}
            {months.map((m, i) => {
              const slotW = chartW / NUM_MONTHS;
              const x = PAD_LEFT + i * slotW + (slotW - barW) / 2;
              const barH = m.cost > 0 ? (m.cost / maxCost) * chartH : 0;
              const y = PAD_TOP + chartH - barH;
              const isCurrentMonth =
                m.year === now.getFullYear() && m.month === now.getMonth();
              const barColor = isCurrentMonth
                ? colors.primary
                : colors.primary + "88";

              return (
                <G key={m.key}>
                  {/* Bar */}
                  {barH > 0 && (
                    <Rect
                      x={x}
                      y={y}
                      width={barW}
                      height={barH}
                      rx={4}
                      fill={barColor}
                    />
                  )}

                  {/* Empty placeholder bar */}
                  {barH === 0 && (
                    <Rect
                      x={x}
                      y={PAD_TOP + chartH - 3}
                      width={barW}
                      height={3}
                      rx={2}
                      fill={colors.border}
                    />
                  )}

                  {/* Cost label on bar */}
                  {barH > 20 && (
                    <SvgText
                      x={x + barW / 2}
                      y={y + 12}
                      fontSize={9}
                      fill="#fff"
                      textAnchor="middle"
                      fontFamily="Inter_700Bold"
                    >
                      ${m.cost.toFixed(0)}
                    </SvgText>
                  )}

                  {/* Fill-up count above bar */}
                  {m.count > 0 && (
                    <SvgText
                      x={x + barW / 2}
                      y={y - 4}
                      fontSize={9}
                      fill={colors.mutedForeground}
                      textAnchor="middle"
                      fontFamily="Inter_500Medium"
                    >
                      ×{m.count}
                    </SvgText>
                  )}

                  {/* X-axis month label */}
                  <SvgText
                    x={x + barW / 2}
                    y={PAD_TOP + chartH + 18}
                    fontSize={10}
                    fill={
                      isCurrentMonth ? colors.primary : colors.mutedForeground
                    }
                    textAnchor="middle"
                    fontFamily={
                      isCurrentMonth ? "Inter_700Bold" : "Inter_400Regular"
                    }
                  >
                    {m.label}
                  </SvgText>
                </G>
              );
            })}
          </G>
        </Svg>
      </View>

      {/* Summary row */}
      <View style={[styles.summaryRow, { borderTopColor: colors.border }]}>
        {(() => {
          const filled = months.filter((m) => m.cost > 0);
          const avgMonthly =
            filled.length > 0
              ? filled.reduce((s, m) => s + m.cost, 0) / filled.length
              : 0;
          const peak = months.reduce((best, m) =>
            m.cost > best.cost ? m : best,
          );
          return (
            <>
              <View style={styles.summaryStat}>
                <Text style={[styles.summaryVal, { color: colors.foreground }]}>
                  ${avgMonthly.toFixed(0)}
                </Text>
                <Text
                  style={[styles.summaryLbl, { color: colors.mutedForeground }]}
                >
                  avg/month
                </Text>
              </View>
              <View
                style={[
                  styles.summaryDivider,
                  { backgroundColor: colors.border },
                ]}
              />
              <View style={styles.summaryStat}>
                <Text style={[styles.summaryVal, { color: colors.foreground }]}>
                  ${peak.cost.toFixed(0)}
                </Text>
                <Text
                  style={[styles.summaryLbl, { color: colors.mutedForeground }]}
                >
                  peak ({peak.label})
                </Text>
              </View>
              <View
                style={[
                  styles.summaryDivider,
                  { backgroundColor: colors.border },
                ]}
              />
              <View style={styles.summaryStat}>
                <Text style={[styles.summaryVal, { color: colors.foreground }]}>
                  {months.reduce((s, m) => s + m.count, 0)}
                </Text>
                <Text
                  style={[styles.summaryLbl, { color: colors.mutedForeground }]}
                >
                  fill-ups
                </Text>
              </View>
            </>
          );
        })()}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
    gap: 0,
  },
  header: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 4,
  },
  title: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  subtitle: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
  },
  summaryRow: {
    flexDirection: "row",
    borderTopWidth: 1,
    paddingVertical: 10,
  },
  summaryStat: {
    flex: 1,
    alignItems: "center",
    gap: 2,
  },
  summaryDivider: {
    width: 1,
    marginVertical: 2,
  },
  summaryVal: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  summaryLbl: {
    fontSize: 10,
    fontFamily: "Inter_500Medium",
  },
});
