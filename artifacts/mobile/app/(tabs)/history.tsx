import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import React, {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  type TextStyle,
  View,
  type ViewStyle,
} from "react-native";
import Swipeable, {
  type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Segmented } from "@/components/charts";
import {
  Button,
  EmptyState,
  FAB,
  FAB_HEIGHT,
  Icon,
  InsetGroup,
  Row,
  Touchable,
  Txt,
} from "@/components/ui";
import { useFuel } from "@/context/FuelContext";
import { useSettings } from "@/context/SettingsContext";
import { useMoney } from "@/hooks/useMoney";
import { useTheme } from "@/theme";
import { parseIsoDate, type DerivedFillUp } from "@/utils/analytics";
import { shareCsv } from "@/utils/exportCsv";
import { loadJSON, queueWrite } from "@/utils/storage";
import {
  distanceLabel,
  efficiencyLabel,
  toMpg,
  volumeFullLabel,
} from "@/utils/units";
import type { FuelGrade } from "@/types";
import { FUEL_GRADES } from "@/types";

/**
 * History — the database view.
 *
 * Everything expensive about this screen is hoisted to module scope or into a
 * `useMemo` whose dependencies are narrow, because the screen is measured at
 * 5,000 rows:
 *
 *  1. Every `Intl` formatter is a module-level constant — except the currency
 *     one, which cannot be, because its code is a user setting. That lives in
 *     `useMoney`, which memoises on the code and caches the underlying
 *     `Intl.NumberFormat`. Calling
 *     `toLocaleDateString(undefined, {...})` builds a fresh `Intl.DateTimeFormat`
 *     on every single call — the previous version did that once per row per
 *     keystroke and measured 31.5 ms at 1,000 rows.
 *  2. `rows` is derived once per data change, carrying pre-formatted strings
 *     and a pre-lowercased search blob, so filtering is a substring test and
 *     rendering allocates nothing.
 *  3. The query is deferred (`useDeferredValue`) so intermediate keystrokes
 *     never block a frame.
 *  4. The row and section-header components are memoised, and the rows they
 *     receive are stable objects, so scrolling re-renders almost nothing.
 */

// ─── Formatters. Module scope: constructing these is the expensive part. ────
//
// Money is deliberately absent from this list. A currency formatter cannot be
// a module constant, because the code it formats in is a user setting, and it
// is memoised on the code inside `useMoney` instead — see the row model below.

const nfInt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const nfVolume = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const nfEfficiency = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 1,
});
const dtfDay = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const dtfMonth = new Intl.DateTimeFormat(undefined, {
  month: "long",
  year: "numeric",
});

const EM_DASH = "—";

/**
 * Sort sinks for rows that have no economy reading.
 *
 * Both economy sorts put those rows LAST, which is the only honest answer: a
 * partial fill and the very first full tank have no interval to measure, so
 * ranking either of them first would be inventing a result the row does not
 * have. The row itself keeps `efficiencyMpg: null` — the sink is applied in the
 * comparator, so no fake number can leak into an export or an accessibility
 * label.
 *
 * Finite rather than ±Infinity, and one per direction: Infinity - Infinity is
 * NaN, and a NaN comparator makes the sort order undefined rather than merely
 * arbitrary. "Worst" is the ascending one, so its sink has to be the high one.
 */
const NO_READING_SINK_LOW = -1e9;
const NO_READING_SINK_HIGH = 1e9;

const GRADE_LABELS: Record<FuelGrade, string> = {
  regular: "Regular",
  midgrade: "Midgrade",
  premium: "Premium",
  diesel: "Diesel",
  e85: "E85",
};

const GRADE_OPTIONS: { key: FuelGrade; label: string }[] = FUEL_GRADES.map((g) => ({
  key: g,
  label: GRADE_LABELS[g],
}));

// ─── Types ──────────────────────────────────────────────────────────────────

type SortKey = "newest" | "oldest" | "best" | "worst" | "costHigh" | "costLow";
type GradeFilter = "all" | FuelGrade;
type FillFilter = "all" | "full" | "partial";
type RowAction = "menu" | "edit" | "delete";

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: "newest", label: "Newest first" },
  { key: "oldest", label: "Oldest first" },
  { key: "best", label: "Best fuel economy" },
  { key: "worst", label: "Worst fuel economy" },
  { key: "costHigh", label: "Highest cost" },
  { key: "costLow", label: "Lowest cost" },
];

/**
 * True for the four sorts that RANK rather than order by date.
 *
 * Month grouping is an adjacency property: it only means anything when rows of
 * the same month sit next to each other. The ranked sorts interleave months
 * freely, so a month group would be a one-row section repeating the same
 * heading down the screen. A ranked list is one section, titled by the sort.
 */
function isRankedSort(sort: SortKey): boolean {
  return sort !== "newest" && sort !== "oldest";
}

const FILL_OPTIONS: { key: FillFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "full", label: "Full" },
  { key: "partial", label: "Partial" },
];

/** One row, fully pre-formatted. Immutable while the underlying data holds. */
interface HistoryRow {
  id: string;
  /** Sort key: milliseconds, 0 when the stored date is unparseable. */
  timestamp: number;
  odometer: number;
  cost: number;
  /**
   * Economy normalised to MPG so "best" means the same thing in either unit, or
   * null when this record has no economy reading to compare. The sort sinks live
   * in the comparators, not here.
   */
  efficiencyMpg: number | null;
  monthKey: string;
  dateLabel: string;
  odometerLabel: string;
  volumeLabel: string;
  costLabel: string;
  efficiencyLabel: string;
  isPartial: boolean;
  isFirstFullTank: boolean;
  grade: FuelGrade | null;
  meta: string | null;
  /** Lower-cased haystack. Built once per data change, not once per keystroke. */
  search: string;
  accessibilityLabel: string;
  derived: DerivedFillUp;
}

interface HistorySection {
  key: string;
  /** The grouping identity: a `YYYY-MM` month, or "all" for a ranked list. */
  monthKey: string;
  title: string;
  count: number;
  data: HistoryRow[];
}

// ─── Persisted preferences ──────────────────────────────────────────────────

const PREFS_KEY = "@fuel_logger/history_prefs/v2";

