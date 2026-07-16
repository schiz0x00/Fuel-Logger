import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import {
  G,
  Line,
  Rect,
  Svg,
  Text as SvgText,
} from "react-native-svg";

import { FillUp } from "@/context/FuelContext";
import { useColors } from "@/hooks/useColors";
import { fillUpCo2Kg, formatCo2 } from "@/utils/co2";

const CHART_H = 160;
const PAD_LEFT = 46;
const PAD_RIGHT = 14;
const PAD_TOP = 14;
const PAD_BOTTOM = 32;
const Y_TICKS = 4;
const BAR_RADIUS = 3;

function niceRange(min: number, max: number): { lo: number; hi: number; step: number } {
  const span = max - min || 1;
  const raw = span / (Y_TICKS - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step =
    ([0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50].find(
      (m) => m * mag >= raw
    ) ?? raw) * mag;
  const lo = 0;
  const hi = Math.ceil(max / step) * step;
  return { lo, hi, step };
}

function fmtOdo(odo: number): string {
  return odo >= 1000 ? `${Math.round(odo / 1000)}k` : String(Math.round(odo));
}

interface DataPoint {
  id: string;
  odometer: number;
  co2Kg: number;
}

interface Props {
  fillUps: FillUp[];
  /** kg CO₂ per litre for the vehicle */
  emissionFactor?: number;
}

export default function Co2Chart({ fillUps, emissionFactor }: Props) {
  const colors = useColors();
  const [width, setWidth] = useState(320);

  const points: DataPoint[] = fillUps
    .map((f) => ({
      id: f.id,
      odometer: f.odometer,
      co2Kg: fillUpCo2Kg(f, emissionFactor),
    }))
    .sort((a, b) => a.odometer - b.odometer);

  if (points.length < 2) return null;

  const co2Values = points.map((p) => p.co2Kg);
  const maxVal = Math.max(...co2Values);
  const { lo, hi, step } = niceRange(0, maxVal);

  const innerW = width - PAD_LEFT - PAD_RIGHT;
  const innerH = CHART_H - PAD_TOP - PAD_BOTTOM;

  const barW = Math.max(4, Math.min(28, (innerW / points.length) * 0.6));
  const gap = innerW / points.length;

  function toX(i: number): number {
    return PAD_LEFT + i * gap + gap / 2;
  }
  function toY(val: number): number {
    if (hi === lo) return PAD_TOP + innerH;
    return PAD_TOP + innerH - ((val - lo) / (hi - lo)) * innerH;
  }
  function toH(val: number): number {
    if (hi === lo) return 0;
    return ((val - lo) / (hi - lo)) * innerH;
  }

  const yTicks: number[] = [];
  for (let v = lo; v <= hi + step * 0.01; v += step) {
    yTicks.push(Math.round(v * 10) / 10);
  }

  const maxXLabels = 5;
  const xLabelIndices: number[] = [];
  if (points.length <= maxXLabels) {
    points.forEach((_, i) => xLabelIndices.push(i));
  } else {
    for (let k = 0; k < maxXLabels; k++) {
      xLabelIndices.push(Math.round((k / (maxXLabels - 1)) * (points.length - 1)));
    }
  }

  const totalKg = co2Values.reduce((a, b) => a + b, 0);
  const avgKg = totalKg / co2Values.length;
  const maxKg = Math.max(...co2Values);
  const minKg = Math.min(...co2Values);
  const latestKg = co2Values[co2Values.length - 1];

  // Color each bar: green for ≤avg, amber for ≤avg*1.3, red for >avg*1.3
  function barColor(val: number): string {
    if (val <= avgKg) return "#22C55E";
    if (val <= avgKg * 1.3) return "#F59E0B";
    return "#EF4444";
  }

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.card, borderColor: colors.border },
      ]}
    >
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.foreground }]}>
          CO₂ Per Fill-Up
        </Text>
        <View style={styles.legend}>
          <View style={[styles.legendDot, { backgroundColor: "#22C55E" }]} />
          <Text style={[styles.legendText, { color: colors.mutedForeground }]}>≤ avg</Text>
          <View style={[styles.legendDot, { backgroundColor: "#F59E0B" }]} />
          <Text style={[styles.legendText, { color: colors.mutedForeground }]}>above</Text>
          <View style={[styles.legendDot, { backgroundColor: "#EF4444" }]} />
          <Text style={[styles.legendText, { color: colors.mutedForeground }]}>high</Text>
        </View>
      </View>

      <View
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={styles.chartArea}
      >
        <Svg width={width} height={CHART_H}>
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
                  {v < 1 ? v.toFixed(1) : String(Math.round(v))}
                </SvgText>
              </G>
            );
          })}

          {/* Average line */}
          <Line
            x1={PAD_LEFT}
            y1={toY(avgKg)}
            x2={width - PAD_RIGHT}
            y2={toY(avgKg)}
            stroke={colors.primary}
            strokeWidth={1.5}
            strokeDasharray="5,4"
            opacity={0.45}
          />

          {/* Bars */}
          {points.map((p, i) => {
            const bh = toH(p.co2Kg);
            const bx = toX(i) - barW / 2;
            const by = toY(p.co2Kg);
            const color = barColor(p.co2Kg);
            return (
              <G key={p.id}>
                {bh > 0 && (
                  <Rect
                    x={bx}
                    y={by}
                    width={barW}
                    height={bh}
                    fill={color}
                    opacity={0.85}
                    rx={BAR_RADIUS}
                    ry={BAR_RADIUS}
                  />
                )}
              </G>
            );
          })}

          {/* X labels */}
          {xLabelIndices.map((i) => (
            <SvgText
              key={i}
              x={toX(i)}
              y={CHART_H - 6}
              fontSize={10}
              textAnchor="middle"
              fill={colors.mutedForeground}
              fontFamily="Inter_400Regular"
            >
              {fmtOdo(points[i].odometer)}
            </SvgText>
          ))}
        </Svg>
      </View>

      <View style={[styles.summaryRow, { borderTopColor: colors.border }]}>
        <View style={styles.summaryItem}>
          <Text style={[styles.summaryVal, { color: "#22C55E" }]}>
            {formatCo2(minKg)}
          </Text>
          <Text style={[styles.summaryLbl, { color: colors.mutedForeground }]}>
            cleanest
          </Text>
        </View>
        <View style={styles.summaryItem}>
          <Text style={[styles.summaryVal, { color: colors.primary }]}>
            {formatCo2(avgKg)}
          </Text>
          <Text style={[styles.summaryLbl, { color: colors.mutedForeground }]}>
            avg / fill-up
          </Text>
        </View>
        <View style={styles.summaryItem}>
          <Text style={[styles.summaryVal, { color: colors.foreground }]}>
            {formatCo2(latestKg)}
          </Text>
          <Text style={[styles.summaryLbl, { color: colors.mutedForeground }]}>
            latest
          </Text>
        </View>
        <View style={styles.summaryItem}>
          <Text style={[styles.summaryVal, { color: "#EF4444" }]}>
            {formatCo2(maxKg)}
          </Text>
          <Text style={[styles.summaryLbl, { color: colors.mutedForeground }]}>
            heaviest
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
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 6,
  },
  title: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  legend: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  legendDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  legendText: {
    fontSize: 10,
    fontFamily: "Inter_400Regular",
    marginRight: 4,
  },
  chartArea: { width: "100%" },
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
  summaryVal: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  summaryLbl: {
    fontSize: 10,
    fontFamily: "Inter_500Medium",
  },
});
