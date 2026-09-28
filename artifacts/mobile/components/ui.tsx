import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { SymbolView } from "expo-symbols";
import React, { useCallback } from "react";
import {
  ActivityIndicator,
  type ColorValue,
  Platform,
  Pressable,
  type PressableProps,
  StyleSheet,
  Text,
  type TextProps,
  type TextStyle,
  View,
  type ViewProps,
  type ViewStyle,
} from "react-native";
import Animated, {
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { scheduleOnUI } from "react-native-worklets";

import { useTheme, type Theme } from "@/theme";

/**
 * The shared vocabulary of the app.
 *
 * Screens compose these rather than hand-rolling Pressables and Views. That
 * is what makes touch targets, pressed states, haptics, type scale and
 * accessibility consistent without anyone having to remember: the previous
 * code had 49 Pressables and not one accessibilityLabel.
 */

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** Press-scale worklets. Defined at module scope so the UI thread is handed the
 *  same compiled worklet for every control rather than one per render. */
const pressInWorklet = (scale: SharedValue<number>) => {
  "worklet";
  scale.value = withSpring(0.97, { damping: 20, stiffness: 400 });
};

const pressOutWorklet = (scale: SharedValue<number>) => {
  "worklet";
  scale.value = withSpring(1, { damping: 18, stiffness: 320 });
};

/**
 * Diameter of the Material floating action button, in points.
 *
 * Exported because the screens that render one have to reserve exactly this
 * much scrollable content below their last row — a FAB drawn over the final
 * entry of a list is the classic Android layout bug, and two hard-coded 56s
 * that agree today are two numbers that drift the first time the FAB resizes.
 */
export const FAB_HEIGHT = 56;

/** How far a pressed surface dims. Resting opacity is always 1. */
const PRESSED_OPACITY = 0.94;

// ─── Text ───────────────────────────────────────────────────────────────────

type TypeVariant = keyof Theme["type"];

export function Txt({
  variant = "body",
  color = "text",
  center,
  style,
  ...rest
}: TextProps & {
  variant?: TypeVariant;
  color?: keyof Theme["colors"];
  center?: boolean;
}) {
  const theme = useTheme();
  return (
    <Text
      {...rest}
      style={[
        theme.type[variant as TypeVariant],
        { color: theme.colors[color] },
        center && styles.center,
        style,
      ]}
    />
  );
}

/** Small uppercase section header. */
export function SectionHeader({
  title,
  action,
  style,
}: {
  title: string;
  action?: React.ReactNode;
  style?: ViewStyle;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.sectionHeader, style]}>
      <Text style={[theme.overline as TextStyle, { color: theme.colors.textTertiary }]}>
        {title.toUpperCase()}
      </Text>
      {action}
    </View>
  );
}

// ─── Surfaces ───────────────────────────────────────────────────────────────

export function Card({
  style,
  padded = true,
  ...rest
}: ViewProps & { padded?: boolean }) {
  const theme = useTheme();
  return (
    <View
      {...rest}
      style={[
        {
          backgroundColor: theme.colors.surface,
          borderRadius: theme.platform.cardRadius,
          borderWidth: theme.platform.hairlineWidth,
          borderColor: theme.colors.border,
          padding: padded ? theme.space.lg : 0,
          // Android surfaces are separated by tonal elevation rather than a
          // hairline; iOS uses the hairline and no shadow.
          ...(theme.platform.surfaceElevation
            ? { elevation: 1 }
            : {
                shadowColor: "#000",
                shadowOpacity: theme.isDark ? 0.3 : 0.05,
                shadowRadius: 8,
                shadowOffset: { width: 0, height: 2 },
              }),
        },
        style,
      ]}
    />
  );
}

/** iOS inset-grouped list section: a rounded container of rows. */
export function InsetGroup({ style, ...rest }: ViewProps) {
  const theme = useTheme();
  return (
    <View
      {...rest}
      style={[
        {
          backgroundColor: theme.colors.surface,
          borderRadius: theme.radius.lg,
          overflow: "hidden",
          borderWidth: theme.platform.hairlineWidth,
          borderColor: theme.colors.border,
        },
        style,
      ]}
    />
  );
}