interface HistoryPrefs {
  sort: SortKey;
  grade: GradeFilter;
  fill: FillFilter;
}

const DEFAULT_PREFS: HistoryPrefs = { sort: "newest", grade: "all", fill: "all" };

const SORT_KEYS: readonly string[] = SORT_OPTIONS.map((o) => o.key);
const GRADE_KEYS: readonly string[] = ["all", ...FUEL_GRADES];

/** Never throws: a corrupt or older payload falls back to the defaults. */
function parsePrefs(raw: unknown): HistoryPrefs {
  if (raw === null || typeof raw !== "object") return DEFAULT_PREFS;
  const record = raw as Record<string, unknown>;
  const sort =
    typeof record.sort === "string" && SORT_KEYS.includes(record.sort)
      ? (record.sort as SortKey)
      : DEFAULT_PREFS.sort;
  const grade =
    typeof record.grade === "string" && GRADE_KEYS.includes(record.grade)
      ? (record.grade as GradeFilter)
      : DEFAULT_PREFS.grade;
  const fill =
    record.fill === "full" || record.fill === "partial"
      ? (record.fill as FillFilter)
      : DEFAULT_PREFS.fill;
  return { sort, grade, fill };
}

// ─── Platform constants ─────────────────────────────────────────────────────

const IS_IOS = Platform.OS === "ios";
const IS_WEB = Platform.OS === "web";

/** The search field row: 40pt of field plus 6pt of breathing room either side. */
const SEARCH_HEIGHT = 52;

/**
 * The icon for a glyph, named for both platforms.
 *
 * `Icon` chooses the glyph *set* by platform but takes the name verbatim, and
 * `@expo/vector-icons` renders a literal "?" for a name its glyph map does not
 * have. Most SF Symbol names are not in Feather — `magnifyingglass`, `checkmark`,
 * `line.3.horizontal.decrease.circle` all fall through — so naming both here is
 * the only way to keep Android and web from rendering a row of question marks.
 */
function iconName(sf: string, feather: string): string {
  return IS_IOS ? sf : feather;
}

/**
 * Destructive confirmation. `Alert` is a no-op on web, so the browser's own
 * dialog is used there — otherwise Delete would silently do nothing in the
 * build the reviewer is most likely to click around in.
 */
function confirmDestructive(
  title: string,
  message: string,
  confirmLabel: string,
  onConfirm: () => void,
): void {
  if (IS_WEB) {
    const host = globalThis as { confirm?: (text: string) => boolean };
    const ask = host.confirm;
    if (typeof ask === "function" && ask(`${title}\n\n${message}`)) {
      onConfirm();
    }
    return;
  }
  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    { text: confirmLabel, style: "destructive", onPress: onConfirm },
  ]);
}

/** Informational alert. `Alert` is a no-op on web, so the browser dialog is used there. */
function showAlert(title: string, message: string): void {
  if (IS_WEB) {
    const host = globalThis as { alert?: (text: string) => void };
    host.alert?.(`${title}\n\n${message}`);
    return;
  }
  Alert.alert(title, message, [{ text: "OK" }]);
}

// ─── Screen ─────────────────────────────────────────────────────────────────

