import {
  ArrowSquareOutIcon,
  CaretDownIcon,
  DotsThreeIcon,
  FolderIcon,
  GitBranchIcon,
  KeyboardIcon,
  LinkIcon,
  SidebarSimpleIcon,
  TrayIcon,
  XIcon,
} from "@phosphor-icons/react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  type DragEvent,
  type PointerEvent,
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
import { TitleBarUpdateReminder } from "@/features/updates/PreviewUpdateNotice";
import { copyText } from "@/lib/clipboard";
import { formatBinding, hasChordModifier, isMac } from "@/lib/hotkeys/binding";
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
  focusedWorkDocument,
  type WorkDocuments,
  workDocumentTabs,
} from "@/lib/stores/work-documents";
import { cn } from "@/lib/utils";
import "./work-document-bar.css";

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

export async function closeDocumentTab(id: string) {
  if (
    useUiStore
      .getState()
      .workDocuments.documents.some((document) => documentId(document) === id)
  )
    await closeMrDocument(id);
  else useUiStore.getState().closeWorkDocument(id);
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

const workTabIds = (documents: WorkDocuments, vertical = false) => [
  ...FIXED_TABS.map((tab) => tab.id),
  ...displayDocuments(documents, vertical).map((tab) => tab.id),
];

function selectedWorkTab(state: UiState): string {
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
  else void state.activateWorkDocument(id);
}

function cycleWorkTab(direction: 1 | -1, vertical: boolean) {
  const state = useUiStore.getState();
  const ids = workTabIds(state.workDocuments, vertical);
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
  onDockMr?: (id: string, beforeId?: string) => void;
  dockDragActive?: boolean;
  vertical?: boolean;
  collapsed?: boolean;
  showWorkQueues?: boolean;
  queuesCollapsed?: boolean;
  onSwitchLayout?: () => void;
  onToggleCollapsed?: () => void;
  onToggleQueues?: () => void;
  onQueueHost?: (node: HTMLDivElement | null) => void;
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
  onDockMr,
  dockDragActive = false,
  vertical = false,
  collapsed = false,
  showWorkQueues = false,
  queuesCollapsed = false,
  onSwitchLayout,
  onToggleCollapsed,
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
  const ids = workTabIds(documents, vertical);
  const tabs = displayDocuments(documents, vertical);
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

  useLayoutEffect(() => {
    const rail = railRef.current;
    const control = document.getElementById(
      `work-tab-${encodeURIComponent(selected)}`,
    );
    const tab = control?.closest<HTMLElement>("[data-work-document]");
    if (!rail || !tab || !rail.contains(tab) || !documents.activeId) return;
    const sync = () => revealTab(rail, tab, vertical);
    sync();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(sync);
    observer.observe(rail);
    observer.observe(tab);
    const queueHost = vertical
      ? rail.querySelector("#work-sidebar-queue-host")
      : null;
    if (queueHost) observer.observe(queueHost);
    return () => observer.disconnect();
  }, [selected, documents, vertical]);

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
    <div key={id} className={vertical ? "work-vertical-fixed-row" : "contents"}>
      <button
        type="button"
        role="tab"
        id={`work-tab-${id}`}
        data-work-tab={id}
        aria-selected={selected === id}
        title={shortcutTitle(
          t(label),
          bindings.get(id === "home" ? "open-my-work" : "show-repositories"),
        )}
        aria-keyshortcuts={shortcutAria(
          bindings.get(id === "home" ? "open-my-work" : "show-repositories"),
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
          if (!dragged) activateWorkTab(id);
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
          {fixedTabs}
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
        {vertical && showWorkQueues && !collapsed && (
          <div
            id="work-sidebar-queue-host"
            ref={onQueueHost}
            hidden={queuesCollapsed}
          />
        )}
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
            const title =
              tab.kind === "repository"
                ? tab.document.repoName
                : tab.document.title;
            const tooltip =
              tab.kind === "repository"
                ? tab.document.repoPath
                : `${tab.document.host}/${tab.document.repoFullName} !${tab.document.number}: ${tab.document.title}`;
            const closeLabel =
              tab.kind === "repository"
                ? `Close repository ${tab.document.repoName}`
                : `Close ${tab.document.repoFullName} !${tab.document.number}`;
            const detach = tab.kind === "mr" && onDetachMr;
            const pill = (
              <div
                data-work-document={id}
                data-document-kind={tab.kind}
                className={cn(
                  "work-document-pill work-titlebar-document flex h-8 shrink-0 items-center rounded-sm border border-transparent",
                  selected === id ? "is-current" : "hover:bg-muted/60",
                )}
              >
                <button
                  type="button"
                  role="tab"
                  id={`work-tab-${encodeURIComponent(id)}`}
                  data-work-tab={id}
                  aria-selected={selected === id}
                  aria-controls={
                    selected === id
                      ? tab.kind === "repository"
                        ? "work-repository-panel"
                        : "work-mr-panel"
                      : undefined
                  }
                  tabIndex={
                    selected === id ||
                    (vertical &&
                      index === 0 &&
                      !tabs.some((doc) => doc.id === selected))
                      ? 0
                      : -1
                  }
                  onClick={(event) => {
                    if (suppressClick.current === id && event.detail > 0) {
                      suppressClick.current = null;
                      return;
                    }
                    activateWorkTab(id);
                  }}
                  onPointerDown={
                    detach ? (event) => startMrDrag(event, id) : undefined
                  }
                  onPointerUp={
                    detach ? (event) => endMrDrag(event, id) : undefined
                  }
                  onLostPointerCapture={() => {
                    if (drag.current?.id === id) drag.current = null;
                  }}
                  onPointerCancel={() => {
                    if (drag.current?.id === id) drag.current = null;
                  }}
                  title={tooltip}
                  aria-label={
                    vertical
                      ? tab.kind === "mr"
                        ? `!${tab.document.number} ${title}`
                        : title
                      : undefined
                  }
                  className={cn(
                    "flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-sm px-2 text-left text-xs focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                    selected === id
                      ? "font-semibold"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span className="flex shrink-0 items-center gap-1.5 font-mono text-muted-foreground">
                    {tab.kind === "repository" ? (
                      <FolderIcon aria-hidden className="inline-block size-3" />
                    ) : (
                      <>
                        <GitBranchIcon
                          aria-hidden
                          className={
                            vertical && collapsed ? "hidden" : "size-3.5"
                          }
                        />
                        !{tab.document.number}
                      </>
                    )}
                  </span>
                  <span
                    className={cn(
                      vertical && collapsed
                        ? "sr-only"
                        : vertical && selected === id
                          ? "line-clamp-2"
                          : "min-w-0 truncate",
                    )}
                  >
                    {title}
                  </span>
                </button>
                <button
                  type="button"
                  data-close-document
                  aria-label={closeLabel}
                  title={shortcutTitle(
                    closeLabel,
                    tab.kind === "mr" && selected === id
                      ? bindings.get("work-close-review")
                      : undefined,
                  )}
                  aria-keyshortcuts={
                    tab.kind === "mr" && selected === id
                      ? shortcutAria(bindings.get("work-close-review"))
                      : undefined
                  }
                  onClick={() => void closeDocumentTab(id)}
                  className={cn(
                    "mr-1 shrink-0 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
                    vertical && collapsed && "hidden",
                  )}
                >
                  <XIcon className="size-3" />
                </button>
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
            if (!detach || tab.kind !== "mr") {
              return (
                <div key={id} className="contents">
                  {sectionHeading}
                  {pill}
                </div>
              );
            }
            const url = tab.document.url;
            return (
              <div key={id} className="contents">
                {sectionHeading}
                <ContextMenu>
                  <ContextMenuTrigger render={pill} />
                  <ContextMenuContent
                    side="bottom"
                    className="min-w-48 rounded-lg p-1"
                  >
                    <ContextMenuItem onClick={() => detach(id)}>
                      <ArrowSquareOutIcon />
                      {t("Open in New Window")}
                    </ContextMenuItem>
                    {url && (
                      <ContextMenuItem
                        onClick={() => void copyText(url, "MR link copied")}
                      >
                        <LinkIcon />
                        {t("Copy MR Link")}
                      </ContextMenuItem>
                    )}
                    <ContextMenuSeparator />
                    <ContextMenuItem onClick={() => void closeDocumentTab(id)}>
                      <XIcon /> Close Tab
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              </div>
            );
          })}
          {titleBar && (
            <div
              className="work-titlebar-empty"
              aria-hidden
              data-tauri-drag-region=""
            />
          )}
        </div>
      </div>
      {vertical && (
        <button
          type="button"
          className="work-vertical-collapse"
          onClick={onToggleCollapsed}
          aria-expanded={!collapsed}
          aria-label={t(collapsed ? "Expand sidebar" : "Collapse sidebar")}
          title={t(collapsed ? "Expand sidebar" : "Collapse sidebar")}
        >
          <SidebarSimpleIcon aria-hidden className="size-4 shrink-0" />
          {!collapsed && t("Collapse sidebar")}
        </button>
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
      {!vertical && onSwitchLayout && (
        <WorkLayoutButton onClick={onSwitchLayout} />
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
      {!vertical && tabs.length > 0 && (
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
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

function WorkLayoutButton({
  vertical = false,
  onClick,
}: {
  vertical?: boolean;
  onClick: () => void;
}) {
  const t = useT();
  const label = t(vertical ? "Use horizontal tabs" : "Use vertical tabs");
  return (
    <button
      type="button"
      className="work-titlebar-more work-layout-toggle"
      aria-label={label}
      title={label}
      aria-pressed={vertical}
      onClick={onClick}
    >
      <SidebarSimpleIcon className="size-4" aria-hidden />
    </button>
  );
}

export function VerticalWorkTitleBar({
  native,
  title,
  bindings,
  onSwitchLayout,
  dockDragActive,
}: {
  native: boolean;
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
      <WorkLayoutButton vertical onClick={onSwitchLayout} />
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
