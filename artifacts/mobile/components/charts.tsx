import React, { useCallback, useId, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient,
  Path,
  Rect,
  Stop,
  Text as SvgText,
} from "react-native-svg";

import { EmptyState, Touchable } from "@/components/ui";
import { iconName } from "@/components/stats-Deco";
import { useTheme } from "@/theme";

/**
 * Chart primitives.
 *
 * These exist because the four hand-rolled charts that came before them were
 * static images: no touch target, no reference line, no axis that knew which
 * unit system it was in, and no handling for a series that is empty, has one
 * point, or is entirely flat (all of which divide by zero).
 *
 * Every chart here answers one question and names it in the title. A chart
 * that is merely decorative is not rendered.
 */

export interface Point {
  /** X position: an index into the array, or a timestamp. */
  x: number;
  y: number | null;
  /** Optional explicit label; falls back to the x value. */
  label?: string;
}

interface FrameProps {
  title: string;
  /** What the reader should take away. Optional. */
  caption?: string;
  height?: number;
  children: React.ReactNode;
  /** Rendered at the trailing edge of the header — a legend, a range picker. */
  accessory?: React.ReactNode;
}

export function ChartFrame({
  title,
  caption,
  height = 180,
  children,
  accessory,
}: FrameProps) {
  const theme = useTheme();
  return (
    <View style={styles.frame}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={[theme.type.headline, { color: theme.colors.text }]}>
            {title}
          </Text>
          {caption ? (
            <Text
              style={[theme.type.caption, { color: theme.colors.textSecondary }]}
            >
              {caption}
            </Text>
          ) : null}
        </View>
        {accessory}
      </View>
      <View style={{ height }}>{children}</View>
    </View>
  );
}

/** Nothing to draw, and says why. Better than an axis with no marks on it. */
export function ChartEmpty({ message }: { message: string }) {
  return (
    <View style={styles.emptyChart}>
      <EmptyState
        icon={iconName("bar-chart-2")}
        title="Not enough data yet"
        message={message}
      />
    </View>
  );
}

function niceTicks(min: number, max: number, count = 4): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (min === max) return [min];
  const span = max - min;
  const rawStep = span / count;
  const mag = 10 ** Math.floor(Math.log10(rawStep));
  const norm = rawStep / mag;
  const step = (norm >= 7.5 ? 10 : norm >= 3.5 ? 5 : norm >= 1.5 ? 2 : 1) * mag;
  const start = Math.ceil(min / step) * step;
  const out: number[] = [];
  for (let v = start; v <= max + step * 0.001; v += step) {
    out.push(Math.round(v * 1e6) / 1e6);
  }
  return out;
}

export function formatTick(value: number, unit?: string): string {
  const abs = Math.abs(value);
  let text: string;
  if (abs >= 1000) text = `${(value / 1000).toFixed(abs >= 10000 ? 0 : 1)}k`;
  else if (abs >= 10) text = value.toFixed(0);
  else if (abs >= 1) text = value.toFixed(1);
  else if (abs === 0) text = "0";
  else text = value.toFixed(2);
  return unit ? `${text} ${unit}` : text;
}

// ─── Line chart ─────────────────────────────────────────────────────────────

export interface LineChartProps {
  points: Point[];
  color: string;
  unit?: string;
  /** Drawn as a dashed reference — usually the user's own average. */
  reference?: { value: number; label: string } | null;
  height?: number;
  /** Highlights points that should not be trusted. */
  anomalyIndices?: Set<number>;
  onScrub?: (point: Point | null, index: number) => void;
  emptyMessage?: string;
}

const PAD_LEFT = 42;
const PAD_RIGHT = 10;
const PAD_TOP = 12;
const PAD_BOTTOM = 22;

/**
 * A line with a scrubbable crosshair. Null points break the line rather than
 * being interpolated across, because a gap in fuel-economy history is a real
 * gap and smoothing over it would invent data.
 *
 * Every hook is above the empty-series return. A series that goes from empty to
 * populated — switching range, logging the tank that completes an interval —
 * would otherwise re-enter the component with a different number of hooks and
 * throw, and the React Compiler (panicThreshold "all_errors") fails the bundle
 * on the pattern outright.
 */
