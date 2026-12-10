import React, { useCallback, useId, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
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
import { chartDomain } from "@/utils/displayRules";
import { formatNumber } from "@/utils/localeNumber";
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
  y: number | null;
  /** Optional explicit label; falls back to the point's 1-based position. */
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

// Axis labels are short by design, so grouping stays off: "10000" at zero
// decimals, never "10,000" running into the plot.
const TICK_0 = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
  useGrouping: false,
});
const TICK_1 = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  useGrouping: false,
});
const TICK_2 = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: false,
});

export function formatTick(value: number, unit?: string): string {
  const abs = Math.abs(value);
  let text: string;
  if (abs >= 1000) text = `${(abs >= 10000 ? TICK_0 : TICK_1).format(value / 1000)}k`;
  else if (abs >= 10) text = TICK_0.format(value);
  else if (abs >= 1) text = TICK_1.format(value);
  else if (abs === 0) text = "0";
  else text = TICK_2.format(value);
  return unit ? `${text} ${unit}` : text;
}

/**
 * The default value formatter, hoisted to module scope.
 *
 * As a default parameter it is a fresh arrow function on every render, which
 * is not a value the React Compiler can memoise — it fails to lower the
 * expression and, under `panicThreshold: "all_errors"`, takes the bundle down.
 * A named module-scope function is both stable and referentially transparent.
 */
const defaultValueFormat = (value: number): string => formatTick(value);

/**
 * `formatTick` with the unit appended, for any formatter.
 *
 * Keeping the unit here rather than inside each formatter is what lets a
 * currency formatter be dropped in without having to re-learn how to suffix
 * "per gal" — and it makes the default path byte-identical to the old
 * `formatTick(value, unit)`.
 */
function withUnit(
  format: (value: number) => string,
  value: number,
  unit?: string,
): string {
  const text = format(value);
  return unit ? `${text} ${unit}` : text;
}

// ─── Line chart ─────────────────────────────────────────────────────────────

export interface LineChartProps {
  points: Point[];
  color: string;
  unit?: string;
  /**
   * How a plotted value is rendered — the axis extremes, the scrub tooltip and
   * the range read out loud. Defaults to `formatTick`, which knows nothing
   * about money, so any series plotted in currency must pass the screen's
   * `useMoney` formatter here or the chart will speak a different currency
   * from the readout sitting directly beneath it.
   */
  format?: (value: number) => string;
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
  format = defaultValueFormat,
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

  const pointMin = Math.min(...values);
  const pointMax = Math.max(...values);
  // The reference is folded into the domain before padding: drawn from the
  // ranged points alone, a lifetime average outside this range sat off the
  // plot — line and label gone — while the caption still announced it.
  const domain = chartDomain(values, reference?.value ?? null);
  const rawMin = domain !== null ? domain.min : pointMin;
  const rawMax = domain !== null ? domain.max : pointMax;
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

