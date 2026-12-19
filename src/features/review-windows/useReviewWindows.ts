import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState } from "react";
import { useOpenWorktree } from "@/features/repository/useOpenRepoByPath";
import { hasParkedWrites } from "@/lib/parked-writes";
import { queryClient } from "@/lib/query-client";
import { useUiStore } from "@/lib/stores/ui";
import {
  documentId,
  focusedWorkDocument,
  type MrDocument,
} from "@/lib/stores/work-documents";
import { toastError } from "@/lib/toast";
import {
  captureReview,
  focusDetachedReview,
  forgetDetachedWindow,
  hydrateReview,
  REVIEW_LINK_DOCUMENT,
  REVIEW_OPEN_LOCAL_WORKTREE,
  type ReviewSnapshot,
  rememberDetachedReview,
  useDetachedReviews,
} from "./bridge";

import type { ReviewDestination } from "./navigation-handoff";

/** Apply a navigation only in the detached editor that still owns this MR.
 * Set both hints together so the detail view correlates the destination and
 * review anchor, without resetting the open file, drafts, or chat. */
export function applyDetachedReviewDestination(
  id: string,
  { section, reviewId }: ReviewDestination,
): boolean {
  if (focusedWorkDocument(useUiStore.getState()) !== id) return false;
  useUiStore.setState({ pendingPrSection: section, pendingReviewId: reviewId });
  return true;
}

interface Returned {
  label: string;
  snapshot: ReviewSnapshot;
  dock: boolean;
}

export function landReview(
  snapshot: ReviewSnapshot,
  options: Pick<
    Parameters<ReturnType<typeof useUiStore.getState>["openPr"]>[0],
    "returningWindowLabel" | "stillValid" | "onApplied"
  > = {},
) {
  const doc = snapshot.document;
  useUiStore.getState().openPr({
    kind: "remote",
    ref: String(doc.number),
    repoPath: doc.repoPath,
    repoName: doc.repoName,
    section: doc.section ?? null,
    document: doc,
    beforeSelect: () => hydrateReview(snapshot),
    ...options,
  });
}

// A cancelled, superseded, or timed-out landing must leave the detached
// window as the owner. Do not import its state before the actual navigation.
const DOCK_LANDING_TIMEOUT_MS = 5000;

function hasSettingsLeaveGuard() {
  const ui = useUiStore.getState();
  return ui.view === "settings" && ui.settingsLeaveGuard !== null;
}

export async function receiveReturnedReview({
  label,
  snapshot,
  dock,
}: Returned) {
  if (!dock) {
    hydrateReview(snapshot);
    await invoke("review_window_destroy", { label });
    return;
  }

  const settingsMessage =
    "Save or discard your changes in Settings before moving this review.";
  let refusal = settingsMessage;
  const applied =
    !hasSettingsLeaveGuard() &&
    (await new Promise<boolean>((resolve, reject) => {
      let live = true;
      const finish = (ok: boolean) => {
        live = false;
        clearTimeout(timer);
        resolve(ok);
      };
      const timer = setTimeout(() => {
        refusal = "The move was interrupted. Try moving the review again.";
        finish(false);
      }, DOCK_LANDING_TIMEOUT_MS);
      try {
        landReview(snapshot, {
          returningWindowLabel: label,
          stillValid: (epoch) => {
            if (!live) return false;
            if (hasSettingsLeaveGuard()) {
              finish(false);
              return false;
            }
            if (useUiStore.getState().interactionEpoch !== epoch) {
              refusal =
                "The move was interrupted. Try moving the review again.";
              finish(false);
              return false;
            }
            return true;
          },
          onApplied: () => finish(true),
        });
      } catch (error) {
        live = false;
        clearTimeout(timer);
        reject(error);
      }
    }).catch((error: unknown) => {
      refusal = String(error);
      return false;
    }));
  if (!applied) {
    await invoke("review_window_cancel_dock", { label, message: refusal });
    return;
  }
  forgetDetachedWindow(label);
  await invoke("review_window_destroy", { label });
}