export function LineChart({
  points,
  color,
  unit,
  reference,
  height = 180,
  anomalyIndices,
  onScrub,
  emptyMessage = "Log at least two full tanks to see a trend.",
}: LineChartProps) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);

  /**
   * The area fill's gradient id, unique per chart instance.
   *
   * A hard-coded id is invalid the moment a screen renders two LineCharts, and
   * the failure is invisible on native — each <Svg> carries its own <Defs> —
   * but not on web, where `fill="url(#area)"` resolves against the document:
   * every chart in the page would take the first gradient's stops, so a blue
   * price line would be shaded with the amber economy gradient. `useId` is
   * unique per instance and stable across renders; the characters it wraps the
   * value in are stripped so the id stays a legal fragment reference.
   */
  const areaId = `area-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const plotW = Math.max(0, width - PAD_LEFT - PAD_RIGHT);

  const handleTouch = useCallback(
    (locationX: number) => {
      if (points.length === 0 || plotW <= 0) return;
      const rel = locationX - PAD_LEFT;
      const i = Math.round((rel / plotW) * (points.length - 1));
      const clamped = Math.max(0, Math.min(points.length - 1, i));
      setActive(clamped);
      onScrub?.(points[clamped], clamped);
    },
    [onScrub, plotW, points],
  );

  const values = points.map((p) => p.y).filter((y): y is number => y !== null);
  if (values.length === 0) {
    return <ChartEmpty message={emptyMessage} />;
  }

  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const pad = (rawMax - rawMin) * 0.15;
  const min = rawMin - (pad || Math.abs(rawMin) * 0.05 || 1);
  const max = rawMax + (pad || Math.abs(rawMax) * 0.05 || 1);
  const span = max - min || 1;

  const plotH = Math.max(0, height - PAD_TOP - PAD_BOTTOM);
  const xAt = (i: number) =>
    points.length <= 1
      ? PAD_LEFT + plotW / 2
      : PAD_LEFT + (i / (points.length - 1)) * plotW;
  const yAt = (v: number) => PAD_TOP + plotH - ((v - min) / span) * plotH;

  const ticks = niceTicks(min, max, 3);

  // Split into contiguous runs of non-null values so gaps stay gaps.
  const runs: { index: number; x: number; y: number }[][] = [];
  let run: { index: number; x: number; y: number }[] = [];
  points.forEach((p, i) => {
    if (p.y === null) {
      if (run.length > 0) runs.push(run);
      run = [];
      return;
    }
    run.push({ index: i, x: xAt(i), y: yAt(p.y) });
  });
  if (run.length > 0) runs.push(run);

  const activePoint = active !== null ? points[active] : null;

  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={(e) => handleTouch(e.nativeEvent.locationX)}
      onResponderMove={(e) => handleTouch(e.nativeEvent.locationX)}
      onResponderRelease={() => {
        setActive(null);
        onScrub?.(null, -1);
      }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Line chart. ${points.length} points, ranging ${formatTick(rawMin, unit)} to ${formatTick(rawMax, unit)}.`}
    >
      {activePoint && active !== null ? (
        <View style={styles.tooltip} pointerEvents="none">
          <Text style={[theme.type.micro, { color: theme.colors.text }]}>
            {activePoint.label ?? `#${active + 1}`}
          </Text>
          <Text style={[theme.type.footnote, { color: color }]}>
            {activePoint.y === null ? "—" : `${formatTick(activePoint.y, unit)}`}
          </Text>
        </View>
      ) : null}

      {width > 0 ? (
        <Svg width={width} height={height}>
          <Defs>
            <LinearGradient id={areaId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={color} stopOpacity="0.22" />
              <Stop offset="1" stopColor={color} stopOpacity="0" />
            </LinearGradient>
          </Defs>

          {/* Recessive grid: present, never competing with the data. */}
          {ticks.map((t) => (
            <G key={`t${t}`}>
              <Line
                x1={PAD_LEFT}
                y1={yAt(t)}
                x2={width - PAD_RIGHT}
                y2={yAt(t)}
                stroke={theme.colors.border}
                strokeWidth={theme.platform.hairlineWidth}
              />
            </G>
          ))}

          {reference !== null && reference !== undefined && (
            <G>
              <Line
                x1={PAD_LEFT}
                y1={yAt(reference.value)}
                x2={width - PAD_RIGHT}
                y2={yAt(reference.value)}
                stroke={theme.colors.textTertiary}
                strokeWidth={1}
                strokeDasharray="4 3"
              />
              <SvgLabel
                x={PAD_LEFT + 4}
                y={yAt(reference.value) - 4}
                text={reference.label}
                color={theme.colors.textTertiary}
              />
            </G>
          )}

          {runs.map((segment, si) =>
            segment.length > 1 ? (
              <Path
                key={`a${si}`}
                d={`M ${segment.map((p) => `${p.x} ${p.y}`).join(" L ")} L ${segment[segment.length - 1].x} ${PAD_TOP + plotH} L ${segment[0].x} ${PAD_TOP + plotH} Z`}
                fill={`url(#${areaId})`}
              />
            ) : null,
          )}

          {runs.map((segment, si) => (
            <Path
              key={`l${si}`}
              d={
                segment.length > 1
                  ? `M ${segment.map((p) => `${p.x} ${p.y}`).join(" L ")}`
                  : ""
              }
              stroke={color}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          ))}

          {points.map((p, i) => {
            if (p.y === null) return null;
            const bad = anomalyIndices?.has(i) === true;
            return (
              <Circle
                key={`p${i}`}
                cx={xAt(i)}
                cy={yAt(p.y)}
                r={active === i ? 5 : bad ? 3.5 : 2.5}
                fill={bad ? theme.colors.warning : color}
                // A 2px surface ring keeps overlapping marks separable.
                stroke={theme.colors.surface}
                strokeWidth={active === i ? 2 : 0}
              />
            );
          })}

          {active !== null && activePoint?.y != null && (
            <Line
              x1={xAt(active)}
              y1={PAD_TOP}
              x2={xAt(active)}
              y2={PAD_TOP + plotH}
              stroke={theme.colors.textTertiary}
              strokeWidth={1}
            />
          )}

          <SvgLabel
            x={2}
            y={yAt(max) + 8}
            text={formatTick(max, undefined)}
            color={theme.colors.textTertiary}
          />
          <SvgLabel
            x={2}
            y={yAt(min) + 3}
            text={formatTick(min, undefined)}
            color={theme.colors.textTertiary}
          />
          <SvgLabel
            x={PAD_LEFT}
            y={height - 6}
            text={points[0]?.label ?? ""}
            color={theme.colors.textTertiary}
          />
          <SvgLabel
            x={width - PAD_RIGHT - 24}
            y={height - 6}
            text={points[points.length - 1]?.label ?? ""}
            color={theme.colors.textTertiary}
          />
        </Svg>
      ) : null}
    </View>
  );
}

