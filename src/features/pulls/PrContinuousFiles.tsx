import { XIcon } from "@phosphor-icons/react";
import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { DiffStatSlot } from "@/components/diff-stat";
import { PathText } from "@/components/path-text";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { DiffPathControlsHost } from "@/features/diff/DiffPathRow";
import { DiffPaneHold } from "@/features/diff/diff-pane-hold";
import { lineComposerOpen } from "@/features/diff/whitespace-mode";
import { isModWheel } from "@/lib/hotkeys/binding";
import { useT } from "@/lib/i18n/runtime";
import type { ChangeFileNavigation } from "./PrChangesNav";
import {
  advanceFileEdgeGesture,
  animateFileEdgeArrival,
  emptyFileEdgeGesture,
  FILE_EDGE_IDLE_MS,
  FILE_EDGE_MIN_PIXEL_STEP,
  type FileScrollDirection,
  fileEdgePullOffset,
} from "./pr-file-edge-gesture";

const HEIGHT_KEY = "gitdesktop.review.follow-file-content";
const HEIGHT_EVENT = "gitdesktop-review-file-height";
function readHeight() {
  try {
    return window.localStorage.getItem(HEIGHT_KEY) === "true";
  } catch {
    return false;
  }
}
function subscribeHeight(listener: () => void) {
  window.addEventListener(HEIGHT_EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(HEIGHT_EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}
export function usePrFollowFileContent() {
  const enabled = useSyncExternalStore(
    subscribeHeight,
    readHeight,
    () => false,
  );
  const [temporary, setTemporary] = useState<boolean | null>(null);
  const value = temporary ?? enabled;
  return [
    value,
    () => {
      try {
        window.localStorage.setItem(HEIGHT_KEY, String(!value));
        window.dispatchEvent(new Event(HEIGHT_EVENT));
      } catch {
        setTemporary(!value);
      }
    },
  ] as const;
}

type FileRow = {
  path: string;
  displayPath?: string;
  sideLabel?: string;
  temporary?: boolean;
  additions?: number;
  deletions?: number;
  statsUnknown?: boolean;
};

const STICKY_INSET = 4;

/** Keep the existing changed-file order. A preview goes by path immediately
 * before the first greater changed path; it never changes the MR file list. */
export function continuousFileRows(
  changes: readonly FileRow[],
  preview: ReadonlySet<string>,
) {
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const changed = new Set(changes.map(({ path }) => path));
  const rows = [...changes];
  for (const path of [...preview].sort(compare)) {
    if (changed.has(path)) continue;
    const before = rows.findIndex((row) => compare(row.path, path) > 0);
    rows.splice(before === -1 ? rows.length : before, 0, {
      path,
      temporary: true,
    });
  }
  return rows;
}

export type ContinuousFileJump = {
  path: string;
  sequence: number;
  instant?: boolean;
};

type FilesProps = {
  rows: readonly FileRow[];
  active: string | null;
  jump: ContinuousFileJump | null;
  stickyInset?: number;
  follow: boolean;
  enabled: boolean;
  scrollRef: RefObject<HTMLDivElement | null>;
  onVisible: (path: string) => void;
  onClosePreview: (path: string) => void;
  renderFile: (row: FileRow) => ReactNode;
  renderHeaderActions?: (
    row: FileRow,
    scrollToChange: (target: HTMLElement) => boolean,
    keyboard: ChangeFileNavigation,
  ) => ReactNode;
};

export function FitFileHeightButton({
  follow,
  enabled,
  onToggle,
}: {
  follow: boolean;
  enabled: boolean;
  onToggle: (hadFocus: boolean) => void;
}) {
  const t = useT();
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            size="xs"
            variant="ghost"
            role="switch"
            aria-checked={follow}
            aria-label={t("Fit file height")}
            aria-disabled={!enabled || undefined}
            onClick={(event) => {
              if (enabled)
                onToggle(document.activeElement === event.currentTarget);
            }}
            data-review-height-switch
            className="review-workbench-follow"
          />
        }
      >
        <span aria-hidden className="review-workbench-follow-track" />
        <span className="review-workbench-follow-label">
          {t("Fit file height")}
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom" align="end">
        {t(
          "On: scroll all files continuously. Off: scroll one file at a time and keep scrolling past an edge to switch.",
        )}
      </TooltipContent>
    </Tooltip>
  );
}