/** Wait until the source editor has been removed, not merely scheduled to close. */
export function relinquishMainReview(id: string): Promise<boolean> {
  if (hasSettingsLeaveGuard()) return Promise.resolve(false);
  return new Promise((resolve, reject) => {
    let live = true;
    const timer = setTimeout(() => {
      live = false;
      resolve(false);
    }, DOCK_LANDING_TIMEOUT_MS);
    try {
      useUiStore.getState().openMyWork({
        id,
        stillValid: () =>
          live &&
          !hasSettingsLeaveGuard() &&
          !queryClient.isMutating() &&
          !hasParkedWrites(),
        onApplied: () => {
          live = false;
          clearTimeout(timer);
          resolve(true);
        },
      });
    } catch (error) {
      live = false;
      clearTimeout(timer);
      reject(error);
    }
  });
}

export function useReviewWindows() {
  const openWorktree = useOpenWorktree();
  const [ready, setReady] = useState(false);
  const [moving, setMoving] = useState<string | null>(null);
  const busy = useRef(false);
  const readyLabels = useRef(new Set<string>());
  const dragActive = useDetachedReviews((s) => s.dragActive);
  useEffect(() => {
    if (!isTauri()) return;
    let live = true;
    const registrations = [
      listen<string>(REVIEW_OPEN_LOCAL_WORKTREE, ({ payload }) => {
        if (!live || typeof payload !== "string" || !payload) return;
        void openWorktree(payload, () => live, {
          tab: "changes",
          onApplied: () => void getCurrentWindow().setFocus().catch(toastError),
        });
      }),
      listen<MrDocument>(REVIEW_LINK_DOCUMENT, ({ payload }) => {
        if (!live || focusDetachedReview(documentId(payload))) return;
        void getCurrentWindow().setFocus().catch(toastError);
        void useUiStore.getState().activateWorkDocument(payload);
      }),
      listen<string>("review-window-ready", ({ payload }) => {
        readyLabels.current.add(payload);
      }),
      listen<string>("review-window-destroyed", ({ payload }) => {
        readyLabels.current.delete(payload);
        forgetDetachedWindow(payload);
      }),
      listen<boolean>("review-window-drag", ({ payload }) => {
        useDetachedReviews.setState({ dragActive: payload });
      }),
      listen<string>("review-window-returned", ({ payload: label }) => {
        void invoke<Returned>("review_window_read_return", { label })
          .then(receiveReturnedReview)
          .catch(toastError);
      }),
    ];
    void Promise.all(registrations)
      .then(() => {
        if (live) setReady(true);
      })
      .catch(toastError);
    return () => {
      live = false;
      for (const registration of registrations)
        void registration.then((off) => off()).catch(() => undefined);
    };
  }, [openWorktree]);

  async function detach(id: string) {
    if (!ready || busy.current || focusDetachedReview(id)) return;
    const ui = useUiStore.getState();
    const doc = ui.workDocuments.documents.find(
      (entry) => documentId(entry) === id,
    );
    if (!doc) return;
    busy.current = true;
    setMoving(id);
    let label: string | undefined;
    let snapshot: ReviewSnapshot | undefined;
    let removed = false;
    try {
      if (queryClient.isMutating() || hasParkedWrites()) {
        throw new Error(
          "Finish the pending review action before moving the tab.",
        );
      }
      snapshot = captureReview(doc);
      label = await invoke<string>("review_window_open", { snapshot });
      for (
        let attempt = 0;
        attempt < 120 && !readyLabels.current.has(label);
        attempt++
      ) {
        await new Promise<void>((resolve) => setTimeout(resolve, 100));
      }
      if (!readyLabels.current.delete(label))
        throw new Error("The new review window did not become ready.");
      // Wait for the deferred view transition to remove the source editor.
      removed = await relinquishMainReview(id);
      if (!removed)
        throw new Error(
          "The review move was interrupted. The tab is still in the main window.",
        );
      rememberDetachedReview(id, label);
      await invoke("review_window_show", { label });
    } catch (error) {
      if (label) {
        forgetDetachedWindow(label);
        await invoke("review_window_destroy", { label }).catch(() => undefined);
      }
      if (removed && snapshot) landReview(snapshot);
      toastError(error);
    } finally {
      busy.current = false;
      setMoving(null);
    }
  }

  return { detach: ready ? detach : undefined, dragActive, moving };
}
