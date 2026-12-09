import { useFocusEffect } from "expo-router";
import React, { memo, useCallback, useMemo, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { confirmAction, confirmDestructive } from "@/utils/confirm";

import { Icon, InsetGroup, SectionHeader, Touchable, Txt } from "@/components/ui";
import { useTheme } from "@/theme";
import type { MaintenanceReminder } from "@/types";
import {
  type DueService,
  evaluateReminders,
  parseIsoDate,
} from "@/utils/analytics";
import { isSameLocalDay } from "@/utils/displayRules";
import { distanceLabel, convertDistance, type UnitSystem } from "@/utils/units";

/**
 * Service, only when there is something to say.
 *
 * A card that reads "nothing due" every time you open the app is not
 * information, it is furniture: it trains you to skip past it, so the one week
 * it does matter, you skip past it too. This returns `null` unless at least
 * one reminder is overdue or coming due, and each row carries a one-tap
 * "Log service" so the card is an action and not an announcement.
 *
 * "Log service" records the service at the current odometer and resets the
 * interval in one step — that is `completeMaintenance` on the settings
 * context, and it is why logging from here cannot leave a reminder stranded.
 */

export interface MaintenanceDueCardProps {
  reminders: MaintenanceReminder[];
  /** The vehicle's latest odometer reading, already in `currentOdometerUnit`. */
  currentOdometer: number | null;
  currentOdometerUnit: UnitSystem;
  /** Records the service and resets the interval. */
  onLogService: (reminder: MaintenanceReminder, odometer: number) => void;
  onDelete: (id: string) => void;
  /** Opens the full service tracker. Omit to hide the footer. */
  onViewAll?: () => void;
}

const whole = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });

const DUE_DATE = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
});

/** The calendar due date, read as the local calendar date it was stored as. */
function formatDueDate(iso: string): string {
  const d = parseIsoDate(iso);
  return d ? DUE_DATE.format(d) : iso;
}

const checkGlyph = Platform.select({ ios: "checkmark", default: "check" });
const trashGlyph = Platform.select({ ios: "trash", default: "trash-2" });
const toolGlyph = Platform.select({ ios: "wrench.adjustable", default: "tool" });
const alertGlyph = Platform.select({
  ios: "exclamationmark.triangle",
  default: "alert-triangle",
});

/** Overdue first, then closest to due, then everything else. */
const STATUS_ORDER: Record<DueService["status"], number> = {
  overdue: 0,
  due_soon: 1,
  unknown: 2,
  ok: 3,
};

function detailText(service: DueService): string {
  const dist = distanceLabel(service.unitSystem);
  const interval = `${whole.format(service.intervalDistance)} ${dist}`;

  // When the calendar trigger is the one that fired, say so — with the
  // date — rather than showing a distance figure for an item that is
  // due by date. The spoken label is built from this same text, so what
  // is read aloud stays in step with what is shown.
  if (
    service.dueBy === "calendar" &&
    service.daysUntilDue !== null &&
    service.nextDueDate !== null
  ) {
    const days = service.daysUntilDue;
    const date = formatDueDate(service.nextDueDate);
    if (days < 0) {
      const overdue = Math.abs(days);
      return `${whole.format(overdue)} ${overdue === 1 ? "day" : "days"} past due by date (${date}) · every ${interval}`;
    }
    if (days === 0) return `Due today by date (${date}) · every ${interval}`;
    return `Due in ${whole.format(days)} ${days === 1 ? "day" : "days"} by date (${date}) · every ${interval}`;
  }

  if (service.remaining === null) return `Every ${interval}`;

  const remaining = Math.abs(service.remaining);
  if (service.status === "overdue") {
    return `${whole.format(remaining)} ${dist} overdue · every ${interval}`;
  }
  if (service.status === "due_soon") {
    return `${whole.format(remaining)} ${dist} left · every ${interval}`;
  }
  return `${whole.format(remaining)} ${dist} until due · every ${interval}`;
}

