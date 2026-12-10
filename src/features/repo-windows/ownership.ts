import { invoke } from "@tauri-apps/api/core";
import type { PrSection } from "@/lib/pulls/pr-section";
import type { RepoTab, SettingsTarget } from "@/lib/stores/ui";
import { toastError } from "@/lib/toast";

export type RepoWindowNavigation =
  | { kind: "checkout"; path: string; tab?: RepoTab }
  | { kind: "review"; path: string; number: number; section: PrSection | null }
  | { kind: "settings"; target?: SettingsTarget }
  | { kind: "repositories" | "help" };

export function forwardRepoWindowNavigation(request: RepoWindowNavigation) {
  if (ownCheckout === undefined) return false;
  void invoke("repo_window_navigate_main", { request }).catch(toastError);
  return true;
}

const detached = new Map<string, string>();
let ownCheckout: string | undefined;

export function scopeRepoWindow(id: string) {
  ownCheckout = id;
  return () => {
    if (ownCheckout === id) ownCheckout = undefined;
  };
}

export function rememberRepoWindow(id: string, label: string) {
  detached.set(id, label);
}

export function forgetRepoWindow(label: string) {
  for (const [id, saved] of detached) {
    if (saved === label) detached.delete(id);
  }
}

export function isKnownRepoWindow(label: string) {
  return [...detached.values()].includes(label);
}

export function repoWindowMatches(id: string, label: string) {
  return detached.get(id) === label;
}

/** Keep main-window opens on the owning checkout and reject navigation out
 * of a detached checkout; only the explicit return path bypasses this gate. */
export function interceptRepoWindowOpen(
  id: string,
  tab?: RepoTab,
  onApplied?: () => void,
): boolean {
  if (ownCheckout !== undefined) return ownCheckout !== id;
  if (!detached.has(id)) return false;
  void invoke<boolean>("repo_window_focus", { id, tab })
    .then((focused) => {
      if (focused) onApplied?.();
    })
    .catch(toastError);
  return true;
}
