import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useEffectEvent } from "react";
import { useOpenWorktree } from "@/features/repository/useOpenRepoByPath";

const EVENT = "tray-open-worktree";

/** Native menu selections carry a local checkout, not a repository URL. */
export function useTrayWorktreeNavigation(enabled: boolean) {
  const openWorktree = useOpenWorktree();
  const onSelect = useEffectEvent((path: unknown) => {
    if (
      !enabled ||
      typeof path !== "string" ||
      !/^(?:\/|[a-z]:[\\/]|\\\\)/i.test(path) ||
      path.includes("\0")
    ) {
      return;
    }
    void openWorktree(path, undefined, { tab: "changes" });
  });

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    const subscription = listen<unknown>(EVENT, ({ payload }) => {
      if (!cancelled) onSelect(payload);
    }).catch(() => () => undefined);
    return () => {
      cancelled = true;
      void subscription.then((off) => off()).catch(() => undefined);
    };
  }, []);
}
