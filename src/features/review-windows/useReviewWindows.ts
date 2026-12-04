import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import { hasParkedWrites } from "@/lib/parked-writes";
import { queryClient } from "@/lib/query-client";
import { useUiStore } from "@/lib/stores/ui";
import { documentId, focusedWorkDocument } from "@/lib/stores/work-documents";
import { toastError } from "@/lib/toast";
import {
  captureReview,
  focusDetachedReview,
  forgetDetachedWindow,
  hydrateReview,
  type ReviewSnapshot,
  rememberDetachedReview,
  useDetachedReviews,
} from "./bridge";

interface Returned {
  label: string;
  snapshot: ReviewSnapshot;
  dock: boolean;
}

export function landReview(snapshot: ReviewSnapshot) {
  const doc = snapshot.document;
  hydrateReview(snapshot);
  useUiStore.getState().openPr({
    kind: "remote",
    ref: String(doc.number),
    repoPath: doc.repoPath,
    repoName: doc.repoName,
    section: doc.section ?? null,
    document: doc,
  });
}

export function useReviewWindows() {
  const [ready, setReady] = useState(false);
  const [moving, setMoving] = useState<string | null>(null);
  const busy = useRef(false);
  const readyLabels = useRef(new Set<string>());
  const dragActive = useDetachedReviews((s) => s.dragActive);
  useEffect(() => {
    if (!isTauri()) return;
    let live = true;
    const registrations = [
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
          .then(async ({ snapshot, dock }) => {
            forgetDetachedWindow(label);
            if (dock) landReview(snapshot);
            else hydrateReview(snapshot);
            await invoke("review_window_destroy", { label });
          })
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
  }, []);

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
      // Relinquish the visible editor before showing its new owner.
      rememberDetachedReview(id, label);
      const current = useUiStore.getState();
      if (focusedWorkDocument(current) === id) current.openMyWork();
      useUiStore.getState().closeWorkDocument(id);
      removed = !useUiStore
        .getState()
        .workDocuments.documents.some((entry) => documentId(entry) === id);
      if (!removed)
        throw new Error("The review tab is still open in the main window.");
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
