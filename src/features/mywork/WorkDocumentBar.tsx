import {
  ArrowSquareOutIcon,
  CaretDownIcon,
  DotsThreeIcon,
  FolderIcon,
  GearIcon,
  GitBranchIcon,
  KeyboardIcon,
  LinkIcon,
  TrayIcon,
  XIcon,
} from "@phosphor-icons/react";
import { useQueries } from "@tanstack/react-query";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  type CSSProperties,
  type DragEvent,
  type PointerEvent,
  type ReactElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  providerName,
  useActiveAgentEdits,
} from "@/features/agent-progress/activity";
import { TitleBarUpdateReminder } from "@/features/updates/PreviewUpdateNotice";
import { copyText } from "@/lib/clipboard";
import { repoOriginPath } from "@/lib/git/api/repo";
import { sameCheckout } from "@/lib/git/worktree-default-path";
import { formatBinding, hasChordModifier, isMac } from "@/lib/hotkeys/binding";
import { useCloseReviewTabAction } from "@/lib/hotkeys/close-review-tab";
import { effectiveBindings } from "@/lib/hotkeys/default-binding";
import { shortcutAria, shortcutTitle } from "@/lib/hotkeys/hint";
import { dispatchAction, useHotkeyAction } from "@/lib/hotkeys/hotkeys";
import type { ActionId } from "@/lib/hotkeys/registry";
import { useT } from "@/lib/i18n/runtime";
import { hasMrTextDraft } from "@/lib/pulls/mr-document-drafts";
import { queryClient } from "@/lib/query-client";
import { useConfirm } from "@/lib/stores/confirm";
import { type UiState, useUiStore } from "@/lib/stores/ui";
import {
  documentId,
  focusedRepositoryDocument,
  focusedRepositorySource,
  focusedWorkDocument,
  repositoryDocumentId,
  type WorkDocuments,
  workDocumentTabs,
} from "@/lib/stores/work-documents";
import { cn } from "@/lib/utils";
import { workTabColor } from "./work-tab-color";
import {
  clampWorkRailWidth,
  DEFAULT_WORK_RAIL_WIDTH,
  MAX_WORK_RAIL_WIDTH,
  MIN_WORK_RAIL_WIDTH,
} from "./work-tab-layout";
import "./work-document-bar.css";

type PointerPoint = { x: number; y: number };
const QUEUE_LEAVE_MS = 160;
const QUEUE_TRANSIT_IDLE_MS = 480;

/** The menu sits to the right of the anchor. Accept movement through the
 *  cone between the last point over the icon and the menu's near edge. */
function isHeadingIntoQueue(
  origin: PointerPoint,
  point: PointerPoint,
  menu: DOMRect,
): boolean {
  if (point.x <= origin.x || point.x > menu.left) return false;
  const progress = (point.x - origin.x) / (menu.left - origin.x);
  const top = origin.y + (menu.top - origin.y) * progress;
  const bottom = origin.y + (menu.bottom - origin.y) * progress;
  return point.y >= top - 8 && point.y <= bottom + 8;
}

export type WorkQueueFlyoutHost = {
  node: HTMLDivElement;
  dismiss: (restoreFocus?: boolean) => void;
};

export async function closeMrDocument(id: string) {
  const doc = useUiStore
    .getState()
    .workDocuments.documents.find((d) => documentId(d) === id);
  if (!doc) return;
  const reviews = queryClient.getQueryData<unknown[]>([
    "repo",
    doc.repoPath,
    "pr",
    "origin",
    doc.number,
    "review-drafts",
  ]);
  if (
    (hasMrTextDraft(doc) || (reviews?.length ?? 0) > 0) &&
    !(await useConfirm.getState().ask({
      title: "Close MR tab?",
      body: "This MR has an unfinished draft. Your draft is kept when you reopen it in this session.",
      confirmLabel: "Close tab",
      scope: "app",
    }))
  )
    return;
  useUiStore.getState().closeWorkDocument(id);
}

export const SETTINGS_WORK_TAB_ID = "settings";

export async function closeDocumentTab(id: string) {
  if (id === SETTINGS_WORK_TAB_ID) {
    useUiStore.getState().requestCloseSettingsTab();
    return;
  }
  if (
    useUiStore
      .getState()
      .workDocuments.documents.some((document) => documentId(document) === id)
  )
    await closeMrDocument(id);
  else useUiStore.getState().closeWorkDocument(id);
}

export function useCloseActiveWorkTabShortcut(
  id: string | null,
  enabled = true,
) {
  // Keep the established action ID so existing keyboard overrides still work.
  useCloseReviewTabAction(id ? () => void closeDocumentTab(id) : null, enabled);
}

const FIXED_TABS = [
  { id: "home", label: "My works", panel: "work-home-panel" },
  {
    id: "repositories",
    label: "Repositories",
    panel: "work-repositories-panel",
  },
];

function displayDocuments(documents: WorkDocuments, vertical = false) {
  const tabs = workDocumentTabs(documents);
  return vertical
    ? [
        ...tabs.filter((tab) => tab.kind === "repository"),
        ...tabs.filter((tab) => tab.kind === "mr"),
      ]
    : tabs;
}

const workTabIds = (
  documents: WorkDocuments,
  vertical: boolean,
  settingsTabOpen: boolean,
) => [
  ...FIXED_TABS.map((tab) => tab.id),
  ...displayDocuments(documents, vertical).map((tab) => tab.id),
  ...(settingsTabOpen ? [SETTINGS_WORK_TAB_ID] : []),
];

function selectedWorkTab(state: UiState): string {
  const source = focusedRepositorySource(state);
  if (source) return repositoryDocumentId(source);
  if (state.view === "settings") return SETTINGS_WORK_TAB_ID;
  return state.view === "mywork"
    ? "home"
    : (focusedWorkDocument(state) ??
        focusedRepositoryDocument(state) ??
        "repositories");
}

function activateWorkTab(id: string) {
  const state = useUiStore.getState();
  if (id === "home") state.openMyWork();
  else if (id === "repositories") state.openRepositories();
  else if (id === SETTINGS_WORK_TAB_ID) state.openSettings();
  else void state.activateWorkDocument(id);
}