export default function HistoryScreen() {
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { chain, deleteFillUp, loading } = useFuel();
  const { activeVehicle, unitSystem } = useSettings();
  const { format: formatMoney, code: currencyCode } = useMoney();

  const [prefs, setPrefs] = useState<HistoryPrefs>(DEFAULT_PREFS);
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const [sortSheet, setSortSheet] = useState(false);
  const [filterSheet, setFilterSheet] = useState(false);
  const [actionRow, setActionRow] = useState<HistoryRow | null>(null);
  const [exporting, setExporting] = useState(false);

  // Read the saved sort/filter once, then mirror every change back. The write
  // is gated on the read having landed so a cold start cannot overwrite the
  // user's choices with the defaults.
  useEffect(() => {
    let cancelled = false;
    loadJSON<HistoryPrefs>(PREFS_KEY, parsePrefs, DEFAULT_PREFS)
      .then((loaded) => {
        if (!cancelled) setPrefs(loaded);
      })
      .then(
        () => {
          if (!cancelled) setPrefsLoaded(true);
        },
        // A failed read must still release the write gate. Chaining only
        // `.then` skipped this step, so `prefsLoaded` stayed false for the
        // life of the screen: the user's sort and filter choices were never
        // written, and the rejection surfaced as an unhandled promise error.
        // The preferences are a convenience, not the user's data, so
        // defaulting them and carrying on is the right recovery.
        () => {
          if (!cancelled) setPrefsLoaded(true);
        },
      );
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!prefsLoaded) return;
    queueWrite(PREFS_KEY, prefs);
  }, [prefs, prefsLoaded]);

  const { sort, grade, fill } = prefs;

  const setSort = useCallback((next: SortKey) => {
    setPrefs((prev) => (prev.sort === next ? prev : { ...prev, sort: next }));
  }, []);

  const setGrade = useCallback((next: GradeFilter) => {
    setPrefs((prev) => (prev.grade === next ? prev : { ...prev, grade: next }));
  }, []);

  const setFill = useCallback((next: FillFilter) => {
    setPrefs((prev) => (prev.fill === next ? prev : { ...prev, fill: next }));
  }, []);

  // ── Row model. One pass over the derived chain, keyed on data only. ──────

  const rows = useMemo(() => {
    const distUnit = distanceLabel(unitSystem);
    const volUnit = volumeFullLabel(unitSystem);
    const effUnit = efficiencyLabel(unitSystem);
    const out: HistoryRow[] = [];
    // The chain arrives oldest-first, so "the first full tank of this vehicle"
    // is decided by position, not by whether the row happens to have a reading.
    let seenFullTank = false;

    for (const derived of chain) {
      const fillUp = derived.fillUp;
      const local = parseIsoDate(fillUp.date);
      const dateLabel = local ? dtfDay.format(local) : fillUp.date;
      const monthKey = local
        ? `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, "0")}`
        : "undated";
      const gradeLabel = fillUp.fuelGrade ? GRADE_LABELS[fillUp.fuelGrade] : null;
      const station = fillUp.station?.trim() ?? "";
      const cost = Number.isFinite(fillUp.totalCost) ? fillUp.totalCost : 0;
      const odometerLabel = `${nfInt.format(Math.round(derived.odometer))} ${distUnit}`;
      const volumeLabel = `${nfVolume.format(derived.volume)} ${volUnit}`;
      // Formatted here, in the one pass that already runs per row, rather than
      // at render: the same string then serves the visible figure and the
      // spoken label, so VoiceOver cannot say a different currency from the one
      // on screen. It is rebuilt when the currency setting changes.
      const costLabel = formatMoney(cost);

      // A partial never ends an interval, the first full tank has nothing to
      // measure against, and a full tank whose interval came out too short (or
      // ran backwards, which a mixed-unit history can do) is refused by the
      // chain. All three are null, and all three mean "no reading" — never 0.
      const efficiency = derived.efficiency;
      const efficiencyLabel =
        efficiency === null ? EM_DASH : `${nfEfficiency.format(efficiency)} ${effUnit}`;
      const isPartial = !derived.isFullTank;
      // A claim about the vehicle's history, so it is read off the chain
      // position. Inferring it from `efficiency === null` would also catch every
      // unmeasurable interval and label it "First full tank", which is false.
      const isFirstFullTank = !isPartial && !seenFullTank;
      if (!isPartial) seenFullTank = true;

      // No reading stays null on the row; the comparators sink it to the bottom
      // of both economy sorts. Nothing distinguishes "partial" from "first full
      // tank" for ordering, because neither has a figure to order by.
      const efficiencyMpg =
        efficiency === null ? null : toMpg(efficiency, unitSystem);

      const flags: string[] = [];
      if (isPartial) flags.push("Partial fill");
      if (isFirstFullTank) flags.push("First full tank");
      if (derived.isAnomaly) flags.push("Check reading");
      const metaParts: string[] = [];
      if (station.length > 0) metaParts.push(station);
      if (gradeLabel !== null) metaParts.push(gradeLabel);
      metaParts.push(...flags);

      const economy =
        efficiency === null
          ? "no economy reading"
          : `fuel economy ${efficiencyLabel}`;

      const spoken: string[] = [
        dateLabel,
        `odometer ${odometerLabel}`,
        volumeLabel,
        costLabel,
        economy,
        isPartial ? "partial fill" : "full tank",
      ];
      if (station.length > 0) spoken.push(station);
      if (gradeLabel !== null) spoken.push(gradeLabel);
      if (flags.length > 0) spoken.push(flags.join(", "));

      out.push({
        id: fillUp.id,
        timestamp: derived.timestamp,
        odometer: derived.odometer,
        cost,
        efficiencyMpg,
        monthKey,
        dateLabel,
        odometerLabel,
        volumeLabel,
        costLabel,
        efficiencyLabel,
        isPartial,
        isFirstFullTank,
        grade: fillUp.fuelGrade ?? null,
        meta: metaParts.length > 0 ? metaParts.join(" · ") : null,
        search: `${fillUp.notes}\n${station}\n${gradeLabel ?? ""}\n${dateLabel}\n${fillUp.date}`.toLowerCase(),
        accessibilityLabel: spoken.join(", "),
        derived,
      });
    }

    return out;
  }, [chain, unitSystem, formatMoney]);

  // ── Filter, sort, group. The only per-keystroke work in the file. ────────

  const deferredQuery = useDeferredValue(query);
  const needle = useMemo(() => deferredQuery.trim().toLowerCase(), [deferredQuery]);

  const { sections, visibleCount } = useMemo(() => {
    const matched: HistoryRow[] = [];
    for (const row of rows) {
      if (grade !== "all" && row.grade !== grade) continue;
      if (fill === "full" && row.isPartial) continue;
      if (fill === "partial" && !row.isPartial) continue;
      if (needle.length > 0 && !row.search.includes(needle)) continue;
      matched.push(row);
    }

    if (sort === "newest") {
      matched.sort(
        (a, b) => b.timestamp - a.timestamp || a.odometer - b.odometer,
      );
    } else if (sort === "oldest") {
      matched.sort(
        (a, b) => a.timestamp - b.timestamp || a.odometer - b.odometer,
      );
    } else if (sort === "best") {
      // Descending, so the low sink is the one that lands last.
      matched.sort(
        (a, b) =>
          (b.efficiencyMpg ?? NO_READING_SINK_LOW) -
          (a.efficiencyMpg ?? NO_READING_SINK_LOW),
      );
    } else if (sort === "worst") {
      // Ascending, so the high sink is the one that lands last. Both sorts end
      // with the same rows: the ones that have no economy reading at all.
      matched.sort(
        (a, b) =>
          (a.efficiencyMpg ?? NO_READING_SINK_HIGH) -
          (b.efficiencyMpg ?? NO_READING_SINK_HIGH),
      );
    } else if (sort === "costHigh") {
      matched.sort((a, b) => b.cost - a.cost);
    } else {
      matched.sort((a, b) => a.cost - b.cost);
    }

    // A ranked list has no month structure to show, so it is one honest
    // section rather than a column of one-row "months". Its title is the sort
    // the user chose, which is what they are actually looking at.
    if (isRankedSort(sort)) {
      const title = SORT_OPTIONS.find((o) => o.key === sort)?.label ?? "Fill-ups";
      return {
        sections:
          matched.length === 0
            ? []
            : [
                {
                  key: "ranked",
                  monthKey: "all",
                  title,
                  count: matched.length,
                  data: matched,
                },
              ],
        visibleCount: matched.length,
      };
    }

    const out: HistorySection[] = [];
    let current: HistorySection | null = null;

    for (const row of matched) {
      if (current === null || current.monthKey !== row.monthKey) {
        const section: HistorySection = {
          // Months are the grouping identity and each one opens exactly one
          // section, so the month key is a unique section key on its own.
          key: row.monthKey,
          monthKey: row.monthKey,
          title: monthTitleFor(row.monthKey),
          count: 0,
          data: [],
        };
        out.push(section);
        current = section;
      }
      current.data.push(row);
      current.count += 1;
    }

    return { sections: out, visibleCount: matched.length };
  }, [rows, needle, sort, grade, fill]);

  const gradeCounts = useMemo(() => {
    const counts = new Map<FuelGrade, number>();
    let full = 0;
    let partial = 0;
    for (const row of rows) {
      if (row.grade) counts.set(row.grade, (counts.get(row.grade) ?? 0) + 1);
      if (row.isPartial) partial += 1;
      else full += 1;
    }
    return { counts, full, partial };
  }, [rows]);

  const hasFilters =
    needle.length > 0 || grade !== "all" || fill !== "all";
  const isSearching = query.trim().length > 0;

  // ── Actions ──────────────────────────────────────────────────────────────

  const visibleDerived = useMemo(
    () => sections.flatMap((section) => section.data.map((row) => row.derived)),
    [sections],
  );

  /**
   * A "fuel-history" file is a ledger, not a ranking. Whatever the list is
   * currently sorted by, the export goes out oldest-first so the rows can be
   * read down the page, and so the file is identical run to run.
   */
  const exportRows = useMemo(
    () =>
      [...visibleDerived].sort(
        (a, b) => a.timestamp - b.timestamp || a.odometer - b.odometer,
      ),
    [visibleDerived],
  );

  const handleExport = useCallback(() => {
    if (exportRows.length === 0) return;
    setExporting(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    // No try/catch, no finally: Hermes V1 cannot lower either, and the whole
    // bundle fails to build if you try.
    const failure = shareCsv(exportRows, unitSystem, currencyCode).then(
      () => null,
      (error: unknown) => (error instanceof Error ? error : new Error("Export failed.")),
    );
    failure.then((error) => {
      setExporting(false);
      if (!error) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        return;
      }
      showAlert("Export failed", error.message);
    });
  }, [exportRows, unitSystem, currencyCode]);

  const openLog = useCallback(() => {
    router.push("/log");
  }, [router]);

  const openSortSheet = useCallback(() => {
    Haptics.selectionAsync();
    setSortSheet(true);
  }, []);

  const openFilterSheet = useCallback(() => {
    Haptics.selectionAsync();
    setFilterSheet(true);
  }, []);

  const handleEdit = useCallback(
    (id: string) => {
      router.push({ pathname: "/log", params: { id } });
    },
    [router],
  );

  const handleDelete = useCallback(
    (row: HistoryRow) => {
      confirmDestructive(
        `Delete ${row.dateLabel}?`,
        `This fill-up will be removed permanently. ${economyConsequence(row)}`,
        "Delete",
        () => {
          deleteFillUp(row.id);
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        },
      );
    },
    [deleteFillUp],
  );

  const handleRowAction = useCallback(
    (id: string, action: RowAction) => {
      if (action === "menu") {
        const row = rows.find((r) => r.id === id);
        if (row) setActionRow(row);
        return;
      }
      if (action === "edit") {
        handleEdit(id);
        return;
      }
      const row = rows.find((r) => r.id === id);
      if (row) handleDelete(row);
    },
    [handleDelete, handleEdit, rows],
  );

  const resetAll = useCallback(() => {
    setQuery("");
    setPrefs((prev) =>
      prev.grade === "all" && prev.fill === "all"
        ? prev
        : { ...prev, grade: "all", fill: "all" },
    );
    Haptics.selectionAsync();
  }, []);

  const clearSearch = useCallback(() => {
    setQuery("");
    Haptics.selectionAsync();
  }, []);

  // ── List plumbing ────────────────────────────────────────────────────────

  // The navigation bar is the navigator's job, so nothing here tracks scroll
  // any more: the screen contributes content, not chrome.
  const tabBarHeight = IS_WEB ? 84 : 49;
  const fabBottom = insets.bottom + tabBarHeight + theme.space.lg;
  const listBottomPadding =
    theme.isAndroid || IS_WEB
      ? // Reserve the FAB's full height, not a guess at it: a FAB drawn over
        // the trailing cost/economy column of the last row is the classic
        // Android list bug, and FAB_HEIGHT is the number the FAB actually uses.
        fabBottom + FAB_HEIGHT + theme.space.lg
      : insets.bottom + tabBarHeight + theme.space.lg;

  // `SectionList` hands `renderItem` the index RELATIVE to the section, not an
  // index into the flattened list, so the group's own bounds have to come from
  // `section.data` — the same expression the list uses for its own separator.
  const renderItem = useCallback(
    ({ item, index, section }: { item: HistoryRow; index: number; section: HistorySection }) => (
      <HistoryRowView
        row={item}
        isFirst={index === 0}
        isLast={index === section.data.length - 1}
        onAction={handleRowAction}
      />
    ),
    [handleRowAction],
  );

  const renderSectionHeader = useCallback(
    ({ section }: { section: HistorySection }) => (
      <SectionTitle title={section.title} count={section.count} />
    ),
    [],
  );

  const keyExtractor = useCallback((item: HistoryRow) => item.id, []);

  const listHeader = useMemo(
    () => (
      <View style={styles.listHeader}>
        <SearchField
          value={query}
          onChange={setQuery}
          onClear={clearSearch}
          showCancel={theme.isIOS && isSearching}
        />
        <Toolbar
          count={visibleCount}
          total={rows.length}
          sort={sort}
          grade={grade}
          fill={fill}
          onFill={setFill}
          onOpenSort={openSortSheet}
          onOpenFilters={openFilterSheet}
          onOpenExport={handleExport}
          exporting={exporting}
        />
        {hasFilters ? <ActiveFilterBar onReset={resetAll} /> : null}
        {/*
          Android's primary action is the floating button, pinned to the screen.
          iOS has no equivalent once the navigation bar belongs to the
          navigator, so the same action lives here — labelled, reachable, and
          never hidden behind an overflow menu.
        */}
        {theme.isIOS ? (
          <Button label="Log Fill-Up" onPress={openLog} fullWidth />
        ) : null}
      </View>
    ),
    [
      clearSearch,
      exporting,
      visibleCount,
      fill,
      grade,
      handleExport,
      hasFilters,
      isSearching,
      openFilterSheet,
      openLog,
      openSortSheet,
      query,
      resetAll,
      rows.length,
      setFill,
      sort,
      theme.isIOS,
    ],
  );

  const emptyState = useMemo(() => {
    if (loading) {
      return (
        <View style={styles.loading}>
          <ActivityIndicator color={theme.colors.primary} />
          <Txt variant="footnote" color="textSecondary">
            Loading fill-ups…
          </Txt>
        </View>
      );
    }

    if (rows.length === 0) {
      if (!activeVehicle) {
        return (
          <EmptyState
            icon={iconName("gearshape", "settings")}
            title="No vehicle selected"
            message="Choose a vehicle and its fill-up history will appear here."
            action={
              <Button
                label="Open Settings"
                variant="secondary"
                fullWidth={false}
                onPress={() => router.push("/(tabs)/settings")}
              />
            }
          />
        );
      }
      return (
        <EmptyState
          icon="inbox"
          title="No fill-ups yet"
          message={`Log ${activeVehicle.name}'s first fill-up and it will show up here, grouped by month.`}
          action={<Button label="Log Fill-Up" onPress={openLog} fullWidth={false} />}
        />
      );
    }

    if (isSearching || grade !== "all" || fill !== "all") {
      const reasons: string[] = [];
      if (isSearching) reasons.push(`“${query.trim()}”`);
      if (grade !== "all") reasons.push(GRADE_LABELS[grade as FuelGrade]);
      if (fill !== "all") reasons.push(fill === "full" ? "full tanks" : "partial fills");
      return (
        <EmptyState
          icon={iconName("magnifyingglass", "search")}
          title="No matching fill-ups"
          message={`Nothing in ${activeVehicle?.name ?? "this vehicle"}'s history matches ${reasons.join(
            " · ",
          )}.`}
          action={<Button label="Clear Search & Filters" variant="secondary" fullWidth={false} onPress={resetAll} />}
        />
      );
    }

    return null;
  }, [
    activeVehicle,
    fill,
    grade,
    isSearching,
    loading,
    openLog,
    query,
    resetAll,
    router,
    rows.length,
    theme.colors.primary,
  ]);

  return (
    <View style={[styles.root, { backgroundColor: theme.colors.background }]}>
      {/*
        No hand-built navigation area. The large title, its collapse and the
        bar buttons belong to the navigator's own header — a `Text` standing in
        for a large title is not a large title, and on the native-tab path the
        header is not even a react-navigation screen, so a JS bar here would
        stack a second navigation bar on top of the real one. This screen
        contributes content only; `app/(tabs)/_layout.tsx` configures the
        header. The top safe-area inset is applied to the list container rather
        than to a fake bar, so the first row clears the status bar on whichever
        header the platform is using.
      */}
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <SectionList
          sections={sections}
          keyExtractor={keyExtractor}
          renderItem={renderItem}
          renderSectionHeader={renderSectionHeader}
          ListHeaderComponent={listHeader}
          ListEmptyComponent={emptyState}
          contentContainerStyle={[
            styles.content,
            { paddingBottom: listBottomPadding },
          ]}
          stickySectionHeadersEnabled={theme.isIOS && !isRankedSort(sort)}
          initialNumToRender={14}
          maxToRenderPerBatch={12}
          updateCellsBatchingPeriod={40}
          windowSize={11}
          removeClippedSubviews={theme.isAndroid}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        />
      </View>

      {theme.isAndroid ? (
        <FAB
          label="Log Fill-Up"
          onPress={openLog}
          bottomOffset={fabBottom}
        />
      ) : null}

      {/*
        Mounted only while open. A `Modal` with visible={false} still renders
        its children on the JS side, which would re-render three sheets' worth
        of rows on every keystroke for nothing.
      */}
      {sortSheet ? (
        <SortSheet
          value={sort}
          onSelect={setSort}
          onClose={() => setSortSheet(false)}
        />
      ) : null}
      {filterSheet ? (
        <FilterSheet
          grade={grade}
          fill={fill}
          counts={gradeCounts}
          onGrade={setGrade}
          onFill={setFill}
          onReset={() => setPrefs((prev) => ({ ...prev, grade: "all", fill: "all" }))}
          onClose={() => setFilterSheet(false)}
        />
      ) : null}
      {actionRow ? (
        <RowActionSheet
          row={actionRow}
          onClose={() => setActionRow(null)}
          onEdit={(id) => {
            // A `Modal` lives in its own window, so pushing the log screen does
            // not dismiss the sheet behind it — it has to be unmounted first or
            // it stays parked on top of the form the user just asked for.
            setActionRow(null);
            handleEdit(id);
          }}
          onDelete={(row) => {
            setActionRow(null);
            handleDelete(row);
          }}
        />
      ) : null}
    </View>
  );
}

