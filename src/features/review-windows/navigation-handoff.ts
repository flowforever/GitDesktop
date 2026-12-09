import { invoke } from "@tauri-apps/api/core";
import { emitTo, listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { PrSection } from "@/lib/pulls/pr-section";

const NAVIGATE = "review-window-navigate";
const APPLIED = "review-window-navigation-applied";
export const REVIEW_NAVIGATION_TIMEOUT = 5000;
const MAIN_WINDOW = { kind: "WebviewWindow", label: "main" } as const;

export type ReviewDestination = {
  section: PrSection | null;
  reviewId: string | null;
};

type Request = ReviewDestination & {
  requestId: string;
  documentKey: string;
  ownerLabel: string;
  validUntil: number;
};

function release(off: UnlistenFn) {
  void Promise.resolve()
    .then(off)
    .catch(() => undefined);
}

/** Focus may succeed without the existing owner applying the route. A receipt
 * from that exact owner, for this request, is the only successful landing. */
export function navigateDetachedOwner(
  ownerLabel: string,
  documentKey: string,
  destination: ReviewDestination,
  isCurrent: () => boolean,
): Promise<boolean> {
  const request: Request = {
    ...destination,
    ownerLabel,
    documentKey,
    requestId: crypto.randomUUID(),
    validUntil: Date.now() + REVIEW_NAVIGATION_TIMEOUT,
  };
  const target = { kind: "WebviewWindow", label: ownerLabel } as const;
  return new Promise((resolve) => {
    let done = false;
    let off: UnlistenFn | undefined;
    const finish = (applied: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (off) release(off);
      resolve(applied);
    };
    const stillCurrent = () =>
      !done && Date.now() < request.validUntil && isCurrent();
    const timer = setTimeout(() => finish(false), REVIEW_NAVIGATION_TIMEOUT);
    void listen<Request>(
      APPLIED,
      ({ payload }) => {
        if (
          payload?.requestId !== request.requestId ||
          payload.ownerLabel !== ownerLabel ||
          payload.documentKey !== documentKey ||
          payload.section !== request.section ||
          payload.reviewId !== request.reviewId
        )
          return;
        finish(stillCurrent());
      },
      { target: MAIN_WINDOW },
    )
      .then(async (unlisten) => {
        if (done) {
          release(unlisten);
          return;
        }
        off = unlisten;
        if (!stillCurrent()) {
          finish(false);
          return;
        }
        // This native command verifies readiness/ownership and confirms focus.
        await invoke("review_window_show", { label: ownerLabel });
        if (!stillCurrent()) {
          finish(false);
          return;
        }
        await emitTo(target, NAVIGATE, request);
      })
      .catch(() => finish(false));
  });
}

/** The detached window registers before announcing it is ready. `land` must
 * recheck the live selection and apply both hints in a single store write. */
export function listenForDetachedNavigation(
  ownerLabel: string,
  documentKey: string,
  land: (destination: ReviewDestination) => boolean,
) {
  let lastApplied: string | undefined;
  return listen<Request>(
    NAVIGATE,
    ({ payload }) => {
      if (
        !payload ||
        payload.ownerLabel !== ownerLabel ||
        payload.documentKey !== documentKey ||
        typeof payload.requestId !== "string" ||
        payload.requestId === lastApplied ||
        !(Date.now() < payload.validUntil) ||
        ![null, "conversation", "commits", "files", "review"].includes(
          payload.section,
        ) ||
        (payload.reviewId !== null && typeof payload.reviewId !== "string") ||
        !land({ section: payload.section, reviewId: payload.reviewId })
      )
        return;
      lastApplied = payload.requestId;
      void emitTo(MAIN_WINDOW, APPLIED, payload).catch(() => undefined);
    },
    { target: { kind: "WebviewWindow", label: ownerLabel } },
  );
}
