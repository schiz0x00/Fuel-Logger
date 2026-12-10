import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import React, { useRef, useState } from "react";
import {
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { KeyboardAwareScrollViewCompat } from "@/components/KeyboardAwareScrollViewCompat";
import { useScreenInsets } from "@/components/layout";
import { Button, Txt, Touchable } from "@/components/ui";
import { useSettings } from "@/context/SettingsContext";
import { useMoney } from "@/hooks/useMoney";
import { currencySymbol } from "@/utils/currency";
import type { UnitSystem } from "@/utils/units";
import { distanceLabel, distanceSingularLabel, efficiencyLabel, priceLabel, volumeLabel } from "@/utils/units";
import { formatNumber } from "@/utils/localeNumber";
import { useTheme } from "@/theme";

/**
 * First run.
 *
 * The app used to open straight onto a dashboard that said "Add a vehicle to
 * get started", which teaches a new user nothing. This explains what the app is
 * for, sets the unit system from the device locale (so a metric user does not
 * start in miles), and gets them to a first vehicle.
 *
 * Every step is skippable. None of it is a wall.
 */

type Step = "welcome" | "units" | "vehicle";

const SAMPLE = { volume: 11.4, price: 3.42, distance: 320 };

export default function OnboardingScreen() {
  const theme = useTheme();
  const { top, bottom } = useScreenInsets();
  const router = useRouter();
  const { addVehicle, completeOnboarding, unitSystem } = useSettings();
  const { formatUnit, code } = useMoney();

  const [step, setStep] = useState<Step>("welcome");
  // Set synchronously by the first finish, so a second tap landing before
  // the redirect unmounts this screen cannot add the first vehicle twice.
  const finishedRef = useRef(false);
  const [name, setName] = useState("");
  const makeRef = useRef<TextInput>(null);
  const [make, setMake] = useState("");

  // The units step follows the SETTING, not the value that happened to be
  // there at the first render.
  //
  // `useState(unitSystem)` captures the value once. The onboarding gate
  // blocks rendering until the settings read resolves, so the captured value
  // is normally right -- but the fresh-install path seeds the unit system
  // from the device locale as part of that same read, and any later change
  // to the setting would leave this screen showing a stale choice that the
  // rest of the app disagreed with.
  //
  // So the choice is stored as "unset" until the user makes one, and the
  // setting is read live until then. A unit picked here is never
  // overwritten, because a picked unit is no longer "unset".
  const [chosenUnits, setChosenUnits] = useState<UnitSystem | null>(null);
  const units = chosenUnits ?? unitSystem;

  const sampleEfficiency =
    units === "imperial"
      ? formatNumber(SAMPLE.distance / SAMPLE.volume, 1)
      : formatNumber((SAMPLE.volume / SAMPLE.distance) * 100, 1);

  // The welcome copy sits next to a glyph standing in for "money". A user
  // whose fuel is priced in euros should not meet a dollar sign on the very
  // first screen, so the glyph borrows their own symbol.
  const symbol = currencySymbol(code);

  function finish() {
    if (finishedRef.current) return;
    finishedRef.current = true;
    const trimmed = name.trim();
    if (trimmed) {
      addVehicle({ name: trimmed, make: make.trim(), model: "", year: "", fuelType: "gasoline" });
    }
    completeOnboarding(units);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.replace("/(tabs)");
  }

  return (
    <View style={[styles.root, { backgroundColor: theme.colors.background }]}>
      {/* The footer is outside the scroll view, so the keyboard has to be told
          how much room it needs to leave: one button's height, its top padding
          and the gap under it. Without this the "vehicle" step — which opens
          with `autoFocus` — covers Start tracking, the only way off the step. */}
      <KeyboardAwareScrollViewCompat
        bottomOffset={theme.platform.minTouch + theme.space.xxl}
        contentContainerStyle={[
          styles.content,
          // The footer below owns the bottom inset.
          { paddingTop: top + theme.space.xxl, paddingBottom: theme.space.xl },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {step === "welcome" ? (
          <View style={styles.block}>
            <View
              style={[
                styles.mark,
                { backgroundColor: theme.colors.primary, borderRadius: theme.radius.xl },
              ]}
            >
              <Text style={[styles.markGlyph, { color: theme.colors.onPrimary }]} accessible={false}>⛽</Text>
            </View>

            <Txt variant="title1">Know what your car really costs</Txt>
            <Txt variant="body" color="textSecondary">
              Log a fill-up in a few seconds. Fuel Logger works out your real
              fuel economy, what you spend per {distanceSingularLabel(units)}, and
              when the next one is due.
            </Txt>

            <View style={styles.points}>
              {[
                ["economy", "Real fuel economy, measured tank to tank"],
                ["money", `Cost per ${distanceSingularLabel(units)}, monthly and lifetime`],
                ["service", "Service history and reminders"],
              ].map(([icon, text]) => (
                <View key={text} style={styles.point}>
                  <Text style={[styles.pointGlyph, { color: theme.colors.primary }]} accessible={false}>
                    {icon === "economy" ? "↗" : icon === "money" ? symbol : "✓"}
                  </Text>
                  <Txt variant="subhead" color="textSecondary" style={styles.pointText}>
                    {text}
                  </Txt>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {step === "units" ? (
          <View style={styles.block}>
            <Txt variant="title2">How do you measure distance?</Txt>
            <Txt variant="subhead" color="textSecondary">
              You can change this later. It only affects how new entries are
              recorded — anything you have already logged is converted for
              display.
            </Txt>

            <View style={styles.unitRow}>
              {(["imperial", "metric"] as const).map((u) => (
                <UnitOption
                  key={u}
                  unit={u}
                  selected={u === units}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setChosenUnits(u);
                  }}
                />
              ))}
            </View>

            <View
              style={[
                styles.preview,
                { backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg },
              ]}
            >
              <Txt variant="micro" color="textTertiary">
                A TYPICAL FILL-UP WILL LOOK LIKE
              </Txt>
              <Txt variant="title2" style={styles.previewValue}>
                {sampleEfficiency}{" "}
                <Txt variant="footnote" color="textSecondary">
                  {efficiencyLabel(units)}
                </Txt>
              </Txt>
              <Txt variant="footnote" color="textSecondary">
                {formatNumber(SAMPLE.volume, 1)} {volumeLabel(units)} at {formatUnit(SAMPLE.price)}
                {priceLabel(units)} covering {formatNumber(SAMPLE.distance)} {distanceLabel(units)}
              </Txt>
            </View>
          </View>
        ) : null}

        {step === "vehicle" ? (
          <View style={styles.block}>
            <Txt variant="title2">Add your first vehicle</Txt>
            <Txt variant="subhead" color="textSecondary">
              A nickname is enough. You can fill in the rest whenever you like.
            </Txt>

            <View style={styles.field}>
              <Txt variant="footnote" color="textSecondary">
                NICKNAME
              </Txt>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="Daily driver"
                placeholderTextColor={theme.colors.placeholder}
                autoFocus
                returnKeyType="next"
                onSubmitEditing={() => makeRef.current?.focus()}
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.colors.input,
                    borderColor: theme.colors.border,
                    color: theme.colors.inputText,
                    borderRadius: theme.platform.controlRadius,
                    minHeight: theme.platform.minTouch,
                  },
                ]}
                selectionColor={theme.colors.primary}
                accessibilityLabel="Vehicle nickname"
              />
            </View>

            <View style={styles.field}>
              <Txt variant="footnote" color="textSecondary">
                MAKE (OPTIONAL)
              </Txt>
              <TextInput
                ref={makeRef}
                value={make}
                onChangeText={setMake}
                placeholder="Toyota"
                placeholderTextColor={theme.colors.placeholder}
                returnKeyType="done"
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.colors.input,
                    borderColor: theme.colors.border,
                    color: theme.colors.inputText,
                    borderRadius: theme.platform.controlRadius,
                    minHeight: theme.platform.minTouch,
                  },
                ]}
                selectionColor={theme.colors.primary}
                accessibilityLabel="Vehicle make"
              />
            </View>

            <Txt variant="footnote" color="textTertiary">
              You can skip this and add a vehicle later from Settings.
            </Txt>
          </View>
        ) : null}
      </KeyboardAwareScrollViewCompat>

      <View
        style={[
          styles.footer,
          {
            paddingBottom: bottom + theme.space.lg,
            borderTopColor: theme.colors.border,
          },
        ]}
      >
        {step === "welcome" ? (
          <>
            <Button label="Get started" onPress={() => setStep("units")} />
            <Button label="Not now" variant="ghost" onPress={finish} />
          </>
        ) : null}
        {step === "units" ? (
          <Button
            label="Continue"
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              setStep("vehicle");
            }}
          />
        ) : null}
        {step === "vehicle" ? (
          <Button
            label={name.trim() ? "Start tracking" : "Skip for now"}
            onPress={finish}
            disabled={false}
          />
        ) : null}
      </View>
    </View>
  );
}