function ReviewFileBody({
  interactive,
  header,
  children,
}: {
  interactive: boolean;
  header: HTMLElement | null;
  children: ReactNode;
}) {
  const [pending, setPending] = useState(0);
  const reportSettled = useCallback((settled: boolean) => {
    if (settled) return () => undefined;
    setPending((count) => count + 1);
    return () => setPending((count) => count - 1);
  }, []);
  return (
    <DiffPaneHold.Provider
      value={{ phase: "shown", interactive, reportSettled }}
    >
      {pending > 0 && <span hidden data-review-file-loading />}
      <DiffPathControlsHost.Provider value={header}>
        {children}
      </DiffPathControlsHost.Provider>
    </DiffPaneHold.Provider>
  );
}

export function PrContinuousFiles(props: FilesProps) {
  return props.follow ? <PrFileFlow {...props} /> : <PrPagedFiles {...props} />;
}

/** One natural-flow vertical scroller. Only lightweight headings and measured
 * placeholders exist far away. In-range cards own their existing diff model
 * and revision queries; observing an unloaded row never fetches the whole file. */
function PrFileFlow({
  rows,
  active,
  jump,
  follow,
  stickyInset = STICKY_INSET,
  enabled,
  scrollRef,
  onVisible,
  onClosePreview,
  renderFile,
  renderHeaderActions,
}: FilesProps) {
  const t = useT();
  const [nearby, setNearby] = useState<ReadonlySet<string>>(() => new Set());
  const [viewport, setViewport] = useState(0);
  const [retained, setRetained] = useState<string | null>(null);
  const [headerTarget, setHeaderTarget] = useState<{
    path: string;
    node: HTMLElement;
  } | null>(null);
  const attachHeader = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node || !active) return;
      setHeaderTarget({ path: active, node });
      return () => setHeaderTarget((old) => (old?.node === node ? null : old));
    },
    [active],
  );
  const elements = useRef(new Map<string, HTMLElement>());
  const committed = useRef(0);
  const previousFollow = useRef(follow);
  const lock = useRef<{ path: string; until: number } | null>(null);
  const measured = useRef(new Map<string, number>());
  const keyboard = useChangeFileNavigation(rows, active, onVisible);
  const keyboardArrival = keyboard.arrival;

  // A keyboard switch isn't a scroll-driven selection. Put its file on the
  // sticky line now; the hunk navigator will land on a line once it renders.
  useLayoutEffect(() => {
    const host = scrollRef.current;
    const target =
      keyboardArrival && elements.current.get(keyboardArrival.path);
    if (!host || !target || !keyboardArrival) return;
    lock.current = {
      path: keyboardArrival.path,
      until: performance.now() + 850,
    };
    host.scrollTo?.({
      top:
        host.scrollTop +
        target.getBoundingClientRect().top -
        host.getBoundingClientRect().top -
        stickyInset,
      behavior: "instant",
    });
  }, [keyboardArrival, scrollRef, stickyInset]);
  const visible = useEffectEvent((path: string) => {
    if (enabled && path !== active) onVisible(path);
  });

  const headerMenuOpen = useEffectEvent(
    () =>
      active !== null &&
      Boolean(
        elements.current
          .get(active)
          ?.querySelector('[data-review-file-header] [aria-expanded="true"]'),
      ),
  );

  useLayoutEffect(() => {
    const host = scrollRef.current;
    if (!host) return;
    const sync = () => setViewport(host.clientHeight);
    sync();
    if (!window.ResizeObserver) return;
    const resize = new ResizeObserver(sync);
    resize.observe(host);
    return () => resize.disconnect();
  }, [scrollRef]);

  const order = useMemo(() => rows.map((row) => row.path), [rows]);
  useEffect(() => {
    const host = scrollRef.current;
    if (!host || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(
      (entries) => {
        setNearby((previous) => {
          const next = new Set(previous);
          for (const entry of entries) {
            const node = entry.target as HTMLElement;
            const path = node.dataset.reviewFlowPath;
            if (!path) continue;
            if (entry.isIntersecting) next.add(path);
            else {
              if (node.contains(document.activeElement)) continue;
              if (node.dataset.reviewFlowBody === "true")
                measured.current.set(path, node.offsetHeight);
              next.delete(path);
            }
          }
          return next.size === previous.size &&
            [...next].every((path) => previous.has(path))
            ? previous
            : next;
        });
      },
      { root: host, rootMargin: "160px 0px" },
    );
    for (const path of order) {
      const node = elements.current.get(path);
      if (node) observer.observe(node);
    }
    return () => observer.disconnect();
  }, [order, scrollRef]);

  useLayoutEffect(() => {
    const host = scrollRef.current;
    if (
      !host ||
      !jump ||
      jump.path !== active ||
      committed.current === jump.sequence ||
      !order.includes(jump.path)
    )
      return;
    const target = elements.current.get(jump.path);
    if (!target) return;
    committed.current = jump.sequence;
    const distance = () =>
      target.getBoundingClientRect().top -
      host.getBoundingClientRect().top -
      stickyInset;
    const reduced = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const animate = !jump.instant && !reduced;
    const delta = distance();
    const end = host.scrollTop + delta;
    const request = { path: jump.path, until: performance.now() + 850 };
    lock.current = request;
    let frame = 0;
    if (animate && Math.abs(delta) > host.clientHeight * 2) {
      // Don't animate through (and mount) dozens of off-screen file bodies.
      // Move to the destination neighborhood first, then animate the last leg.
      host.scrollTo?.({
        top: end - Math.sign(delta) * 140,
        behavior: "instant",
      });
      frame = requestAnimationFrame(() => {
        if (lock.current === request)
          host.scrollTo?.({
            top: host.scrollTop + distance(),
            behavior: "smooth",
          });
      });
    } else
      host.scrollTo?.({ top: end, behavior: animate ? "smooth" : "instant" });
    if (jump.instant) return;
    // Decoding or highlighting a nearby file can change the height above this
    // heading after the first scroll. Align again briefly, unless the user
    // takes control. Line-specific jumps have their own exact landing.
    const timers = [animate ? 340 : 100, 610].map((delay) =>
      window.setTimeout(() => {
        if (lock.current !== request || !target.isConnected) return;
        const delta = distance();
        if (Math.abs(delta) > 1)
          host.scrollTo?.({
            top: host.scrollTop + delta,
            behavior: "instant",
          });
      }, delay),
    );
    return () => {
      cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
    };
  }, [active, jump, order, scrollRef, stickyInset]);

  useLayoutEffect(() => {
    const host = scrollRef.current;
    if (!host || committed.current !== 0 || !active) return;
    const target = elements.current.get(active);
    if (target && target !== host.firstElementChild) {
      host.scrollTop +=
        target.getBoundingClientRect().top -
        host.getBoundingClientRect().top -
        stickyInset;
    }
    committed.current = -1;
  }, [active, scrollRef, stickyInset]);

  useLayoutEffect(() => {
    if (previousFollow.current === follow) return;
    previousFollow.current = follow;
    measured.current.clear();
    const host = scrollRef.current;
    const node = active && elements.current.get(active);
    if (host && node) {
      host.scrollTop +=
        node.getBoundingClientRect().top -
        host.getBoundingClientRect().top -
        stickyInset;
    }
  }, [active, follow, scrollRef, stickyInset]);

  useEffect(() => {
    const host = scrollRef.current;
    if (!host) return;
    let frame = 0;
    const cancel = (event: Event) => {
      if (
        event.type === "pointerdown" &&
        event.target instanceof Element &&
        event.target.closest("[data-review-file-header] button")
      )
        return;
      lock.current = null;
    };
    const read = () => {
      frame = 0;
      if (!host.clientHeight) return;
      if (lock.current && performance.now() < lock.current.until) return;
      // A focus move into a file's popup must not swap the file beneath it.
      if (headerMenuOpen()) return;
      const maxScroll = host.scrollHeight - host.clientHeight;
      if (maxScroll <= 1) return;
      const nodes = host.children;
      // A short final card never reaches the sticky line at the scroll end.
      // A one-pixel tolerance accounts for fractional scrollTop values.
      if (maxScroll - host.scrollTop <= 1) {
        const last = host.lastElementChild as HTMLElement | null;
        const path = last?.dataset.reviewFlowPath;
        if (path) visible(path);
        return;
      }
      const top = host.getBoundingClientRect().top + stickyInset + 1;
      let lo = 0;
      let hi = nodes.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (nodes[mid].getBoundingClientRect().top <= top) lo = mid + 1;
        else hi = mid;
      }
      const node = nodes[Math.max(0, lo - 1)] as HTMLElement | undefined;
      const path = node?.dataset.reviewFlowPath;
      if (path) visible(path);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    host.addEventListener("scroll", onScroll, { passive: true });
    host.addEventListener("wheel", cancel, { passive: true });
    host.addEventListener("touchstart", cancel, { passive: true });
    host.addEventListener("pointerdown", cancel, { passive: true });
    host.addEventListener("keydown", cancel);
    return () => {
      cancelAnimationFrame(frame);
      host.removeEventListener("scroll", onScroll);
      host.removeEventListener("wheel", cancel);
      host.removeEventListener("touchstart", cancel);
      host.removeEventListener("pointerdown", cancel);
      host.removeEventListener("keydown", cancel);
    };
  }, [scrollRef, stickyInset]);

  function scrollToChange(path: string, target: HTMLElement) {
    const host = scrollRef.current;
    const card = elements.current.get(path);
    if (!enabled || path !== active || !host || !card?.contains(target))
      return false;

    const viewportTop = host.getBoundingClientRect().top + host.clientTop;
    const firstTop = card.getBoundingClientRect().top - viewportTop;
    const stickyHeight =
      card.querySelector("[data-review-file-header]")?.getBoundingClientRect()
        .height ?? 0;
    const line = target.getBoundingClientRect();
    const center =
      line.top -
      viewportTop +
      (line.height - host.clientHeight + stickyHeight) / 2;
    // Centering the first change of a file can otherwise put the previous
    // file above the sticky line, which makes it the active file.
    const top = host.scrollTop + Math.max(firstTop - stickyInset, center);
    // At the scroll limit, a short last card normally takes over. Keep this
    // explicit within-file jump anchored, just like a jump to a file header.
    lock.current = { path, until: performance.now() + 850 };
    host.scrollTo({ top, behavior: "instant" });
    return true;
  }

  return (
    <div
      ref={scrollRef}
      role="region"
      aria-label={t("Continuous file changes")}
      tabIndex={0}
      className="review-continuous-flow ph-no-capture"
      data-follow-content={follow}
      data-mr-review-scroller
      data-mr-review-flow
      style={
        {
          "--review-file-min": `${viewport}px`,
          "--review-sticky-inset": `${stickyInset}px`,
        } as CSSProperties
      }
      onFocusCapture={(event) => {
        const path =
          event.target.closest<HTMLElement>("[data-review-flow-path]")?.dataset
            .reviewFlowPath ?? null;
        setRetained(path);
      }}
      onBlurCapture={(event) => {
        if (
          lineComposerOpen() ||
          event.currentTarget.contains(event.relatedTarget)
        )
          return;
        setRetained(null);
      }}
    >
      {rows.map((row, index) => {
        const current = row.path === active;
        const draw =
          current ||
          nearby.has(row.path) ||
          retained === row.path ||
          (active === null && index === 0);
        const remembered = measured.current.get(row.path);
        return (
          <section
            key={row.path}
            ref={(node) => {
              if (node) elements.current.set(row.path, node);
              else elements.current.delete(row.path);
            }}
            data-review-flow-path={row.path}
            data-review-flow-body={draw}
            data-flow-current={current}
            className="review-continuous-card"
            style={
              !draw
                ? {
                    minBlockSize:
                      remembered ?? (follow ? 200 : Math.max(200, viewport)),
                  }
                : undefined
            }
          >
            <ReviewFileHeader
              row={row}
              current={current}
              onClosePreview={onClosePreview}
              attachHeader={attachHeader}
              actions={
                current &&
                renderHeaderActions?.(
                  row,
                  (target) => scrollToChange(row.path, target),
                  keyboard,
                )
              }
            />
            {draw && (
              <ReviewFileBody
                interactive={enabled && current}
                header={
                  current && headerTarget?.path === row.path
                    ? headerTarget.node
                    : null
                }
              >
                {renderFile(row)}
              </ReviewFileBody>
            )}
          </section>
        );
      })}
    </div>
  );
}

