import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React, { useMemo, useState } from "react";
import {
  Alert,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import FillUpCard from "@/components/FillUpCard";
import { FillUp, useFuel } from "@/context/FuelContext";
import { useSettings } from "@/context/SettingsContext";
import { useColors } from "@/hooks/useColors";
import { shareCsv } from "@/utils/exportCsv";
import { getEmissionFactor } from "@/utils/co2";
import { fromMpg, isHigherBetter, toMpg } from "@/utils/units";

type SortKey = "newest" | "oldest" | "best_eff" | "worst_eff" | "highest_cost" | "lowest_cost";
type DateFilter = "all" | "week" | "month" | "year";

const DATE_FILTERS: { key: DateFilter; label: string }[] = [
  { key: "all",   label: "All time" },
  { key: "week",  label: "This week" },
  { key: "month", label: "This month" },
  { key: "year",  label: "This year" },
];

const SORT_OPTIONS: { key: SortKey; label: string; icon: React.ComponentProps<typeof Feather>["name"] }[] = [
  { key: "newest",       label: "Newest first",    icon: "arrow-down" },
  { key: "oldest",       label: "Oldest first",    icon: "arrow-up" },
  { key: "best_eff",     label: "Best efficiency", icon: "trending-up" },
  { key: "worst_eff",    label: "Worst efficiency",icon: "trending-down" },
  { key: "highest_cost", label: "Highest cost",    icon: "dollar-sign" },
  { key: "lowest_cost",  label: "Lowest cost",     icon: "dollar-sign" },
];

export default function HistoryScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { vehicleFillUps, deleteFillUp, stats } = useFuel();
  const { activeVehicle, unitSystem } = useSettings();

  const avgEfficiencyMpg =
    stats.averageEfficiency !== null
      ? toMpg(stats.averageEfficiency, unitSystem)
      : undefined;
  const emFactor = getEmissionFactor(activeVehicle?.fuelType);
  const [exporting, setExporting] = useState(false);
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("newest");
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [dateFilter, setDateFilter] = useState<DateFilter>("all");

  const higher = isHigherBetter(unitSystem);

  const processed = useMemo(() => {
    let list = [...vehicleFillUps];

    // Date range filter
    if (dateFilter !== "all") {
      const now = Date.now();
      const cutoff =
        dateFilter === "week"
          ? now - 7 * 24 * 60 * 60 * 1000
          : dateFilter === "month"
          ? now - 30 * 24 * 60 * 60 * 1000
          : now - 365 * 24 * 60 * 60 * 1000;
      list = list.filter((f) => new Date(f.date).getTime() >= cutoff);
    }

    // Filter by search query (notes + date)
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      list = list.filter(
        (f) =>
          f.notes.toLowerCase().includes(q) ||
          new Date(f.date).toLocaleDateString(undefined, {
            month: "long",
            day: "numeric",
            year: "numeric",
          }).toLowerCase().includes(q)
      );
    }

    // Sort
    switch (sortKey) {
      case "newest":
        list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        break;
      case "oldest":
        list.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
        break;
      case "best_eff":
        list.sort((a, b) => {
          const ea = a.efficiency !== null ? toMpg(a.efficiency, a.unitSystem) : -Infinity;
          const eb = b.efficiency !== null ? toMpg(b.efficiency, b.unitSystem) : -Infinity;
          return eb - ea; // always sort by MPG descending (best first regardless of display unit)
        });
        break;
      case "worst_eff":
        list.sort((a, b) => {
          const ea = a.efficiency !== null ? toMpg(a.efficiency, a.unitSystem) : Infinity;
          const eb = b.efficiency !== null ? toMpg(b.efficiency, b.unitSystem) : Infinity;
          return ea - eb;
        });
        break;
      case "highest_cost":
        list.sort((a, b) => b.totalCost - a.totalCost);
        break;
      case "lowest_cost":
        list.sort((a, b) => a.totalCost - b.totalCost);
        break;
    }

    return list;
  }, [vehicleFillUps, query, sortKey, dateFilter]);

  const topPad = Platform.OS === "web" ? 67 : insets.top;

  async function handleExport() {
    if (vehicleFillUps.length === 0) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setExporting(true);
    // No try/finally: Hermes V1 (the SDK 57 default) cannot lower a
    // try statement with a finaliser, and the whole bundle fails to build.
    const result = await shareCsv(vehicleFillUps).then(
      () => null,
      (e: unknown) => e,
    );
    setExporting(false);
    if (result) {
      const msg = result instanceof Error ? result.message : "Export failed.";
      Alert.alert("Export Failed", msg);
    }
  }

  const currentSort = SORT_OPTIONS.find((o) => o.key === sortKey)!;

  const ListHeader = (
    <View style={styles.listHeader}>
      {/* Date filter chips */}
      <View style={styles.dateFilterRow}>
        {DATE_FILTERS.map((f) => {
          const active = dateFilter === f.key;
          return (
            <Pressable
              key={f.key}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                setDateFilter(f.key);
              }}
              style={({ pressed }) => [
                styles.dateChip,
                {
                  backgroundColor: active ? colors.primary : colors.card,
                  borderColor: active ? colors.primary : colors.border,
                  opacity: pressed ? 0.75 : 1,
                },
              ]}
            >
              <Text
                style={[
                  styles.dateChipText,
                  { color: active ? colors.primaryForeground : colors.foreground },
                ]}
              >
                {f.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Search bar */}
      <View style={[styles.searchRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Feather name="search" size={14} color={colors.mutedForeground} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search notes or dates…"
          placeholderTextColor={colors.mutedForeground}
          style={[styles.searchInput, { color: colors.foreground }]}
          selectionColor={colors.primary}
          returnKeyType="search"
          clearButtonMode="while-editing"
        />
        {query.length > 0 && (
          <Pressable onPress={() => setQuery("")} hitSlop={8}>
            <Feather name="x" size={14} color={colors.mutedForeground} />
          </Pressable>
        )}
      </View>

      {/* Toolbar: count + sort + export */}
      <View style={styles.toolbar}>
        <Text style={[styles.count, { color: colors.mutedForeground }]}>
          {processed.length} fill-up{processed.length !== 1 ? "s" : ""}
          {query ? ` of ${vehicleFillUps.length}` : ""}
        </Text>
        <View style={styles.toolbarRight}>
          {/* Sort button */}
          <Pressable
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              setShowSortMenu((v) => !v);
            }}
            style={({ pressed }) => [
              styles.toolBtn,
              {
                backgroundColor: showSortMenu ? colors.primary : colors.card,
                borderColor: showSortMenu ? colors.primary : colors.border,
                opacity: pressed ? 0.7 : 1,
              },
            ]}
          >
            <Feather
              name={currentSort.icon}
              size={13}
              color={showSortMenu ? colors.primaryForeground : colors.primary}
            />
            <Text
              style={[
                styles.toolBtnText,
                { color: showSortMenu ? colors.primaryForeground : colors.primary },
              ]}
            >
              {currentSort.label}
            </Text>
          </Pressable>

          {/* Export button */}
          <Pressable
            onPress={handleExport}
            disabled={exporting}
            style={({ pressed }) => [
              styles.toolBtn,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                opacity: pressed || exporting ? 0.6 : 1,
              },
            ]}
          >
            <Feather
              name={exporting ? "loader" : "download"}
              size={13}
              color={colors.primary}
            />
            <Text style={[styles.toolBtnText, { color: colors.primary }]}>
              {exporting ? "…" : "CSV"}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Sort menu */}
      {showSortMenu && (
        <View
          style={[
            styles.sortMenu,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          {SORT_OPTIONS.map((opt) => (
            <Pressable
              key={opt.key}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                setSortKey(opt.key);
                setShowSortMenu(false);
              }}
              style={({ pressed }) => [
                styles.sortOption,
                {
                  backgroundColor:
                    sortKey === opt.key
                      ? colors.primary + "18"
                      : pressed
                      ? colors.muted
                      : "transparent",
                },
              ]}
            >
              <Feather
                name={opt.icon}
                size={13}
                color={sortKey === opt.key ? colors.primary : colors.mutedForeground}
              />
              <Text
                style={[
                  styles.sortOptionText,
                  { color: sortKey === opt.key ? colors.primary : colors.foreground },
                ]}
              >
                {opt.label}
              </Text>
              {sortKey === opt.key && (
                <Feather name="check" size={13} color={colors.primary} />
              )}
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList<FillUp>
        data={processed}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <FillUpCard
            fillUp={item}
            onDelete={deleteFillUp}
            emissionFactor={emFactor}
            avgEfficiencyMpg={avgEfficiencyMpg}
            avgPricePerUnit={stats.avgPricePerUnit ?? undefined}
            displayUnitSystem={unitSystem}
          />
        )}
        contentContainerStyle={[
          styles.list,
          {
            paddingTop: topPad + 16,
            paddingBottom: Platform.OS === "web" ? 34 + 84 : insets.bottom + 84,
          },
        ]}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={ListHeader}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Feather
              name={query ? "search" : "clock"}
              size={40}
              color={colors.mutedForeground}
            />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
              {query ? "No matches found" : "No fill-ups recorded"}
            </Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              {query
                ? "Try a different search term"
                : "Your fill-up history will appear here"}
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
  listHeader: { gap: 8, marginBottom: 12 },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    padding: 0,
  },
  toolbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  count: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  toolbarRight: {
    flexDirection: "row",
    gap: 6,
  },
  toolBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  toolBtnText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  sortMenu: {
    borderRadius: 12,
    borderWidth: 1,
    overflow: "hidden",
  },
  sortOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  sortOptionText: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  dateFilterRow: {
    flexDirection: "row",
    gap: 6,
    flexWrap: "wrap",
  },
  dateChip: {
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  dateChipText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  exportLabel: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  empty: {
    marginTop: 60,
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
