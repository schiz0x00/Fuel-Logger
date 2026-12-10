import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { SymbolView } from "expo-symbols";
import React, { useCallback, useState } from "react";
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
   * Grow the touch area past the rendered bounds. Defaults to the theme's
   * `hitSlop`; a caller only passes this to narrow it.
   */
  hitSlop?: PressableProps["hitSlop"];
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
 *
 * Two implementations behind one API. Most call sites (list rows, settings
 * rows, chips) pass `scaleOnPress={false}`, and for those an animated
 * Pressable is pure overhead: a shared value, an animated style and a
 * worklet mapper registered on the UI thread per row, kept alive for as long
 * as the row is mounted. They get a plain Pressable whose press state comes
 * from its style callback, so a press does not re-render the row either.
 */
export function Touchable(props: TouchableProps) {
  return props.scaleOnPress === false ? (
    <PlainTouchable {...props} />
  ) : (
    <ScaleTouchable {...props} />
  );
}

/**
 * The pressed-state style list shared by both implementations. A background
 * the caller set explicitly outranks the default press fill, so by default a
 * press shows as the dim and never as a repainted control — except when the
 * caller named `pressedBackgroundColor`, which is a request to repaint the
 * resting background and so has to come after `style`.
 */
function pressStyle(
  pressed: boolean,
  style: TouchableProps["style"],
  pressedFill: string,
  pressedBackgroundColor: string | undefined,
) {
  return [
    pressed ? { backgroundColor: pressedFill, opacity: PRESSED_OPACITY } : null,
    style,
    pressed && pressedBackgroundColor !== undefined
      ? { backgroundColor: pressedBackgroundColor }
      : null,
  ];
}

function PlainTouchable({
  style,
  scaleOnPress: _scaleOnPress,
  pressedBackgroundColor,
  haptic = "light",
  hitSlop,
  onPressIn,
  children,
  ...rest
}: TouchableProps) {
  const theme = useTheme();
  const pressedFill = pressedBackgroundColor ?? theme.colors.fill;

  const handlePressIn = useCallback<NonNullable<PressableProps["onPressIn"]>>(
    (e) => {
      if (haptic !== "none") fireHaptic(haptic);
      onPressIn?.(e);
    },
    [haptic, onPressIn],
  );

  return (
    <Pressable
      {...rest}
      onPressIn={handlePressIn}
      hitSlop={hitSlop ?? theme.hitSlop}
      android_ripple={theme.platform.isAndroid ? { color: theme.colors.fill } : undefined}
      style={({ pressed }) =>
        pressStyle(pressed, style, pressedFill, pressedBackgroundColor)
      }
    >
      {children}
    </Pressable>
  );
}

