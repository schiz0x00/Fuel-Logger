import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import React from "react";
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useSettings, Vehicle } from "@/context/SettingsContext";
import { useColors } from "@/hooks/useColors";
import { UnitSystem } from "@/utils/units";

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
  onDelete,
  colors,
}: {
  vehicle: Vehicle;
  active: boolean;
  onSelect: () => void;
  onDelete: () => void;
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
            {
              backgroundColor: active ? colors.primary : colors.muted,
            },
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
          <Text
            style={[styles.vehicleSub, { color: colors.mutedForeground }]}
          >
            {vehicle.year} {vehicle.make} {vehicle.model}
          </Text>
        </View>
        {active && (
          <View
            style={[styles.activeBadge, { backgroundColor: colors.primary }]}
          >
            <Text
              style={[styles.activeBadgeText, { color: colors.primaryForeground }]}
            >
              Active
            </Text>
          </View>
        )}
      </Pressable>
      <Pressable
        onPress={handleDelete}
        style={({ pressed }) => [
          styles.deleteBtn,
          { opacity: pressed ? 0.6 : 1 },
        ]}
        hitSlop={8}
      >
        <Feather name="trash-2" size={16} color={colors.destructive} />
      </Pressable>
    </View>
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
  } = useSettings();

  const topPad = Platform.OS === "web" ? 67 : insets.top;

  function handleUnitChange(u: UnitSystem) {
    if (u === unitSystem) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setUnitSystem(u);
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
              <Text
                style={[styles.emptyTitle, { color: colors.foreground }]}
              >
                No vehicles yet
              </Text>
              <Text
                style={[styles.emptyText, { color: colors.mutedForeground }]}
              >
                Add a vehicle to start tracking fuel
              </Text>
            </View>
          ) : (
            vehicles.map((v) => (
              <VehicleCard
                key={v.id}
                vehicle={v}
                active={v.id === activeVehicleId}
                onSelect={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  setActiveVehicleId(v.id);
                }}
                onDelete={() => deleteVehicle(v.id)}
                colors={colors}
              />
            ))
          )}
        </View>
      </ScrollView>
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
  vehicleIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  vehicleInfo: { flex: 1, gap: 2 },
  vehicleName: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  vehicleSub: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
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
});