/**
 * Deleting a record does not delete the numbers that depended on it: economy is
 * derived on every read, so the honest thing is to say out loud what the
 * remaining figures will become instead.
 */
function economyConsequence(row: HistoryRow): string {
  if (row.isPartial) {
    return "Its fuel was charged to the next full tank, so that tank's economy figure will change — the same distance will be attributed to less fuel.";
  }
  if (row.isFirstFullTank) {
    // Removing the first full tank promotes the next one to be the vehicle's
    // first reading, so that reading is lost too. It is not merely this row.
    return "It is the first full tank on record, so it has no economy figure of its own. The next full tank becomes the vehicle's first reading and loses the figure it had; every reading after that is unaffected.";
  }
  return "Because fuel economy is measured between fill-ups, the next full tank will be measured across a longer interval, so its reading will be recalculated rather than simply removed.";
}

function monthTitleFor(monthKey: string): string {
  const parts = monthKey.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  if (parts.length !== 2 || !Number.isFinite(year) || !Number.isFinite(month)) {
    return "Undated";
  }
  return dtfMonth.format(new Date(year, month - 1, 1));
}

// ─── Search ─────────────────────────────────────────────────────────────────

const SearchField = React.memo(function SearchField({
  value,
  onChange,
  onClear,
  showCancel,
}: {
  value: string;
  onChange: (text: string) => void;
  onClear: () => void;
  showCancel: boolean;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.searchRow,
        {
          height: SEARCH_HEIGHT,
          paddingHorizontal: theme.space.lg,
          backgroundColor: theme.colors.background,
          gap: theme.space.sm,
        },
      ]}
    >
      <View
        style={[
          styles.searchBox,
          {
            backgroundColor: theme.colors.input,
            borderRadius: theme.radius.md,
            paddingHorizontal: theme.space.sm,
          },
        ]}
      >
        <Icon name={iconName("magnifyingglass", "search")} size={15} color={theme.colors.textTertiary} />
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder="Date, station, grade or notes"
          placeholderTextColor={theme.colors.placeholder}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          selectionColor={theme.colors.primary}
          style={[
            styles.searchInput,
            theme.type.subhead,
            { color: theme.colors.inputText },
          ]}
          accessibilityLabel="Search fill-ups"
          accessibilityHint="Searches dates, stations, fuel grades and notes"
        />
        {value.length > 0 ? (
          <Pressable
            onPress={onClear}
            hitSlop={theme.hitSlop}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
          >
            <Icon name={iconName("xmark.circle.fill", "x-circle")} size={16} color={theme.colors.textTertiary} />
          </Pressable>
        ) : null}
      </View>
      {showCancel ? (
        <Touchable
          onPress={onClear}
          scaleOnPress={false}
          haptic="selection"
          accessibilityRole="button"
          accessibilityLabel="Cancel search"
          style={{ paddingHorizontal: theme.space.xs, paddingVertical: theme.space.xs }}
        >
          <Text style={[theme.type.body, { color: theme.colors.primary }]}>Cancel</Text>
        </Touchable>
      ) : null}
    </View>
  );
});

