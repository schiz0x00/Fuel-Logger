import React, { memo, useCallback, useRef } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { confirmDestructive } from "@/utils/confirm";
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";

import { Icon, Touchable, Txt } from "@/components/ui";
import { useMoney } from "@/hooks/useMoney";
import { useTheme } from "@/theme";
import type { DerivedFillUp } from "@/utils/analytics";
import {
  isOdometerResetReading,
  isSuspiciousReading,
} from "@/utils/displayRules";
import { hasPrice } from "@/utils/pricedEntries";
import {
  distanceLabel,
  efficiencyLabel,
  isHigherBetter,
  priceLabel,
  volumeLabel,
  type UnitSystem,
} from "@/utils/units";

/**
 * One fill-up, as a row.
 *
 * Three things this component is opinionated about:
 *
 * 1. It reads economy from the DERIVED chain, never from the record. Fuel
 *    economy is a property of the gap between two fill-ups, so `DerivedFillUp`
 *    carries it and `FillUp` deliberately does not. Passing the record made it
 *    impossible to render a correct number at all.
 *
 * 2. Every value it shows is already converted to the display unit system by
 *    `deriveChain`. Converting again here is what used to make a metric
 *    record display as a third of its real volume next to imperial ones.
 *
 * 3. A partial fill is a different kind of record and looks like one. It has no
 *    economy reading of its own, and pretending otherwise is how a top-up ends
 *    up reported as a 900 mpg tank.
 */

export interface FillUpCardProps {
  /** One entry of the derived chain. `entry.fillUp` is the stored record. */
  entry: DerivedFillUp;
  /** The app's display unit system, for labels and for "which way is better". */
  unitSystem: UnitSystem;
  onDelete: (id: string) => void;
  /** When supplied, the row opens this fill-up for editing. */
  onEdit?: (id: string) => void;
  /**
   * The vehicle's average economy in `unitSystem`. Only pass a value the
   * caller considers a real average — the card will compare against anything
   * non-null, and a comparison against one reading is meaningless.
   */
  averageEfficiency?: number | null;
  /** Drops the top hairline on the first row of an inset group. */
  first?: boolean;
}

/** Below this, a difference from the average is noise, not a trend. */
const MEANINGFUL_DELTA = 0.05;

// Formatters are built once, at module scope. Constructing an Intl object per
// row is the single most expensive thing a 1,272-row history can do on scroll.
// The money formatters are cached per currency code in `utils/currency`, so
// `useMoney` costs a lookup rather than a construction.
const whole = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const oneDp = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const dateWithYear = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
});
const dateNoYear = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});

/** `chevron.down` on iOS, `chevron-down` on Feather. */
const arrowUpGlyph = Platform.select({ ios: "arrow.up", default: "arrow-up" });
const arrowDownGlyph = Platform.select({ ios: "arrow.down", default: "arrow-down" });
const arrowRightGlyph = Platform.select({ ios: "arrow.right", default: "arrow-right" });
const trashGlyph = Platform.select({ ios: "trash", default: "trash-2" });
const pencilGlyph = Platform.select({ ios: "square.and.pencil", default: "edit-3" });
const alertGlyph = Platform.select({
  ios: "exclamationmark.triangle",
  default: "alert-triangle",
});

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})/;

/**
 * A stored date is a calendar day, not an instant. `new Date("2026-01-01")`
 * parses it as midnight UTC, which is the previous day for anyone west of UTC,
 * so a fill-up logged in New York rendered as "Dec 31" and a 1 January record
 * as "Dec 31, 2025" — `getFullYear` was off by one too, which picked the wrong
 * of the two formatters below. Building from the parts is local midnight, and
 * it is what `history.tsx` already does for its own section headers.
 */
function parseLocalDate(iso: string): Date | null {
  const parts = ISO_DATE.exec(iso);
  if (!parts) return null;
  const year = Number(parts[1]);
  const month = Number(parts[2]);
  const day = Number(parts[3]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
    return null;
  }
  return new Date(year, month - 1, day);
}

function formatDate(iso: string): string {
  const when = parseLocalDate(iso);
  if (when === null) return "Date unknown";
  const now = new Date();
  return when.getFullYear() === now.getFullYear()
    ? dateNoYear.format(when)
    : dateWithYear.format(when);
}

