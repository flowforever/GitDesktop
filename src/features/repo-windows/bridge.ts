import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { prepareRepoWindow } from "./ready-receipt";
import type { RepoWindowSnapshot } from "./snapshot";

export const REPO_WINDOW_PREFIX = "repo-work-";

export function prepareDetachedRepo(snapshot: RepoWindowSnapshot) {
  return prepareRepoWindow({
    listen: (receive) =>
      listen<string>("repo-window-ready", ({ payload }) => receive(payload)),
    open: () => invoke<string>("repo_window_open", { snapshot }),
    cancel: (label) => finishRepoWindow(label, false),
  });
}

export function finishRepoWindow(label: string, landed: boolean) {
  return invoke<void>("repo_window_finish", { label, landed });
}
