import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import React, { useState } from "react";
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

const PRESET_NAMES = [
  "Road Trip",
  "Commute",
  "Business Travel",
  "Vacation",
  "Weekend Getaway",
  "Cross-Country",
];

export default function TripScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { addTrip, activeVehicleId } = useSettings();

  const [name, setName] = useState("");
  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;

  function selectPreset(p: string) {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setName(p);
  }

  function handleSave() {
    const trimmed = name.trim();
    if (!trimmed || !activeVehicleId) return;
    addTrip({ vehicleId: activeVehicleId, name: trimmed });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.back();
  }

  const canSave = name.trim().length > 0 && !!activeVehicleId;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAwareScrollViewCompat
        bottomOffset={16}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.scroll, { paddingBottom: bottomPad + 24 }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.iconWrap, { backgroundColor: colors.primary }]}>
          <Feather name="map" size={28} color={colors.primaryForeground} />
        </View>

        <Text style={[styles.hint, { color: colors.mutedForeground }]}>
          Give this trip a name, then assign fill-ups to it when you log them.
        </Text>

        {/* Quick presets */}
        <View style={styles.section}>
          <Text style={[styles.sectionLabel, { color: colors.foreground }]}>
            Quick Names
          </Text>
          <View style={styles.presetGrid}>
            {PRESET_NAMES.map((p) => (
              <Pressable
                key={p}
                onPress={() => selectPreset(p)}
                style={({ pressed }) => [
                  styles.preset,
                  {
                    backgroundColor: name === p ? colors.primary : colors.card,
                    borderColor: name === p ? colors.primary : colors.border,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.presetText,
                    { color: name === p ? colors.primaryForeground : colors.foreground },
                  ]}
                >
                  {p}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* Name input */}
        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            Trip Name *
          </Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="e.g. Summer Road Trip"
            placeholderTextColor={colors.mutedForeground}
            returnKeyType="done"
            onSubmitEditing={handleSave}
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
            name="play"
            size={18}
            color={canSave ? colors.primaryForeground : colors.mutedForeground}
          />
          <Text
            style={[
              styles.saveBtnText,
              { color: canSave ? colors.primaryForeground : colors.mutedForeground },
            ]}
          >
            Start Trip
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
    marginBottom: 4,
  },
  hint: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 20,
  },
  section: { gap: 8 },
  sectionLabel: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  presetGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  preset: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
  },
  presetText: { fontSize: 13, fontFamily: "Inter_500Medium" },
  field: { gap: 6 },
  label: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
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
  saveBtnText: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
});