function SvgLabel({
  x,
  y,
  text,
  color,
}: {
  x: number;
  y: number;
  text: string;
  color: string;
}) {
  if (!text) return null;
  return <SvgLabelText x={x} y={y} text={text} color={color} />;
}

function SvgLabelText({
  x,
  y,
  text,
  color,
}: {
  x: number;
  y: number;
  text: string;
  color: string;
}) {
  return <SvgText x={x} y={y} fill={color} fontSize={10} fontFamily="Inter_500Medium">{text}</SvgText>;
}

// ─── Bar chart ──────────────────────────────────────────────────────────────

export interface BarDatum {
  label: string;
  value: number;
  /** Dims the bar and says why, e.g. an in-progress month. */
  muted?: boolean;
}

/**
 * The default bar label, hoisted to module scope.
 *
 * As a default parameter it is a fresh arrow function on every render, which
 * is not a value the React Compiler can memoise — it fails to lower the
 * expression and, under `panicThreshold: "all_errors"`, takes the bundle down.
 * A named module-scope function is both stable and referentially transparent.
 */
const defaultBarFormat = (v: number): string => formatTick(v);

export function BarChart({
  data,
  color,
  height = 180,
  format = defaultBarFormat,
  highlightLast = true,
  emptyMessage,
}: {
  data: BarDatum[];
  color: string;
  height?: number;
  format?: (v: number) => string;
  highlightLast?: boolean;
  emptyMessage?: string;
}) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);

  if (data.length === 0) {
    return <ChartEmpty message={emptyMessage ?? "Nothing recorded in this period."} />;
  }

  const max = Math.max(...data.map((d) => d.value), 0);
  const plotH = height - PAD_BOTTOM;
  const slot = width / data.length;
  // 2px of surface between adjacent bars so they never read as one block.
  const barW = Math.max(2, Math.min(30, slot - 2));
  const ticks = niceTicks(0, max || 1, 3);
  const scaleMax = ticks[ticks.length - 1] || max || 1;

  // Label only as many bars as will fit without colliding.
  const labelEvery = Math.ceil((data.length * 34) / Math.max(1, width));

  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Bar chart, ${data.length} bars, largest ${format(max)}.`}
    >
      {active !== null ? (
        <View style={styles.tooltip} pointerEvents="none">
          <Text style={[theme.type.micro, { color: theme.colors.text }]}>
            {data[active].label}
          </Text>
          <Text style={[theme.type.footnote, { color: color }]}>
            {format(data[active].value)}
          </Text>
        </View>
      ) : null}
      {width > 0 ? (
        <Svg width={width} height={height}>
          {ticks.map((t) => {
            const y = plotH - (t / scaleMax) * (plotH - PAD_TOP);
            return (
              <G key={`t${t}`}>
                <Line
                  x1={0}
                  y1={y}
                  x2={width}
                  y2={y}
                  stroke={theme.colors.border}
                  strokeWidth={theme.platform.hairlineWidth}
                />
                <SvgLabelText
                  x={2}
                  y={y - 3}
                  text={formatTick(t)}
                  color={theme.colors.textTertiary}
                />
              </G>
            );
          })}
          {data.map((d, i) => {
            const h = Math.max(
              d.value > 0 ? 2 : 0,
              (d.value / scaleMax) * (plotH - PAD_TOP),
            );
            const x = i * slot + (slot - barW) / 2;
            const isLast = i === data.length - 1;
            return (
              <G
                key={`b${i}`}
                onPress={() => setActive(active === i ? null : i)}
              >
                {/* A full-height transparent hit target: bars are often
                    only a few pixels wide and unfriendly to touch. */}
                <Rect
                  x={i * slot}
                  y={0}
                  width={slot}
                  height={plotH}
                  fill="transparent"
                />
                <Rect
                  x={x}
                  y={plotH - h}
                  width={barW}
                  height={h}
                  // 4px rounded data-end, anchored to the baseline.
                  rx={Math.min(4, barW / 2)}
                  fill={color}
                  opacity={
                    d.muted ? 0.45 : highlightLast && !isLast ? 0.75 : 1
                  }
                />
                {active === i ? (
                  <SvgLabelText
                    x={x + barW / 2 - 14}
                    y={plotH - h - 5}
                    text={format(d.value)}
                    color={theme.colors.text}
                  />
                ) : null}
                {i % labelEvery === 0 ? (
                  <SvgLabelText
                    x={x - 2}
                    y={height - 6}
                    text={d.label}
                    color={theme.colors.textTertiary}
                  />
                ) : null}
              </G>
            );
          })}
        </Svg>
      ) : null}
    </View>
  );
}

// ─── Segmented control ──────────────────────────────────────────────────────

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
}: {
  options: { key: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  accessibilityLabel?: string;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.segmented,
        { backgroundColor: theme.colors.fill, borderRadius: theme.radius.sm },
      ]}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
    >
      {options.map((opt) => {
        const selected = opt.key === value;
        return (
          <View key={opt.key} style={styles.segment}>
            <SegmentButton
              label={opt.label}
              selected={selected}
              onPress={() => onChange(opt.key)}
            />
          </View>
        );
      })}
    </View>
  );
}

function SegmentButton({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Touchable
      onPress={onPress}
      // A segment is a choice between peers, not an action — the same
      // distinction the Stats range control draws.
      haptic="selection"
      scaleOnPress={false}
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      style={{
        paddingHorizontal: theme.space.sm,
        minHeight: theme.platform.minTouch,
        borderRadius: theme.radius.sm - 2,
        backgroundColor: selected ? theme.colors.surface : "transparent",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text
        numberOfLines={1}
        style={[
          theme.type.footnote,
          { color: selected ? theme.colors.text : theme.colors.textSecondary },
        ]}
      >
        {label}
      </Text>
    </Touchable>
  );
}

const styles = StyleSheet.create({
  frame: { gap: 12 },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  headerText: { flex: 1, gap: 2 },
  emptyChart: { height: 180, justifyContent: "center" },
  tooltip: {
    position: "absolute",
    top: 0,
    right: 0,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: "rgba(0,0,0,0.72)",
    gap: 1,
    zIndex: 10,
  },
  segmented: { flexDirection: "row", padding: 2 },
  segment: { flex: 1 },
});