function cycleWorkTab(direction: 1 | -1, vertical: boolean) {
  const state = useUiStore.getState();
  const ids = workTabIds(state.workDocuments, vertical, state.settingsTabOpen);
  const index = Math.max(0, ids.indexOf(selectedWorkTab(state)));
  activateWorkTab(ids[(index + direction + ids.length) % ids.length]);
}

export function useWorkTabNavigation(enabled: boolean, vertical = false) {
  useHotkeyAction(
    "work-next-document",
    () => cycleWorkTab(1, vertical),
    enabled,
  );
  useHotkeyAction(
    "work-previous-document",
    () => cycleWorkTab(-1, vertical),
    enabled,
  );
}

export const MR_WINDOW_DRAG_TYPE = "application/x-giteverything-mr-window";
const DETACH_DRAG_THRESHOLD = 9;

const defaultTabBindings = effectiveBindings(undefined);
export interface WorkDocumentBarProps {
  bindings?: ReadonlyMap<ActionId, string | null>;
  titleBar?: boolean;
  onDetachMr?: (id: string) => void;
  onDetachRepo?: (id: string) => void;
  onDockMr?: (id: string, beforeId?: string) => void;
  dockDragActive?: boolean;
  vertical?: boolean;
  collapsed?: boolean;
  railWidth?: number;
  onResizeRail?: (width: number) => void;
  onQueueFlyoutHost?: (host: WorkQueueFlyoutHost | null) => void;
  showWorkQueues?: boolean;
  queuesCollapsed?: boolean;
  onSwitchLayout?: () => void;
  onToggleQueues?: () => void;
  onQueueHost?: (node: HTMLDivElement | null) => void;
}

function CompactMergeRequestNumber({ number }: { number: number }) {
  const digits = String(number);
  return (
    <span
      aria-hidden
      className="work-compact-mr-id"
      data-wide={digits.length === 6 || undefined}
    >
      {digits.length > 6
        ? `…${digits.slice(-4)}`
        : digits.length === 5 || digits.length === 6
          ? digits
          : `!${digits}`}
    </span>
  );
}

function WorkTabPreview({
  control,
  label,
  detail,
  activity,
  vertical,
  disabled = false,
}: {
  control: ReactElement;
  label: string;
  detail?: string | null;
  activity?: string;
  vertical: boolean;
  disabled?: boolean;
}) {
  if (disabled) return control;
  return (
    <Tooltip>
      <TooltipTrigger delay={150} render={control} />
      <TooltipContent
        role="tooltip"
        side={vertical ? "right" : "bottom"}
        sideOffset={7}
        align="start"
        className="max-w-[min(360px,calc(100vw-24px))] flex-col items-start gap-1 rounded-lg py-2.5 font-sans shadow-lg"
      >
        <span className="min-w-0 max-w-full break-words font-semibold">
          {label}
        </span>
        {detail && (
          <span className="min-w-0 max-w-full wrap-anywhere font-mono text-[10px] opacity-80">
            {detail}
          </span>
        )}
        {activity && (
          <span className="min-w-0 max-w-full break-words text-[10px]">
            {activity}
          </span>
        )}
      </TooltipContent>
    </Tooltip>
  );
}

function dockTarget(event: DragEvent): string | undefined {
  const element =
    event.target instanceof Element
      ? event.target.closest<HTMLElement>("[data-work-document]")
      : null;
  return element?.dataset.workDocument;
}

function isDockDrag(event: DragEvent) {
  return Array.from(event.dataTransfer.types ?? []).includes(
    MR_WINDOW_DRAG_TYPE,
  );
}

/** Scroll only the MR rail, not the document/outer window scroll containers. */
function revealTab(rail: HTMLDivElement, tab: HTMLElement, vertical: boolean) {
  const bounds = rail.getBoundingClientRect();
  const item = tab.getBoundingClientRect();
  if (vertical) {
    if (item.top < bounds.top) rail.scrollTop -= bounds.top - item.top;
    else if (item.bottom > bounds.bottom)
      rail.scrollTop += item.bottom - bounds.bottom;
    return;
  }
  if (item.left < bounds.left) rail.scrollLeft -= bounds.left - item.left;
  else if (item.right > bounds.right)
    rail.scrollLeft += item.right - bounds.right;
}

