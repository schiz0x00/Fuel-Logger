import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import React from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";

import { MaintenanceReminder } from "@/context/SettingsContext";
import { useColors } from "@/hooks/useColors";
import { UnitSystem, distanceLabel } from "@/utils/units";
import {
  MaintenanceStatusInfo,
  getMaintenanceStatus,
  statusColor,
  statusLabel,
} from "@/utils/maintenance";

interface ReminderRowProps {
  reminder: MaintenanceReminder;
  info: MaintenanceStatusInfo;
  unitSystem: UnitSystem;
  onMarkDone: () => void;
  onDelete: () => void;
}

function ReminderRow({
  reminder,
  info,
  unitSystem,
  onMarkDone,
  onDelete,
}: ReminderRowProps) {
  const colors = useColors();
  const distLbl = distanceLabel(reminder.unitSystem);
  const sc = statusColor(info.status, colors.primary);

  function handleMarkDone() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert(
      "Mark as Done",
      `Record "${reminder.name}" as completed at the current odometer reading?`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Done", onPress: onMarkDone },
      ]
    );
  }

  function handleDelete() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert("Remove Reminder", `Delete the "${reminder.name}" reminder?`, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: onDelete },
    ]);
  }

  return (
    <View
      style={[
        styles.row,
        { borderBottomColor: colors.border },
      ]}
    >
      {/* Status bar on left edge */}
      <View style={[styles.statusBar, { backgroundColor: sc }]} />

      <View style={styles.rowContent}>
        {/* Name + status badge */}
        <View style={styles.nameRow}>
          <Text
            style={[styles.reminderName, { color: colors.foreground }]}
            numberOfLines={1}
          >
            {reminder.name}
          </Text>
          <View
            style={[styles.statusBadge, { backgroundColor: sc + "22" }]}
          >
            <Text style={[styles.statusText, { color: sc }]}>
              {statusLabel(info.status)}
            </Text>
          </View>
        </View>

        {/* Progress bar */}
        {info.percentUsed !== null && (
          <View style={[styles.progressTrack, { backgroundColor: colors.muted }]}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${Math.min(info.percentUsed, 100)}%` as `${number}%`,
                  backgroundColor: sc,
                },
              ]}
            />
          </View>
        )}

        {/* Detail line */}
        <Text style={[styles.detail, { color: colors.mutedForeground }]}>
          {info.status === "overdue"
            ? `${Math.abs(info.remaining ?? 0).toFixed(0)} ${distLbl} overdue`
            : info.status === "due_soon"
            ? `${(info.remaining ?? 0).toFixed(0)} ${distLbl} remaining`
            : info.remaining !== null
            ? `${(info.remaining ?? 0).toFixed(0)} ${distLbl} until due`
            : `Every ${reminder.intervalDistance.toLocaleString()} ${distLbl}`}
          {" · "}every {reminder.intervalDistance.toLocaleString()} {distLbl}
        </Text>
      </View>

      {/* Actions */}
      <View style={styles.actions}>
        <Pressable
          onPress={handleMarkDone}
          hitSlop={8}
          style={({ pressed }) => [
            styles.doneBtn,
            { backgroundColor: colors.primary + "18", opacity: pressed ? 0.6 : 1 },
          ]}
        >
          <Feather name="check" size={14} color={colors.primary} />
        </Pressable>
        <Pressable
          onPress={handleDelete}
          hitSlop={8}
          style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}
        >
          <Feather name="trash-2" size={14} color={colors.mutedForeground} />
        </Pressable>
      </View>
    </View>
  );
}

interface Props {
  reminders: MaintenanceReminder[];
  currentOdometer: number | null;
  currentOdoUnitSystem: UnitSystem;
  unitSystem: UnitSystem;
  onMarkDone: (id: string, odo: number) => void;
  onDelete: (id: string) => void;
}

export default function MaintenanceDueCard({
  reminders,
  currentOdometer,
  currentOdoUnitSystem,
  unitSystem,
  onMarkDone,
  onDelete,
}: Props) {
  const colors = useColors();
  const router = useRouter();

  const rows = reminders.map((r) => ({
    reminder: r,
    info: getMaintenanceStatus(r, currentOdometer, currentOdoUnitSystem),
  }));

  const overdueCount = rows.filter((r) => r.info.status === "overdue").length;
  const dueSoonCount = rows.filter((r) => r.info.status === "due_soon").length;

  const headerColor =
    overdueCount > 0
      ? "#ef4444"
      : dueSoonCount > 0
      ? "#f59e0b"
      : colors.primary;

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.card, borderColor: colors.border },
      ]}
    >
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Feather name="tool" size={16} color={headerColor} />
          <Text style={[styles.title, { color: colors.foreground }]}>
            Maintenance
          </Text>
          {(overdueCount > 0 || dueSoonCount > 0) && (
            <View
              style={[styles.alertBadge, { backgroundColor: headerColor + "22" }]}
            >
              <Text style={[styles.alertBadgeText, { color: headerColor }]}>
                {overdueCount > 0
                  ? `${overdueCount} overdue`
                  : `${dueSoonCount} due soon`}
              </Text>
            </View>
          )}
        </View>
        <Pressable
          onPress={() => router.push("/maintenance")}
          style={({ pressed }) => [
            styles.addBtn,
            { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <Feather name="plus" size={13} color={colors.primaryForeground} />
          <Text style={[styles.addBtnText, { color: colors.primaryForeground }]}>
            Add
          </Text>
        </Pressable>
      </View>

      {/* Rows */}
      {rows.length === 0 ? (
        <Pressable
          onPress={() => router.push("/maintenance")}
          style={({ pressed }) => [styles.empty, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Feather name="plus-circle" size={20} color={colors.mutedForeground} />
          <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
            Tap to add oil change, tire rotation, and more
          </Text>
        </Pressable>
      ) : (
        rows
          .sort((a, b) => {
            const order = { overdue: 0, due_soon: 1, unknown: 2, ok: 3 };
            return order[a.info.status] - order[b.info.status];
          })
          .map(({ reminder, info }) => (
            <ReminderRow
              key={reminder.id}
              reminder={reminder}
              info={info}
              unitSystem={unitSystem}
              onMarkDone={() =>
                currentOdometer !== null &&
                onMarkDone(reminder.id, currentOdometer)
              }
              onDelete={() => onDelete(reminder.id)}
            />
          ))
      )}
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
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
  },
  title: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  alertBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  alertBadgeText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  addBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  addBtnText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  empty: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingBottom: 14,
  },
  emptyText: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    lineHeight: 18,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    marginLeft: 14,
  },
  statusBar: {
    width: 3,
    alignSelf: "stretch",
    borderRadius: 2,
    marginRight: 10,
    marginVertical: 12,
  },
  rowContent: {
    flex: 1,
    gap: 5,
    paddingVertical: 12,
    paddingRight: 8,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  reminderName: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  statusBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  statusText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 2,
  },
  detail: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingRight: 12,
  },
  doneBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
});
