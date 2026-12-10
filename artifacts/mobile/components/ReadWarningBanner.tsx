import { useEffect, useState } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";

import { Txt } from "@/components/ui";
import { useTheme } from "@/theme";
import {
  getStorageStatus,
  subscribeToStorageStatus,
  type StorageStatus,
} from "@/utils/storage";

/**
 * "Some stored records could not be read and were left out."
 *
 * A read that dropped records it could not use leaves usable but incomplete
 * data on screen, and the next write would make the loss permanent — so it
 * is said plainly, without blocking the screen the way a failed read does.
 * Subscribing here keeps every screen showing the same warning in the same
 * words; a screen that only reads `lastReadError` would show an incomplete
 * history as if it were whole.
 */
export default function ReadWarningBanner({ style }: { style?: ViewStyle }) {
  const theme = useTheme();
  const [storageStatus, setStorageStatus] = useState<StorageStatus>(getStorageStatus);
  useEffect(() => subscribeToStorageStatus(setStorageStatus), []);
  const readWarning = storageStatus.lastReadWarning;

  if (readWarning === null) return null;

  return (
    <View
      style={[
        styles.banner,
        { backgroundColor: theme.colors.fill, borderColor: theme.colors.warning },
        style,
      ]}
      accessible
      accessibilityRole="text"
      // Announced when it appears mid-session (a retry reload that drops
      // records): without a live region it is inserted silently, and a
      // screen-reader user keeps reading an incomplete history as whole.
      accessibilityLiveRegion="polite"
      accessibilityLabel={`${readWarning} What is shown may be incomplete.`}
    >
      <Txt variant="footnote" style={{ color: theme.colors.text }}>
        {`${readWarning} What is shown may be incomplete.`}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
});
