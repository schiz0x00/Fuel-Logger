import React from "react";
import { Platform, StyleSheet, TextInput, View, type TextInput as TextInputType } from "react-native";

import { useScreenInsets } from "@/components/layout";
import { Card, Icon, InsetGroup, SectionHeader, Touchable, Txt } from "@/components/ui";
import { useTheme, type Theme } from "@/theme";

/**
 * The form primitives, in one place.
 *
 * There are two families. The "sheet" family (Field in a FieldRow inside a
 * FieldGroup, with SheetBar) is the fill-up and trip forms. The "grouped"
 * family (FormGroup with a StackedField) is the vehicle and maintenance
 * forms. They are not the same component: the sheet family's labels sit
 * beside their inputs, the grouped family's labels sit above them.
 */

export function useIconName(): (sf: string, feather: string) => string {
  const theme = useTheme();
  return (sf, feather) => (theme.isIOS ? sf : feather);
}

export function sym(sf: string, feather: string): string {
  return Platform.OS === "ios" ? sf : feather;
}

export function groupSurface(theme: Theme): string {
  return theme.isIOS ? theme.colors.surface : theme.colors.fill;
}

// ─── Sheet family ─────────────────────────────────────────────────────────────

/** Feather renders glyphs as text, which VoiceOver will otherwise read aloud. */
export function Decorative({ children }: { children: React.ReactNode }) {
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants">
      {children}
    </View>
  );
}

/**
 * The form's surface. iOS gets an inset-grouped container with hairlines
 * between rows; Android gets a Material surface with tonal elevation. Same
 * product, each platform's language.
 */
export function FieldGroup({ children }: { children: React.ReactNode }) {
  const theme = useTheme();
  if (theme.isIOS) return <InsetGroup>{children}</InsetGroup>;
  // Unpadded: FieldRow owns the padding, so the Material separator spans the
  // card edge to edge instead of floating 16px in from both sides.
  return <Card padded={false}>{children}</Card>;
}

export function FieldRow({ children, divided }: { children: React.ReactNode; divided?: boolean }) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.fieldRow,
        {
          paddingHorizontal: theme.space.lg,
          paddingVertical: theme.space.md,
          borderTopWidth: divided === true ? theme.platform.hairlineWidth : 0,
          borderTopColor: theme.colors.separator,
        },
      ]}
    >
      {children}
    </View>
  );
}

/**
 * The Cancel / title / Save bar the sheet forms open under.
 *
 * The buttons take the platform's minimum touch target — 44 on iOS, 48 on
 * Android — so a bar sized with one platform's number is not 4dp short of a
 * legal target on the other.
 */
export function SheetBar({
  title,
  subtitle,
  onCancel,
  onSave,
}: {
  title: string;
  subtitle?: string;
  onCancel: () => void;
  onSave: () => void;
}) {
  const theme = useTheme();
  // headerShown: false, so this bar owns the top inset — none on an iOS sheet,
  // which sits below the status bar; the full status bar on Android.
  const { top } = useScreenInsets({ presentation: "sheet" });
  return (
    <View
      style={[
        styles.sheetBar,
        {
          paddingTop: top + theme.space.sm,
          paddingHorizontal: theme.space.lg,
          paddingBottom: theme.space.sm,
          backgroundColor: theme.colors.surface,
          borderBottomWidth: theme.platform.hairlineWidth,
          borderBottomColor: theme.colors.separator,
        },
      ]}
    >
      <Touchable
        onPress={onCancel}
        scaleOnPress={false}
        accessibilityRole="button"
        accessibilityLabel="Cancel"
        accessibilityHint="Closes this form without saving"
        style={[styles.barButton, { minHeight: theme.platform.minTouch }]}
      >
        <Txt variant="callout" color="textSecondary">
          Cancel
        </Txt>
      </Touchable>
      <View style={styles.barTitle}>
        <Txt variant="callout" center numberOfLines={1}>
          {title}
        </Txt>
        {typeof subtitle === "string" && subtitle !== "" ? (
          <Txt variant="caption" color="textTertiary" center numberOfLines={1}>
            {subtitle}
          </Txt>
        ) : null}
      </View>
      <Touchable
        onPress={onSave}
        haptic="medium"
        scaleOnPress={false}
        accessibilityRole="button"
        accessibilityLabel="Save"
        style={[styles.barButton, { minHeight: theme.platform.minTouch }]}
      >
        <Txt variant="callout" style={{ color: theme.colors.primary }}>
          Save
        </Txt>
      </Touchable>
    </View>
  );
}

