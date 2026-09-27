import { Feather } from "@expo/vector-icons";
import * as FileSystem from "expo-file-system/legacy";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
import React, { useState } from "react";
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useFuel } from "@/context/FuelContext";
import { useSettings, Vehicle, PersistedSettings } from "@/context/SettingsContext";
import { useColors } from "@/hooks/useColors";
import { parseBackup } from "@/utils/dataValidation";
import { UnitSystem } from "@/utils/units";
import { FuelType, FUEL_TYPE_OPTIONS, getFuelTypeOption } from "@/utils/co2";

function onDataError(e: unknown) {
  const msg = e instanceof Error ? e.message : "Something went wrong.";
  Alert.alert("Data Error", msg);
}

function UnitOption({
  label,
  sublabel,
  selected,
  onPress,
  colors,
}: {
  label: string;
  sublabel: string;
  selected: boolean;
  onPress: () => void;
  colors: ReturnType<typeof useColors>;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.unitOption,
        {
          backgroundColor: selected ? colors.primary : colors.card,
          borderColor: selected ? colors.primary : colors.border,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      <View style={styles.unitRadio}>
        {selected && (
          <Feather name="check" size={14} color={colors.primaryForeground} />
        )}
      </View>
      <View style={styles.unitText}>
        <Text
          style={[
            styles.unitLabel,
            {
              color: selected ? colors.primaryForeground : colors.foreground,
            },
          ]}
        >
          {label}
        </Text>
        <Text
          style={[
            styles.unitSub,
            {
              color: selected
                ? colors.primaryForeground
                : colors.mutedForeground,
              opacity: selected ? 0.75 : 1,
            },
          ]}
        >
          {sublabel}
        </Text>
      </View>
    </Pressable>
  );
}

function VehicleCard({
  vehicle,
  active,
  onSelect,
  onEdit,
  onDelete,
  onFuelChange,
  fuelExpanded,
  onToggleFuel,
  colors,
}: {
  vehicle: Vehicle;
  active: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onFuelChange: (ft: FuelType) => void;
  fuelExpanded: boolean;
  onToggleFuel: () => void;
  colors: ReturnType<typeof useColors>;
}) {
  function handleDelete() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert(
      "Delete Vehicle",
      `Remove "${vehicle.name}"? All fill-up history for this vehicle will remain but won't be shown.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: onDelete },
      ]
    );
  }

  const fuelOpt = getFuelTypeOption(vehicle.fuelType);

  return (
    <View
      style={[
        styles.vehicleCard,
        {
          backgroundColor: colors.card,
          borderColor: active ? colors.primary : colors.border,
          borderWidth: active ? 2 : 1,
        },
      ]}
    >
      {/* Main row */}
      <View style={styles.vehicleRow}>
        <Pressable
          onPress={onSelect}
          style={({ pressed }) => [
            styles.vehicleMain,
            { opacity: pressed ? 0.8 : 1 },
          ]}
        >
          <View
            style={[
              styles.vehicleIconWrap,
              { backgroundColor: active ? colors.primary : colors.muted },
            ]}
          >
            <Feather
              name="truck"
              size={18}
              color={active ? colors.primaryForeground : colors.mutedForeground}
            />
          </View>
          <View style={styles.vehicleInfo}>
            <Text style={[styles.vehicleName, { color: colors.foreground }]}>
              {vehicle.name}
            </Text>
            <View style={styles.vehicleSubRow}>
              <Text style={[styles.vehicleSub, { color: colors.mutedForeground }]}>
                {[vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(" ")}
              </Text>
              <Pressable
                onPress={onToggleFuel}
                hitSlop={6}
                style={({ pressed }) => [
                  styles.fuelBadge,
                  {
                    backgroundColor: fuelExpanded ? colors.primary : colors.muted,
                    opacity: pressed ? 0.7 : 1,
                  },
                ]}
              >
                <Text style={styles.fuelBadgeEmoji}>{fuelOpt.emoji}</Text>
                <Text
                  style={[
                    styles.fuelBadgeText,
                    { color: fuelExpanded ? colors.primaryForeground : colors.mutedForeground },
                  ]}
                >
                  {fuelOpt.label}
                </Text>
                <Feather
                  name={fuelExpanded ? "chevron-up" : "chevron-down"}
                  size={9}
                  color={fuelExpanded ? colors.primaryForeground : colors.mutedForeground}
                />
              </Pressable>
            </View>
          </View>
          {active && (
            <View style={[styles.activeBadge, { backgroundColor: colors.primary }]}>
              <Text style={[styles.activeBadgeText, { color: colors.primaryForeground }]}>
                Active
              </Text>
            </View>
          )}
        </Pressable>

        {/* Action buttons */}
        <View style={styles.vehicleActions}>
          <Pressable
            onPress={onEdit}
            style={({ pressed }) => [styles.actionBtn, { opacity: pressed ? 0.6 : 1 }]}
            hitSlop={8}
          >
            <Feather name="edit-2" size={15} color={colors.primary} />
          </Pressable>
          <Pressable
            onPress={handleDelete}
            style={({ pressed }) => [styles.actionBtn, { opacity: pressed ? 0.6 : 1 }]}
            hitSlop={8}
          >
            <Feather name="trash-2" size={15} color={colors.destructive} />
          </Pressable>
        </View>
      </View>

      {/* Inline fuel type picker */}
      {fuelExpanded && (
        <View style={[styles.fuelPicker, { borderTopColor: colors.border }]}>
          <Text style={[styles.fuelPickerLabel, { color: colors.mutedForeground }]}>
            Fuel type
          </Text>
          <View style={styles.fuelPickerRow}>
            {FUEL_TYPE_OPTIONS.map((opt) => {
              const sel = vehicle.fuelType === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    onFuelChange(opt.value);
                  }}
                  style={({ pressed }) => [
                    styles.fuelPickerChip,
                    {
                      backgroundColor: sel ? colors.primary : colors.muted,
                      borderColor: sel ? colors.primary : colors.border,
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <Text style={styles.fuelPickerEmoji}>{opt.emoji}</Text>
                  <Text
                    style={[
                      styles.fuelPickerChipText,
                      { color: sel ? colors.primaryForeground : colors.foreground },
                    ]}
                  >
                    {opt.label}
                  </Text>
                  {sel && (
                    <Feather name="check" size={11} color={colors.primaryForeground} />
                  )}
                </Pressable>
              );
            })}
          </View>
        </View>
      )}
    </View>
  );
}

function DaysBadge({
  days,
  selected,
  onPress,
  colors,
}: {
  days: number;
  selected: boolean;
  onPress: () => void;
  colors: ReturnType<typeof useColors>;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.daysBadge,
        {
          backgroundColor: selected ? colors.primary : colors.card,
          borderColor: selected ? colors.primary : colors.border,
          opacity: pressed ? 0.8 : 1,
        },
      ]}
    >
      <Text
        style={[
          styles.daysBadgeText,
          { color: selected ? colors.primaryForeground : colors.foreground },
        ]}
      >
        {days} {days === 1 ? "day" : "days"} before
      </Text>
    </Pressable>
  );
}

export default function SettingsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const {
    unitSystem,
    setUnitSystem,
    vehicles,
    activeVehicleId,
    setActiveVehicleId,
    deleteVehicle,
    updateVehicle,
    remindersEnabled,
    reminderDaysBefore,
    setRemindersEnabled,
    setReminderDaysBefore,
    monthlyBudget,
    setMonthlyBudget,
    colorScheme,
    setColorScheme,
    restoreSettings,
    maintenanceReminders,
    trips,
  } = useSettings();
  const { fillUps, restoreData } = useFuel();

  const [budgetInput, setBudgetInput] = useState(
    monthlyBudget !== null ? String(monthlyBudget) : ""
  );
  const [expandedFuelId, setExpandedFuelId] = useState<string | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importText, setImportText] = useState("");

  // NOTE: these run outside any try/catch on purpose. Hermes V1 — the engine
  // SDK 57 ships by default — cannot lower a try statement whose body
  // contains conditionals, logical operators or optional chaining, and the
  // whole bundle fails to build. Failure is handled with .then(onOk, onErr)
  // at the call site instead. Keep value blocks out of try bodies.
  async function runExport() {
    const backup = {
      version: 1,
      exportedAt: new Date().toISOString(),
      fillUps,
      settings: {
        unitSystem,
        vehicles,
        activeVehicleId,
        remindersEnabled,
        reminderDaysBefore,
        maintenanceReminders,
        trips,
        monthlyBudget,
        colorScheme,
      } as PersistedSettings,
    };
    const json = JSON.stringify(backup, null, 2);
    const dir = FileSystem.documentDirectory;
    if (!dir) throw new Error("No writable directory is available.");
    const uri = dir + "fuel-tracker-backup.json";
    await FileSystem.writeAsStringAsync(uri, json, {
      encoding: FileSystem.EncodingType.UTF8,
    });
    const canShare = await Sharing.isAvailableAsync();
    if (!canShare) {
      Alert.alert("Export Complete", `Backup saved to:\n${uri}`);
      return;
    }
    await Sharing.shareAsync(uri, {
      mimeType: "application/json",
      dialogTitle: "Save Fuel Logger Backup",
    });
  }

  function handleExport() {
    runExport().then(undefined, onDataError);
  }

  async function runImport() {
    const parsed = parseBackup(importText);
    if (!parsed) {
      Alert.alert(
        "Invalid Backup",
        "That text doesn't look like a valid Fuel Logger backup.",
      );
      return;
    }
    await restoreData(parsed.fillUps);
    if (parsed.settings) {
      await restoreSettings(parsed.settings);
    }
    setShowImportModal(false);
    setImportText("");
    Alert.alert("Import Successful", "Your data has been restored.");
  }

  function handleImport() {
    runImport().then(undefined, onDataError);
  }

  function handleBudgetBlur() {
    const val = parseFloat(budgetInput);
    if (budgetInput.trim() === "" || isNaN(val) || val <= 0) {
      setMonthlyBudget(null);
      setBudgetInput("");
    } else {
      setMonthlyBudget(val);
      setBudgetInput(val.toFixed(2));
    }
  }

  const topPad = Platform.OS === "web" ? 67 : insets.top;
  const isWeb = Platform.OS === "web";

  function handleUnitChange(u: UnitSystem) {
    if (u === unitSystem) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setUnitSystem(u);
  }

  function handleReminderToggle(v: boolean) {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setRemindersEnabled(v);
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          {
            paddingTop: topPad + 16,
            paddingBottom:
              Platform.OS === "web" ? 34 + 84 : insets.bottom + 84,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Appearance section */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
            Appearance
          </Text>
          <View style={[styles.schemeRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {(["light", "system", "dark"] as const).map((s) => {
              const label = s === "light" ? "Light" : s === "dark" ? "Dark" : "System";
              const icon: any = s === "light" ? "sun" : s === "dark" ? "moon" : "smartphone";
              const active = colorScheme === s;
              return (
                <Pressable
                  key={s}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    setColorScheme(s);
                  }}
                  style={({ pressed }) => [
                    styles.schemeOption,
                    {
                      backgroundColor: active ? colors.primary : "transparent",
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <Feather
                    name={icon}
                    size={14}
                    color={active ? colors.primaryForeground : colors.mutedForeground}
                  />
                  <Text
                    style={[
                      styles.schemeLabel,
                      { color: active ? colors.primaryForeground : colors.foreground },
                    ]}
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Units section */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
            Unit System
          </Text>
          <Text
            style={[styles.sectionNote, { color: colors.mutedForeground }]}
          >
            Changing units applies to new fill-ups. Existing data keeps its
            original units.
          </Text>
          <View style={styles.unitOptions}>
            <UnitOption
              label="Imperial"
              sublabel="miles · gallons · MPG"
              selected={unitSystem === "imperial"}
              onPress={() => handleUnitChange("imperial")}
              colors={colors}
            />
            <UnitOption
              label="Metric"
              sublabel="km · liters · L/100km"
              selected={unitSystem === "metric"}
              onPress={() => handleUnitChange("metric")}
              colors={colors}
            />
          </View>
        </View>

        {/* Reminders section */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
            Reminders
          </Text>

          {isWeb ? (
            <View
              style={[
                styles.webNote,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <Feather name="bell-off" size={16} color={colors.mutedForeground} />
              <Text style={[styles.webNoteText, { color: colors.mutedForeground }]}>
                Push notifications are available on the iOS and Android apps.
              </Text>
            </View>
          ) : (
            <>
              <View
                style={[
                  styles.toggleRow,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <View style={styles.toggleLeft}>
                  <Feather
                    name="bell"
                    size={18}
                    color={remindersEnabled ? colors.primary : colors.mutedForeground}
                  />
                  <View style={styles.toggleText}>
                    <Text style={[styles.toggleLabel, { color: colors.foreground }]}>
                      Fill-Up Reminders
                    </Text>
                    <Text style={[styles.toggleSub, { color: colors.mutedForeground }]}>
                      {remindersEnabled
                        ? "Notify me before my next fill-up"
                        : "Get notified when a fill-up is due"}
                    </Text>
                  </View>
                </View>
                <Switch
                  value={remindersEnabled}
                  onValueChange={handleReminderToggle}
                  trackColor={{ false: colors.border, true: colors.primary }}
                  thumbColor={colors.primaryForeground}
                />
              </View>

              {remindersEnabled && (
                <View style={styles.daysRow}>
                  <Text style={[styles.daysLabel, { color: colors.mutedForeground }]}>
                    Remind me
                  </Text>
                  <View style={styles.daysBadges}>
                    {[1, 2, 3].map((d) => (
                      <DaysBadge
                        key={d}
                        days={d}
                        selected={reminderDaysBefore === d}
                        onPress={() => {
                          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                          setReminderDaysBefore(d);
                        }}
                        colors={colors}
                      />
                    ))}
                  </View>
                </View>
              )}
            </>
          )}
        </View>

        {/* Budget section */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
            Monthly Budget
          </Text>
          <Text style={[styles.sectionNote, { color: colors.mutedForeground }]}>
            Set a spending target and track it from the Dashboard. Leave blank
            to disable.
          </Text>
          <View
            style={[
              styles.budgetRow,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.budgetCurrency, { color: colors.foreground }]}>
              $
            </Text>
            <TextInput
              value={budgetInput}
              onChangeText={setBudgetInput}
              onBlur={handleBudgetBlur}
              placeholder="e.g. 150.00"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="decimal-pad"
              returnKeyType="done"
              onSubmitEditing={handleBudgetBlur}
              style={[styles.budgetInput, { color: colors.foreground }]}
              selectionColor={colors.primary}
            />
            <Text style={[styles.budgetPer, { color: colors.mutedForeground }]}>
              / month
            </Text>
            {monthlyBudget !== null && (
              <Pressable
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  setMonthlyBudget(null);
                  setBudgetInput("");
                }}
                hitSlop={8}
              >
                <Feather name="x" size={16} color={colors.mutedForeground} />
              </Pressable>
            )}
          </View>
        </View>

        {/* Data section */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
            Data Backup
          </Text>
          <Text style={[styles.sectionNote, { color: colors.mutedForeground }]}>
            Export your fill-up history and settings as a JSON file, or restore from a previous backup.
          </Text>
          <Pressable
            onPress={handleExport}
            style={({ pressed }) => [
              styles.dataBtn,
              { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.8 : 1 },
            ]}
          >
            <Feather name="upload" size={16} color={colors.primary} />
            <Text style={[styles.dataBtnText, { color: colors.foreground }]}>Export Backup</Text>
          </Pressable>
          <Pressable
            onPress={() => setShowImportModal(true)}
            style={({ pressed }) => [
              styles.dataBtn,
              { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.8 : 1 },
            ]}
          >
            <Feather name="download" size={16} color={colors.primary} />
            <Text style={[styles.dataBtnText, { color: colors.foreground }]}>Import Backup</Text>
          </Pressable>
        </View>

        {/* Vehicles section */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
              My Vehicles
            </Text>
            <Pressable
              onPress={() => router.push("/vehicle")}
              style={({ pressed }) => [
                styles.addBtn,
                {
                  backgroundColor: colors.primary,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <Feather name="plus" size={14} color={colors.primaryForeground} />
              <Text
                style={[
                  styles.addBtnText,
                  { color: colors.primaryForeground },
                ]}
              >
                Add Vehicle
              </Text>
            </Pressable>
          </View>

          {vehicles.length === 0 ? (
            <View
              style={[
                styles.emptyVehicles,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <Feather name="truck" size={32} color={colors.mutedForeground} />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                No vehicles yet
              </Text>
              <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
                Add a vehicle to start tracking fuel
              </Text>
            </View>
          ) : (
            vehicles.map((v) => (
              <VehicleCard
                key={v.id}
                vehicle={v}
                active={v.id === activeVehicleId}
                fuelExpanded={expandedFuelId === v.id}
                onSelect={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  setActiveVehicleId(v.id);
                }}
                onEdit={() => router.push(`/vehicle?id=${v.id}`)}
                onDelete={() => deleteVehicle(v.id)}
                onFuelChange={(ft) => updateVehicle(v.id, { fuelType: ft })}
                onToggleFuel={() =>
                  setExpandedFuelId((prev) => (prev === v.id ? null : v.id))
                }
                colors={colors}
              />
            ))
          )}
        </View>
      </ScrollView>

      {/* Import Modal */}
      <Modal
        visible={showImportModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowImportModal(false)}
      >
        <View style={styles.importOverlay}>
          <View
            style={[
              styles.importCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.importTitle, { color: colors.foreground }]}>
              Import Backup
            </Text>
            <Text style={[styles.importDesc, { color: colors.mutedForeground }]}>
              Paste your JSON backup below. This will replace all current data.
            </Text>
            <TextInput
              value={importText}
              onChangeText={setImportText}
              placeholder="Paste JSON here…"
              placeholderTextColor={colors.mutedForeground}
              multiline
              autoCapitalize="none"
              autoCorrect={false}
              style={[
                styles.importInput,
                {
                  backgroundColor: colors.input,
                  borderColor: colors.border,
                  color: colors.foreground,
                },
              ]}
              selectionColor={colors.primary}
            />
            <View style={styles.importBtns}>
              <Pressable
                onPress={() => { setShowImportModal(false); setImportText(""); }}
                style={({ pressed }) => [
                  styles.importCancelBtn,
                  { borderColor: colors.border, opacity: pressed ? 0.8 : 1 },
                ]}
              >
                <Text style={[styles.importCancelText, { color: colors.mutedForeground }]}>
                  Cancel
                </Text>
              </Pressable>
              <Pressable
                onPress={handleImport}
                style={({ pressed }) => [
                  styles.importConfirmBtn,
                  { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 },
                ]}
              >
                <Text style={[styles.importConfirmText, { color: colors.primaryForeground }]}>
                  Import
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { paddingHorizontal: 16, gap: 24 },
  section: { gap: 12 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionTitle: {
    fontSize: 17,
    fontFamily: "Inter_600SemiBold",
  },
  sectionNote: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    lineHeight: 18,
    marginTop: -4,
  },
  budgetRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  budgetCurrency: {
    fontSize: 18,
    fontFamily: "Inter_600SemiBold",
    width: 14,
  },
  budgetInput: {
    flex: 1,
    fontSize: 18,
    fontFamily: "Inter_400Regular",
  },
  budgetPer: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
  },
  unitOptions: {
    flexDirection: "row",
    gap: 10,
  },
  unitOption: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
  },
  unitRadio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  unitText: { gap: 2 },
  unitLabel: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  unitSub: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
  },
  webNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 12,
    borderWidth: 1,
    padding: 14,
  },
  webNoteText: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    lineHeight: 18,
  },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  toggleLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  toggleText: { flex: 1, gap: 2 },
  toggleLabel: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  toggleSub: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  daysRow: {
    gap: 8,
  },
  daysLabel: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    paddingLeft: 2,
  },
  daysBadges: {
    flexDirection: "row",
    gap: 8,
  },
  daysBadge: {
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  daysBadgeText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  addBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  addBtnText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  vehicleCard: {
    borderRadius: 14,
    overflow: "hidden",
    flexDirection: "column",
  },
  vehicleRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  vehicleMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
  },
  vehicleActions: {
    flexDirection: "row",
    alignItems: "center",
    paddingRight: 8,
    gap: 0,
  },
  actionBtn: {
    paddingHorizontal: 10,
    paddingVertical: 20,
  },
  fuelPicker: {
    borderTopWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  fuelPickerLabel: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  fuelPickerRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  fuelPickerChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  fuelPickerEmoji: {
    fontSize: 14,
  },
  fuelPickerChipText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  vehicleIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  vehicleInfo: { flex: 1, gap: 4 },
  vehicleName: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  vehicleSubRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
  vehicleSub: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  fuelBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  fuelBadgeEmoji: {
    fontSize: 11,
  },
  fuelBadgeText: {
    fontSize: 10,
    fontFamily: "Inter_500Medium",
  },
  activeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  activeBadgeText: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  deleteBtn: {
    paddingHorizontal: 16,
    paddingVertical: 20,
  },
  emptyVehicles: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 32,
    alignItems: "center",
    gap: 10,
  },
  emptyTitle: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  emptyText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  schemeRow: {
    flexDirection: "row",
    borderRadius: 14,
    borderWidth: 1,
    overflow: "hidden",
    gap: 0,
  },
  schemeOption: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 8,
  },
  schemeLabel: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  dataBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
  },
  dataBtnText: {
    fontSize: 15,
    fontFamily: "Inter_500Medium",
  },
  importOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "flex-end",
    padding: 16,
    paddingBottom: 32,
  },
  importCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 24,
    gap: 14,
  },
  importTitle: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
  },
  importDesc: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    lineHeight: 18,
  },
  importInput: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    minHeight: 120,
    textAlignVertical: "top",
  },
  importBtns: {
    flexDirection: "row",
    gap: 10,
  },
  importCancelBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
  },
  importCancelText: {
    fontSize: 15,
    fontFamily: "Inter_500Medium",
  },
  importConfirmBtn: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
  },
  importConfirmText: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
});