function ReviewFileHeader({
  row,
  current,
  onClosePreview,
  attachHeader,
  actions,
}: {
  row: FileRow;
  current: boolean;
  onClosePreview: FilesProps["onClosePreview"];
  attachHeader: (node: HTMLDivElement | null) => void | (() => void);
  actions: ReactNode;
}) {
  const t = useT();
  return (
    <header className="review-continuous-file-header" data-review-file-header>
      <PathText
        path={row.displayPath ?? row.path}
        className="min-w-0 flex-1 font-mono text-xs"
      />
      {row.sideLabel && (
        <span className="shrink-0 text-xs text-muted-foreground">
          {row.sideLabel}
        </span>
      )}
      {row.temporary ? (
        <>
          <span className="text-xs text-muted-foreground">
            {t("Temporary preview")}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`${t("Close preview")}: ${row.displayPath ?? row.path}`}
            onClick={() => onClosePreview(row.path)}
          >
            <XIcon aria-hidden />
          </Button>
        </>
      ) : row.statsUnknown ? (
        <span
          aria-label={t("Diff line counts unavailable")}
          className="text-xs text-muted-foreground"
        >
          —
        </span>
      ) : !row.sideLabel ||
        row.additions !== undefined ||
        row.deletions !== undefined ? (
        <DiffStatSlot
          stat={{
            added: row.additions ?? 0,
            deleted: row.deletions ?? 0,
          }}
          className="shrink-0 whitespace-nowrap font-mono text-xs"
        />
      ) : null}
      {actions}
      {current && !row.temporary && (
        <div ref={attachHeader} className="review-continuous-header-controls" />
      )}
    </header>
  );
}

