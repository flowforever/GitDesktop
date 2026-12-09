import { ArrowLineLeftIcon, GitBranchIcon } from "@phosphor-icons/react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  type PointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { ConfirmDialogHost } from "@/components/confirm-dialog-host";
import { Spinner } from "@/components/ui/spinner";
import { RepositoryView } from "@/features/repository/RepositoryView";
import { useCloseReviewTabAction } from "@/lib/hotkeys/close-review-tab";
import { useHotkeysListener } from "@/lib/hotkeys/hotkeys";
import { useModalGateOpen } from "@/lib/hotkeys/modal-gate";
import { useT } from "@/lib/i18n/runtime";
import { hasParkedWrites } from "@/lib/parked-writes";
import {
  hasMrTextDraft,
  MrDocumentDraftScope,
} from "@/lib/pulls/mr-document-drafts";
import { queryClient } from "@/lib/query-client";
import { serializedMirror } from "@/lib/serialized-mirror";
import { settingsKeys } from "@/lib/settings/queries";
import { useConfirm } from "@/lib/stores/confirm";
import { useUiStore } from "@/lib/stores/ui";
import { documentId, type MrDocument } from "@/lib/stores/work-documents";
import { toastError } from "@/lib/toast";
import {
  captureReview,
  detachedReviewKey,
  type ReviewSnapshot,
} from "./bridge";
import { listenForDetachedNavigation } from "./navigation-handoff";
import { ReviewScrollScope } from "./ReviewScrollScope";
import { applyDetachedReviewDestination, landReview } from "./useReviewWindows";
import "./review-windows.css";

const pushParked = serializedMirror((parked: boolean) =>
  invoke<void>("review_window_set_parked", { parked }),
);