export function WorkDocumentBar({
  titleBar = false,
  bindings = defaultTabBindings,
  onDetachMr,
  onDetachRepo,
  onDockMr,
  dockDragActive = false,
  vertical = false,
  collapsed = false,
  railWidth = DEFAULT_WORK_RAIL_WIDTH,
  onResizeRail,
  onQueueFlyoutHost,
  showWorkQueues = false,
  queuesCollapsed = false,
  onSwitchLayout,
  onToggleQueues,
  onQueueHost,
}: WorkDocumentBarProps = {}) {
  const t = useT();
  const helpKey = bindings.get("show-shortcuts");
  const cycleHint = (["work-previous-document", "work-next-document"] as const)
    .map((id) => bindings.get(id))
    .filter((binding): binding is string => Boolean(binding))
    .map(formatBinding)
    .join(" / ");
  const documents = useUiStore((state) => state.workDocuments);
  const selected = useUiStore(selectedWorkTab);
  const settingsTabOpen = useUiStore((state) => state.settingsTabOpen);
  const ids = workTabIds(documents, vertical, settingsTabOpen);
  const tabs = displayDocuments(documents, vertical);
  const checkoutPaths = tabs.flatMap((tab) =>
    tab.kind === "repository" ? [tab.document.repoPath] : [],
  );
  const activeEdits = useActiveAgentEdits(checkoutPaths.length > 0);
  // Only open repository tabs need a local git-config read. MR tabs already
  // carry their authoritative project path, including GitLab subgroups.
  const origins = useQueries(
    {
      queries: checkoutPaths.map((path) => ({
        queryKey: ["repo", path, "work-tab-origin"] as const,
        queryFn: () => repoOriginPath(path),
        staleTime: 60_000,
        networkMode: "always" as const,
        retry: false,
      })),
    },
    queryClient,
  );
  const originByCheckout = new Map(
    checkoutPaths.map((path, index) => [path, origins[index]?.data?.path]),
  );
  const stripRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    id: string;
    pointerId: number;
    x: number;
    y: number;
    cancelled: boolean;
  } | null>(null);
  const suppressClick = useRef<string | null>(null);
  const fixedDrag = useRef<{
    id: string;
    pointerId: number;
    x: number;
    y: number;
  } | null>(null);
  const draggedFixed = useRef<string | null>(null);
  const [receiving, setReceiving] = useState(false);
  const [resizingWidth, setResizingWidth] = useState<number | null>(null);
  const resize = useRef<{
    id: number;
    x: number;
    start: number;
    next: number;
  } | null>(null);
  const [queueTrigger, setQueueTrigger] = useState<
    "pointer" | "keyboard" | null
  >(null);
  const queuesOpen = queueTrigger !== null;
  const homeButton = useRef<HTMLButtonElement>(null);
  const flyoutRow = useRef<HTMLDivElement>(null);
  const flyoutMenu = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const queueTransit = useRef(false);
  const lastQueueAnchorPoint = useRef<PointerPoint | null>(null);
  const suppressFlyoutFocus = useRef(false);
  const cancelClose = useCallback(() => {
    window.clearTimeout(closeTimer.current);
    closeTimer.current = undefined;
    queueTransit.current = false;
  }, []);
  const dismissFlyout = useCallback(
    (restoreFocus = false) => {
      cancelClose();
      setQueueTrigger(null);
      if (restoreFocus) {
        suppressFlyoutFocus.current = true;
        homeButton.current?.focus({ preventScroll: true });
        suppressFlyoutFocus.current = false;
      }
    },
    [cancelClose],
  );
  const mountFlyout = useCallback(
    (node: HTMLDivElement | null) => {
      flyoutMenu.current = node;
      onQueueFlyoutHost?.(node ? { node, dismiss: dismissFlyout } : null);
    },
    [onQueueFlyoutHost, dismissFlyout],
  );
  useEffect(() => cancelClose, [cancelClose]);
  useEffect(() => {
    if (!vertical || !collapsed) dismissFlyout();
  }, [vertical, collapsed, dismissFlyout]);
  const flyoutAvailable = vertical && collapsed && Boolean(onQueueFlyoutHost);
  const previousSelected = useRef(selected);
  const returnFocusFromSettingsClose = useRef(false);
  useLayoutEffect(() => {
    const selectionChanged = previousSelected.current !== selected;
    const leftSettings =
      selectionChanged && previousSelected.current === SETTINGS_WORK_TAB_ID;
    const removedFocusedClose =
      !settingsTabOpen && returnFocusFromSettingsClose.current;
    previousSelected.current = selected;
    if (selectionChanged) dismissFlyout();
    if (removedFocusedClose) returnFocusFromSettingsClose.current = false;
    if (
      (leftSettings || removedFocusedClose) &&
      document.activeElement === document.body
    )
      document
        .getElementById(`work-tab-${encodeURIComponent(selected)}`)
        ?.focus({ preventScroll: true });
  }, [selected, settingsTabOpen, dismissFlyout]);
  useEffect(() => {
    if (!flyoutAvailable || !queuesOpen) return;
    const onOutsidePointer = (event: globalThis.PointerEvent) => {
      if (
        event.target instanceof Node &&
        !flyoutRow.current?.contains(event.target)
      ) {
        dismissFlyout();
      }
    };
    document.addEventListener("pointerdown", onOutsidePointer, true);
    return () =>
      document.removeEventListener("pointerdown", onOutsidePointer, true);
  }, [flyoutAvailable, queuesOpen, dismissFlyout]);

  useEffect(() => {
    if (!flyoutAvailable || queueTrigger !== "pointer") return;

    // Queue items render through a React portal. Use DOM containment, not
    // synthetic enter/leave ancestry, so entering a queue item never counts
    // as leaving the flyout. This observes movement without blocking clicks.
    const onQueuePointer = (event: globalThis.PointerEvent) => {
      if (event.pointerType !== "mouse" && event.pointerType !== "pen") return;
      const row = flyoutRow.current;
      const menu = flyoutMenu.current;
      if (!row || !menu) return;
      const point = { x: event.clientX, y: event.clientY };
      const target =
        event.type === "pointerout" ? event.relatedTarget : event.target;
      if (target instanceof Node && row.contains(target)) {
        if (event.type === "pointermove") {
          if (menu.contains(target)) lastQueueAnchorPoint.current = null;
          else if (!menu.parentElement?.contains(target))
            lastQueueAnchorPoint.current = point;
        }
        cancelClose();
        return;
      }
      // Make short pauses along a diagonal safe, but do not leave a menu
      // permanently open if the pointer stops outside it.
      const origin = lastQueueAnchorPoint.current;
      const inTransit =
        target instanceof Node &&
        origin !== null &&
        isHeadingIntoQueue(origin, point, menu.getBoundingClientRect());
      if (
        closeTimer.current !== undefined &&
        !inTransit &&
        !queueTransit.current
      )
        return;
      cancelClose();
      queueTransit.current = inTransit;
      closeTimer.current = window.setTimeout(
        () => {
          closeTimer.current = undefined;
          queueTransit.current = false;
          setQueueTrigger((trigger) =>
            trigger === "pointer" ? null : trigger,
          );
        },
        inTransit ? QUEUE_TRANSIT_IDLE_MS : QUEUE_LEAVE_MS,
      );
    };

    document.addEventListener("pointermove", onQueuePointer, true);
    document.addEventListener("pointerout", onQueuePointer, true);
    return () => {
      document.removeEventListener("pointermove", onQueuePointer, true);
      document.removeEventListener("pointerout", onQueuePointer, true);
      cancelClose();
    };
  }, [flyoutAvailable, queueTrigger, cancelClose]);

  function resizeFromPointer(event: PointerEvent<HTMLElement>) {
    const state = resize.current;
    if (state?.id !== event.pointerId) return;
    state.next = clampWorkRailWidth(state.start + event.clientX - state.x);
    setResizingWidth(state.next);
  }

  function finishResize(event: PointerEvent<HTMLElement>, commit: boolean) {
    const state = resize.current;
    if (state?.id !== event.pointerId) return;
    resize.current = null;
    setResizingWidth(null);
    if (commit && state.next !== state.start) onResizeRail?.(state.next);
  }

  useLayoutEffect(() => {
    const rail = railRef.current;
    const control = document.getElementById(
      `work-tab-${encodeURIComponent(selected)}`,
    );
    const tab = control?.closest<HTMLElement>(
      "[data-work-document], [data-settings-work-tab]",
    );
    if (
      !rail ||
      !tab ||
      !rail.contains(tab) ||
      (selected === SETTINGS_WORK_TAB_ID
        ? !settingsTabOpen
        : !documents.activeId)
    )
      return;
    const sync = () => revealTab(rail, tab, vertical);
    sync();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(sync);
    observer.observe(rail);
    observer.observe(tab);
    const queueHost = vertical
      ? stripRef.current?.querySelector("#work-sidebar-queue-host")
      : null;
    if (queueHost) observer.observe(queueHost);
    return () => observer.disconnect();
  }, [selected, documents, vertical, settingsTabOpen]);

  useLayoutEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape" && drag.current) drag.current.cancelled = true;
    };
    window.addEventListener("keydown", cancel, true);
    return () => window.removeEventListener("keydown", cancel, true);
  }, []);

  function beginFixedDrag(event: PointerEvent<HTMLButtonElement>, id: string) {
    draggedFixed.current = null;
    if (
      !titleBar ||
      event.pointerType !== "mouse" ||
      event.button !== 0 ||
      (isMac && event.getModifierState("Control"))
    )
      return;
    fixedDrag.current = {
      id,
      pointerId: event.pointerId,
      x: event.screenX,
      y: event.screenY,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function moveFixedDrag(event: PointerEvent<HTMLButtonElement>, id: string) {
    const start = fixedDrag.current;
    if (!start || start.id !== id || start.pointerId !== event.pointerId)
      return;
    if (!(event.buttons & 1)) {
      fixedDrag.current = null;
      return;
    }
    if (Math.hypot(event.screenX - start.x, event.screenY - start.y) < 5)
      return;
    fixedDrag.current = null;
    draggedFixed.current = id;
    // A real drag stays a drag, even when the subsequent platform mouse-up
    // also generates a click on the pinned tab.
    void getCurrentWindow()
      .startDragging()
      .catch(() => undefined);
  }

  function endFixedDrag(event: PointerEvent<HTMLButtonElement>) {
    if (fixedDrag.current?.pointerId === event.pointerId)
      fixedDrag.current = null;
  }

  function startMrDrag(event: PointerEvent<HTMLButtonElement>, id: string) {
    // Do not capture a touch scroll, right-click, or macOS Ctrl-click.
    if (
      event.pointerType !== "mouse" ||
      event.button !== 0 ||
      (isMac && event.getModifierState("Control"))
    )
      return;
    suppressClick.current = null;
    drag.current = {
      id,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      cancelled: false,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function endMrDrag(event: PointerEvent<HTMLButtonElement>, id: string) {
    const started = drag.current;
    if (!started || started.id !== id || started.pointerId !== event.pointerId)
      return;
    drag.current = null;
    const moved = Math.hypot(
      event.clientX - started.x,
      event.clientY - started.y,
    );
    if (moved < DETACH_DRAG_THRESHOLD && !started.cancelled) return;
    // A pointer capture makes the release target the tab even when it is not
    // under the pointer. Do not let the resulting click activate that tab.
    suppressClick.current = id;
    const rect = stripRef.current?.getBoundingClientRect();
    if (
      !started.cancelled &&
      rect &&
      (event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom)
    )
      onDetachMr?.(id);
  }

  const fixedTabs = FIXED_TABS.map(({ id, label, panel }) => (
    <div
      key={id}
      ref={id === "home" && flyoutAvailable ? flyoutRow : undefined}
      className={cn(
        vertical ? "work-vertical-fixed-row" : "contents",
        id === "home" && flyoutAvailable && "work-queue-flyout-anchor",
      )}
      onBlur={
        id === "home" && flyoutAvailable
          ? (event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) {
                setQueueTrigger((trigger) =>
                  trigger === "keyboard" ? null : trigger,
                );
              }
            }
          : undefined
      }
      onPointerEnter={
        id === "home" && flyoutAvailable
          ? (event) => {
              if (event.pointerType !== "mouse" && event.pointerType !== "pen")
                return;
              cancelClose();
              lastQueueAnchorPoint.current = {
                x: event.clientX,
                y: event.clientY,
              };
              setQueueTrigger("pointer");
            }
          : undefined
      }
    >
      <WorkTabPreview
        vertical={vertical}
        label={t(label)}
        detail={(() => {
          const binding = bindings.get(
            id === "home" ? "open-my-work" : "show-repositories",
          );
          return binding ? formatBinding(binding) : null;
        })()}
        disabled={id === "home" && flyoutAvailable}
        control={
          <button
            type="button"
            role="tab"
            id={`work-tab-${id}`}
            data-work-tab={id}
            ref={id === "home" ? homeButton : undefined}
            aria-haspopup={
              id === "home" && flyoutAvailable ? "menu" : undefined
            }
            aria-expanded={
              id === "home" && flyoutAvailable ? queuesOpen : undefined
            }
            onFocus={
              id === "home" && flyoutAvailable
                ? (event) => {
                    if (
                      !suppressFlyoutFocus.current &&
                      event.currentTarget.matches(":focus-visible")
                    ) {
                      setQueueTrigger((trigger) => trigger ?? "keyboard");
                    }
                  }
                : undefined
            }
            onKeyDown={
              id === "home" && flyoutAvailable
                ? (event) => {
                    if (
                      hasChordModifier(event) ||
                      event.nativeEvent.isComposing
                    )
                      return;
                    if (event.key === "Escape" && queuesOpen) {
                      event.preventDefault();
                      event.stopPropagation();
                      dismissFlyout();
                    } else if (
                      event.key === "ArrowRight" ||
                      (queuesOpen && event.key === "ArrowDown")
                    ) {
                      event.preventDefault();
                      event.stopPropagation();
                      setQueueTrigger("keyboard");
                      requestAnimationFrame(() => {
                        flyoutRow.current
                          ?.querySelector<HTMLElement>('[role="menuitemradio"]')
                          ?.focus();
                      });
                    }
                  }
                : undefined
            }
            aria-selected={selected === id}
            aria-keyshortcuts={shortcutAria(
              bindings.get(
                id === "home" ? "open-my-work" : "show-repositories",
              ),
            )}
            aria-controls={id === "home" || selected === id ? panel : undefined}
            tabIndex={
              selected === id ||
              (vertical &&
                id === "home" &&
                !FIXED_TABS.some((tab) => tab.id === selected))
                ? 0
                : -1
            }
            onPointerDown={(event) => beginFixedDrag(event, id)}
            onPointerMove={(event) => moveFixedDrag(event, id)}
            onPointerUp={endFixedDrag}
            onPointerCancel={endFixedDrag}
            onLostPointerCapture={endFixedDrag}
            onClick={(event) => {
              const dragged = event.detail > 0 && draggedFixed.current === id;
              draggedFixed.current = null;
              if (!dragged) {
                if (id === "home" && flyoutAvailable) dismissFlyout();
                activateWorkTab(id);
              }
            }}
            className={cn(
              "work-document-pill flex h-8 shrink-0 items-center gap-2 rounded-sm border border-transparent px-2.5 text-xs focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
              selected === id
                ? "is-current font-semibold"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
            )}
          >
            {id === "home" ? (
              <TrayIcon className="size-3.5" aria-hidden />
            ) : (
              <FolderIcon className="size-3.5" aria-hidden />
            )}
            <span
              className={
                vertical && collapsed
                  ? "sr-only"
                  : vertical
                    ? ""
                    : "work-tab-fixed-label"
              }
            >
              {t(label)}
            </span>
          </button>
        }
      />
      {id === "home" && flyoutAvailable && queuesOpen && (
        <div className="work-queue-flyout-position">
          <div className="work-queue-flyout" ref={mountFlyout} />
        </div>
      )}
      {vertical && !collapsed && id === "home" && showWorkQueues && (
        <button
          type="button"
          aria-label={t(
            queuesCollapsed ? "Expand work queues" : "Collapse work queues",
          )}
          title={t(
            queuesCollapsed ? "Expand work queues" : "Collapse work queues",
          )}
          aria-controls="work-sidebar-queue-host"
          aria-expanded={!queuesCollapsed}
          className="work-titlebar-more work-queue-caret"
          onClick={onToggleQueues}
        >
          <CaretDownIcon className="size-3.5" aria-hidden />
        </button>
      )}
    </div>
  ));

  return (
    <div
      ref={stripRef}
      role={vertical ? undefined : "tablist"}
      aria-label={vertical ? undefined : t("Work documents")}
      data-vertical={vertical || undefined}
      id={vertical ? "work-vertical-sidebar" : undefined}
      style={
        vertical
          ? ({
              "--work-rail-width": `${resizingWidth ?? railWidth}px`,
            } as CSSProperties)
          : undefined
      }
      data-collapsed={(vertical && collapsed) || undefined}
      data-titlebar={titleBar || undefined}
      data-tauri-drag-region={titleBar ? "" : undefined}
      data-dock-target={receiving || dockDragActive || undefined}
      className={cn(
        "work-document-strip work-titlebar-tabs",
        vertical
          ? "work-vertical-tabs"
          : "flex min-w-0 shrink-0 items-center gap-1 border-b px-3",
      )}
      onDragOver={(event) => {
        if (!onDockMr || !isDockDrag(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        if (!receiving) setReceiving(true);
      }}
      onDragLeave={(event) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        )
          setReceiving(false);
      }}
      onDrop={(event) => {
        setReceiving(false);
        if (!onDockMr || !isDockDrag(event)) return;
        event.preventDefault();
        const id = event.dataTransfer.getData(MR_WINDOW_DRAG_TYPE);
        if (id) onDockMr(id, dockTarget(event));
      }}
      onKeyDown={(event) => {
        if (
          hasChordModifier(event) ||
          event.nativeEvent.isComposing ||
          event.keyCode === 229
        )
          return;
        if (
          !(
            vertical
              ? ["ArrowUp", "ArrowDown", "Home", "End"]
              : ["ArrowLeft", "ArrowRight", "Home", "End"]
          ).includes(event.key) ||
          !(event.target instanceof HTMLElement) ||
          !event.target.closest("[data-work-tab]")
        )
          return;
        event.preventDefault();
        const focused =
          event.target instanceof HTMLElement
            ? event.target
                .closest("[data-work-tab]")
                ?.getAttribute("data-work-tab")
            : null;
        const group = vertical
          ? focused === "home" || focused === "repositories"
            ? ids.slice(0, FIXED_TABS.length)
            : ids.slice(FIXED_TABS.length)
          : ids;
        const index = Math.max(0, group.indexOf(focused ?? selected));
        const forward = event.key === "ArrowRight" || event.key === "ArrowDown";
        const next =
          event.key === "Home"
            ? 0
            : event.key === "End"
              ? group.length - 1
              : (index + (forward ? 1 : -1) + group.length) % group.length;
        const id = group[next];
        if (!id) return;
        activateWorkTab(id);
        document
          .getElementById(`work-tab-${encodeURIComponent(id)}`)
          ?.focus({ preventScroll: true });
      }}
    >
      {titleBar && (
        <div
          className="work-titlebar-lights"
          aria-hidden
          data-tauri-drag-region=""
        />
      )}
      {!vertical && onSwitchLayout && (
        <WorkLayoutButton onClick={onSwitchLayout} />
      )}
      {vertical ? (
        <div
          className="work-vertical-fixed"
          role="tablist"
          aria-orientation="vertical"
          aria-label={t("Workspace")}
        >
          {!collapsed && (
            <p className="work-sidebar-heading">{t("Workspace")}</p>
          )}
          {fixedTabs[0]}
          {showWorkQueues && !collapsed && (
            <div
              id="work-sidebar-queue-host"
              ref={onQueueHost}
              hidden={queuesCollapsed}
            />
          )}
          {fixedTabs[1]}
        </div>
      ) : (
        fixedTabs
      )}
      <div
        aria-hidden
        className="work-titlebar-divider"
        data-tauri-drag-region={titleBar ? "" : undefined}
      />
      <div
        className={vertical ? "work-vertical-scroll" : "contents"}
        ref={vertical ? railRef : undefined}
      >
        <div
          ref={vertical ? undefined : railRef}
          role={vertical ? "tablist" : undefined}
          aria-orientation={vertical ? "vertical" : undefined}
          aria-label={vertical ? t("Open tabs") : undefined}
          className="work-titlebar-rail"
          data-tauri-drag-region={titleBar ? "" : undefined}
        >
          {tabs.map((tab, index) => {
            const { id } = tab;
            const source =
              tab.kind === "repository"
                ? tab.document.sourceSnapshot
                : undefined;
            const title =
              source && tab.kind === "repository"
                ? `${tab.document.repoName} @ ${source.commit.slice(0, 7)}`
                : tab.kind === "repository"
                  ? tab.document.repoName
                  : tab.document.title;
            const tabEdits =
              tab.kind === "repository"
                ? activeEdits.filter((event) =>
                    sameCheckout(event.worktreePath, tab.document.repoPath),
                  )
                : [];
            const fileCount = new Set(tabEdits.flatMap((event) => event.paths))
              .size;
            const providers = Array.from(
              new Set(tabEdits.map((event) => providerName(event.provider))),
            ).join(" + ");
            const activity = providers
              ? `${providers} · ${
                  fileCount === 1
                    ? t("1 file being edited")
                    : t("{count} files being edited").replace(
                        "{count}",
                        String(fileCount),
                      )
                }`
              : undefined;
            const tooltip =
              tab.kind === "repository"
                ? tab.document.repoPath
                : `${tab.document.host}/${tab.document.repoFullName} · !${tab.document.number}`;
            const closeLabel =
              tab.kind === "repository"
                ? `Close repository ${tab.document.repoName}`
                : `Close ${tab.document.repoFullName} !${tab.document.number}`;
            const compact = vertical && collapsed;
            const detach = source
              ? undefined
              : tab.kind === "mr"
                ? onDetachMr
                : onDetachRepo;
            const dragReview = tab.kind === "mr" && onDetachMr;
            const pill = (
              <div
                data-work-document={id}
                data-document-kind={tab.kind}
                data-repo-color={workTabColor(
                  tab.kind === "repository"
                    ? originByCheckout.get(tab.document.repoPath)
                    : tab.document.repoFullName,
                )}
                className={cn(
                  "work-document-pill work-titlebar-document flex h-8 shrink-0 items-center rounded-sm border border-transparent",
                  selected === id ? "is-current" : "hover:bg-muted/60",
                )}
              >
                <WorkTabPreview
                  vertical={vertical}
                  label={title}
                  detail={tooltip}
                  activity={activity}
                  control={
                    <button
                      type="button"
                      role="tab"
                      id={`work-tab-${encodeURIComponent(id)}`}
                      data-work-tab={id}
                      aria-selected={selected === id}
                      aria-controls={
                        selected === id
                          ? source
                            ? "work-source-panel"
                            : tab.kind === "repository"
                              ? "work-repository-panel"
                              : "work-mr-panel"
                          : undefined
                      }
                      tabIndex={
                        selected === id ||
                        (vertical &&
                          index === 0 &&
                          selected !== SETTINGS_WORK_TAB_ID &&
                          !tabs.some((doc) => doc.id === selected))
                          ? 0
                          : -1
                      }
                      onClick={(event) => {
                        if (suppressClick.current === id && event.detail > 0) {
                          suppressClick.current = null;
                          return;
                        }
                        if (flyoutAvailable) dismissFlyout();
                        activateWorkTab(id);
                      }}
                      onPointerDown={
                        dragReview
                          ? (event) => startMrDrag(event, id)
                          : undefined
                      }
                      onPointerUp={
                        dragReview ? (event) => endMrDrag(event, id) : undefined
                      }
                      onLostPointerCapture={() => {
                        if (drag.current?.id === id) drag.current = null;
                      }}
                      onPointerCancel={() => {
                        if (drag.current?.id === id) drag.current = null;
                      }}
                      aria-label={
                        vertical
                          ? tab.kind === "mr"
                            ? `!${tab.document.number} ${title}`
                            : title
                          : undefined
                      }
                      className={cn(
                        "relative flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-sm px-2 text-left text-xs focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                        selected === id
                          ? "font-semibold"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <span className="work-tab-project-key flex shrink-0 items-center gap-1.5 font-mono text-muted-foreground">
                        {tab.kind === "repository" ? (
                          vertical && collapsed ? (
                            <span aria-hidden className="inline-flex">
                              <svg
                                className="size-5"
                                viewBox="0 0 24 24"
                                fill="none"
                              >
                                <path
                                  d="M3 6h6l2.5 3H21v11H3z"
                                  stroke="currentColor"
                                  strokeWidth="1.4"
                                  strokeLinejoin="round"
                                />
                                <text
                                  x="12"
                                  y="17.2"
                                  textAnchor="middle"
                                  fill="currentColor"
                                  className="font-sans text-[8.5px] font-semibold"
                                >
                                  {Array.from(
                                    title.trim(),
                                  )[0]?.toLocaleUpperCase() || "R"}
                                </text>
                              </svg>
                            </span>
                          ) : (
                            <FolderIcon
                              aria-hidden
                              className="inline-block size-3"
                            />
                          )
                        ) : vertical && collapsed ? (
                          <CompactMergeRequestNumber
                            number={tab.document.number}
                          />
                        ) : (
                          <>
                            <GitBranchIcon aria-hidden className="size-3.5" />!
                            {tab.document.number}
                          </>
                        )}
                      </span>
                      <span
                        className={cn(
                          tab.kind === "repository" && "work-tab-project-key",
                          vertical && collapsed
                            ? "sr-only"
                            : vertical && selected === id
                              ? "line-clamp-2"
                              : "min-w-0 truncate",
                        )}
                      >
                        {title}
                      </span>
                      {activity && (
                        <span
                          aria-hidden="true"
                          data-agent-tab-activity
                          className={cn(
                            "inline-flex shrink-0 items-center gap-1 text-[10px] font-medium tabular-nums text-primary",
                            vertical && collapsed && "absolute start-1 top-1",
                          )}
                        >
                          <span className="size-1.5 rounded-full bg-current" />
                          {!(vertical && collapsed) && fileCount}
                        </span>
                      )}
                    </button>
                  }
                />
                {!compact && (
                  <button
                    type="button"
                    aria-label={closeLabel}
                    title={shortcutTitle(
                      closeLabel,
                      selected === id
                        ? bindings.get("work-close-review")
                        : undefined,
                    )}
                    aria-keyshortcuts={
                      selected === id
                        ? shortcutAria(bindings.get("work-close-review"))
                        : undefined
                    }
                    onClick={() => void closeDocumentTab(id)}
                    className="mr-1 shrink-0 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <XIcon className="size-3" />
                  </button>
                )}
              </div>
            );
            const sectionHeading =
              vertical && !collapsed && tabs[index - 1]?.kind !== tab.kind ? (
                <p className="work-sidebar-heading">
                  {t(
                    tab.kind === "repository"
                      ? "Repository tabs"
                      : "Review tabs",
                  )}
                </p>
              ) : null;
            if (!compact && !detach) {
              return (
                <div key={id} className="contents">
                  {sectionHeading}
                  {pill}
                </div>
              );
            }
            const url = tab.kind === "mr" ? tab.document.url : undefined;
            return (
              <div key={id} className="contents">
                {sectionHeading}
                <ContextMenu>
                  <ContextMenuTrigger render={pill} />
                  <ContextMenuContent
                    side="bottom"
                    className="min-w-48 rounded-lg p-1"
                  >
                    {detach && (
                      <ContextMenuItem onClick={() => detach(id)}>
                        <ArrowSquareOutIcon />
                        {t("Open in New Window")}
                      </ContextMenuItem>
                    )}
                    {url && (
                      <ContextMenuItem
                        onClick={() => void copyText(url, "MR link copied")}
                      >
                        <LinkIcon />
                        {t("Copy MR Link")}
                      </ContextMenuItem>
                    )}
                    {(detach || url) && <ContextMenuSeparator />}
                    <ContextMenuItem onClick={() => void closeDocumentTab(id)}>
                      <XIcon /> {t("Close Tab")}
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              </div>
            );
          })}
          {settingsTabOpen && (
            <SettingsWorkTab
              selected={selected === SETTINGS_WORK_TAB_ID}
              vertical={vertical}
              compact={vertical && collapsed}
              railEntry={vertical && tabs.length === 0}
              closeBinding={bindings.get("work-close-review")}
              onFocusedClose={() => {
                returnFocusFromSettingsClose.current = true;
              }}
            />
          )}
          {titleBar && (
            <div
              className="work-titlebar-empty"
              aria-hidden
              data-tauri-drag-region=""
            />
          )}
        </div>
      </div>
      {vertical && !collapsed && onResizeRail && (
        <div
          role="separator"
          tabIndex={0}
          className="work-rail-resizer"
          data-resizing={resizingWidth !== null || undefined}
          aria-label={t("Resize sidebar")}
          aria-orientation="vertical"
          aria-controls="work-vertical-sidebar"
          aria-valuemin={MIN_WORK_RAIL_WIDTH}
          aria-valuemax={MAX_WORK_RAIL_WIDTH}
          aria-valuenow={resizingWidth ?? railWidth}
          onPointerDown={(event) => {
            if (event.button !== 0 || resize.current) return;
            const width = Math.round(
              stripRef.current?.getBoundingClientRect().width ?? railWidth,
            );
            resize.current = {
              id: event.pointerId,
              x: event.clientX,
              start: width,
              next: width,
            };
            setResizingWidth(clampWorkRailWidth(width));
            event.currentTarget.setPointerCapture?.(event.pointerId);
          }}
          onPointerMove={resizeFromPointer}
          onPointerUp={(event) => finishResize(event, true)}
          onPointerCancel={(event) => finishResize(event, false)}
          onLostPointerCapture={(event) => finishResize(event, false)}
          onKeyDown={(event) => {
            if (hasChordModifier(event)) return;
            const next = (
              {
                ArrowLeft: railWidth - 8,
                ArrowRight: railWidth + 8,
                Home: MIN_WORK_RAIL_WIDTH,
                End: MAX_WORK_RAIL_WIDTH,
              } as Record<string, number>
            )[event.key];
            if (next === undefined) return;
            event.preventDefault();
            event.stopPropagation();
            onResizeRail(clampWorkRailWidth(next));
          }}
        />
      )}
      {titleBar && (
        <div
          className="work-titlebar-grip"
          aria-hidden
          data-tauri-drag-region=""
        />
      )}
      {!vertical && (receiving || dockDragActive) && (
        <div className="work-titlebar-drop-hint" aria-hidden>
          Drop here to dock
        </div>
      )}
      {!vertical && <TitleBarUpdateReminder />}
      {!vertical && (
        <button
          type="button"
          className="work-titlebar-more"
          aria-label={t("Keyboard shortcuts")}
          aria-keyshortcuts={shortcutAria(helpKey)}
          title={`${shortcutTitle(t("Keyboard shortcuts"), helpKey)}${cycleHint ? ` · ${t("Switch tabs")}: ${cycleHint}` : ""}`}
          onClick={() => dispatchAction("show-shortcuts")}
        >
          <KeyboardIcon className="size-4" aria-hidden />
        </button>
      )}
      {!vertical && (tabs.length > 0 || settingsTabOpen) && (
        <DropdownMenu>
          <DropdownMenuTrigger
            className="work-titlebar-more"
            aria-label={t("More work tabs")}
            title={t("More work tabs")}
          >
            <DotsThreeIcon className="size-5" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="max-w-80 min-w-52 rounded-lg p-1"
          >
            {tabs.map(({ document, id, kind }) => (
              <DropdownMenuItem
                key={id}
                aria-current={selected === id || undefined}
                onClick={() => activateWorkTab(id)}
              >
                {kind === "mr" ? <GitBranchIcon /> : <FolderIcon />}
                <span className="truncate">
                  {kind === "mr"
                    ? `!${document.number} ${document.title}`
                    : document.repoName}
                </span>
              </DropdownMenuItem>
            ))}
            {settingsTabOpen && (
              <DropdownMenuItem
                aria-current={selected === SETTINGS_WORK_TAB_ID || undefined}
                onClick={() => activateWorkTab(SETTINGS_WORK_TAB_ID)}
              >
                <GearIcon /> {t("Settings")}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

function SettingsWorkTab({
  selected,
  vertical,
  compact,
  railEntry,
  closeBinding,
  onFocusedClose,
}: {
  selected: boolean;
  vertical: boolean;
  compact: boolean;
  railEntry: boolean;
  closeBinding: string | null | undefined;
  onFocusedClose: () => void;
}) {
  const t = useT();
  const label = t("Settings");
  const closeLabel = t("Close Settings tab");
  const close = () => void closeDocumentTab(SETTINGS_WORK_TAB_ID);
  const pill = (
    <div
      data-settings-work-tab=""
      data-document-kind="settings"
      className={cn(
        "work-document-pill work-titlebar-document flex h-8 shrink-0 items-center rounded-sm border border-transparent",
        selected ? "is-current bg-muted" : "hover:bg-muted/60",
      )}
    >
      <WorkTabPreview
        vertical={vertical}
        label={label}
        detail={t("Application settings")}
        control={
          <button
            type="button"
            role="tab"
            id="work-tab-settings"
            data-work-tab={SETTINGS_WORK_TAB_ID}
            aria-label={label}
            aria-selected={selected}
            aria-controls={selected ? "work-settings-panel" : undefined}
            tabIndex={selected || railEntry ? 0 : -1}
            onClick={() => activateWorkTab(SETTINGS_WORK_TAB_ID)}
            className={cn(
              "flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-sm px-2 text-left text-xs focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
              selected
                ? "font-semibold"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <GearIcon aria-hidden className="size-4 shrink-0" />
            <span className={compact ? "sr-only" : "truncate"}>{label}</span>
          </button>
        }
      />
      {!compact && (
        <button
          type="button"
          aria-label={closeLabel}
          title={shortcutTitle(closeLabel, selected ? closeBinding : undefined)}
          aria-keyshortcuts={selected ? shortcutAria(closeBinding) : undefined}
          className="mr-1 shrink-0 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          onClick={(event) => {
            if (!selected && event.currentTarget === document.activeElement) {
              onFocusedClose();
            }
            close();
          }}
        >
          <XIcon className="size-3" />
        </button>
      )}
    </div>
  );
  return compact ? (
    <ContextMenu>
      <ContextMenuTrigger render={pill} />
      <ContextMenuContent side="bottom" className="min-w-48 rounded-lg p-1">
        <ContextMenuItem onClick={close}>
          <XIcon /> {t("Close Tab")}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  ) : (
    pill
  );
}

function WorkLayoutButton({
  current = "horizontal",
  onClick,
}: {
  current?: "horizontal" | "vertical" | "compact";
  onClick: () => void;
}) {
  const t = useT();
  const currentLabel = t(
    current === "horizontal"
      ? "Horizontal tabs"
      : current === "vertical"
        ? "Expanded vertical tabs"
        : "Compact vertical tabs",
  );
  const actionLabel = t(
    current === "horizontal"
      ? "Use vertical tabs"
      : current === "vertical"
        ? "Use compact vertical tabs"
        : "Use horizontal tabs",
  );
  return (
    <button
      type="button"
      className="work-titlebar-more work-layout-toggle"
      data-layout={current}
      aria-label={actionLabel}
      title={`${currentLabel} · ${actionLabel}`}
      onClick={onClick}
    >
      <svg
        className="size-4"
        aria-hidden
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.15"
      >
        <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" />
        {current === "horizontal" ? (
          <path d="M2 6h12" />
        ) : current === "vertical" ? (
          <path d="M7.5 3v10M3.5 6h2m-2 2h2m-2 2h2" strokeLinecap="round" />
        ) : (
          <path d="M5 3v10M3.25 6h.1m-.1 2h.1m-.1 2h.1" strokeLinecap="round" />
        )}
      </svg>
    </button>
  );
}

export function VerticalWorkTitleBar({
  native,
  collapsed,
  title,
  bindings,
  onSwitchLayout,
  dockDragActive,
}: {
  native: boolean;
  collapsed: boolean;
  title: string;
  bindings: ReadonlyMap<ActionId, string | null>;
  onSwitchLayout: () => void;
  dockDragActive: boolean;
}) {
  const t = useT();
  const helpKey = bindings.get("show-shortcuts");
  const drag = native ? "" : undefined;
  return (
    <header
      className="work-vertical-chrome work-titlebar-tabs"
      data-titlebar={native || undefined}
      data-tauri-drag-region={drag}
    >
      {native && (
        <div
          className="work-titlebar-lights"
          aria-hidden
          data-tauri-drag-region=""
        />
      )}
      <WorkLayoutButton
        current={collapsed ? "compact" : "vertical"}
        onClick={onSwitchLayout}
      />
      <div
        className="work-vertical-chrome-title"
        title={title}
        data-tauri-drag-region={drag}
      >
        {title}
      </div>
      <div
        className="work-vertical-chrome-spacer"
        aria-hidden
        data-tauri-drag-region={drag}
      />
      {dockDragActive && (
        <span className="work-titlebar-drop-hint" aria-hidden>
          {t("Drop here to dock")}
        </span>
      )}
      <TitleBarUpdateReminder />
      <button
        type="button"
        className="work-titlebar-more"
        aria-label={t("Keyboard shortcuts")}
        aria-keyshortcuts={shortcutAria(helpKey)}
        title={shortcutTitle(t("Keyboard shortcuts"), helpKey)}
        onClick={() => dispatchAction("show-shortcuts")}
      >
        <KeyboardIcon className="size-4" aria-hidden />
      </button>
    </header>
  );
}
