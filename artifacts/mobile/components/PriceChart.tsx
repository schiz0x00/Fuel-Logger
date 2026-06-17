import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import {
  Circle,
  G,
  Line,
  Polyline,
  Svg,
  Text as SvgText,
} from "react-native-svg";

import { FillUp } from "@/context/FuelContext";
import { useColors } from "@/hooks/useColors";
import { UnitSystem, priceLabel } from "@/utils/units";

const L_PER_GAL = 3.78541;

function normalisedPrice(f: FillUp, displayUnit: UnitSystem): number {
  if (f.unitSystem === displayUnit) return f.pricePerUnit;
  return f.unitSystem === "imperial"
    ? f.pricePerUnit / L_PER_GAL
    : f.pricePerUnit * L_PER_GAL;
}

interface DataPoint {
  date: Date;
  price: number;
  totalCost: number;
  id: string;
}

const CHART_H = 160;
const PAD_LEFT = 44;
const PAD_RIGHT = 12;
const PAD_TOP = 14;
const PAD_BOTTOM = 32;
const Y_TICKS = 4;

function shortDate(d: Date): string {
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function niceRange(min: number, max: number): { lo: number; hi: number; step: number } {
  const span = max - min || 0.5;
  const raw = span / (Y_TICKS - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const nice = [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) ?? raw;
  const step = nice * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  return { lo, hi, step };
}

interface Props {
  fillUps: FillUp[];
  unitSystem: UnitSystem;
}

export default function PriceChart({ fillUps, unitSystem }: Props) {
  const colors = useColors();
  const [width, setWidth] = useState(300);

  const points: DataPoint[] = fillUps
    .map((f) => ({
      date: new Date(f.date),
      price: normalisedPrice(f, unitSystem),
      totalCost: f.totalCost,
      id: f.id,
    }))
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  const prices = points.map((p) => p.price);
  const rawMin = Math.min(...prices);
  const rawMax = Math.max(...prices);
  const { lo, hi, step } = niceRange(rawMin, rawMax);

  const innerW = width - PAD_LEFT - PAD_RIGHT;
  const innerH = CHART_H - PAD_TOP - PAD_BOTTOM;

  function toX(i: number) {
    return PAD_LEFT + (points.length < 2 ? innerW / 2 : (i / (points.length - 1)) * innerW);
  }
  function toY(price: number) {
    if (hi === lo) return PAD_TOP + innerH / 2;
    return PAD_TOP + innerH - ((price - lo) / (hi - lo)) * innerH;
  }

  const polyPoints = points.map((p, i) => `${toX(i)},${toY(p.price)}`).join(" ");

  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  const latestPrice = prices[prices.length - 1];

  const yTicks: number[] = [];
  for (let v = lo; v <= hi + step * 0.01; v += step) {
    yTicks.push(Math.round(v * 1000) / 1000);
  }

  // x-axis labels: show up to 5 evenly spaced
  const maxLabels = 5;
  const labelIndices: number[] = [];
  if (points.length <= maxLabels) {
    points.forEach((_, i) => labelIndices.push(i));
  } else {
    for (let k = 0; k < maxLabels; k++) {
      labelIndices.push(Math.round((k / (maxLabels - 1)) * (points.length - 1)));
    }
  }

  const prLbl = priceLabel(unitSystem);
  const avgPrice = prices.reduce((a, b) => a + b, 0) / prices.length;

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.card, borderColor: colors.border },
      ]}
    >
      {/* Header */}
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.foreground }]}>
          Price {prLbl} History
        </Text>
        <View style={styles.legend}>
          <View style={[styles.legendDot, { backgroundColor: "#22c55e" }]} />
          <Text style={[styles.legendText, { color: colors.mutedForeground }]}>
            cheapest
          </Text>
          <View style={[styles.legendDot, { backgroundColor: "#ef4444" }]} />
          <Text style={[styles.legendText, { color: colors.mutedForeground }]}>
            costliest
          </Text>
        </View>
      </View>

      {/* SVG chart */}
      <View
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={styles.chartArea}
      >
        <Svg width={width} height={CHART_H}>
          {/* Y-axis grid lines + labels */}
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
                  x={PAD_LEFT - 6}
                  y={y + 4}
                  fontSize={10}
                  textAnchor="end"
                  fill={colors.mutedForeground}
                  fontFamily="Inter_400Regular"
                >
                  ${v.toFixed(2)}
                </SvgText>
              </G>
            );
          })}

          {/* Average price reference line */}
          {prices.length >= 3 && (
            <Line
              x1={PAD_LEFT}
              y1={toY(avgPrice)}
              x2={width - PAD_RIGHT}
              y2={toY(avgPrice)}
              stroke={colors.primary}
              strokeWidth={1}
              strokeDasharray="5,4"
              opacity={0.5}
            />
          )}

          {/* Price line */}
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

          {/* X-axis date labels */}
          {labelIndices.map((i) => (
            <SvgText
              key={i}
              x={toX(i)}
              y={CHART_H - 6}
              fontSize={10}
              textAnchor="middle"
              fill={colors.mutedForeground}
              fontFamily="Inter_400Regular"
            >
              {shortDate(points[i].date)}
            </SvgText>
          ))}

          {/* Data point dots */}
          {points.map((p, i) => {
            const isCheapest = p.price === minPrice;
            const isCostliest = p.price === maxPrice;
            const isLatest = i === points.length - 1;
            const dotColor = isCheapest
              ? "#22c55e"
              : isCostliest
              ? "#ef4444"
              : isLatest
              ? colors.primary
              : colors.mutedForeground;
            const r = isCheapest || isCostliest ? 5.5 : isLatest ? 5 : 3.5;
            return (
              <G key={p.id}>
                {(isCheapest || isCostliest) && (
                  <Circle
                    cx={toX(i)}
                    cy={toY(p.price)}
                    r={r + 3}
                    fill={dotColor}
                    opacity={0.15}
                  />
                )}
                <Circle
                  cx={toX(i)}
                  cy={toY(p.price)}
                  r={r}
                  fill={dotColor}
                  stroke={colors.card}
                  strokeWidth={1.5}
                />
              </G>
            );
          })}
        </Svg>
      </View>

      {/* Summary row */}
      <View
        style={[styles.summaryRow, { borderTopColor: colors.border }]}
      >
        <View style={styles.summaryItem}>
          <Text style={[styles.summaryVal, { color: "#22c55e" }]}>
            ${minPrice.toFixed(3)}
          </Text>
          <Text style={[styles.summaryLbl, { color: colors.mutedForeground }]}>
            cheapest{prLbl}
          </Text>
        </View>
        <View style={styles.summaryItem}>
          <Text style={[styles.summaryVal, { color: colors.primary }]}>
            ${avgPrice.toFixed(3)}
          </Text>
          <Text style={[styles.summaryLbl, { color: colors.mutedForeground }]}>
            avg{prLbl}
          </Text>
        </View>
        <View style={styles.summaryItem}>
          <Text style={[styles.summaryVal, { color: colors.foreground }]}>
            ${latestPrice.toFixed(3)}
          </Text>
          <Text style={[styles.summaryLbl, { color: colors.mutedForeground }]}>
            latest{prLbl}
          </Text>
        </View>
        <View style={styles.summaryItem}>
          <Text style={[styles.summaryVal, { color: "#ef4444" }]}>
            ${maxPrice.toFixed(3)}
          </Text>
          <Text style={[styles.summaryLbl, { color: colors.mutedForeground }]}>
            costliest{prLbl}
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
  summaryVal: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  summaryLbl: {
    fontSize: 10,
    fontFamily: "Inter_500Medium",
  },
});