// ─── Pressables ─────────────────────────────────────────────────────────────

export interface TouchableProps extends Omit<PressableProps, "style"> {
  style?: ViewStyle | ViewStyle[];
  /** Scales down slightly on press. Off for full-width list rows. */
  scaleOnPress?: boolean;
  /**
   * Fill applied while held. Defaults to `colors.fill`, which is right for a
   * control sitting on a card. A control that brings its own brand fill passes
   * the pressed step of that fill — pressing a primary action must darken the
   * brand, not flash neutral grey over it.
   */
  pressedBackgroundColor?: string;
  haptic?: "none" | "light" | "medium" | "selection" | "success";
  children?: React.ReactNode;
}

function fireHaptic(kind: TouchableProps["haptic"]) {
  switch (kind) {
    case "light":
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      break;
    case "medium":
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      break;
    case "selection":
      Haptics.selectionAsync();
      break;
    case "success":
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      break;
    default:
      break;
  }
}

/**
 * Every pressable in the app goes through here, which is what guarantees a
 * 44pt/48dp minimum target, a pressed state, haptics, and Android ripple.
 */
export function Touchable({
  style,
  scaleOnPress = true,
  pressedBackgroundColor,
  haptic = "light",
  onPressIn,
  onPress,
  children,
  ...rest
}: TouchableProps) {
  const theme = useTheme();
  const scale = useSharedValue(1);

  // Only the scale is animated here. Opacity is driven by the press state in
  // the style callback below, so a control rests at full opacity — hard-coding
  // the dimmed value into the resting style washed out every amber tile in
  // the app, permanently, whether or not anyone was touching it.
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const pressedFill = pressedBackgroundColor ?? theme.colors.fill;

  // Press feedback has to reach the UI thread, or the scale-down animates a
  // frame late against a fast scroll. scheduleOnUI (which supersedes the
  // deprecated runOnUI) is what carries a JS-thread Pressable event across —
  // and it is also what keeps the React Compiler from treating the shared
  // value as a mutation of something it has memoised as immutable.
  const handlePressIn = useCallback<NonNullable<PressableProps["onPressIn"]>>(
    (e) => {
      if (haptic !== "none") fireHaptic(haptic);
      if (scaleOnPress) {
        scheduleOnUI(pressInWorklet, scale);
      }
      onPressIn?.(e);
    },
    [haptic, onPressIn, scale, scaleOnPress],
  );

  const handlePressOut = useCallback(() => {
    if (!scaleOnPress) return;
    scheduleOnUI(pressOutWorklet, scale);
  }, [scale, scaleOnPress]);

  return (
    <AnimatedPressable
      {...rest}
      onPress={onPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      hitSlop={theme.platform.minTouch > 44 ? 0 : 8}
      style={({ pressed }: { pressed: boolean }) => [
        // Before `style` on purpose: a background the caller set explicitly
        // outranks the default press fill, and the press shows as the dim
        // below instead of repainting the control.
        pressed
          ? {
              backgroundColor: pressedFill,
              opacity: PRESSED_OPACITY,
            }
          : null,
        style,
        animatedStyle,
        theme.platform.isAndroid
          ? { android_ripple: { color: theme.colors.fill } }
          : null,
      ]}
    >
      {children}
    </AnimatedPressable>
  );
}

// ─── Buttons ────────────────────────────────────────────────────────────────

export function Button({
  label,
  onPress,
  variant = "primary",
  icon,
  disabled,
  loading,
  fullWidth = true,
  accessibilityHint,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "ghost" | "destructive";
  icon?: React.ComponentProps<typeof Feather>["name"];
  disabled?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  accessibilityHint?: string;
  style?: ViewStyle;
}) {
  const theme = useTheme();
  const isDisabled = disabled === true || loading === true;

  const background =
    variant === "primary"
      ? theme.colors.primary
      : variant === "destructive"
        ? theme.colors.bad
        : variant === "secondary"
          ? theme.colors.fill
          : "transparent";
  const foreground =
    variant === "primary" || variant === "destructive"
      ? theme.colors.onPrimary
      : theme.colors.text;

  return (
    <Touchable
      onPress={onPress}
      disabled={isDisabled}
      pressedBackgroundColor={
        variant === "primary" ? theme.colors.primaryPressed : undefined
      }
      haptic={variant === "destructive" ? "medium" : "light"}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isDisabled, busy: loading === true }}
      style={[
        styles.button,
        {
          backgroundColor: background,
          borderRadius: theme.platform.controlRadius,
          borderWidth: variant === "ghost" ? theme.platform.hairlineWidth : 0,
          borderColor: theme.colors.border,
          opacity: isDisabled ? 0.45 : 1,
          alignSelf: fullWidth ? "stretch" : "flex-start",
          minHeight: theme.platform.minTouch,
        },
        ...(style ? [style] : []),
      ]}
    >
      {loading ? (
        <ActivityIndicator color={foreground} />
      ) : (
        <>
          {icon && <Feather name={icon} size={17} color={foreground} />}
          <Text style={[theme.type.callout, { color: foreground }]}>{label}</Text>
        </>
      )}
    </Touchable>
  );
}