/** A swipe action tile. Sized to the row, not to its icon. */
function SwipeAction({
  label,
  glyph,
  background,
  foreground,
  onPress,
  minHeight,
}: {
  label: string;
  glyph: string;
  background: string;
  foreground: string;
  onPress: () => void;
  minHeight: number;
}) {
  const theme = useTheme();
  return (
    <Touchable
      onPress={onPress}
      scaleOnPress={false}
      haptic="medium"
      // The tile's whole surface is the action's identity, so the press is a
      // slight dim of it rather than a repaint in a neutral fill.
      pressedBackgroundColor={background}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[
        styles.action,
        {
          backgroundColor: background,
          minHeight,
          gap: theme.space.xs,
          paddingHorizontal: theme.space.lg,
        },
      ]}
    >
      <Icon name={glyph} size={19} color={foreground} />
      <Txt variant="caption" style={{ color: foreground }}>
        {label}
      </Txt>
    </Touchable>
  );
}

function FillUpCardComponent({
  entry,
  unitSystem,
  onDelete,
  onEdit,
  averageEfficiency,
  first,
}: FillUpCardProps) {
  const theme = useTheme();
  const money = useMoney();
  const swipeRef = useRef<SwipeableMethods>(null);

  const { fillUp, efficiency, distance, isAnomaly, isFullTank } = entry;
  // Flagged is not the same as wrong: a reset is flagged with its own reason
  // and is correct data, so only a history anomaly is shown as suspicious.
  const suspicious = isSuspiciousReading(entry);
  const odometerReset = isOdometerResetReading(entry);

  const dateText = formatDate(fillUp.date);
  const volumeText = `${oneDp.format(entry.volume)} ${volumeLabel(unitSystem)}`;
  const odometerText = `${whole.format(entry.odometer)} ${distanceLabel(unitSystem)}`;
  // The price actually paid, not the keypad's unit price — the same figure
  // the dashboard's average and the station table use. Showing one record's
  // keypad price next to an average built from what was paid is how the two
  // stop meaning the same thing.
  // No usable price is not a price of zero: an imported record with empty
  // money cells carries effectivePricePerUnit 0, and printing it presents
  // unknown-priced fuel as free. `hasPrice` partitions on the average-price
  // field the station/grade summaries report, so this entry's effective
  // price is handed to it under that name — the same >0 question either way.
  const entryHasPrice = hasPrice({ avgPricePerUnit: entry.effectivePricePerUnit });
  const priceText = entryHasPrice
    ? `${money.formatUnit(entry.effectivePricePerUnit)}${priceLabel(unitSystem)}`
    : null;
  const totalText = money.format(fillUp.totalCost);

  const hasEconomy = efficiency !== null && Number.isFinite(efficiency);

  // A flagged reading is reported but never compared: the whole point of the
  // anomaly flag is that we do not trust it enough to rank the user by it.
  const canCompare =
    hasEconomy &&
    !isAnomaly &&
    averageEfficiency !== null &&
    averageEfficiency !== undefined &&
    Number.isFinite(averageEfficiency) &&
    averageEfficiency > 0;

  const higherIsBetter = isHigherBetter(unitSystem);

  let deltaText: string | null = null;
  let deltaTone: "good" | "bad" | "neutral" = "neutral";
  // 1 = the reading sits above the average, -1 = below, 0 = level.
  let deltaDirection: 1 | 0 | -1 = 0;
  if (canCompare) {
    const diff = (efficiency as number) - (averageEfficiency as number);
    if (Math.abs(diff) < MEANINGFUL_DELTA) {
      deltaText = "Level with your usual";
    } else {
      deltaDirection = diff > 0 ? 1 : -1;
      deltaText = `${oneDp.format(Math.abs(diff))} ${
        diff > 0 ? "above" : "below"
      } your usual`;
      deltaTone = diff > 0 === higherIsBetter ? "good" : "bad";
    }
  }

  const deltaGlyph =
    deltaDirection === 1
      ? arrowUpGlyph
      : deltaDirection === -1
        ? arrowDownGlyph
        : arrowRightGlyph;

  const confirmDelete = useCallback(() => {
    swipeRef.current?.close();
    // confirmDestructive, not Alert.alert: Alert is a no-op on web, so
    // "Delete" on a fill-up did nothing at all in the browser build.
    confirmDestructive(
      "Delete fill-up",
      `Remove the ${dateText} entry of ${volumeText} for ${totalText}? Fuel economy is derived from the gaps between fill-ups, so removing this one changes the figures around it.`,
      "Delete",
      () => onDelete(fillUp.id),
    );
  }, [dateText, fillUp.id, onDelete, totalText, volumeText]);

  const openEditor = useCallback(() => {
    if (onEdit) onEdit(fillUp.id);
  }, [fillUp.id, onEdit]);

  const handleAccessibilityAction = useCallback(
    (event: { nativeEvent: { actionName: string } }) => {
      const action = event.nativeEvent.actionName;
      if (action === "delete") {
        confirmDelete();
        return;
      }
      if (action === "edit") openEditor();
    },
    [confirmDelete, openEditor],
  );

  const renderRightActions = useCallback(
    (
      _progress: unknown,
      _translation: unknown,
      methods: SwipeableMethods,
    ) => (
      <View style={styles.actions}>
        {onEdit ? (
          <SwipeAction
            label="Edit"
            glyph={pencilGlyph}
            background={theme.colors.info}
            foreground={theme.colors.onPrimary}
            minHeight={theme.platform.minTouch}
            onPress={() => {
              methods.close();
              onEdit(fillUp.id);
            }}
          />
        ) : null}
        <SwipeAction
          label="Delete"
          glyph={trashGlyph}
          background={theme.colors.bad}
          foreground={theme.colors.onPrimary}
          minHeight={theme.platform.minTouch}
          onPress={() => {
            methods.close();
            confirmDelete();
          }}
        />
      </View>
    ),
    [confirmDelete, fillUp.id, onEdit, theme.colors, theme.platform.minTouch],
  );

  const toneColor =
    deltaTone === "good"
      ? theme.colors.good
      : deltaTone === "bad"
        ? theme.colors.bad
        : theme.colors.textSecondary;

  // The whole row is announced as one sentence. Four disconnected numbers are
  // not a thing a screen reader can make sense of.
  const spokenParts = [
    dateText,
    isFullTank ? "Full tank" : "Partial fill",
    priceText === null ? volumeText : `${volumeText} at ${priceText}`,
    `total ${totalText}`,
    `odometer ${odometerText}`,
  ];
  if (hasEconomy) {
    spokenParts.push(
      `economy ${oneDp.format(efficiency as number)} ${efficiencyLabel(unitSystem)}`,
    );
  }
  if (deltaText) spokenParts.push(deltaText);
  // The spoken label carries the same flags the pill shows: a visible
  // "CHECK READING" that VoiceOver never mentions is a warning sighted users
  // get and blind users do not.
  if (suspicious) spokenParts.push("Check reading");
  if (odometerReset) spokenParts.push("Odometer reset");
  if (fillUp.station) spokenParts.push(`at ${fillUp.station}`);

  const rowBody = (
    <View
      style={[
        styles.rowInner,
        {
          gap: theme.space.md,
          paddingVertical: theme.space.md,
          paddingHorizontal: theme.space.lg,
        },
      ]}
    >
      <View style={[styles.rowMain, { gap: theme.space.xs }]}>
        <View style={[styles.titleRow, { gap: theme.space.sm }]}>
          <Txt variant="headline" numberOfLines={1} style={styles.title}>
            {dateText}
          </Txt>
          {isFullTank ? null : (
            <View
              style={[
                styles.pill,
                {
                  backgroundColor: theme.colors.fill,
                  paddingHorizontal: theme.space.sm,
                  paddingVertical: theme.space.xs,
                },
              ]}
            >
              <Txt variant="micro" color="textSecondary">
                PARTIAL
              </Txt>
            </View>
          )}
          {suspicious ? (
            <View
              style={[
                styles.pill,
                {
                  backgroundColor: theme.colors.fill,
                  paddingHorizontal: theme.space.sm,
                  paddingVertical: theme.space.xs,
                },
              ]}
            >
              <View style={[styles.pillRow, { gap: theme.space.xs }]}>
                <Icon name={alertGlyph} size={11} color={theme.colors.warning} />
                <Txt variant="micro" color="warning" style={styles.pillText}>
                  CHECK READING
                </Txt>
              </View>
            </View>
          ) : odometerReset ? (
            // Neutral, and without the warning icon: a reset is correct, so
            // this explains the missing economy figure instead of alarming.
            <View
              style={[
                styles.pill,
                {
                  backgroundColor: theme.colors.fill,
                  paddingHorizontal: theme.space.sm,
                  paddingVertical: theme.space.xs,
                },
              ]}
            >
              <Txt variant="micro" color="textSecondary" style={styles.pillText}>
                ODOMETER RESET
              </Txt>
            </View>
          ) : null}
        </View>

        <Txt
          variant="footnote"
          color="textSecondary"
          numberOfLines={1}
          style={styles.subtitle}
        >
          {priceText === null
            ? `${volumeText}  ·  ${odometerText}`
            : `${volumeText}  ·  ${priceText}  ·  ${odometerText}`}
        </Txt>

        {fillUp.station ? (
          <Txt
            variant="caption"
            color="textTertiary"
            numberOfLines={1}
            style={styles.station}
          >
            {fillUp.station}
          </Txt>
        ) : null}

        {hasEconomy ? (
          <View
            style={{ marginTop: theme.space.xs, gap: theme.space.xs }}
          >
            <Txt
              variant="footnote"
              color={suspicious ? "warning" : "text"}
              numberOfLines={1}
            >
              {oneDp.format(efficiency as number)} {efficiencyLabel(unitSystem)}
              {distance !== null ? `  ·  ${whole.format(distance)} ${distanceLabel(unitSystem)}` : ""}
            </Txt>
            {deltaText ? (
              <View style={[styles.deltaRow, { gap: theme.space.xs }]}>
                <Icon name={deltaGlyph} size={13} color={toneColor} />
                <Txt variant="caption" color="textSecondary" style={{ color: toneColor }}>
                  {deltaText}
                </Txt>
              </View>
            ) : null}
          </View>
        ) : (
          <Txt variant="caption" color="textTertiary" style={styles.note}>
            {odometerReset
              ? "Odometer reset — no economy figure for this interval"
              : isFullTank
                ? "No measurable interval since the last full tank"
                : "Partial fill — added to the next full tank"}
          </Txt>
        )}

        {fillUp.notes ? (
          <Txt
            variant="caption"
            color="textTertiary"
            numberOfLines={1}
            style={styles.note}
          >
            {fillUp.notes}
          </Txt>
        ) : null}
      </View>

      <View style={[styles.trailing, { gap: theme.space.xs }]}>
        <Txt variant="headline">{totalText}</Txt>
        <Txt variant="caption" color="textTertiary">
          total
        </Txt>
      </View>
    </View>
  );

  const accessibilityActions = [
    ...(onEdit
      ? [{ name: "edit" as const, label: "Edit fill-up" }]
      : []),
    { name: "delete" as const, label: "Delete fill-up" },
  ];

  return (
    <ReanimatedSwipeable
      ref={swipeRef}
      friction={2}
      rightThreshold={40}
      overshootRight={false}
      renderRightActions={renderRightActions}
      containerStyle={{ backgroundColor: theme.colors.surface }}
      childrenContainerStyle={[
        styles.children,
        first
          ? null
          : {
              borderTopWidth: theme.platform.hairlineWidth,
              borderTopColor: theme.colors.separator,
            },
      ]}
    >
      {onEdit ? (
        <Touchable
          onPress={openEditor}
          onLongPress={confirmDelete}
          scaleOnPress={false}
          haptic="none"
          accessibilityRole="button"
          accessibilityLabel={spokenParts.join(". ")}
          accessibilityHint="Opens this fill-up for editing."
          accessibilityActions={accessibilityActions}
          onAccessibilityAction={handleAccessibilityAction}
          style={[styles.rowTouch, { backgroundColor: theme.colors.surface }]}
        >
          {rowBody}
        </Touchable>
      ) : (
        <View
          accessible
          accessibilityRole="summary"
          accessibilityLabel={spokenParts.join(". ")}
          accessibilityHint="Long press, or swipe left, to delete this fill-up."
          accessibilityActions={accessibilityActions}
          onAccessibilityAction={handleAccessibilityAction}
          style={[styles.rowTouch, { backgroundColor: theme.colors.surface }]}
        >
          {rowBody}
        </View>
      )}
    </ReanimatedSwipeable>
  );
}

