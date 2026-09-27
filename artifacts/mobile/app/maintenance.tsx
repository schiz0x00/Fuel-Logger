import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import React, { useRef, useState } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { KeyboardAwareScrollViewCompat } from "@/components/KeyboardAwareScrollViewCompat";
import { useSettings } from "@/context/SettingsContext";
import { useFuel } from "@/context/FuelContext";
import { useColors } from "@/hooks/useColors";
import { distanceLabel, convertDistance } from "@/utils/units";

const PRESET_NAMES = [
  "Oil Change",
  "Tire Rotation",
  "Air Filter",
  "Brake Inspection",
  "Coolant Flush",
  "Spark Plugs",
  "Transmission Service",
  "Battery Check",
];

const PRESET_INTERVALS: Record<string, number> = {
  imperial: 5000,
  metric: 8000,
};

export default function MaintenanceScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { addMaintenanceReminder, activeVehicleId, unitSystem } = useSettings();
  const { vehicleFillUps } = useFuel();

  const latestOdo =
    vehicleFillUps.length > 0
      ? Math.max(
          ...vehicleFillUps.map((f) =>
            convertDistance(f.odometer, f.unitSystem, unitSystem),
          ),
        )
      : 0;

  const [name, setName] = useState("");
  const [interval, setInterval] = useState(
    String(PRESET_INTERVALS[unitSystem] ?? 5000),
  );
  const [lastOdo, setLastOdo] = useState(
    latestOdo > 0 ? String(Math.round(latestOdo)) : "",
  );

  const intervalRef = useRef<TextInput>(null);
  const lastOdoRef = useRef<TextInput>(null);
  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;
  const distLbl = distanceLabel(unitSystem);

  function selectPreset(preset: string) {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setName(preset);
  }

  function handleSave() {
    const trimmedName = name.trim();
    if (!trimmedName) return;
    const intervalVal = parseFloat(interval);
    if (!intervalVal || intervalVal <= 0) return;
    const lastOdoVal = parseFloat(lastOdo) || latestOdo;

    if (!activeVehicleId) return;

    addMaintenanceReminder({
      vehicleId: activeVehicleId,
      name: trimmedName,
      intervalDistance: intervalVal,
      unitSystem,
      lastServiceOdometer: lastOdoVal,
    });

    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.back();
  }

  const canSave = name.trim().length > 0 && parseFloat(interval) > 0;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAwareScrollViewCompat
        bottomOffset={16}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.scroll,
          { paddingBottom: bottomPad + 24 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Icon */}
        <View style={[styles.iconWrap, { backgroundColor: colors.primary }]}>
          <Feather name="tool" size={28} color={colors.primaryForeground} />
        </View>

        {/* Quick-select presets */}
        <View style={styles.section}>
          <Text style={[styles.sectionLabel, { color: colors.foreground }]}>
            Service Type
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chips}
          >
            {PRESET_NAMES.map((p) => (
              <Pressable
                key={p}
                onPress={() => selectPreset(p)}
                style={({ pressed }) => [
                  styles.chip,
                  {
                    backgroundColor: name === p ? colors.primary : colors.card,
                    borderColor: name === p ? colors.primary : colors.border,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    {
                      color:
                        name === p
                          ? colors.primaryForeground
                          : colors.foreground,
                    },
                  ]}
                >
                  {p}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>

        {/* Name input */}
        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            Name *
          </Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="e.g. Oil Change"
            placeholderTextColor={colors.mutedForeground}
            returnKeyType="next"
            onSubmitEditing={() => intervalRef.current?.focus()}
            style={[
              styles.input,
              {
                backgroundColor: colors.input,
                borderColor: colors.border,
                color: colors.foreground,
              },
            ]}
            selectionColor={colors.primary}
          />
        </View>

        {/* Interval */}
        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            Remind every ({distLbl}) *
          </Text>
          <TextInput
            ref={intervalRef}
            value={interval}
            onChangeText={setInterval}
            placeholder={`e.g. ${PRESET_INTERVALS[unitSystem]}`}
            placeholderTextColor={colors.mutedForeground}
            keyboardType="numeric"
            returnKeyType="next"
            onSubmitEditing={() => lastOdoRef.current?.focus()}
            style={[
              styles.input,
              {
                backgroundColor: colors.input,
                borderColor: colors.border,
                color: colors.foreground,
              },
            ]}
            selectionColor={colors.primary}
          />
        </View>

        {/* Last service odometer */}
        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            Last service odometer ({distLbl})
          </Text>
          <Text style={[styles.fieldHint, { color: colors.mutedForeground }]}>
            Leave blank to start from current odometer (
            {latestOdo > 0 ? Math.round(latestOdo).toLocaleString() : "no data"}
            )
          </Text>
          <TextInput
            ref={lastOdoRef}
            value={lastOdo}
            onChangeText={setLastOdo}
            placeholder={latestOdo > 0 ? String(Math.round(latestOdo)) : "0"}
            placeholderTextColor={colors.mutedForeground}
            keyboardType="numeric"
            returnKeyType="done"
            style={[
              styles.input,
              {
                backgroundColor: colors.input,
                borderColor: colors.border,
                color: colors.foreground,
              },
            ]}
            selectionColor={colors.primary}
          />
        </View>

        <Pressable
          onPress={handleSave}
          disabled={!canSave}
          style={({ pressed }) => [
            styles.saveBtn,
            {
              backgroundColor: canSave ? colors.primary : colors.muted,
              opacity: pressed ? 0.85 : canSave ? 1 : 0.6,
            },
          ]}
        >
          <Feather
            name="check"
            size={18}
            color={canSave ? colors.primaryForeground : colors.mutedForeground}
          />
          <Text
            style={[
              styles.saveBtnText,
              {
                color: canSave
                  ? colors.primaryForeground
                  : colors.mutedForeground,
              },
            ]}
          >
            Add Reminder
          </Text>
        </Pressable>
      </KeyboardAwareScrollViewCompat>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 24, gap: 16 },
  iconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    marginBottom: 8,
  },
  section: { gap: 8 },
  sectionLabel: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  chips: {
    flexDirection: "row",
    gap: 8,
    paddingVertical: 2,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  field: { gap: 6 },
  label: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  fieldHint: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    lineHeight: 16,
    marginTop: -2,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    fontSize: 16,
    fontFamily: "Inter_400Regular",
  },
  saveBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: 16,
    borderRadius: 14,
    marginTop: 8,
  },
  saveBtnText: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
  },
});
