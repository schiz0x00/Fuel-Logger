import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient,
  Path,
  Polyline,
  Stop,
  Svg,
  Text as SvgText,
} from "react-native-svg";

import { FillUp } from "@/context/FuelContext";
import { useColors } from "@/hooks/useColors";
import {
  UnitSystem,
  distanceLabel,
  efficiencyLabel,
  fromMpg,
  isHigherBetter,
  toMpg,
} from "@/utils/units";

const CHART_H = 180;
const PAD_LEFT = 46;
const PAD_RIGHT = 14;
const PAD_TOP = 16;
const PAD_BOTTOM = 36;
const Y_TICKS = 5;

function niceRange(
  min: number,
  max: number
): { lo: number; hi: number; step: number } {
  const span = max - min || 1;
  const raw = span / (Y_TICKS - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step =
    ([0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) ??
      raw) * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  return { lo, hi, step };
}

function rollingAvg(values: number[], window: number): number[] {
  return values.map((_, i) => {
    const slice = values.slice(Math.max(0, i - window + 1), i + 1);
    return slice.reduce((a, b) => a + b, 0) / slice.length;
  });
}

interface DataPoint {
  id: string;
  odometer: number;
  efficiency: number;
  date: string;
}

interface Props {
  fillUps: FillUp[];
  unitSystem: UnitSystem;
}

export default function EfficiencyChart({ fillUps, unitSystem }: Props) {
  const colors = useColors();
  const [width, setWidth] = useState(320);

  const higher = isHigherBetter(unitSystem);
  const effLabel = efficiencyLabel(unitSystem);
  const distLabel = distanceLabel(unitSystem);

  const points: DataPoint[] = fillUps
    .filter((f) => f.efficiency !== null)
    .map((f) => ({
      id: f.id,
      odometer: f.odometer,
      efficiency: Math.round(fromMpg(toMpg(f.efficiency!, f.unitSystem), unitSystem) * 10) / 10,
      date: f.date,
    }))
    .sort((a, b) => a.odometer - b.odometer);

  if (points.length < 2) return null;

  const effValues = points.map((p) => p.efficiency);
  const rawMin = Math.min(...effValues);
  const rawMax = Math.max(...effValues);
  const { lo, hi, step } = niceRange(rawMin, rawMax);

  const innerW = width - PAD_LEFT - PAD_RIGHT;
  const innerH = CHART_H - PAD_TOP - PAD_BOTTOM;

  const odoMin = points[0].odometer;
  const odoMax = points[points.length - 1].odometer;
  const odoSpan = odoMax - odoMin || 1;

  function toX(odo: number) {
    return PAD_LEFT + ((odo - odoMin) / odoSpan) * innerW;
  }
  function toY(eff: number) {
    if (hi === lo) return PAD_TOP + innerH / 2;
    return PAD_TOP + innerH - ((eff - lo) / (hi - lo)) * innerH;
  }

  const polyPoints = points.map((p) => `${toX(p.odometer)},${toY(p.efficiency)}`).join(" ");

  // 3-point rolling average line
  const mavgValues = rollingAvg(effValues, 3);
  const mavgPoints = points.map((p, i) => `${toX(p.odometer)},${toY(mavgValues[i])}`).join(" ");

  // Y ticks
  const yTicks: number[] = [];
  for (let v = lo; v <= hi + step * 0.01; v += step) {
    yTicks.push(Math.round(v * 10) / 10);
  }

  // X labels: up to 5 evenly spaced by odometer
  const maxXLabels = 5;
  const xLabelIndices: number[] = [];
  if (points.length <= maxXLabels) {
    points.forEach((_, i) => xLabelIndices.push(i));
  } else {
    for (let k = 0; k < maxXLabels; k++) {
      xLabelIndices.push(Math.round((k / (maxXLabels - 1)) * (points.length - 1)));
    }
  }

  const avgEff = effValues.reduce((a, b) => a + b, 0) / effValues.length;
  const bestEff = higher ? Math.max(...effValues) : Math.min(...effValues);
  const worstEff = higher ? Math.min(...effValues) : Math.max(...effValues);
  const latestEff = effValues[effValues.length - 1];

  // Trend direction from first to last point via linear regression slope
  const n = effValues.length;
  const meanX = (n - 1) / 2;
  const meanY = avgEff;
  const slope =
    effValues.reduce((s, y, i) => s + (i - meanX) * (y - meanY), 0) /
    effValues.reduce((s, _, i) => s + (i - meanX) ** 2, 0);
  const trendUp = higher ? slope > 0 : slope < 0;
  const trendFlat = Math.abs(slope) < 0.05;

  const trendIcon = trendFlat ? "→" : trendUp ? "↑" : "↓";
  const trendColor = trendFlat ? colors.mutedForeground : trendUp ? "#22C55E" : "#EF4444";

  function fmtOdo(odo: number) {
    return odo >= 1000
      ? `${Math.round(odo / 1000)}k`
      : String(Math.round(odo));
  }

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.card, borderColor: colors.border },
      ]}
    >
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Text style={[styles.title, { color: colors.foreground }]}>
            {effLabel} vs Odometer
          </Text>
          <View style={[styles.trendBadge, { backgroundColor: trendColor + "22" }]}>
            <Text style={[styles.trendIcon, { color: trendColor }]}>
              {trendIcon}
            </Text>
            <Text style={[styles.trendText, { color: trendColor }]}>
              {trendFlat ? "stable" : trendUp ? "improving" : "declining"}
            </Text>
          </View>
        </View>
        <View style={styles.legendRow}>
          <View style={styles.legendItem}>
            <View style={[styles.legendLine, { backgroundColor: colors.primary }]} />
            <Text style={[styles.legendLabel, { color: colors.mutedForeground }]}>actual</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDash, { borderColor: "#F59E0B" }]} />
            <Text style={[styles.legendLabel, { color: colors.mutedForeground }]}>3-pt avg</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDash, { borderColor: colors.primary, opacity: 0.4 }]} />
            <Text style={[styles.legendLabel, { color: colors.mutedForeground }]}>mean</Text>
          </View>
        </View>
      </View>

      {/* Chart */}
      <View
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={styles.chartArea}
      >
        <Svg width={width} height={CHART_H}>
          <Defs>
            <LinearGradient id="effGrad" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={colors.primary} stopOpacity="0.18" />
              <Stop offset="100%" stopColor={colors.primary} stopOpacity="0" />
            </LinearGradient>
          </Defs>

          {/* Y grid + labels */}
          {yTicks.map((v) => {
            const y = toY(v);
            return (
              <G key={v}>
                <Line
                  x1={PAD_LEFT}
                  y1={y}
                  x2={width - PAD_RIGHT}
                  y2={y}
                  stroke={colors.border}
                  strokeWidth={1}
                  strokeDasharray="3,3"
                />
                <SvgText
                  x={PAD_LEFT - 5}
                  y={y + 4}
                  fontSize={10}
                  textAnchor="end"
                  fill={colors.mutedForeground}
                  fontFamily="Inter_400Regular"
                >
                  {v % 1 === 0 ? String(v) : v.toFixed(1)}
                </SvgText>
              </G>
            );
          })}

          {/* Mean reference dashed line */}
          <Line
            x1={PAD_LEFT}
            y1={toY(avgEff)}
            x2={width - PAD_RIGHT}
            y2={toY(avgEff)}
            stroke={colors.primary}
            strokeWidth={1.5}
            strokeDasharray="5,4"
            opacity={0.45}
          />

          {/* Area fill under the line */}
          {points.length >= 2 && (() => {
            const pathPts = points
              .map((p) => `${toX(p.odometer)},${toY(p.efficiency)}`)
              .join(" L ");
            const bottomY = PAD_TOP + innerH;
            const firstX = toX(points[0].odometer);
            const lastX = toX(points[points.length - 1].odometer);
            const d = `M ${firstX},${bottomY} L ${pathPts} L ${lastX},${bottomY} Z`;
            return (
              <Path d={d} fill="url(#effGrad)" />
            );
          })()}

          {/* Actual efficiency line */}
          {points.length >= 2 && (
            <Polyline
              points={polyPoints}
              fill="none"
              stroke={colors.primary}
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Rolling average line */}
          {points.length >= 3 && (
            <Polyline
              points={mavgPoints}
              fill="none"
              stroke="#F59E0B"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="6,3"
              opacity={0.85}
            />
          )}

          {/* X-axis odometer labels */}
          {xLabelIndices.map((i) => (
            <SvgText
              key={i}
              x={toX(points[i].odometer)}
              y={CHART_H - 6}
              fontSize={10}
              textAnchor="middle"
              fill={colors.mutedForeground}
              fontFamily="Inter_400Regular"
            >
              {fmtOdo(points[i].odometer)}
            </SvgText>
          ))}

          {/* X-axis label */}
          <SvgText
            x={PAD_LEFT + innerW / 2}
            y={CHART_H - 0}
            fontSize={9}
            textAnchor="middle"
            fill={colors.mutedForeground}
            fontFamily="Inter_400Regular"
            opacity={0.6}
          >
            {distLabel}
          </SvgText>

          {/* Data point dots */}
          {points.map((p, i) => {
            const isBest = p.efficiency === bestEff;
            const isWorst = p.efficiency === worstEff;
            const isLatest = i === points.length - 1;
            const dotColor = isBest
              ? "#22C55E"
              : isWorst
              ? "#EF4444"
              : isLatest
              ? colors.primary
              : colors.mutedForeground;
            const r = isBest || isWorst ? 5.5 : isLatest ? 5 : 3.5;
            return (
              <G key={p.id}>
                {(isBest || isWorst || isLatest) && (
                  <Circle
                    cx={toX(p.odometer)}
                    cy={toY(p.efficiency)}
                    r={r + 3.5}
                    fill={dotColor}
                    opacity={0.15}
                  />
                )}
                <Circle
                  cx={toX(p.odometer)}
                  cy={toY(p.efficiency)}
                  r={r}
                  fill={dotColor}
                  stroke={colors.card}
                  strokeWidth={1.5}
                />
                {(isBest || isWorst) && (
                  <SvgText
                    x={toX(p.odometer)}
                    y={toY(p.efficiency) + (higher ? -r - 5 : r + 13)}
                    fontSize={10}
                    textAnchor="middle"
                    fill={dotColor}
                    fontFamily="Inter_600SemiBold"
                  >
                    {p.efficiency.toFixed(1)}
                  </SvgText>
                )}
              </G>
            );
          })}
        </Svg>
      </View>

      {/* Summary row */}
      <View style={[styles.summaryRow, { borderTopColor: colors.border }]}>
        <View style={styles.summaryItem}>
          <Text style={[styles.summaryVal, { color: "#22C55E" }]}>
            {bestEff.toFixed(1)}
          </Text>
          <Text style={[styles.summaryLbl, { color: colors.mutedForeground }]}>
            best
          </Text>
        </View>
        <View style={[styles.summaryItem, styles.summaryMid]}>
          <Text style={[styles.summaryVal, { color: colors.primary }]}>
            {Math.round(avgEff * 10) / 10}
          </Text>
          <Text style={[styles.summaryLbl, { color: colors.mutedForeground }]}>
            avg
          </Text>
        </View>
        <View style={styles.summaryItem}>
          <Text style={[styles.summaryVal, { color: colors.foreground }]}>
            {latestEff.toFixed(1)}
          </Text>
          <Text style={[styles.summaryLbl, { color: colors.mutedForeground }]}>
            latest
          </Text>
        </View>
        <View style={[styles.summaryItem, styles.summaryMid]}>
          <Text style={[styles.summaryVal, { color: "#EF4444" }]}>
            {worstEff.toFixed(1)}
          </Text>
          <Text style={[styles.summaryLbl, { color: colors.mutedForeground }]}>
            worst
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 8,
    gap: 8,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  title: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  trendBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 12,
  },
  trendIcon: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  trendText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  legendRow: {
    flexDirection: "row",
    gap: 12,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  legendLine: {
    width: 16,
    height: 2.5,
    borderRadius: 2,
  },
  legendDash: {
    width: 16,
    height: 0,
    borderTopWidth: 2,
    borderStyle: "dashed",
  },
  legendLabel: {
    fontSize: 10,
    fontFamily: "Inter_400Regular",
  },
  chartArea: {
    width: "100%",
  },
  summaryRow: {
    flexDirection: "row",
    borderTopWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 8,
  },
  summaryItem: {
    flex: 1,
    alignItems: "center",
    gap: 3,
  },
  summaryMid: {
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: "transparent",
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
