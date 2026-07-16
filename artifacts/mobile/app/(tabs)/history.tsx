import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React, { useState } from "react";
import {
  Alert,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import FillUpCard from "@/components/FillUpCard";
import { FillUp, useFuel } from "@/context/FuelContext";
import { useSettings } from "@/context/SettingsContext";
import { useColors } from "@/hooks/useColors";
import { shareCsv } from "@/utils/exportCsv";
import { getEmissionFactor } from "@/utils/co2";

export default function HistoryScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { vehicleFillUps, deleteFillUp } = useFuel();
  const { activeVehicle } = useSettings();
  const emFactor = getEmissionFactor(activeVehicle?.fuelType);
  const [exporting, setExporting] = useState(false);

  const sorted = [...vehicleFillUps].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );

  const topPad = Platform.OS === "web" ? 67 : insets.top;

  async function handleExport() {
    if (sorted.length === 0) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setExporting(true);
    try {
      await shareCsv(sorted);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Export failed.";
      Alert.alert("Export Failed", msg);
    } finally {
      setExporting(false);
    }
  }

  const ListHeader = sorted.length > 0 ? (
    <View style={styles.headerRow}>
      <Text style={[styles.count, { color: colors.mutedForeground }]}>
        {sorted.length} fill-up{sorted.length !== 1 ? "s" : ""}
      </Text>
      <Pressable
        onPress={handleExport}
        disabled={exporting}
        style={({ pressed }) => [
          styles.exportBtn,
          {
            backgroundColor: colors.card,
            borderColor: colors.border,
            opacity: pressed || exporting ? 0.6 : 1,
          },
        ]}
      >
        <Feather
          name={exporting ? "loader" : "download"}
          size={14}
          color={colors.primary}
        />
        <Text style={[styles.exportLabel, { color: colors.primary }]}>
          {exporting ? "Exporting…" : "Export CSV"}
        </Text>
      </Pressable>
    </View>
  ) : null;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList<FillUp>
        data={sorted}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <FillUpCard fillUp={item} onDelete={deleteFillUp} emissionFactor={emFactor} />
        )}
        contentContainerStyle={[
          styles.list,
          {
            paddingTop: topPad + 16,
            paddingBottom:
              Platform.OS === "web" ? 34 + 84 : insets.bottom + 84,
          },
        ]}
        scrollEnabled={!!sorted.length}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={ListHeader}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Feather name="clock" size={40} color={colors.mutedForeground} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
              No fill-ups recorded
            </Text>
            <Text
              style={[styles.emptyText, { color: colors.mutedForeground }]}
            >
              Your fill-up history will appear here
            </Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { paddingHorizontal: 16, gap: 0 },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  count: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  exportBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  exportLabel: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  empty: {
    marginTop: 80,
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 40,
  },
  emptyTitle: {
    fontSize: 17,
    fontFamily: "Inter_600SemiBold",
    textAlign: "center",
  },
  emptyText: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 20,
  },
});
