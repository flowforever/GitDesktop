import { useHotkeyAction } from "./hotkeys";

/**
 * Use one app-owned action for a docked Review tab and a detached Review
 * window. Keep it registered while no Review is selected (or a dialog is
 * open) to consume the chord without handing it to the native app window.
 */
export function useCloseReviewTabAction(
  onClose: (() => void) | null,
  enabled = true,
) {
  useHotkeyAction(
    "work-close-review",
    () => onClose?.(),
    onClose !== null && enabled,
  );
}