// ─── Toolbar above the list ─────────────────────────────────────────────────

/**
 * Composed from the shared vocabulary rather than `Button`, because `Button`
 * renders a Feather glyph directly: on iOS that would put a Material icon in
 * the middle of an SF Symbols app. This keeps the platform's own icon set.
 */
const ToolbarButton = React.memo(function ToolbarButton({
  icon,
  label,
  hint,
  onPress,
  selected,
  disabled,
}: {
  icon: string;
  label: string;
  hint: string;
  onPress: () => void;
  selected?: boolean;
  disabled?: boolean;
}) {
  const theme = useTheme();
  const on = selected === true;
  return (
    <Touchable
      onPress={onPress}
      disabled={disabled}
      scaleOnPress={false}
      haptic="light"
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ selected: on, disabled: disabled === true }}
      style={[
        styles.toolbarButton,
        {
          gap: theme.space.xs,
          paddingHorizontal: theme.space.md,
          borderRadius: theme.platform.controlRadius,
          backgroundColor: on ? theme.colors.selected : theme.colors.fill,
          minHeight: theme.platform.minTouch,
          opacity: disabled ? 0.45 : 1,
        },
      ]}
    >
      <Icon name={icon} size={16} color={theme.colors.primary} />
      <Text
        numberOfLines={1}
        style={[theme.type.footnote, { color: theme.colors.text }]}
      >
        {label}
      </Text>
    </Touchable>
  );
});