function UnitOption({
  unit,
  selected,
  onPress,
}: {
  unit: UnitSystem;
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const label = unit === "imperial" ? "Miles & gallons" : "Kilometres & litres";
  const sub = unit === "imperial" ? "MPG" : "L/100 km";

  return (
    <Touchable
      onPress={onPress}
      scaleOnPress={false}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      style={[
        styles.unit,
        {
          backgroundColor: selected ? theme.colors.selected : theme.colors.surface,
          borderColor: selected ? theme.colors.primary : theme.colors.border,
          borderRadius: theme.radius.lg,
          minHeight: theme.platform.minTouch * 1.6,
        },
      ]}
    >
      <Txt variant="headline" color={selected ? "text" : "textSecondary"}>
        {label}
      </Txt>
      <Txt variant="footnote" color="textTertiary">
        {sub}
      </Txt>
    </Touchable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 24, flexGrow: 1 },
  block: { gap: 12, flex: 1 },
  mark: {
    width: 72,
    height: 72,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  markGlyph: { fontSize: 32, lineHeight: 40 },
  points: { gap: 14, marginTop: 12 },
  point: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  pointGlyph: { fontSize: 18, lineHeight: 22, width: 20, textAlign: "center" },
  pointText: { flex: 1 },
  unitRow: { flexDirection: "row", gap: 12, marginTop: 8 },
  unit: { flex: 1, padding: 18, gap: 4, justifyContent: "center" },
  preview: { padding: 18, gap: 6, marginTop: 12 },
  previewValue: { marginTop: 2 },
  field: { gap: 6, marginTop: 8 },
  input: { paddingHorizontal: 14, fontSize: 16, fontFamily: "Inter_400Regular" },
  footer: {
    paddingHorizontal: 24,
    paddingTop: 12,
    gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