export function FieldLabel({
  children,
  suffix,
}: {
  children: React.ReactNode;
  suffix?: string;
}) {
  return (
    <Txt variant="subhead" color="textSecondary">
      {children}
      {typeof suffix === "string" && suffix !== "" ? ` (${suffix})` : ""}
    </Txt>
  );
}

export function Field({
  label,
  value,
  onChangeText,
  placeholder,
  numeric,
  integer,
  autoFocus,
  hint,
  error,
  onBlur,
  returnKeyType = "next",
  onSubmitEditing,
  inputRef,
  multiline,
  suffix,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder: string;
  numeric?: boolean;
  integer?: boolean;
  autoFocus?: boolean;
  hint?: string;
  error?: string | null;
  onBlur?: () => void;
  returnKeyType?: "next" | "done";
  onSubmitEditing?: () => void;
  inputRef?: React.RefObject<TextInput | null>;
  multiline?: boolean;
  /** A unit marker on the label, e.g. the currency symbol on a price field. */
  suffix?: string;
}) {
  const theme = useTheme();
  const icon = useIconName();
  const hasError = typeof error === "string" && error !== "";
  // The visible label carries the suffix, so the spoken one must too —
  // otherwise VoiceOver reads "Total" and never says which currency.
  const spokenLabel =
    typeof suffix === "string" && suffix !== "" ? `${label}, ${suffix}` : label;
  // The input itself carries its hint (or its error, when there is one), the
  // way StackedField does: a screen-reader user who lands on the field hears
  // what a sighted user reads under it, including why a save was refused.
  const spokenHint = hasError && error ? error : hint;
  return (
    <View style={styles.fieldBlock}>
      <FieldLabel suffix={suffix}>{label}</FieldLabel>
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={onChangeText}
        onBlur={onBlur}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.placeholder}
        autoFocus={autoFocus}
        autoCorrect={false}
        autoComplete="off"
        spellCheck={false}
        multiline={multiline}
        // iOS takes the keyboard from keyboardType, Android from inputMode;
        // passing both on both platforms makes the two disagree.
        keyboardType={
          numeric === true && Platform.OS === "ios"
            ? integer === true
              ? "number-pad"
              : "decimal-pad"
            : undefined
        }
        inputMode={
          numeric === true ? (integer === true ? "numeric" : "decimal") : "text"
        }
        returnKeyType={multiline === true ? "default" : returnKeyType}
        onSubmitEditing={onSubmitEditing}
        selectionColor={theme.colors.primary}
        accessibilityLabel={spokenLabel}
        accessibilityHint={spokenHint}
        style={[
          styles.input,
          theme.type.body,
          {
            color: theme.colors.inputText,
            backgroundColor: theme.colors.input,
            borderRadius: theme.radius.md,
            borderWidth: hasError ? 1.5 : theme.platform.hairlineWidth,
            borderColor: hasError ? theme.colors.bad : theme.colors.border,
            minHeight: multiline === true ? 88 : theme.platform.minTouch + 8,
          },
          multiline === true ? styles.multilineInput : null,
        ]}
      />
      {hasError ? (
        <View style={styles.hintRow}>
          <Decorative>
            <Icon name={icon("exclamationmark.circle.fill", "alert-circle")} size={13} color={theme.colors.bad} />
          </Decorative>
          <Txt variant="caption" style={[styles.hintText, { color: theme.colors.bad }]} accessibilityLiveRegion="polite">
            {error}
          </Txt>
        </View>
      ) : typeof hint === "string" && hint !== "" ? (
        <Txt variant="caption" color="textTertiary" style={styles.hintText}>
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}

/** A tappable phrase inside a hint line. */
export function InlineAction({
  label,
  onPress,
  tone = "primary",
}: {
  label: string;
  onPress: () => void;
  tone?: "primary" | "bad";
}) {
  const theme = useTheme();
  return (
    <Touchable
      onPress={onPress}
      haptic="selection"
      scaleOnPress={false}
      hitSlop={theme.hitSlop}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={styles.inlineAction}
    >
      <Txt
        variant="caption"
        style={{
          color: tone === "bad" ? theme.colors.bad : theme.colors.primary,
        }}
      >
        {label}
      </Txt>
    </Touchable>
  );
}

export function Note({
  icon,
  tone = "neutral",
  children,
}: {
  icon: string;
  tone?: "neutral" | "warning" | "info";
  children: React.ReactNode;
}) {
  const theme = useTheme();
  // The icon carries the meaning as much as the colour does, so a warning is
  // never signalled by hue alone.
  const accent =
    tone === "warning" ? theme.colors.warning : tone === "info" ? theme.colors.info : theme.colors.textSecondary;
  return (
    <View
      style={[
        styles.note,
        {
          backgroundColor: theme.colors.fill,
          borderColor: tone === "neutral" ? theme.colors.borderStrong : accent,
          borderRadius: theme.radius.md,
        },
      ]}
    >
      <Decorative>
        <Icon name={icon} size={15} color={accent} />
      </Decorative>
      <Txt variant="caption" color="textSecondary" style={styles.noteText}>
        {children}
      </Txt>
    </View>
  );
}

export function Checkbox({
  checked,
  label,
  onPress,
}: {
  checked: boolean;
  label: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  const icon = useIconName();
  return (
    <Touchable
      onPress={onPress}
      haptic="selection"
      scaleOnPress={false}
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      style={[
        styles.checkbox,
        {
          borderRadius: theme.radius.md,
          backgroundColor: checked ? theme.colors.selected : theme.colors.fill,
          borderColor: checked ? theme.colors.primary : theme.colors.border,
        },
      ]}
    >
      <View
        style={[
          styles.checkboxBox,
          { borderColor: checked ? theme.colors.primary : theme.colors.borderStrong },
        ]}
      >
        {checked ? (
          <Decorative>
            <Icon name={icon("checkmark", "check")} size={14} color={theme.colors.primary} />
          </Decorative>
        ) : null}
      </View>
      <Txt variant="caption" color="text" style={styles.checkboxLabel}>
        {label}
      </Txt>
    </Touchable>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  glyph,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  glyph?: string;
}) {
  const theme = useTheme();
  return (
    <Touchable
      onPress={onPress}
      haptic="none"
      scaleOnPress={false}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      style={[
        styles.chip,
        {
          borderRadius: theme.radius.pill,
          minHeight: theme.platform.minTouch - 8,
          backgroundColor: selected ? theme.colors.selected : theme.colors.fill,
          borderColor: selected ? theme.colors.primary : theme.colors.border,
        },
      ]}
    >
      {typeof glyph === "string" ? (
        <Decorative>
          <Icon
            name={glyph}
            size={13}
            color={selected ? theme.colors.primary : theme.colors.textSecondary}
          />
        </Decorative>
      ) : null}
      <Txt variant="caption" color={selected ? "primary" : "text"} numberOfLines={1}>
        {label}
      </Txt>
    </Touchable>
  );
}

// ─── Grouped family ───────────────────────────────────────────────────────────

export function Glyph({
  name,
  size = 20,
  color,
}: {
  name: string;
  size?: number;
  color: string;
}) {
  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Icon name={name} size={size} color={color} />
    </View>
  );
}

export function StackedField({
  label,
  value,
  onChange,
  placeholder,
  error,
  hint,
  required,
  optional,
  autoFocus,
  inputRef,
  nextRef,
  keyboardType = "default",
  maxLength,
  multiline,
  onBlur,
  suffix,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  error?: string | null;
  hint?: string;
  required?: boolean;
  optional?: boolean;
  autoFocus?: boolean;
  /** Bound to this input so the PREVIOUS field's "next" key can focus it. */
  inputRef?: React.RefObject<TextInputType | null>;
  nextRef?: React.RefObject<TextInputType | null>;
  keyboardType?: "default" | "numeric" | "decimal-pad" | "number-pad";
  maxLength?: number;
  multiline?: boolean;
  onBlur?: () => void;
  /** A currency symbol, shown in the label so a bare amount is not ambiguous. */
  suffix?: string;
}) {
  const theme = useTheme();
  const hasError = typeof error === "string" && error !== "";
  // The input carries its error when there is one, the way Field does: a
  // screen-reader user who lands on the field hears why the save was refused,
  // not the hint the error replaced on screen.
  const spokenHint = hasError && error ? error : hint;
  const hasSuffix = typeof suffix === "string" && suffix !== "";
  // The visible label carries the suffix, so the spoken one must too —
  // otherwise VoiceOver reads "COST" and never says which currency. Omitting
  // `required` announces the field as required, as the maintenance form's
  // fields are all required unless marked optional; `required={false}` is
  // how a form whose optional fields carry no suffix says the opposite.
  const spokenLabel = [
    label,
    ...(hasSuffix ? [suffix] : []),
    ...(optional || required === false ? [] : ["required"]),
  ].join(", ");
  return (
    <View style={styles.field}>
      <Txt variant="footnote" color="textSecondary">
        {label.toUpperCase()}
        {hasSuffix ? ` (${suffix})` : ""}
        {required ? " *" : ""}
        {optional ? " — OPTIONAL" : ""}
      </Txt>
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={onChange}
        onBlur={onBlur}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.placeholder}
        keyboardType={keyboardType}
        autoFocus={autoFocus}
        maxLength={maxLength}
        multiline={multiline === true}
        textAlignVertical={multiline === true ? "top" : "center"}
        returnKeyType={nextRef ? "next" : "done"}
        onSubmitEditing={() => nextRef?.current?.focus()}
        accessibilityLabel={spokenLabel}
        accessibilityHint={spokenHint}
        style={[
          styles.stackedInput,
          multiline === true ? styles.inputMultiline : null,
          {
            minHeight: theme.platform.minTouch,
            backgroundColor: theme.colors.input,
            borderColor: hasError ? theme.colors.bad : theme.colors.border,
            borderRadius: theme.platform.controlRadius,
            color: theme.colors.inputText,
          },
        ]}
        selectionColor={theme.colors.primary}
      />
      {hasError ? (
        <View style={styles.inlineError} accessibilityLiveRegion="polite">
          <Glyph
            name={sym("exclamationmark.circle.fill", "alert-circle")}
            size={14}
            color={theme.colors.bad}
          />
          <Txt variant="caption" color="bad" style={styles.flex}>
            {error}
          </Txt>
        </View>
      ) : hint ? (
        <Txt variant="caption" color="textTertiary">
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}

export function FormGroup({
  title,
  footer,
  children,
}: {
  title: string;
  footer?: string;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={styles.group}>
      <SectionHeader title={title} />
      <InsetGroup
        style={
          theme.isIOS
            ? undefined
            : {
                backgroundColor: theme.colors.fill,
                borderWidth: 0,
                borderRadius: theme.radius.xl,
              }
        }
      >
        <View
          style={[styles.groupBody, { backgroundColor: groupSurface(theme) }]}
        >
          {children}
        </View>
      </InsetGroup>
      {footer ? (
        <Txt variant="footnote" color="textSecondary" style={styles.footer}>
          {footer}
        </Txt>
      ) : null}
    </View>
  );
}

export function ActionRow({
  title,
  subtitle,
  icon,
  onPress,
  destructive,
  disabled,
  first,
  selected,
}: {
  title: string;
  subtitle?: string;
  icon: string;
  onPress: () => void;
  destructive?: boolean;
  disabled?: boolean;
  first?: boolean;
  selected?: boolean;
}) {
  const theme = useTheme();
  return (
    <Touchable
      onPress={onPress}
      scaleOnPress={false}
      haptic={destructive ? "medium" : "light"}
      disabled={disabled}
      accessibilityRole={selected === true ? "radio" : "button"}
      accessibilityState={{
        disabled: disabled === true,
        selected,
        checked: selected,
      }}
      accessibilityLabel={title}
      accessibilityHint={subtitle}
      style={[
        styles.actionRow,
        {
          minHeight: theme.platform.minTouch,
          backgroundColor: groupSurface(theme),
          borderTopWidth: first ? 0 : theme.platform.hairlineWidth,
          borderTopColor: theme.colors.separator,
          opacity: disabled ? 0.45 : 1,
        },
      ]}
    >
      <Glyph
        name={icon}
        color={destructive ? theme.colors.bad : theme.colors.info}
      />
      <View style={styles.actionText}>
        <Txt variant="body" color={destructive ? "bad" : "text"}>
          {title}
        </Txt>
        {subtitle ? (
          <Txt variant="footnote" color="textSecondary">
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {selected === true ? (
        <Glyph name={sym("checkmark", "check")} size={18} color={theme.colors.primary} />
      ) : null}
    </Touchable>
  );
}

const styles = StyleSheet.create({
  fieldRow: { gap: 6 },
  fieldBlock: { gap: 6 },
  input: { paddingHorizontal: 14, paddingVertical: 12 },
  multilineInput: { textAlignVertical: "top" },
  hintRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  hintText: { flex: 1 },
  inlineAction: { paddingHorizontal: 4, paddingVertical: 6 },
  note: { flexDirection: "row", gap: 8, borderWidth: 1, padding: 12, alignItems: "flex-start" },
  noteText: { flex: 1 },
  checkbox: { flexDirection: "row", alignItems: "center", gap: 10, padding: 10 },
  checkboxBox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxLabel: { flex: 1 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    maxWidth: "100%",
  },
  group: { gap: 8 },
  groupBody: { padding: 16, gap: 16 },
  footer: { paddingHorizontal: 4 },
  flex: { flex: 1 },
  field: { gap: 8 },
  inlineError: { flexDirection: "row", alignItems: "center", gap: 8 },
  stackedInput: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 12, fontSize: 16 },
  inputMultiline: { minHeight: 96, paddingTop: 12 },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  actionText: { flex: 1, gap: 4 },
  sheetBar: { flexDirection: "row", alignItems: "center", gap: 8 },
  barButton: { minWidth: 60, justifyContent: "center" },
  barTitle: { flex: 1, alignItems: "center" },
});