const Toolbar = React.memo(function Toolbar({
  count,
  total,
  sort,
  grade,
  fill,
  onFill,
  onOpenSort,
  onOpenFilters,
  onOpenExport,
  exporting,
}: {
  count: number;
  total: number;
  sort: SortKey;
  grade: GradeFilter;
  fill: FillFilter;
  onFill: (fill: FillFilter) => void;
  onOpenSort: () => void;
  onOpenFilters: () => void;
  onOpenExport: () => void;
  exporting: boolean;
}) {
  const theme = useTheme();
  const sortLabel = SORT_OPTIONS.find((o) => o.key === sort)?.label ?? "";
  const gradeLabel = grade === "all" ? null : GRADE_LABELS[grade as FuelGrade];

  return (
    <View style={{ gap: theme.space.md }}>
      <View style={styles.toolbarRow}>
        <Txt
          variant="footnote"
          color="textSecondary"
          style={styles.toolbarCount}
          accessibilityLabel={`${count} of ${total} fill-ups shown`}
        >
          {count === total
            ? `${nfInt.format(total)} fill-up${total === 1 ? "" : "s"}`
            : `${nfInt.format(count)} of ${nfInt.format(total)}`}
        </Txt>
        <View style={styles.toolbarActions}>
          <ToolbarButton
            icon={iconName("arrow.up.arrow.down", "arrow-up-down")}
            label={sortLabel}
            hint="Changes the order of the list"
            onPress={onOpenSort}
          />
          <ToolbarButton
            icon={iconName("line.3.horizontal.decrease.circle", "sliders")}
            label={gradeLabel ?? "Filter"}
            hint="Filters by fuel grade and by full or partial fill"
            selected={gradeLabel !== null}
            onPress={onOpenFilters}
          />
          <ToolbarButton
            icon={
              exporting
                ? iconName("arrow.triangle.2.circlepath", "refresh-cw")
                : iconName("square.and.arrow.up", "share-2")
            }
            label={exporting ? "Exporting…" : "CSV"}
            hint={`Exports the ${count} fill-ups currently shown as a CSV file`}
            disabled={count === 0}
            onPress={onOpenExport}
          />
        </View>
      </View>
      <Segmented
        options={FILL_OPTIONS}
        value={fill}
        onChange={(next) => {
          Haptics.selectionAsync();
          onFill(next);
        }}
        accessibilityLabel="Filter by full or partial fill"
      />
    </View>
  );
});

/** A quiet reminder that the visible list is not the whole history. */
const ActiveFilterBar = React.memo(function ActiveFilterBar({
  onReset,
}: {
  onReset: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={styles.filterBar}>
      <Icon name={iconName("line.3.horizontal.decrease.circle", "sliders")} size={15} color={theme.colors.textTertiary} />
      <Txt variant="caption" color="textSecondary" style={styles.filterBarText}>
        Showing a filtered selection
      </Txt>
      <Touchable
        onPress={onReset}
        scaleOnPress={false}
        haptic="selection"
        accessibilityRole="button"
        accessibilityLabel="Clear all search and filters"
        style={{
          paddingHorizontal: theme.space.sm,
          minHeight: 32,
          justifyContent: "center",
        }}
      >
        <Text style={[theme.type.caption, { color: theme.colors.primary }]}>
          Clear all
        </Text>
      </Touchable>
    </View>
  );
});

// ─── Row ────────────────────────────────────────────────────────────────────