function MaintenanceDueCardComponent({
  reminders,
  currentOdometer,
  currentOdometerUnit,
  onLogService,
  onDelete,
  onViewAll,
}: MaintenanceDueCardProps) {
  const theme = useTheme();

  // The reference time for the calendar trigger. Captured at mount, then
  // refreshed when the screen gains focus — but only when the local
  // calendar day has turned over: the dashboard stays mounted, so a
  // mount-only instant left "due in 1 day by date" frozen until restart,
  // while swapping the timestamp within a day would invalidate every
  // memo keyed on it for no change in any answer.
  const [now, setNow] = useState(() => Date.now());
  useFocusEffect(
    useCallback(() => {
      const candidate = Date.now();
      setNow((prev) => (isSameLocalDay(prev, candidate) ? prev : candidate));
    }, []),
  );

  // The unit the odometer arrives in. evaluateReminders converts into each
  // reminder's own unit system, so a metric odometer checked against a
  // reminder entered in miles still produces miles.
  const services = useMemo(
    () =>
      evaluateReminders(reminders, currentOdometer, currentOdometerUnit, now),
    [reminders, currentOdometer, currentOdometerUnit, now],
  );

  const due = useMemo(
    () =>
      services
        .filter((s) => s.status === "overdue" || s.status === "due_soon")
        .sort((a, b) => {
          const byStatus = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
          if (byStatus !== 0) return byStatus;
          return (a.remaining ?? 0) - (b.remaining ?? 0);
        }),
    [services],
  );

  const overdueCount = due.filter((s) => s.status === "overdue").length;
  const handleViewAll = useCallback(() => {
    if (onViewAll) onViewAll();
  }, [onViewAll]);

  // Nothing due, nothing to say. The full list still lives one tap away on the
  // dashboard's quick actions and in the maintenance screen.
  if (due.length === 0) return null;

  const heading =
    overdueCount > 0
      ? overdueCount === 1
        ? "1 service overdue"
        : `${overdueCount} services overdue`
      : due.length === 1
        ? "1 service coming due"
        : `${due.length} services coming due`;

  return (
    <View>
      <SectionHeader
        title={heading}
        action={
          <Touchable
            onPress={handleViewAll}
            scaleOnPress={false}
            haptic="light"
            accessibilityRole="button"
            accessibilityLabel="All service reminders"
            accessibilityHint="Opens the service tracker to add or edit reminders"
            style={{ minHeight: theme.platform.minTouch, justifyContent: "center" }}
          >
            <Txt variant="callout" color="primary">
              See all
            </Txt>
          </Touchable>
        }
      />
      <InsetGroup>
        {due.map((service, index) => (
          <DueRow
            key={service.id}
            service={service}
            first={index === 0}
            odometer={currentOdometer}
            odometerUnit={currentOdometerUnit}
            onLogService={onLogService}
            onDelete={onDelete}
          />
        ))}
      </InsetGroup>
    </View>
  );
}

