import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { KeyboardAwareScrollViewCompat } from "@/components/KeyboardAwareScrollViewCompat";
import { useSettings } from "@/context/SettingsContext";
import { useColors } from "@/hooks/useColors";
import { FuelType, FUEL_TYPE_OPTIONS, DEFAULT_FUEL_TYPE } from "@/utils/co2";
import { UnitSystem } from "@/utils/units";

function InputField({
  label,
  value,
  onChange,
  placeholder,
  autoFocus,
  nextRef,
  keyboardType = "default",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  autoFocus?: boolean;
  nextRef?: React.RefObject<TextInput | null>;
  keyboardType?: "default" | "numeric";
}) {
  const colors = useColors();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
      <TextInput
        autoFocus={autoFocus}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.mutedForeground}
        keyboardType={keyboardType}
        returnKeyType={nextRef ? "next" : "done"}
        onSubmitEditing={() => nextRef?.current?.focus()}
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
  );
}

export default function VehicleScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { addVehicle, updateVehicle, vehicles, unitSystem } = useSettings();
  const { id } = useLocalSearchParams<{ id?: string }>();

  const existingVehicle = id
    ? (vehicles.find((v) => v.id === id) ?? null)
    : null;
  const isEditing = existingVehicle !== null;

  const [name, setName] = useState(existingVehicle?.name ?? "");
  const [make, setMake] = useState(existingVehicle?.make ?? "");
  const [model, setModel] = useState(existingVehicle?.model ?? "");
  const [year, setYear] = useState(existingVehicle?.year ?? "");
  const [fuelType, setFuelType] = useState<FuelType>(
    existingVehicle?.fuelType ?? DEFAULT_FUEL_TYPE,
  );
  const [tankSizeStr, setTankSizeStr] = useState(
    existingVehicle?.tankSize?.toString() ?? "",
  );
  const [tankSizeUnit, setTankSizeUnit] = useState<UnitSystem>(
    existingVehicle?.tankSizeUnit ?? unitSystem,
  );

  useEffect(() => {
    setName(existingVehicle?.name ?? "");
    setMake(existingVehicle?.make ?? "");
    setModel(existingVehicle?.model ?? "");
    setYear(existingVehicle?.year ?? "");
    setFuelType(existingVehicle?.fuelType ?? DEFAULT_FUEL_TYPE);
    setTankSizeStr(existingVehicle?.tankSize?.toString() ?? "");
    setTankSizeUnit(existingVehicle?.tankSizeUnit ?? unitSystem);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, existingVehicle?.id]);

  const makeRef = useRef<TextInput>(null);
  const modelRef = useRef<TextInput>(null);
  const yearRef = useRef<TextInput>(null);

  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;

  function handleSave() {
    const trimmedName = name.trim();
    if (!trimmedName) return;

    const tankSizeNum = parseFloat(tankSizeStr);
    const tankData =
      !isNaN(tankSizeNum) && tankSizeNum > 0
        ? { tankSize: tankSizeNum, tankSizeUnit: tankSizeUnit }
        : { tankSize: undefined, tankSizeUnit: undefined };

    if (isEditing && existingVehicle) {
      updateVehicle(existingVehicle.id, {
        name: trimmedName,
        make: make.trim(),
        model: model.trim(),
        year: year.trim(),
        fuelType,
        ...tankData,
      });
    } else {
      addVehicle({
        name: trimmedName,
        make: make.trim(),
        model: model.trim(),
        year: year.trim(),
        fuelType,
        ...tankData,
      });
    }

    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.back();
  }

  const canSave = name.trim().length > 0;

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
        <View style={[styles.iconWrap, { backgroundColor: colors.primary }]}>
          <Feather name="truck" size={28} color={colors.primaryForeground} />
        </View>

        {isEditing && (
          <View
            style={[
              styles.editBanner,
              { backgroundColor: colors.muted, borderColor: colors.border },
            ]}
          >
            <Feather name="edit-2" size={14} color={colors.mutedForeground} />
            <Text
              style={[styles.editBannerText, { color: colors.mutedForeground }]}
            >
              Editing "{existingVehicle!.name}"
            </Text>
          </View>
        )}

        <InputField
          label="Vehicle Name *"
          value={name}
          onChange={setName}
          placeholder='e.g. "Daily Driver" or "Family SUV"'
          autoFocus={!isEditing}
          nextRef={makeRef}
        />
        <InputField
          label="Make"
          value={make}
          onChange={setMake}
          placeholder="e.g. Toyota"
          nextRef={modelRef}
        />
        <InputField
          label="Model"
          value={model}
          onChange={setModel}
          placeholder="e.g. Camry"
          nextRef={yearRef}
        />
        <InputField
          label="Year"
          value={year}
          onChange={setYear}
          placeholder="e.g. 2021"
          keyboardType="numeric"
        />
        <InputField
          label={`Tank Size (${tankSizeUnit === "imperial" ? "gallons" : "liters"}) — optional`}
          value={tankSizeStr}
          onChange={setTankSizeStr}
          placeholder={tankSizeUnit === "imperial" ? "e.g. 14.5" : "e.g. 55"}
          keyboardType="numeric"
        />

        {/* Fuel Type Picker */}
        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            Fuel Type
          </Text>
          <Text style={[styles.fuelNote, { color: colors.mutedForeground }]}>
            Used for CO₂ emission estimates
          </Text>
          <View style={styles.fuelGrid}>
            {FUEL_TYPE_OPTIONS.map((opt) => {
              const selected = fuelType === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    setFuelType(opt.value);
                  }}
                  style={({ pressed }) => [
                    styles.fuelChip,
                    {
                      backgroundColor: selected ? colors.primary : colors.card,
                      borderColor: selected ? colors.primary : colors.border,
                      opacity: pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  <Text style={styles.fuelEmoji}>{opt.emoji}</Text>
                  <View style={styles.fuelChipText}>
                    <Text
                      style={[
                        styles.fuelChipLabel,
                        {
                          color: selected
                            ? colors.primaryForeground
                            : colors.foreground,
                        },
                      ]}
                    >
                      {opt.label}
                    </Text>
                    <Text
                      style={[
                        styles.fuelChipSub,
                        {
                          color: selected
                            ? colors.primaryForeground
                            : colors.mutedForeground,
                          opacity: selected ? 0.8 : 1,
                        },
                      ]}
                    >
                      {opt.sublabel}
                    </Text>
                  </View>
                  {selected && (
                    <Feather
                      name="check"
                      size={14}
                      color={colors.primaryForeground}
                    />
                  )}
                </Pressable>
              );
            })}
          </View>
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
            name={isEditing ? "save" : "check"}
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
            {isEditing ? "Save Changes" : "Add Vehicle"}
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
  editBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  editBannerText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    fontStyle: "italic",
  },
  field: { gap: 6 },
  label: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  fuelNote: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: -2 },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    fontSize: 16,
    fontFamily: "Inter_400Regular",
  },
  fuelGrid: { gap: 8, marginTop: 2 },
  fuelChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  fuelEmoji: { fontSize: 20 },
  fuelChipText: { flex: 1, gap: 1 },
  fuelChipLabel: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  fuelChipSub: { fontSize: 11, fontFamily: "Inter_400Regular" },
  saveBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: 16,
    borderRadius: 14,
    marginTop: 8,
  },
  saveBtnText: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
});
