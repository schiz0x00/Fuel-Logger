import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import React, { useRef, useState } from "react";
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
import {
  FuelType,
  FUEL_TYPE_OPTIONS,
  DEFAULT_FUEL_TYPE,
} from "@/utils/co2";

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
  nextRef?: React.RefObject<TextInput>;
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
  const { addVehicle } = useSettings();

  const [name, setName] = useState("");
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [year, setYear] = useState("");
  const [fuelType, setFuelType] = useState<FuelType>(DEFAULT_FUEL_TYPE);

  const makeRef = useRef<TextInput>(null);
  const modelRef = useRef<TextInput>(null);
  const yearRef = useRef<TextInput>(null);

  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;

  function handleSave() {
    const trimmedName = name.trim();
    const trimmedMake = make.trim();
    const trimmedModel = model.trim();
    const trimmedYear = year.trim();

    if (!trimmedName) return;

    addVehicle({
      name: trimmedName || `${trimmedYear} ${trimmedMake} ${trimmedModel}`.trim(),
      make: trimmedMake,
      model: trimmedModel,
      year: trimmedYear,
      fuelType,
    });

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

        <InputField
          label="Vehicle Name *"
          value={name}
          onChange={setName}
          placeholder='e.g. "Daily Driver" or "Family SUV"'
          autoFocus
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
            Add Vehicle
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
  field: { gap: 6 },
  label: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  fuelNote: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: -2,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    fontSize: 16,
    fontFamily: "Inter_400Regular",
  },
  fuelGrid: {
    gap: 8,
    marginTop: 2,
  },
  fuelChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  fuelEmoji: {
    fontSize: 20,
  },
  fuelChipText: {
    flex: 1,
    gap: 1,
  },
  fuelChipLabel: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  fuelChipSub: {
    fontSize: 11,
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