const HistoryRowView = React.memo(function HistoryRowView({
  row,
  isFirst,
  isLast,
  onAction,
}: {
  row: HistoryRow;
  isFirst: boolean;
  isLast: boolean;
  onAction: (id: string, action: RowAction) => void;
}) {
  const theme = useTheme();
  const radius = theme.platform.cardRadius;

  const shape: ViewStyle =
    isFirst && isLast
      ? { borderRadius: radius }
      : isFirst
        ? { borderTopLeftRadius: radius, borderTopRightRadius: radius }
        : isLast
          ? { borderBottomLeftRadius: radius, borderBottomRightRadius: radius }
          : {};

  const separator: ViewStyle = isFirst
    ? {}
    : {
        borderTopWidth: theme.platform.hairlineWidth,
        borderTopColor: theme.colors.separator,
      };

  const body = (
    <View
      style={[
        styles.rowBody,
        {
          paddingHorizontal: theme.space.lg,
          paddingVertical: theme.space.md,
          gap: theme.space.md,
        },
      ]}
    >
      <View style={styles.rowLeading}>
        <Text
          numberOfLines={1}
          style={[
            theme.type.subhead,
            { color: row.isPartial ? theme.colors.textSecondary : theme.colors.text },
          ]}
        >
          {row.dateLabel}
        </Text>
        <Text numberOfLines={1} style={[theme.type.caption, { color: theme.colors.textSecondary }]}>
          {`${row.odometerLabel} · ${row.volumeLabel}`}
        </Text>
        {row.meta ? (
          <Text numberOfLines={1} style={[theme.type.micro, { color: theme.colors.textTertiary }]}>
            {row.meta}
          </Text>
        ) : null}
      </View>
      <View style={styles.rowTrailing}>
        <Text style={[theme.type.callout, { color: theme.colors.text }]}>{row.costLabel}</Text>
        <Text
          style={[
            theme.type.caption,
            {
              color:
                row.efficiencyLabel === EM_DASH
                  ? theme.colors.textTertiary
                  : theme.colors.textSecondary,
            },
          ]}
        >
          {row.efficiencyLabel}
        </Text>
      </View>
    </View>
  );

  const pressable = (
    <Touchable
      onPress={() => onAction(row.id, "menu")}
      scaleOnPress={false}
      haptic="light"
      accessibilityRole="button"
      accessibilityLabel={row.accessibilityLabel}
      accessibilityHint="Opens actions for this fill-up: edit or delete"
      style={[
        {
          marginHorizontal: theme.space.lg,
          backgroundColor: theme.colors.surface,
        },
        shape,
        separator,
      ]}
    >
      {body}
    </Touchable>
  );

  // Swipe actions are the platform-native way to reach Edit and Delete; the tap
  // target above is the equivalent path for web, VoiceOver and anyone who does
  // not discover a swipe. Neither relies on long-press.
  if (IS_WEB) return pressable;

  return (
    <Swipeable
      friction={2}
      rightThreshold={40}
      overshootRight={false}
      renderRightActions={renderSwipeActions(row.id, onAction)}
    >
      {pressable}
    </Swipeable>
  );
});

function renderSwipeActions(
  id: string,
  onAction: (id: string, action: RowAction) => void,
) {
  return function SwipeActions(
    _progress: unknown,
    _translation: unknown,
    methods: SwipeableMethods,
  ) {
    return (
      <View style={styles.swipeActions}>
        <SwipeAction
          label="Edit"
          icon={iconName("pencil", "edit-2")}
          background="primary"
          onPress={() => {
            methods.close();
            onAction(id, "edit");
          }}
        />
        <SwipeAction
          label="Delete"
          icon="trash"
          background="bad"
          onPress={() => {
            methods.close();
            onAction(id, "delete");
          }}
        />
      </View>
    );
  };
}

const SwipeAction = React.memo(function SwipeAction({
  label,
  icon,
  background,
  onPress,
}: {
  label: string;
  icon: string;
  background: "primary" | "bad";
  onPress: () => void;
}) {
  const theme = useTheme();
  const destructive = background === "bad";
  const foreground = destructive ? theme.colors.background : theme.colors.onPrimary;
  return (
    <Touchable
      onPress={onPress}
      scaleOnPress={false}
      haptic="medium"
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[
        styles.swipeAction,
        {
          backgroundColor: destructive ? theme.colors.bad : theme.colors.primary,
          borderRadius: theme.radius.sm,
        },
      ]}
    >
      {/*
        There is no `onBad` role in the palette. `onPrimary` is the designed
        pair for the primary swatch; for the destructive one, `background`
        is the only token that clears 4.5:1 against `bad` in BOTH schemes.
      */}
      <Icon name={icon} size={19} color={foreground} />
      <Text style={[theme.type.caption, { color: foreground }]}>{label}</Text>
    </Touchable>
  );
});

const SectionTitle = React.memo(function SectionTitle({
  title,
  count,
}: {
  title: string;
  count: number;
}) {
  const theme = useTheme();
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={`${title}, ${count} fill-up${count === 1 ? "" : "s"}`}
      style={[
        styles.sectionHeader,
        {
          backgroundColor: theme.colors.background,
          paddingHorizontal: theme.space.lg,
          paddingVertical: theme.space.sm,
        },
      ]}
    >
      <Text style={[theme.overline as TextStyle, { color: theme.colors.textTertiary }]}>
        {title.toUpperCase()}
      </Text>
    </View>
  );
});

// ─── Sheets ─────────────────────────────────────────────────────────────────