function DueRow({
  service,
  first,
  odometer,
  odometerUnit,
  onLogService,
  onDelete,
}: {
  service: DueService;
  first: boolean;
  /** The vehicle's latest odometer, in `odometerUnit`. */
  odometer: number | null;
  odometerUnit: UnitSystem;
  onLogService: (reminder: MaintenanceReminder, odometer: number) => void;
  onDelete: (id: string) => void;
}) {
  const theme = useTheme();
  const overdue = service.status === "overdue";
  const tone = overdue ? theme.colors.bad : theme.colors.warning;
  const detail = detailText(service);

  const handleLog = useCallback(() => {
    if (odometer === null) return;
    // The reminder is denominated in ITS OWN unit system — `lastServiceOdometer`
    // and `intervalDistance` are both stored that way — while the odometer
    // arriving here is in the app's display unit system. Converting once, here,
    // is what keeps a metric reminder from recording "3,100 miles" when the
    // car has actually done 3,100 km: off by 1.609x on every metric reminder
    // opened under an imperial setting, and permanent.
    const inReminderUnits = convertDistance(
      odometer,
      odometerUnit,
      service.unitSystem,
    );
    // confirmAction, not Alert.alert: Alert is a no-op on web, so
    // "Log service" did nothing at all in the browser build.
    confirmAction(
      `Log "${service.name}"`,
      `Record this service as done today at ${whole.format(
        inReminderUnits,
      )} ${distanceLabel(service.unitSystem)}? The reminder resets from there.`,
      "Log service",
      () => onLogService(service, inReminderUnits),
    );
  }, [odometer, odometerUnit, onLogService, service]);

  const handleDelete = useCallback(() => {
    // confirmDestructive, not Alert.alert: Alert is a no-op on web.
    confirmDestructive(
      "Remove reminder",
      `Stop tracking "${service.name}"? The service history is kept.`,
      "Delete",
      () => onDelete(service.id),
    );
  }, [onDelete, service.id, service.name]);

  const spoken = `${service.name}. ${overdue ? "Overdue." : "Due soon."} ${detail}.`;

  return (
    <View
      style={[
        styles.row,
        {
          gap: theme.space.md,
          paddingVertical: theme.space.lg,
          paddingRight: theme.space.md,
        },
        first
          ? null
          : {
              borderTopWidth: theme.platform.hairlineWidth,
              borderTopColor: theme.colors.separator,
            },
      ]}
    >
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.rail,
          { backgroundColor: tone, marginLeft: theme.space.lg },
        ]}
      />

      <View
        style={[styles.body, { gap: theme.space.xs }]}
        accessible
        accessibilityRole="summary"
        accessibilityLabel={spoken}
      >
        <View style={[styles.titleRow, { gap: theme.space.sm }]}>
          <Icon name={overdue ? alertGlyph : toolGlyph} size={16} color={tone} />
          <Txt variant="headline" numberOfLines={1} style={styles.title}>
            {service.name}
          </Txt>
        </View>
        <Txt variant="caption" color="textSecondary">
          {detail}
        </Txt>
        {service.percentUsed !== null ? (
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.track,
              {
                backgroundColor: theme.colors.fill,
                marginTop: theme.space.xs,
              },
            ]}
          >
            <View
              style={[
                styles.trackFill,
                {
                  width: `${Math.min(service.percentUsed, 100)}%`,
                  backgroundColor: tone,
                },
              ]}
            />
          </View>
        ) : null}
      </View>

      <View style={[styles.actions, { gap: theme.space.xs }]}>
        <Touchable
          onPress={handleLog}
          disabled={odometer === null}
          scaleOnPress={false}
          haptic="medium"
          // The button carries a status fill, so the press is a slight dim of
          // that fill rather than a repaint — there is no darker red or orange
          // role to step to, and neutral grey over a status colour reads as a
          // different state, not a pressed one.
          pressedBackgroundColor={tone}
          accessibilityRole="button"
          accessibilityLabel={`Log ${service.name} as done`}
          accessibilityHint="Records the service at the current odometer and resets the interval"
          accessibilityState={{ disabled: odometer === null }}
          style={[
            styles.logButton,
            {
              minHeight: theme.platform.minTouch,
              backgroundColor: tone,
              borderRadius: theme.platform.controlRadius,
              opacity: odometer === null ? 0.4 : 1,
              gap: theme.space.xs,
              paddingHorizontal: theme.space.md,
              paddingVertical: theme.space.sm,
            },
          ]}
        >
          <Icon name={checkGlyph} size={16} color={theme.colors.onPrimary} />
          <Txt variant="caption" style={{ color: theme.colors.onPrimary }}>
            Log service
          </Txt>
        </Touchable>

        <Touchable
          onPress={handleDelete}
          scaleOnPress={false}
          haptic="light"
          accessibilityRole="button"
          accessibilityLabel={`Delete the ${service.name} reminder`}
          accessibilityHint="Stops tracking this service. Past services are kept."
          style={{
            minHeight: theme.platform.minTouch,
            minWidth: theme.platform.minTouch,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name={trashGlyph} size={16} color={theme.colors.textTertiary} />
        </Touchable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({

  row: { flexDirection: "row", alignItems: "center" },
  rail: {
    width: 3,
    alignSelf: "stretch",
    borderRadius: 2,
  },
  body: { flex: 1 },
  titleRow: { flexDirection: "row", alignItems: "center" },
  title: { flexShrink: 1 },
  track: { height: 3, borderRadius: 2, overflow: "hidden" },
  trackFill: { height: 3, borderRadius: 2 },
  actions: { flexDirection: "row", alignItems: "center" },
  logButton: { flexDirection: "row", alignItems: "center" },
});

export default memo(MaintenanceDueCardComponent);