/** Both layouts use the same changed-file order for keyboard navigation. */
function useChangeFileNavigation(
  rows: readonly FileRow[],
  active: string | null,
  onVisible: FilesProps["onVisible"],
) {
  const [requested, setRequested] = useState<{
    path: string;
    forward: boolean;
  } | null>(null);
  const index = rows.findIndex((row) => row.path === active);
  const previous =
    index < 0
      ? undefined
      : rows.slice(0, index).findLast((row) => !row.temporary);
  const next =
    index < 0 ? undefined : rows.slice(index + 1).find((row) => !row.temporary);
  const arrival = requested?.path === active ? requested : null;

  const keyboard: ChangeFileNavigation = {
    previous,
    next,
    arrival,
    open(forward) {
      const neighbor = forward ? next : previous;
      if (!neighbor) return false;
      setRequested({ path: neighbor.path, forward });
      onVisible(neighbor.path);
      return true;
    },
    clearArrival() {
      setRequested(null);
    },
  };
  return keyboard;
}

function PrPagedFiles({
  rows,
  active,
  jump,
  enabled,
  scrollRef,
  onVisible,
  onClosePreview,
  renderFile,
  renderHeaderActions,
}: FilesProps) {
  const t = useT();
  const index = rows.findIndex((row) => row.path === active);
  const row = rows[Math.max(0, index)];
  const path = row?.path;
  const keyboard = useChangeFileNavigation(rows, path ?? null, onVisible);
  const hasFile = path !== undefined;
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const [cue, setCue] = useState<{
    path: string;
    neighbor: string;
    direction: FileScrollDirection;
  } | null>(null);
  const frame = useRef<HTMLDivElement | null>(null);
  const sheet = useRef<HTMLDivElement | null>(null);
  const content = useRef<HTMLElement | null>(null);
  const landing = useRef<{
    path: string;
    direction: FileScrollDirection;
  } | null>(null);
  const wheel = useRef(emptyFileEdgeGesture);
  const lastJumpSequence = useRef<number | undefined>(undefined);
  const quietTimer = useRef(0);
  const detachPin = useRef<(() => void) | null>(null);

  const endPull = useCallback(() => {
    const view = sheet.current;
    if (!view) return;
    view.removeAttribute("data-edge-pulling");
    view.style.removeProperty("--review-edge-translation");
  }, []);
  const cancelGesture = useCallback(() => {
    window.clearTimeout(quietTimer.current);
    wheel.current = emptyFileEdgeGesture;
    setCue(null);
    endPull();
  }, [endPull]);

  const handleWheel = useEffectEvent((event: WheelEvent) => {
    const host = scrollRef.current;
    if (!host || !path) return;
    if (!enabled || host.querySelector("[data-diff-line-widget]")) {
      cancelGesture();
      return;
    }
    if (isModWheel(event)) {
      cancelGesture();
      return;
    }
    // A horizontal packet or tiny reverse delta between vertical samples
    // is normal on a trackpad. Ignore it without flickering the edge cue.
    if (
      Math.abs(event.deltaX) >= Math.abs(event.deltaY) ||
      (event.deltaMode === 0 &&
        Math.abs(event.deltaY) < FILE_EDGE_MIN_PIXEL_STEP)
    )
      return;
    if (
      event.defaultPrevented ||
      (event.target instanceof Element &&
        event.target.closest(
          "textarea, input, select, [contenteditable=true], [role=menu], [role=dialog]",
        ))
    ) {
      cancelGesture();
      return;
    }
    const limit = Math.max(0, host.scrollHeight - host.clientHeight);
    const shortFile = limit <= 1;
    // Safari may report an offset outside the scroll range during bounce.
    const top = Math.max(0, Math.min(limit, host.scrollTop));
    // Empty space in a short file's viewport is also an input surface; the
    // toolbar is not. Keep receiving input on the fixed frame during a pull.
    if (
      event.target instanceof Node &&
      !host.contains(event.target) &&
      !(shortFile && host.parentElement?.contains(event.target)) &&
      wheel.current.cueSince === undefined &&
      !wheel.current.switched
    )
      return;
    const direction: FileScrollDirection = event.deltaY > 0 ? 1 : -1;
    const neighbor = rows[Math.max(0, index) + direction];
    const edge = shortFile || (direction === 1 ? limit - top <= 1 : top <= 1);
    const pixels =
      event.deltaY *
      (event.deltaMode === 1
        ? 16
        : event.deltaMode === 2
          ? host.clientHeight
          : 1);
    const now = performance.now();
    const carry =
      wheel.current.switched &&
      (shortFile || wheel.current.direction === direction) &&
      now - wheel.current.at < FILE_EDGE_IDLE_MS;
    if (!carry) detachPin.current?.();
    // At the first/last file, outward wheel input isn't a scroll within this
    // file. Don't leave a phantom inside-file gesture for the other edge.
    if (edge && !neighbor && !carry) {
      event.preventDefault();
      cancelGesture();
      return;
    }
    const result = advanceFileEdgeGesture(wheel.current, {
      now,
      delta: pixels,
      atEdge: edge,
      discrete: event.deltaMode !== 0,
    });
    wheel.current = result.next;
    if (edge || carry) event.preventDefault();
    if (result.cue && neighbor) {
      const view = sheet.current;
      if (view) {
        view.setAttribute("data-edge-pulling", "");
        view.style.setProperty(
          "--review-edge-translation",
          `0 ${fileEdgePullOffset(direction, result.next.distance)}px`,
        );
      }
      setCue((previous) =>
        previous?.neighbor === neighbor.path && previous.path === path
          ? previous
          : { path, neighbor: neighbor.path, direction },
      );
    } else {
      setCue(null);
      endPull();
    }
    window.clearTimeout(quietTimer.current);
    quietTimer.current = window.setTimeout(cancelGesture, FILE_EDGE_IDLE_MS);
    if (result.switchFile && neighbor) {
      landing.current = { path: neighbor.path, direction };
      onVisible(neighbor.path);
    }
  });

  useLayoutEffect(() => {
    const host = scrollRef.current;
    if (!host) return;
    endPull();
    setCue(null);
    const pending = landing.current;
    const explicitJump = lastJumpSequence.current !== jump?.sequence;
    lastJumpSequence.current = jump?.sequence;
    if (explicitJump || !pending || pending.path !== path) {
      landing.current = null;
      wheel.current = emptyFileEdgeGesture;
      host.scrollTop = 0;
      return;
    }
    const stopArrival = animateFileEdgeArrival(
      sheet.current,
      pending.direction,
    );
    if (pending.direction > 0) {
      host.scrollTop = 0;
      return stopArrival;
    }
    // A lazy-rendered previous file can grow after selection. Pin its bottom
    // only while it lands, and release immediately on any user input.
    const align = () => {
      host.scrollTop = Math.max(0, host.scrollHeight - host.clientHeight);
    };
    align();
    const observer = window.ResizeObserver && new ResizeObserver(align);
    if (observer && content.current) observer.observe(content.current);
    const dispose = () => {
      observer?.disconnect();
      window.clearTimeout(until);
      detachPin.current = null;
    };
    const until = window.setTimeout(dispose, 1200);
    detachPin.current = dispose;
    return () => {
      dispose();
      stopArrival?.();
    };
  }, [path, jump?.sequence, scrollRef, endPull]);

  useEffect(() => {
    if (!hasFile) return;
    const host = frame.current;
    if (!host) return;
    const cancel = () => {
      detachPin.current?.();
      cancelGesture();
    };
    const onWheel = (event: WheelEvent) => handleWheel(event);
    host.addEventListener("wheel", onWheel, { passive: false });
    host.addEventListener("pointerdown", cancel);
    host.addEventListener("keydown", cancel);
    host.addEventListener("touchstart", cancel, { passive: true });
    host.addEventListener("pointerleave", cancel);
    window.addEventListener("blur", cancel);
    return () => {
      window.clearTimeout(quietTimer.current);
      host.removeEventListener("wheel", onWheel);
      host.removeEventListener("pointerdown", cancel);
      host.removeEventListener("keydown", cancel);
      host.removeEventListener("touchstart", cancel);
      host.removeEventListener("pointerleave", cancel);
      window.removeEventListener("blur", cancel);
    };
  }, [cancelGesture, hasFile]);

  useEffect(() => {
    if (!enabled) cancelGesture();
  }, [enabled, cancelGesture]);

  if (!row) return null;
  const shownCue = enabled && cue?.path === path ? cue : null;
  const scrollToChange = (element: HTMLElement) => {
    const host = scrollRef.current;
    if (!enabled || !host || !content.current?.contains(element)) return false;
    detachPin.current?.();
    const line = element.getBoundingClientRect();
    const top =
      line.top -
      host.getBoundingClientRect().top +
      (line.height - host.clientHeight) / 2;
    host.scrollTo?.({ top: host.scrollTop + top, behavior: "instant" });
    return true;
  };
  return (
    <div ref={frame} className="review-paged-frame" data-review-paged-frame>
      <div ref={sheet} className="review-paged-sheet">
        <ReviewFileHeader
          row={row}
          current
          onClosePreview={onClosePreview}
          attachHeader={setTarget}
          actions={renderHeaderActions?.(row, scrollToChange, keyboard)}
        />
        <div className="review-paged-viewport">
          <div
            ref={scrollRef}
            role="region"
            aria-label={t("File changes")}
            tabIndex={0}
            className="review-continuous-flow review-paged-scroll ph-no-capture"
            data-follow-content="false"
            data-mr-review-scroller
            data-mr-review-flow
          >
            <section
              key={row.path}
              ref={content}
              data-review-flow-path={row.path}
              data-review-flow-body="true"
              data-flow-current="true"
              className="review-continuous-card review-paged-card"
            >
              <div className="review-paged-content">
                <ReviewFileBody interactive={enabled} header={target}>
                  {renderFile(row)}
                </ReviewFileBody>
              </div>
            </section>
          </div>
          {shownCue && (
            <div
              className="review-file-edge-cue"
              data-direction={shownCue.direction}
            >
              <span>
                {t(shownCue.direction === 1 ? "Next file" : "Previous file")}
              </span>
              <PathText
                path={
                  rows.find((row) => row.path === shownCue.neighbor)
                    ?.displayPath ?? shownCue.neighbor
                }
                className="min-w-0 truncate font-mono"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
