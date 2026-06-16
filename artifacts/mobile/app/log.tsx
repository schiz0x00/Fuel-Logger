import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import React, { useRef, useState } from "react";
import {
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { KeyboardAwareScrollViewCompat } from "@/components/KeyboardAwareScrollViewCompat";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useFuel } from "@/context/FuelContext";
import { useColors } from "@/hooks/useColors";

interface Field {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  keyboardType: "numeric" | "decimal-pad" | "default";
  autoFocus?: boolean;
  hint?: string;
}

function InputField({
  label,
  value,
  onChange,
  placeholder,
  keyboardType,
  autoFocus,
  hint,
  nextRef,
}: Field & { nextRef?: React.RefObject<TextInput> }) {
  const colors = useColors();
  return (
    <View style={styles.fieldWrapper}>
      <Text style={[styles.fieldLabel, { color: colors.foreground }]}>
        {label}
      </Text>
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
      {hint ? (
        <Text style={[styles.hint, { color: colors.mutedForeground }]}>
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

export default function LogScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { addFillUp, fillUps } = useFuel();

  const [odometer, setOdometer] = useState("");
  const [gallons, setGallons] = useState("");
  const [pricePerGal, setPricePerGal] = useState("");
  const [totalCost, setTotalCost] = useState("");
  const [notes, setNotes] = useState("");
  const [totalEdited, setTotalEdited] = useState(false);

  const gallonsRef = useRef<TextInput>(null);
  const priceRef = useRef<TextInput>(null);
  const totalRef = useRef<TextInput>(null);
  const notesRef = useRef<TextInput>(null);

  function handleGallonsChange(v: string) {
    setGallons(v);
    if (!totalEdited) {
      const g = parseFloat(v);
      const p = parseFloat(pricePerGal);
      if (!isNaN(g) && !isNaN(p)) {
        setTotalCost((g * p).toFixed(2));
      }
    }
  }

  function handlePriceChange(v: string) {
    setPricePerGal(v);
    if (!totalEdited) {
      const g = parseFloat(gallons);
      const p = parseFloat(v);
      if (!isNaN(g) && !isNaN(p)) {
        setTotalCost((g * p).toFixed(2));
      }
    }
  }

  function handleTotalChange(v: string) {
    setTotalCost(v);
    setTotalEdited(true);
  }

  const lowestOdometer =
    fillUps.length > 0 ? Math.min(...fillUps.map((f) => f.odometer)) : null;

  function handleSave() {
    const odo = parseFloat(odometer);
    const gal = parseFloat(gallons);
    const ppg = parseFloat(pricePerGal);
    const cost = parseFloat(totalCost);

    if (isNaN(odo) || odo <= 0) {
      Alert.alert("Invalid odometer", "Please enter a valid odometer reading.");
      return;
    }
    if (isNaN(gal) || gal <= 0) {
      Alert.alert("Invalid gallons", "Please enter a valid gallons amount.");
      return;
    }
    if (isNaN(ppg) || ppg <= 0) {
      Alert.alert("Invalid price", "Please enter a valid price per gallon.");
      return;
    }
    const finalCost = isNaN(cost) ? gal * ppg : cost;

    addFillUp({
      date: new Date().toISOString(),
      odometer: odo,
      gallons: gal,
      pricePerGallon: ppg,
      totalCost: finalCost,
      notes: notes.trim(),
    });

    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.back();
  }

  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAwareScrollViewCompat
        bottomOffset={16}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.scroll, { paddingBottom: bottomPad + 24 }]}
        showsVerticalScrollIndicator={false}
      >
        {lowestOdometer !== null && (
          <View style={[styles.infoBanner, { backgroundColor: colors.accent }]}>
            <Feather name="info" size={14} color={colors.accentForeground} />
            <Text style={[styles.infoBannerText, { color: colors.accentForeground }]}>
              Last lowest odometer: {lowestOdometer.toLocaleString()} mi
            </Text>
          </View>
        )}

        <InputField
          label="Odometer (mi)"
          value={odometer}
          onChange={setOdometer}
          placeholder="e.g. 42500"
          keyboardType="numeric"
          autoFocus
          hint="Current reading on your dashboard"
          nextRef={gallonsRef}
        />

        <InputField
          label="Gallons Filled"
          value={gallons}
          onChange={handleGallonsChange}
          placeholder="e.g. 12.5"
          keyboardType="decimal-pad"
          nextRef={priceRef}
        />

        <InputField
          label="Price per Gallon ($)"
          value={pricePerGal}
          onChange={handlePriceChange}
          placeholder="e.g. 3.49"
          keyboardType="decimal-pad"
          nextRef={totalRef}
        />

        <InputField
          label="Total Cost ($)"
          value={totalCost}
          onChange={handleTotalChange}
          placeholder="Auto-calculated"
          keyboardType="decimal-pad"
          hint="Auto-calculated — edit to override"
          nextRef={notesRef}
        />

        <View style={styles.fieldWrapper}>
          <Text style={[styles.fieldLabel, { color: colors.foreground }]}>
            Notes (optional)
          </Text>
          <TextInput
            ref={notesRef}
            value={notes}
            onChangeText={setNotes}
            placeholder="Station, brand, observations…"
            placeholderTextColor={colors.mutedForeground}
            multiline
            style={[
              styles.input,
              styles.notesInput,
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
          style={({ pressed }) => [
            styles.saveBtn,
            { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <Feather name="check" size={18} color={colors.primaryForeground} />
          <Text style={[styles.saveBtnText, { color: colors.primaryForeground }]}>
            Save Fill-Up
          </Text>
        </Pressable>
      </KeyboardAwareScrollViewCompat>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 20, gap: 16 },
  infoBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 10,
  },
  infoBannerText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    flex: 1,
  },
  fieldWrapper: { gap: 6 },
  fieldLabel: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    fontSize: 16,
    fontFamily: "Inter_400Regular",
  },
  notesInput: {
    minHeight: 80,
    textAlignVertical: "top",
  },
  hint: {
    fontSize: 12,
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
