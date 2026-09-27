import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import React, { useRef, useState } from "react";
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { KeyboardAwareScrollViewCompat } from "@/components/KeyboardAwareScrollViewCompat";
import { useSettings, Trip } from "@/context/SettingsContext";
import { useFuel, FuelGrade } from "@/context/FuelContext";
import { useColors } from "@/hooks/useColors";
import {
  computeEfficiency,
  convertDistance,
  distanceLabel,
  efficiencyLabel,
  isHigherBetter,
  priceLabel,
  toMpg,
  volumeLabel,
} from "@/utils/units";

function InputField({
  label,
  value,
  onChange,
  placeholder,
  keyboardType,
  autoFocus,
  hint,
  nextRef,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  keyboardType: "numeric" | "decimal-pad" | "default";
  autoFocus?: boolean;
  hint?: string;
  nextRef?: React.RefObject<TextInput | null>;
}) {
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
  const { addFillUp, vehicleFillUps, stats } = useFuel();
  const { activeVehicle, unitSystem, trips, activeVehicleId } = useSettings();

  const [odometer, setOdometer] = useState("");
  const [volume, setVolume] = useState("");
  const [pricePerUnit, setPricePerUnit] = useState("");
  const [totalCost, setTotalCost] = useState("");
  const [notes, setNotes] = useState("");
  const [totalEdited, setTotalEdited] = useState(false);
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [station, setStation] = useState("");
  const [isPartial, setIsPartial] = useState(false);
  const [fuelGrade, setFuelGrade] = useState<FuelGrade | null>(null);

  const [showPBModal, setShowPBModal] = useState(false);
  const [pbValue, setPbValue] = useState<number | null>(null);
  const [prevBest, setPrevBest] = useState<number | null>(null);

  const volumeRef = useRef<TextInput>(null);
  const priceRef = useRef<TextInput>(null);
  const totalRef = useRef<TextInput>(null);
  const notesRef = useRef<TextInput>(null);

  const distLabel = distanceLabel(unitSystem);
  const volLabel = volumeLabel(unitSystem);
  const prLabel = priceLabel(unitSystem);
  const effLabel = efficiencyLabel(unitSystem);
  const higher = isHigherBetter(unitSystem);

  // Last fill-up by highest converted odometer
  const lastFillUp =
    vehicleFillUps.length > 0
      ? vehicleFillUps.reduce((best, f) => {
          const fOdo = convertDistance(f.odometer, f.unitSystem, unitSystem);
          const bestOdo = convertDistance(
            best.odometer,
            best.unitSystem,
            unitSystem,
          );
          return fOdo > bestOdo ? f : best;
        })
      : null;
  const lastOdo = lastFillUp
    ? convertDistance(lastFillUp.odometer, lastFillUp.unitSystem, unitSystem)
    : null;

  // Average gap between consecutive fill-ups (for gap warning).
  // Partial fill-ups don't reset the odometer and have null efficiency,
  // so exclude them and skip negative/near-zero deltas.
  const sortedByOdo = [...vehicleFillUps]
    .filter((f) => !f.isPartial)
    .sort(
      (a, b) =>
        convertDistance(a.odometer, a.unitSystem, unitSystem) -
        convertDistance(b.odometer, b.unitSystem, unitSystem),
    );
  const gaps = sortedByOdo
    .slice(1)
    .map((f, i) => {
      return (
        convertDistance(f.odometer, f.unitSystem, unitSystem) -
        convertDistance(
          sortedByOdo[i].odometer,
          sortedByOdo[i].unitSystem,
          unitSystem,
        )
      );
    })
    .filter((g) => g > 1);
  const avgGap =
    gaps.length > 0 ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null;

  const odoNum = parseFloat(odometer);
  const gapToLast =
    lastOdo !== null && !isNaN(odoNum) && odoNum > lastOdo
      ? odoNum - lastOdo
      : null;
  const showGapWarning =
    gapToLast !== null &&
    avgGap !== null &&
    avgGap > 0 &&
    gapToLast > avgGap * 1.6 &&
    gapToLast > (unitSystem === "imperial" ? 150 : 240);

  // Days since last fill-up
  const daysSinceLast =
    lastFillUp !== null
      ? Math.floor(
          (Date.now() - new Date(lastFillUp.date).getTime()) /
            (1000 * 60 * 60 * 24),
        )
      : null;

  function handleVolumeChange(v: string) {
    setVolume(v);
    if (!totalEdited) {
      const g = parseFloat(v);
      const p = parseFloat(pricePerUnit);
      if (!isNaN(g) && !isNaN(p)) setTotalCost((g * p).toFixed(2));
    }
  }

  function handlePriceChange(v: string) {
    setPricePerUnit(v);
    if (!totalEdited) {
      const g = parseFloat(volume);
      const p = parseFloat(v);
      if (!isNaN(g) && !isNaN(p)) setTotalCost((g * p).toFixed(2));
    }
  }

  function handleTotalChange(v: string) {
    setTotalCost(v);
    setTotalEdited(true);
  }

  function handleSave() {
    if (!activeVehicle) {
      Alert.alert("No Vehicle", "Please select a vehicle in Settings first.");
      return;
    }

    const odo = parseFloat(odometer);
    const vol = parseFloat(volume);
    const ppu = parseFloat(pricePerUnit);
    const cost = parseFloat(totalCost);

    if (isNaN(odo) || odo <= 0) {
      Alert.alert("Invalid odometer", "Please enter a valid odometer reading.");
      return;
    }
    if (isNaN(vol) || vol <= 0) {
      Alert.alert(
        "Invalid volume",
        `Please enter a valid amount in ${volLabel}.`,
      );
      return;
    }
    if (isNaN(ppu) || ppu <= 0) {
      Alert.alert("Invalid price", `Please enter a valid price ${prLabel}.`);
      return;
    }
    let finalCost = vol * ppu;
    if (isFinite(cost) && cost > 0) finalCost = cost;
    if (!isFinite(finalCost) || finalCost <= 0) {
      Alert.alert(
        "Invalid total cost",
        "Please enter a valid total cost, or leave it blank to auto-calculate.",
      );
      return;
    }

    // Compute expected efficiency to check for personal best
    const expectedEff =
      lastOdo !== null && odo > lastOdo
        ? computeEfficiency(odo, lastOdo, vol, unitSystem)
        : null;

    const isPB =
      !isPartial &&
      expectedEff !== null &&
      (stats.bestEfficiency === null ||
        (higher && expectedEff > stats.bestEfficiency) ||
        (!higher && expectedEff < stats.bestEfficiency));

    addFillUp({
      date: new Date().toISOString(),
      odometer: odo,
      volume: vol,
      pricePerUnit: ppu,
      totalCost: finalCost,
      notes: notes.trim(),
      tripId: selectedTripId ?? undefined,
      station: station.trim() || undefined,
      isPartial,
      fuelGrade: fuelGrade ?? undefined,
    });

    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    if (isPB && expectedEff !== null) {
      setPbValue(expectedEff);
      setPrevBest(stats.bestEfficiency);
      setShowPBModal(true);
    } else {
      router.back();
    }
  }

  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;

  if (!activeVehicle) {
    return (
      <View style={[styles.noVehicle, { backgroundColor: colors.background }]}>
        <Feather name="truck" size={40} color={colors.mutedForeground} />
        <Text style={[styles.noVehicleTitle, { color: colors.foreground }]}>
          No vehicle selected
        </Text>
        <Text style={[styles.noVehicleText, { color: colors.mutedForeground }]}>
          Go to Settings to add and select a vehicle first.
        </Text>
        <Pressable
          onPress={() => {
            router.back();
            router.push("/(tabs)/settings");
          }}
          style={[styles.settingsBtn, { backgroundColor: colors.primary }]}
        >
          <Text
            style={[
              styles.settingsBtnText,
              { color: colors.primaryForeground },
            ]}
          >
            Go to Settings
          </Text>
        </Pressable>
      </View>
    );
  }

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
        {/* Vehicle badge */}
        <View style={[styles.vehicleBadge, { backgroundColor: colors.accent }]}>
          <Feather name="truck" size={13} color={colors.accentForeground} />
          <Text
            style={[
              styles.vehicleBadgeText,
              { color: colors.accentForeground },
            ]}
          >
            {activeVehicle.year} {activeVehicle.make} {activeVehicle.model} —{" "}
            {effLabel}
          </Text>
        </View>

        {/* Last fill-up context */}
        {lastOdo !== null && (
          <View
            style={[
              styles.infoBanner,
              { backgroundColor: colors.muted, borderColor: colors.border },
            ]}
          >
            <Feather name="info" size={13} color={colors.mutedForeground} />
            <Text
              style={[styles.infoBannerText, { color: colors.mutedForeground }]}
            >
              Last reading: {lastOdo.toLocaleString()} {distLabel}
              {daysSinceLast !== null && daysSinceLast > 0
                ? ` · ${daysSinceLast}d ago`
                : daysSinceLast === 0
                  ? " · today"
                  : ""}
            </Text>
          </View>
        )}

        <InputField
          label={`Odometer (${distLabel})`}
          value={odometer}
          onChange={setOdometer}
          placeholder={unitSystem === "imperial" ? "e.g. 42500" : "e.g. 68400"}
          keyboardType="numeric"
          autoFocus
          hint="Current reading on your dashboard"
          nextRef={volumeRef}
        />

        {/* Odometer gap warning */}
        {showGapWarning && (
          <View
            style={[
              styles.warningBanner,
              { backgroundColor: "#F59E0B18", borderColor: "#F59E0B55" },
            ]}
          >
            <Text style={styles.warningIcon}>⚠️</Text>
            <Text style={[styles.warningText, { color: "#B45309" }]}>
              Large gap ({gapToLast!.toFixed(0)} {distLabel}) — did you miss a
              fill-up? Your average is {avgGap!.toFixed(0)} {distLabel}.
            </Text>
          </View>
        )}

        <InputField
          label={`Volume (${volLabel})`}
          value={volume}
          onChange={handleVolumeChange}
          placeholder={unitSystem === "imperial" ? "e.g. 12.5" : "e.g. 47.3"}
          keyboardType="decimal-pad"
          nextRef={priceRef}
        />

        <InputField
          label={`Price ${prLabel} ($)`}
          value={pricePerUnit}
          onChange={handlePriceChange}
          placeholder={unitSystem === "imperial" ? "e.g. 3.49" : "e.g. 1.52"}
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
            placeholder="Any observations…"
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

        <InputField
          label="Station (optional)"
          value={station}
          onChange={setStation}
          placeholder="e.g. Shell, Costco, BP"
          keyboardType="default"
        />

        {/* Fill type */}
        <View style={styles.fieldWrapper}>
          <Text style={[styles.fieldLabel, { color: colors.foreground }]}>
            Fill Type
          </Text>
          <View style={styles.chipRow}>
            {([false, true] as const).map((partial) => {
              const active = isPartial === partial;
              return (
                <Pressable
                  key={String(partial)}
                  onPress={() => setIsPartial(partial)}
                  style={[
                    styles.typeChip,
                    {
                      backgroundColor: active ? colors.primary : colors.card,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.typeChipText,
                      {
                        color: active
                          ? colors.primaryForeground
                          : colors.foreground,
                      },
                    ]}
                  >
                    {partial ? "Partial" : "Full Fill-Up"}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {isPartial && (
            <Text
              style={[styles.partialHint, { color: colors.mutedForeground }]}
            >
              Efficiency won't be calculated for partial fill-ups
            </Text>
          )}
        </View>

        {/* Fuel grade */}
        <View style={styles.fieldWrapper}>
          <Text style={[styles.fieldLabel, { color: colors.foreground }]}>
            Fuel Grade (optional)
          </Text>
          <View style={styles.chipRow}>
            {(["regular", "midgrade", "premium"] as FuelGrade[]).map((g) => {
              const gradeLabel: Record<FuelGrade, string> = {
                regular: "Regular",
                midgrade: "Midgrade",
                premium: "Premium",
                diesel: "Diesel",
                e85: "E85",
              };
              const active = fuelGrade === g;
              return (
                <Pressable
                  key={g}
                  onPress={() => setFuelGrade(active ? null : g)}
                  style={[
                    styles.typeChip,
                    {
                      backgroundColor: active ? colors.primary : colors.card,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.typeChipText,
                      {
                        color: active
                          ? colors.primaryForeground
                          : colors.foreground,
                      },
                    ]}
                  >
                    {gradeLabel[g]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Trip picker */}
        {(() => {
          const vehicleActiveTrips = trips.filter(
            (t) => t.vehicleId === activeVehicleId && !t.endedAt,
          );
          if (vehicleActiveTrips.length === 0) return null;
          return (
            <View style={styles.fieldWrapper}>
              <Text style={[styles.fieldLabel, { color: colors.foreground }]}>
                Trip (optional)
              </Text>
              <View style={styles.tripChips}>
                <Pressable
                  onPress={() => setSelectedTripId(null)}
                  style={[
                    styles.tripChip,
                    {
                      backgroundColor:
                        selectedTripId === null ? colors.primary : colors.card,
                      borderColor:
                        selectedTripId === null
                          ? colors.primary
                          : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.tripChipText,
                      {
                        color:
                          selectedTripId === null
                            ? colors.primaryForeground
                            : colors.foreground,
                      },
                    ]}
                  >
                    No Trip
                  </Text>
                </Pressable>
                {vehicleActiveTrips.map((t: Trip) => (
                  <Pressable
                    key={t.id}
                    onPress={() => setSelectedTripId(t.id)}
                    style={[
                      styles.tripChip,
                      {
                        backgroundColor:
                          selectedTripId === t.id
                            ? colors.primary
                            : colors.card,
                        borderColor:
                          selectedTripId === t.id
                            ? colors.primary
                            : colors.border,
                      },
                    ]}
                  >
                    <Feather
                      name="map"
                      size={12}
                      color={
                        selectedTripId === t.id
                          ? colors.primaryForeground
                          : colors.mutedForeground
                      }
                    />
                    <Text
                      style={[
                        styles.tripChipText,
                        {
                          color:
                            selectedTripId === t.id
                              ? colors.primaryForeground
                              : colors.foreground,
                        },
                      ]}
                      numberOfLines={1}
                    >
                      {t.name}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          );
        })()}

        <Pressable
          onPress={handleSave}
          style={({ pressed }) => [
            styles.saveBtn,
            {
              backgroundColor: colors.primary,
              opacity: pressed ? 0.85 : 1,
            },
          ]}
        >
          <Feather name="check" size={18} color={colors.primaryForeground} />
          <Text
            style={[styles.saveBtnText, { color: colors.primaryForeground }]}
          >
            Save Fill-Up
          </Text>
        </Pressable>
      </KeyboardAwareScrollViewCompat>

      {/* Personal Best Modal */}
      <Modal
        visible={showPBModal}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setShowPBModal(false);
          router.back();
        }}
      >
        <View style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Text style={styles.pbTrophy}>🏆</Text>
            <Text style={[styles.pbTitle, { color: colors.foreground }]}>
              New Personal Best!
            </Text>
            <Text style={[styles.pbValue, { color: colors.primary }]}>
              {pbValue?.toFixed(1)} {effLabel}
            </Text>
            {prevBest !== null && (
              <Text style={[styles.pbPrev, { color: colors.mutedForeground }]}>
                Previous best: {prevBest.toFixed(1)} {effLabel}
              </Text>
            )}
            <Pressable
              onPress={() => {
                Haptics.notificationAsync(
                  Haptics.NotificationFeedbackType.Success,
                );
                setShowPBModal(false);
                router.back();
              }}
              style={[styles.pbBtn, { backgroundColor: colors.primary }]}
            >
              <Text
                style={[styles.pbBtnText, { color: colors.primaryForeground }]}
              >
                Continue
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 20, gap: 16 },
  noVehicle: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 40,
    gap: 12,
  },
  noVehicleTitle: {
    fontSize: 18,
    fontFamily: "Inter_600SemiBold",
  },
  noVehicleText: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 20,
  },
  settingsBtn: {
    marginTop: 8,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 12,
  },
  settingsBtnText: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  vehicleBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    padding: 10,
    borderRadius: 10,
  },
  vehicleBadgeText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    flex: 1,
  },
  infoBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  infoBannerText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    flex: 1,
  },
  warningBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginTop: -8,
  },
  warningIcon: {
    fontSize: 14,
    lineHeight: 20,
  },
  warningText: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    lineHeight: 18,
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
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  typeChip: {
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  typeChipText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  partialHint: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
    lineHeight: 16,
  },
  tripChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  tripChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    maxWidth: "100%",
  },
  tripChipText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    flexShrink: 1,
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
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
  },
  modalCard: {
    width: "100%",
    borderRadius: 24,
    borderWidth: 1,
    padding: 32,
    alignItems: "center",
    gap: 10,
  },
  pbTrophy: {
    fontSize: 56,
    marginBottom: 4,
  },
  pbTitle: {
    fontSize: 22,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  pbValue: {
    fontSize: 40,
    fontFamily: "Inter_700Bold",
    marginVertical: 4,
  },
  pbPrev: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
  },
  pbBtn: {
    marginTop: 16,
    paddingHorizontal: 40,
    paddingVertical: 14,
    borderRadius: 14,
    width: "100%",
    alignItems: "center",
  },
  pbBtnText: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
  },
});