/** Circular primary action. Hidden from VoiceOver when a labelled button duplicates it. */
export function FAB({
  onPress,
  icon = "plus",
  label,
  bottomOffset = 0,
  hidden,
}: {
  onPress: () => void;
  icon?: React.ComponentProps<typeof Feather>["name"];
  label: string;
  bottomOffset?: number;
  hidden?: boolean;
}) {
  const theme = useTheme();
  if (hidden) return null;
  return (
    <Animated.View
      style={[
        styles.fab,
        {
          bottom: bottomOffset,
          backgroundColor: theme.colors.primary,
          shadowColor: "#000",
        },
      ]}
    >
      <Touchable
        onPress={onPress}
        haptic="medium"
        scaleOnPress={false}
        pressedBackgroundColor={theme.colors.primaryPressed}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={[styles.fabInner, { borderRadius: theme.radius.pill }]}
      >
        <Feather name={icon} size={26} color={theme.colors.onPrimary} />
      </Touchable>
    </Animated.View>
  );
}

// ─── Icon ───────────────────────────────────────────────────────────────────

/**
 * SF Symbols on iOS, Material-style Feather on Android and web.
 * The previous code mixed the two on iOS, which is the single clearest tell
 * that an app is a web build in a native shell.
 */
export function Icon({
  name,
  size = 20,
  color,
  weight,
}: {
  name: string;
  size?: number;
  /** ColorValue because react-navigation hands tab bar icons one. */
  color: ColorValue | string;
  weight?: "regular" | "medium" | "semibold" | "bold";
}) {
  const tint = typeof color === "string" ? color : String(color);
  if (Platform.OS === "ios") {
    return <SymbolView name={name as never} size={size} tintColor={tint} weight={weight} />;
  }
  return <Feather name={name as never} size={size} color={tint} />;
}

// ─── Rows ───────────────────────────────────────────────────────────────────

export interface RowProps {
  title: string;
  subtitle?: string;
  /** Rendered at the trailing edge — a value, a switch, a chevron. */
  trailing?: React.ReactNode;
  leading?: React.ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  destructive?: boolean;
  /** Keeps the top hairline off the first row, as iOS lists do. */
  first?: boolean;
  last?: boolean;
  accessibilityHint?: string;
  children?: React.ReactNode;
}