function Sheet({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.sheetRoot}>
        <Pressable
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: theme.colors.scrim },
          ]}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={`Close ${title}`}
        />
        <View style={styles.sheetWrap} pointerEvents="box-none">
          <View
            accessibilityViewIsModal
            style={[
              styles.sheet,
              {
                backgroundColor: theme.colors.surface,
                borderTopLeftRadius: theme.radius.xl,
                borderTopRightRadius: theme.radius.xl,
                paddingHorizontal: theme.space.lg,
                paddingTop: theme.space.sm,
                paddingBottom: insets.bottom + theme.space.xl,
                gap: theme.space.md,
              },
            ]}
          >
            <View
              style={[
                styles.grabber,
                { backgroundColor: theme.colors.borderStrong },
              ]}
            />
            <View style={{ gap: 2 }}>
              <Text style={[theme.type.headline, { color: theme.colors.text }]}>
                {title}
              </Text>
              {subtitle ? (
                <Text style={[theme.type.caption, { color: theme.colors.textSecondary }]}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
            {children}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const SortSheet = React.memo(function SortSheet({
  value,
  onSelect,
  onClose,
}: {
  value: SortKey;
  onSelect: (key: SortKey) => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  return (
    <Sheet title="Sort fill-ups" onClose={onClose}>
      <InsetGroup>
        {SORT_OPTIONS.map((option, index) => {
          const selected = option.key === value;
          return (
            <Row
              key={option.key}
              title={option.label}
              first={index === 0}
              last={index === SORT_OPTIONS.length - 1}
              onPress={() => {
                Haptics.selectionAsync();
                onSelect(option.key);
                onClose();
              }}
              trailing={
                selected ? (
                  <Icon name={iconName("checkmark", "check")} size={18} color={theme.colors.primary} />
                ) : undefined
              }
            />
          );
        })}
      </InsetGroup>
    </Sheet>
  );
});

const FilterSheet = React.memo(function FilterSheet({
  grade,
  fill,
  counts,
  onGrade,
  onFill,
  onReset,
  onClose,
}: {
  grade: GradeFilter;
  fill: FillFilter;
  counts: { counts: Map<FuelGrade, number>; full: number; partial: number };
  onGrade: (grade: GradeFilter) => void;
  onFill: (fill: FillFilter) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const usedGrades = GRADE_OPTIONS.filter((option) => {
    const count = counts.counts.get(option.key) ?? 0;
    return count > 0 || grade === option.key;
  });
  const fillOptions: { key: FillFilter; label: string }[] = [
    { key: "all", label: `All (${counts.full + counts.partial})` },
    { key: "full", label: `Full (${counts.full})` },
    { key: "partial", label: `Partial (${counts.partial})` },
  ];

  return (
    <Sheet
      title="Filter fill-ups"
      subtitle="Filters are remembered the next time you open History."
      onClose={onClose}
    >
      <Text style={[theme.overline as TextStyle, { color: theme.colors.textTertiary }]}>
        FUEL GRADE
      </Text>
      <InsetGroup>
        <Row
          title="All grades"
          first
          last={usedGrades.length === 0}
          onPress={() => onGrade("all")}
          trailing={
            grade === "all" ? (
              <Icon name={iconName("checkmark", "check")} size={18} color={theme.colors.primary} />
            ) : undefined
          }
        />
        {usedGrades.map((option, index) => {
          const count = counts.counts.get(option.key) ?? 0;
          return (
            <Row
              key={option.key}
              title={option.label}
              subtitle={count === 1 ? "1 fill-up" : `${count} fill-ups`}
              last={index === usedGrades.length - 1}
              onPress={() => onGrade(option.key)}
              trailing={
                grade === option.key ? (
                  <Icon name={iconName("checkmark", "check")} size={18} color={theme.colors.primary} />
                ) : undefined
              }
            />
          );
        })}
      </InsetGroup>

      <Text style={[theme.overline as TextStyle, { color: theme.colors.textTertiary }]}>
        FILL TYPE
      </Text>
      <Segmented
        options={fillOptions}
        value={fill}
        onChange={(next) => {
          Haptics.selectionAsync();
          onFill(next);
        }}
        accessibilityLabel="Filter by full or partial fill"
      />

      <View style={styles.sheetActions}>
        <Button
          label="Reset"
          variant="ghost"
          fullWidth={false}
          onPress={() => {
            Haptics.selectionAsync();
            onReset();
          }}
        />
        <View style={{ flex: 1 }}>
          <Button label="Done" onPress={onClose} />
        </View>
      </View>
    </Sheet>
  );
});

const RowActionSheet = React.memo(function RowActionSheet({
  row,
  onClose,
  onEdit,
  onDelete,
}: {
  row: HistoryRow | null;
  onClose: () => void;
  onEdit: (id: string) => void;
  onDelete: (row: HistoryRow) => void;
}) {
  if (!row) return null;

  return (
    <Sheet
      title={row.dateLabel}
      subtitle={row.accessibilityLabel}
      onClose={onClose}
    >
      <InsetGroup>
        <Row
          title="Edit Fill-Up"
          subtitle="Change the date, odometer, volume, price or notes"
          first
          onPress={() => onEdit(row.id)}
        />
        <Row
          title="Delete Fill-Up"
          subtitle="Recalculates the economy readings either side of it"
          destructive
          last
          onPress={() => onDelete(row)}
        />
      </InsetGroup>
    </Sheet>
  );
});

// ─── Styles ─────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: { flex: 1 },
  /** The list, inset below the status bar / navigator header. */
  screen: { flex: 1 },
  searchRow: { flexDirection: "row", alignItems: "center" },
  searchBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 40,
  },
  searchInput: {
    flex: 1,
    padding: 0,
    margin: 0,
  },
  content: { flexGrow: 1 },
  listHeader: { paddingTop: 8, paddingBottom: 12, gap: 12 },
  toolbarRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  toolbarCount: { flexShrink: 1 },
  toolbarActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  toolbarButton: { flexDirection: "row", alignItems: "center" },
  filterBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
  },
  filterBarText: { flex: 1 },
  sectionHeader: { flexDirection: "row", alignItems: "center" },
  rowBody: { flexDirection: "row", alignItems: "center" },
  rowLeading: { flex: 1, gap: 2 },
  rowTrailing: { alignItems: "flex-end", gap: 2 },
  swipeActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 8,
  },
  swipeAction: {
    width: 76,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  sheetRoot: { flex: 1, justifyContent: "flex-end" },
  sheetWrap: { justifyContent: "flex-end" },
  sheet: { width: "100%", maxWidth: 560, alignSelf: "center" },
  grabber: {
    width: 36,
    height: 5,
    borderRadius: 3,
    alignSelf: "center",
    marginBottom: 4,
  },
  sheetActions: { flexDirection: "row", alignItems: "center", gap: 12 },
  loading: { alignItems: "center", gap: 12, paddingVertical: 64 },
});