export function DetachedReviewWindow() {
  const t = useT();
  const [initial, setInitial] = useState<ReviewSnapshot | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const busy = useRef(false);
  const modal = useModalGateOpen();
  const canNavigate = useRef(false);
  canNavigate.current = !moving && !modal;
  const id = initial && documentId(initial.document);
  const doc = useUiStore((s) =>
    initial
      ? (s.workDocuments.documents.find((entry) => documentId(entry) === id) ??
        initial.document)
      : null,
  );
  const applied = useUiStore(
    (s) => initial !== null && s.workDocuments.activeId === id,
  );
  useEffect(() => {
    const listener = getCurrentWindow().onFocusChanged(({ payload }) => {
      if (payload)
        void queryClient.invalidateQueries({ queryKey: settingsKeys.settings });
    });
    return () => {
      void listener.then((off) => off()).catch(() => undefined);
    };
  }, []);
  useHotkeysListener();
  useEffect(() => {
    if (!applied) return;
    pushParked(hasParkedWrites());
    return queryClient
      .getMutationCache()
      .subscribe(() => pushParked(hasParkedWrites()));
  }, [applied]);
  useEffect(() => {
    let live = true;
    void invoke<ReviewSnapshot>("review_window_boot")
      .then((plan) => {
        if (!live) return;
        landReview(plan);
        setInitial(plan);
      })
      .catch((error: unknown) => {
        if (live) setBootError(String(error));
      });
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (!applied || !id) return;
    let live = true;
    const label = getCurrentWindow().label;
    const subscription = listenForDetachedNavigation(
      label,
      detachedReviewKey(id),
      (destination) =>
        live &&
        !busy.current &&
        canNavigate.current &&
        applyDetachedReviewDestination(id, destination),
    );
    void subscription
      .then(() => {
        if (live) return invoke("review_window_ready");
      })
      .catch(toastError);
    return () => {
      live = false;
      void subscription.then((off) => off()).catch(() => undefined);
    };
  }, [applied, id]);

  const latestDocument = useRef<MrDocument | null>(null);
  latestDocument.current = doc;
  const exitRef = useRef<(dock: boolean) => void>(() => undefined);
  async function exit(dock: boolean) {
    const current = latestDocument.current;
    if (!current || busy.current || modal || moving) return;
    busy.current = true;
    try {
      if (queryClient.isMutating() || hasParkedWrites()) {
        throw new Error(
          "Finish the pending review action before closing or moving this window.",
        );
      }
      // Do not kill an in-flight invoke Channel or silently drop queued work.
      captureReview(current);
      const reviewDrafts = queryClient.getQueryData<unknown[]>([
        "repo",
        current.repoPath,
        "pr",
        "origin",
        current.number,
        "review-drafts",
      ]);
      if (
        !dock &&
        (hasMrTextDraft(current) || (reviewDrafts?.length ?? 0) > 0) &&
        !(await useConfirm.getState().ask({
          title: "Close MR window?",
          body: "Your unfinished draft stays available if you reopen the review in this session.",
          confirmLabel: "Close window",
          scope: "app",
        }))
      )
        return;
      setMoving(true);
      await invoke("review_window_return", {
        snapshot: captureReview(latestDocument.current ?? current),
        dock,
      });
    } catch (error) {
      setMoving(false);
      toastError(error);
    } finally {
      busy.current = false;
    }
  }
  exitRef.current = (dock) => {
    void exit(dock);
  };
  useCloseReviewTabAction(
    doc ? () => exitRef.current(false) : null,
    !modal && !moving,
  );
  useEffect(() => {
    const registrations = [
      listen("review-window-close-requested", () => exitRef.current(false)),
      listen<string>("review-window-dock-cancelled", ({ payload }) => {
        setMoving(false);
        if (payload) toastError(new Error(payload));
      }),
    ];
    return () => {
      for (const registration of registrations)
        void registration.then((off) => off()).catch(() => undefined);
    };
  }, []);

  const drag = useRef<{
    pointer: number;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);
  function start(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || busy.current) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = {
      pointer: event.pointerId,
      x: event.screenX,
      y: event.screenY,
      moved: false,
    };
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId || current.moved)
      return;
    if (Math.hypot(event.screenX - current.x, event.screenY - current.y) < 10)
      return;
    current.moved = true;
    void invoke("review_window_set_drag", { dragging: true }).catch(
      () => undefined,
    );
  }
  const clear = useCallback(() => {
    if (drag.current?.moved)
      void invoke("review_window_set_drag", { dragging: false }).catch(
        () => undefined,
      );
    drag.current = null;
  }, []);
  function end(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    clear();
    if (!current.moved) return;
    void invoke<boolean>("review_window_over_main")
      .then((overMain) => {
        if (overMain) exitRef.current(true);
      })
      .catch(toastError);
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") clear();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [clear]);

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <header className="detached-review-title">
        <button
          type="button"
          className="detached-review-handle"
          title="Drag this tab to the main window to dock it"
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={clear}
          onLostPointerCapture={clear}
          disabled={!doc || moving}
        >
          <GitBranchIcon aria-hidden />
          <span>{doc ? `!${doc.number}  ${doc.title}` : "Merge request"}</span>
        </button>
        <div
          className="min-w-2 flex-1 self-stretch"
          data-tauri-drag-region
          onDoubleClick={() => {
            void getCurrentWindow()
              .toggleMaximize()
              .catch(() => undefined);
          }}
        />
        <button
          type="button"
          className="detached-review-dock"
          disabled={!doc || moving}
          onClick={() => exitRef.current(true)}
        >
          <ArrowLineLeftIcon aria-hidden />
          {t("Move to Main Window")}
        </button>
      </header>
      {bootError ? (
        <p role="alert" className="p-6">
          {bootError}
        </p>
      ) : applied ? (
        <div inert={moving} className="flex min-h-0 flex-1 flex-col">
          <ReviewScrollScope id={id}>
            <MrDocumentDraftScope id={id}>
              <RepositoryView detailOnly />
            </MrDocumentDraftScope>
          </ReviewScrollScope>
        </div>
      ) : (
        <div className="grid flex-1 place-items-center">
          <Spinner className="size-6" />
        </div>
      )}
      <ConfirmDialogHost />
    </div>
  );
}