export function Row({
  title,
  subtitle,
  trailing,
  leading,
  onPress,
  onLongPress,
  destructive,
  first,
  last,
  accessibilityHint,
  children,
}: RowProps) {
  const theme = useTheme();
  const body = (
    <View
      style={[
        styles.row,
        {
          minHeight: theme.platform.minTouch,
          paddingVertical: theme.space.md,
          backgroundColor: theme.colors.surface,
        },
      ]}
    >
      {leading}
      <View style={styles.rowText}>
        <Text
          style={[
            theme.type.body,
            { color: destructive ? theme.colors.bad : theme.colors.text },
          ]}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text style={[theme.type.footnote, { color: theme.colors.textSecondary }]}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
      {children}
    </View>
  );

  if (!onPress && !onLongPress) return body;

  return (
    <Touchable
      onPress={onPress}
      onLongPress={onLongPress}
      scaleOnPress={false}
      haptic="none"
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint ?? subtitle}
      style={{
        borderTopWidth: first ? 0 : theme.platform.hairlineWidth,
        borderTopColor: theme.colors.separator,
      }}
    >
      {body}
    </Touchable>
  );
}

// ─── Empty / error states ───────────────────────────────────────────────────

export function EmptyState({
  icon = "inbox",
  title,
  message,
  action,
}: {
  icon?: string;
  title: string;
  message?: string;
  action?: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={styles.empty}>
      <Icon name={icon} size={34} color={theme.colors.textTertiary} />
      <Text style={[theme.type.headline, { color: theme.colors.text, textAlign: "center" }]}>
        {title}
      </Text>
      {message ? (
        <Text
          style={[
            theme.type.subhead,
            { color: theme.colors.textSecondary, textAlign: "center" },
          ]}
        >
          {message}
        </Text>
      ) : null}
      {action}
    </View>
  );
}

/**
 * A single large number with an optional unit, trend and caption. Used
 * everywhere a "stat" appears so they all read the same way.
 */
export function Stat({
  value,
  unit,
  label,
  caption,
  tone = "neutral",
  align = "left",
  size = "title2",
}: {
  value: string;
  unit?: string;
  label: string;
  caption?: string;
  tone?: "neutral" | "good" | "bad" | "warning";
  align?: "left" | "center";
  size?: TypeVariant;
}) {
  const theme = useTheme();
  const toneColor =
    tone === "good"
      ? theme.colors.good
      : tone === "bad"
        ? theme.colors.bad
        : tone === "warning"
          ? theme.colors.warning
          : theme.colors.text;

  // The overline, the number and the caption are one fact, so they are one
  // accessibility element. Grouping only the value row left the label and the
  // caption as two further stops that re-announced what the combined label
  // already said — three stops per tile, and a screen reader user cycling a
  // row of them hearing the same words three times.
  const spoken = `${label}: ${value}${unit ? ` ${unit}` : ""}${caption ? `. ${caption}` : ""}`;

  return (
    <View
      style={align === "center" ? styles.statCenter : undefined}
      accessible
      accessibilityRole="summary"
      accessibilityLabel={spoken}
    >
      <View
        style={styles.statValueRow}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Text style={[theme.type[size], { color: toneColor }]}>{value}</Text>
        {unit ? (
          <Text
            style={[
              theme.type.footnote,
              { color: theme.colors.textSecondary, marginLeft: 3, marginBottom: 2 },
            ]}
          >
            {unit}
          </Text>
        ) : null}
      </View>
      <Text
        style={[theme.overline as TextStyle, { color: theme.colors.textTertiary }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {label.toUpperCase()}
      </Text>
      {caption ? (
        <Text
          style={[
            theme.type.caption,
            tone === "neutral"
              ? { color: theme.colors.textSecondary }
              : { color: toneColor },
          ]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {caption}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: "center" },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
    marginBottom: 8,
  },
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 20,
  },
  fab: {
    position: "absolute",
    right: 20,
    width: FAB_HEIGHT,
    height: FAB_HEIGHT,
    borderRadius: FAB_HEIGHT / 2,
    shadowOpacity: 0.22,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 5 },
    elevation: 6,
  },
  fabInner: {
    width: FAB_HEIGHT,
    height: FAB_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
  },
  rowText: { flex: 1, gap: 2 },
  empty: {
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 44,
    paddingHorizontal: 32,
  },
  statValueRow: { flexDirection: "row", alignItems: "baseline" },
  statCenter: { alignItems: "center" },
});