/**
 * Only non-spacing properties live here. Every gap, pad and inset comes from
 * `theme.space` at the render site, which is the only way to guarantee that
 * the same component cannot end up spaced one way on the Dashboard and
 * another in History — the bug that put these rows 20px apart in one place
 * and 10px apart in the other.
 */
const styles = StyleSheet.create({
  children: { flex: 1 },
  rowTouch: { width: "100%" },
  rowInner: { flexDirection: "row", alignItems: "flex-start" },
  rowMain: { flex: 1 },
  titleRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap" },
  title: { flexShrink: 1 },
  subtitle: { marginTop: 1 },
  station: { marginTop: 1 },
  note: { marginTop: 3 },
  pill: { borderRadius: 6 },
  pillRow: { flexDirection: "row", alignItems: "center" },
  pillText: { letterSpacing: 0.6 },
  deltaRow: { flexDirection: "row", alignItems: "center" },
  trailing: { alignItems: "flex-end" },
  actions: { flexDirection: "row", alignItems: "stretch" },
  action: { alignItems: "center", justifyContent: "center" },
});

/**
 * Memoised on a shallow prop compare. `entry` is a stable object for as long as
 * the derived chain is unchanged, so a parent re-render — a keystroke in a
 * search field, a theme change, a settings toggle — does not repaint a
 * thousand rows.
 */
const FillUpCard = memo(FillUpCardComponent);

export default FillUpCard;