function ScaleTouchable({
  style,
  scaleOnPress: _scaleOnPress,
  pressedBackgroundColor,
  haptic = "light",
  hitSlop,
  onPressIn,
  onPressOut,
  onPress,
  children,
  ...rest
}: TouchableProps) {
  const theme = useTheme();
  const scale = useSharedValue(1);

  // Only the scale is animated here; opacity follows the press state, so a
  // control rests at full opacity.
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const pressedFill = pressedBackgroundColor ?? theme.colors.fill;

  // Press feedback has to reach the UI thread, or the scale-down animates a
  // frame late against a fast scroll; scheduleOnUI carries the JS-thread
  // event across. Press state is held here rather than read from a `style`
  // callback because Reanimated's animated Pressable drops a function
  // `style` on web, which stripped every control's padding and fill there.
  const [pressed, setPressed] = useState(false);

  const handlePressIn = useCallback<NonNullable<PressableProps["onPressIn"]>>(
    (e) => {
      setPressed(true);
      if (haptic !== "none") fireHaptic(haptic);
      scheduleOnUI(pressInWorklet, scale);
      onPressIn?.(e);
    },
    [haptic, onPressIn, scale],
  );

  const handlePressOut = useCallback<NonNullable<PressableProps["onPressOut"]>>(
    (e) => {
      setPressed(false);
      scheduleOnUI(pressOutWorklet, scale);
      onPressOut?.(e);
    },
    [onPressOut, scale],
  );

  return (
    <AnimatedPressable
      {...rest}
      onPress={onPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      hitSlop={hitSlop ?? theme.hitSlop}
      android_ripple={theme.platform.isAndroid ? { color: theme.colors.fill } : undefined}
      style={[
        ...pressStyle(pressed, style, pressedFill, pressedBackgroundColor),
        animatedStyle,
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
  icon?: IconName;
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
          {icon && <Glyph name={icon} size={17} color={foreground} />}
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
  icon?: IconName;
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
        <Glyph name={icon} size={26} color={theme.colors.onPrimary} />
      </Touchable>
    </Animated.View>
  );
}

// ─── Icon ───────────────────────────────────────────────────────────────────

/**
 * A glyph, named the way the platform that will draw it names it.
 *
 * Feather and SF Symbols are two different vocabularies that mostly do not
 * overlap. A glyph that means the same thing in both is a bare string; one
 * that does not is a pair, and `Icon` picks. This is the shape `TABS` in
 * app/(tabs)/_layout.tsx already uses, and the point of it is that a
 * cross-glyph-set mistake becomes a question the type system asks rather than
 * a blank space the user sees on the one platform nobody tested on.
 */
export type IconName = string | { ios: string; android: string };

type SFSymbolName = Extract<React.ComponentProps<typeof SymbolView>["name"], string>;
type FeatherName = React.ComponentProps<typeof Feather>["name"];

/**
 * Feather names that iOS has never heard of.
 *
 * `SymbolView` resolves its name through `UIImage(systemName:)`, and an unknown
 * system name renders as *nothing* — no error, no "?" glyph, no console
 * warning, just a gap. The failure is invisible on the simulator you have and
 * total on the device you shipped to, which is why the mapping belongs here,
 * next to the branch that needs it, rather than in the one screen that happens
 * to draw the offending glyph today.
 *
 * Typed as `Record<string, SFSymbolName>`, so a name that is not a real SF
 * Symbol fails the build here rather than rendering nothing on a phone.
 *
 * Every key is a Feather name the app still hands over as a bare string — a
 * `Button icon="check"`, an `EmptyState icon`, a `DecoIcon`. Names that reach
 * `Icon` already resolved by the caller's own `sym()`/`icon()` helper are
 * absent, because those are already the right name for the platform. New code
 * should pass a pair and never need an entry here; `components/stats-Deco.tsx`
 * keeps a duplicate of four of these for its own callers and can drop it once
 * those callers pass a pair.
 */
const SF_SYMBOL_BY_FEATHER: Record<string, SFSymbolName> = {
  "alert-circle": "exclamationmark.circle",
  "alert-triangle": "exclamationmark.triangle",
  "bar-chart-2": "chart.bar",
  calendar: "calendar",
  check: "checkmark",
  clipboard: "clipboard",
  clock: "clock",
  download: "square.and.arrow.down",
  "edit-2": "square.and.pencil",
  "edit-3": "square.and.pencil",
  folder: "folder",
  inbox: "tray",
  map: "map",
  "map-pin": "mappin.and.ellipse",
  plus: "plus",
  "refresh-cw": "arrow.triangle.2.circlepath",
  search: "magnifyingglass",
  settings: "gearshape",
  "share-2": "square.and.arrow.up",
  tool: "wrench.and.screwdriver",
  trash: "trash",
  "trash-2": "trash",
  "trending-down": "arrow.down.right",
  "trending-up": "arrow.up.right",
  truck: "truck.box",
};

/** The glyph the current platform will actually draw. */
function resolveIconName(name: IconName): string {
  if (typeof name !== "string") {
    return name[Platform.OS === "ios" ? "ios" : "android"];
  }
  if (Platform.OS !== "ios") return name;
  return SF_SYMBOL_BY_FEATHER[name] ?? name;
}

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
  name: IconName;
  size?: number;
  /** ColorValue because react-navigation hands tab bar icons one. */
  color: ColorValue | string;
  weight?: "regular" | "medium" | "semibold" | "bold";
}) {
  const tint = typeof color === "string" ? color : String(color);
  const glyph = resolveIconName(name);
  if (Platform.OS === "ios") {
    // The two casts are the one place a glyph name leaves the type system:
    // SF Symbols and Feather are disjoint string unions and the pair form is
    // only checked structurally. Narrowing them to a bare `string` is what
    // made this a real bug in the first place — `as never` was the compiler
    // agreeing to look the other way.
    return <SymbolView name={glyph as SFSymbolName} size={size} tintColor={tint} weight={weight} />;
  }
  return <Feather name={glyph as FeatherName} size={size} color={tint} />;
}

/**
 * A glyph inside a control that already names itself.
 *
 * A Touchable with an `accessibilityLabel` is one accessibility element, but an
 * icon is a child View underneath it and VoiceOver will still enumerate it on
 * Android, so a row of buttons reads its label and then says "plus" three
 * times. Hiding it here means the rule is applied once instead of at every
 * call site.
 */
function Glyph({ name, size, color }: { name: IconName; size: number; color: string }) {
  return (
    <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Icon name={name} size={size} color={color} />
    </View>
  );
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
  /**
   * Whether this row is the current choice among peers (a sort, a filter).
   * Exposed as accessibility state, not just drawn as a checkmark: a glyph
   * is invisible to a screen reader, so without this every option announces
   * as an identical plain button. Omit for rows that are actions, not
   * choices — they must not announce a selected state they do not have.
   */
  selected?: boolean;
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
  selected,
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

  // Resolved plainly, ahead of the JSX: only a choice-row carries the state.
  const selectedState =
    selected === undefined ? undefined : { selected: selected === true };

  return (
    <Touchable
      onPress={onPress}
      onLongPress={onLongPress}
      scaleOnPress={false}
      haptic="none"
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint ?? subtitle}
      accessibilityState={selectedState}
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
  icon = { ios: "tray", android: "inbox" },
  title,
  message,
  action,
}: {
  icon?: IconName;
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
      {/* A row, so a content-width action is centred like the text above it
          rather than pinned left by its own `alignSelf`. */}
      {action ? <View style={styles.emptyAction}>{action}</View> : null}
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
  emptyAction: { flexDirection: "row", justifyContent: "center" },
  statValueRow: { flexDirection: "row", alignItems: "baseline" },
  statCenter: { alignItems: "center" },
});