  // Release is not the only end of a scrub: when the parent ScrollView
  // takes the gesture the responder is terminated, not released, and
  // clearing only on release left the crosshair and the readout frozen
  // on the last point touched.
  const clearScrub = () => {
    setActive(null);
    onScrub?.(null, -1);
  };

  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Line chart. ${formatNumber(points.length)} points, ranging ${withUnit(format, pointMin, unit)} to ${withUnit(format, pointMax, unit)}.`}
    >
      {/* The responder handlers live on this plain View wrapper, never on
          the accessible outer element or the Svg inside it: responder props
          are understood by a React Native View on every platform, whereas
          an element that reaches the DOM on web warns about them as unknown
          event handlers. The wrapper starts where the Svg starts (no
          padding on either), so locationX means the same thing it did. */}
      <View
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={(e) => handleTouch(e.nativeEvent.locationX)}
        onResponderMove={(e) => handleTouch(e.nativeEvent.locationX)}
        onResponderRelease={clearScrub}
        onResponderTerminate={clearScrub}
      >
      {activePoint && active !== null ? (
        // The tooltip surface is the text role and its text is the
        // background role — an inverted pair, so the two stay opposite in
        // both schemes. The scrub readout is the one thing this chart
        // exists to show; a theme surface with theme text on a fixed dark
        // scrim read dark-on-black in light mode.
        <View
          style={[styles.tooltip, { backgroundColor: theme.colors.text }]}
          pointerEvents="none"
        >
          <Text style={[theme.type.micro, { color: theme.colors.background }]}>
            {activePoint.label ?? `#${formatNumber(active + 1)}`}
          </Text>
          <Text style={[theme.type.footnote, { color: theme.colors.background }]}>
            {activePoint.y === null ? "—" : withUnit(format, activePoint.y, unit)}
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
            text={format(max)}
            color={theme.colors.textTertiary}
          />
          <SvgLabel
            x={2}
            y={yAt(min) + 3}
            text={format(min)}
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
 * `format` is required, and there is no currency-less default.
 *
 * The obvious default — `formatTick` — is a bare number formatter, and a chart
 * that fell back to it would draw its bars, its tooltip and its axis in no
 * currency at all while the readout beneath it spoke the user's. Making the
 * caller name the formatter turns that silent wrong answer into a type error,
 * which is the only kind that gets fixed. A default parameter would also be a
 * fresh arrow function on every render, which the React Compiler cannot
 * memoise — under `panicThreshold: "all_errors"` it takes the bundle down.
 */
export function BarChart({
  data,
  color,
  height = 180,
  format,
  highlightLast = true,
  emptyMessage,
}: {
  data: BarDatum[];
  color: string;
  height?: number;
  /** Renders every value: the axis labels, the tap tooltip, the bar label and
   *  the spoken maximum. One formatter, so they cannot disagree. */
  format: (v: number) => string;
  highlightLast?: boolean;
  emptyMessage?: string;
}) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);

  // This chart is not remounted when the caller re-buckets its data — narrowing
  // a range is a re-render at the same tree position — so the tapped index
  // outlives the bar it named. Clear it, or the old index silently points at a
  // different bar in the new set.
  //
  // The reset is done by deriving, not by clearing in an effect: the index
  // that is honoured is the one that was tapped against the data currently on
  // screen. Storing the data identity alongside the index and comparing it
  // during render gives the same result without the extra render pass an
  // effect causes, and without the "setState synchronously within an effect"
  // pattern the React Compiler rejects.
  const [tapped, setTapped] = useState<{ data: BarDatum[]; index: number } | null>(
    null,
  );
  const activeIndex =
    tapped !== null && tapped.data === data ? tapped.index : null;

  // Read through a bounds check rather than trusting the index: even with the
  // reset above, a stale index must never be indexed into directly.
  const activeDatum =
    activeIndex !== null ? data[activeIndex] : undefined;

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
      accessibilityLabel={`Bar chart, ${formatNumber(data.length)} bars, largest ${format(max)}.`}
    >
      {activeDatum ? (
        <View
          style={[styles.tooltip, { backgroundColor: theme.colors.text }]}
          pointerEvents="none"
        >
          <Text style={[theme.type.micro, { color: theme.colors.background }]}>
            {activeDatum.label}
          </Text>
          <Text style={[theme.type.footnote, { color: theme.colors.background }]}>
            {format(activeDatum.value)}
          </Text>
        </View>
      ) : null}
      {width > 0 ? (
        <View style={{ width, height }}>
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
                  text={format(t)}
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
              <G key={`b${i}`}>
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
                {activeIndex === i ? (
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
        {/* The touch targets are React Native views laid over the plot, one
            full-height column per bar (a bar is often only a few pixels
            wide), and NOT an onPress on the SVG group: on web
            react-native-svg turns a pressable SVG element into six
            responder props on a DOM <g>, which React rejects as unknown
            event handlers every time a populated chart renders. The chart
            is one accessible image, so the columns are not separate
            accessibility elements. */}
        <View style={[styles.barHits, { width, height: plotH }]}>
          {data.map((d, i) => (
            <Pressable
              key={`h${i}`}
              accessible={false}
              style={{ width: slot, height: plotH }}
              onPress={() =>
                setTapped(activeIndex === i ? null : { data, index: i })
              }
            />
          ))}
        </View>
        </View>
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
  barHits: { position: "absolute", left: 0, top: 0, flexDirection: "row" },
  frame: { gap: 12 },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  headerText: { flex: 1, gap: 2 },
  emptyChart: { height: 180, justifyContent: "center" },
  // No surface here: the colour is the inverted theme pair applied at the
  // render site, where the theme is in scope.
  tooltip: {
    position: "absolute",
    top: 0,
    right: 0,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    gap: 1,
    zIndex: 10,
  },
  segmented: { flexDirection: "row", padding: 2 },
  segment: { flex: 1 },
});
