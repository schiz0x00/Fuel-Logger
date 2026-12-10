import { useRouter } from "expo-router";
import { useCallback } from "react";

/**
 * Closes the current modal screen.
 *
 * `router.back()` is a no-op when the screen is the first one in the stack —
 * which it is when it was opened from a deep link or a notification, or the
 * page was reloaded on web. The form then saved and stayed open, so the user
 * thought the save had failed. With nothing to go back to, this lands on the
 * dashboard instead.
 */
export function useDismiss(): () => void {
  const router = useRouter();
  return useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }, [router]);
}
