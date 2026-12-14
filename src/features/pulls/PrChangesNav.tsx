import { ArrowDownIcon, ArrowUpIcon } from "@phosphor-icons/react";
import { type RefObject, useEffect, useEffectEvent, useState } from "react";
import { DisabledReasonButton } from "@/components/disabled-reason-button";
import { focusDiffChange, markedDiffRow } from "@/features/diff/row-focus";
import { hasChordModifier } from "@/lib/hotkeys/binding";
import { shortcutAria, shortcutTitle } from "@/lib/hotkeys/hint";
import { useEffectiveBindings, useHotkeyAction } from "@/lib/hotkeys/hotkeys";
import { useT } from "@/lib/i18n/runtime";
import { useUiStore } from "@/lib/stores/ui";

type SourceAnchor = { side: "old" | "new"; line: number };
type Change = { line: number; anchor: SourceAnchor; row: HTMLElement };
type Changes = {
  runs: Change[];
  capped: boolean;
  loading: boolean;
  marked: number | null;
  markedContext?: boolean;
};

function sourceAnchor(row: HTMLElement): SourceAnchor | null {
  for (const side of ["old", "new"] as const) {
    const operator = side === "old" ? "-" : "+";
    if (
      !row.querySelector(
        `.diff-line-content-operator[data-operator="${operator}"]`,
      )
    )
      continue;
    const number = row.querySelector(
      `[data-line-${side}-num], .diff-line-${side}-num [data-line-num]`,
    );
    const value =
      number?.getAttribute(`data-line-${side}-num`) ??
      number?.getAttribute("data-line-num");
    const line = value ? Number(value) : 0;
    if (Number.isSafeInteger(line) && line > 0) return { side, line };
  }
  return null;
}

/** The renderer's display indices join split sides and consecutive +/- rows.
 *  Source anchors keep the selected run stable across layout rebuilds. */
function readChanges(scope: HTMLElement, path?: string | null): Changes {
  const host =
    path === undefined
      ? scope
      : Array.from(scope.children).find(
          (node) =>
            node instanceof HTMLElement && node.dataset.reviewFlowPath === path,
        );
  if (!(host instanceof HTMLElement))
    return { runs: [], capped: false, loading: true, marked: null };
  const lines = new Map<
    number,
    { line: number; anchor: SourceAnchor | null; row: HTMLElement }
  >();
  const boundaries = new Set<number>();
  for (const row of host.querySelectorAll<HTMLElement>(
    "tr.diff-line[data-line][data-state]",
  )) {
    if (row.closest("[inert]")) continue;
    const index = row.dataset.line ?? "";
    if (row.dataset.state === "hunk") {
      const line = Number.parseInt(index, 10);
      if (Number.isFinite(line)) boundaries.add(line);
      continue;
    }
    if (row.dataset.state !== "diff" && row.dataset.state !== "plain") continue;
    const line = Number(index);
    if (!Number.isFinite(line)) continue;
    const anchor = sourceAnchor(row);
    const previous = lines.get(line);
    if (
      !previous ||
      (anchor &&
        (!previous.anchor ||
          (anchor.side === "old" && previous.anchor.side === "new")))
    )
      lines.set(line, { line, row, anchor });
  }
  const runs: Change[] = [];
  let previousLine: number | null = null;
  let previousChanged = false;
  for (const item of [...lines.values()].sort((a, b) => a.line - b.line)) {
    if (
      item.anchor &&
      (!previousChanged ||
        previousLine === null ||
        item.line !== previousLine + 1 ||
        boundaries.has(item.line))
    )
      runs.push({ line: item.line, anchor: item.anchor, row: item.row });
    previousLine = item.line;
    previousChanged = item.anchor !== null;
  }
  const capped = [...host.querySelectorAll("button")].some(
    (button) =>
      !button.closest("[inert]") &&
      button.textContent?.trim() === "Show full diff",
  );
  const loading = host.querySelector("[data-review-file-loading]") !== null;
  const focused = markedDiffRow(host);
  const marked = focused?.dataset.line;
  return {
    runs,
    capped,
    loading,
    marked: marked === undefined ? null : Number(marked),
    markedContext: focused?.querySelector("[data-gd-focus-plain]") != null,
  };
}

function targetChange(
  runs: Change[],
  cursor: SourceAnchor | null,
  next: boolean,
  marked: number | null,
  markedContext = false,
) {
  if (marked !== null) {
    const run = runs.findLastIndex((candidate) => candidate.line <= marked);
    return runs[run + (next ? 1 : markedContext ? 0 : -1)];
  }
  const index =
    cursor === null
      ? -1
      : runs.findIndex(
          (run) =>
            run.anchor.side === cursor.side && run.anchor.line === cursor.line,
        );
  return runs[index + (next ? 1 : -1)];
}

type ChangeFile = { path: string; displayPath?: string; sideLabel?: string };

export type ChangeFileNavigation = {
  previous?: ChangeFile;
  next?: ChangeFile;
  arrival: { path: string; forward: boolean } | null;
  open: (forward: boolean) => boolean;
  clearArrival: () => void;
};

const KEYBOARD_CONTROLS =
  "button, a[href], input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=alertdialog], [role=button], [role=checkbox], [role=combobox], [role=dialog], [role=menu], [role=link], [role=listbox], [role=radio], [role=slider], [role=switch], [role=tab], [role=textbox], [inert]";

type EdgeHint = { forward: boolean; neighbor: ChangeFile };

/** Scrolls only the shown file slot; comment editors stay mounted. */
export function PrChangesNav({
  contentRef,
  disabled,
  path,
  scrollToChange,
  keyboard,
  standalone = false,
}: {
  contentRef: RefObject<HTMLDivElement | null>;
  disabled: boolean;
  path?: string | null;
  scrollToChange?: (target: HTMLElement) => boolean;
  keyboard?: ChangeFileNavigation;
  standalone?: boolean;
}) {
  const t = useT();
  const bindings = useEffectiveBindings();
  const [changes, setChanges] = useState<Changes>({
    runs: [],
    capped: false,
    loading: true,
    marked: null,
  });
  const [cursor, setCursor] = useState<SourceAnchor | null>(null);
  const [edgeHint, setEdgeHint] = useState<EdgeHint | null>(null);
  const keyboardEnabled = standalone || keyboard !== undefined;
  useEffect(() => {
    const host = contentRef.current;
    if (!host) return;
    const update = () => {
      const next = readChanges(host, path);
      setChanges((previous) =>
        previous.capped === next.capped &&
        previous.loading === next.loading &&
        previous.marked === next.marked &&
        previous.markedContext === next.markedContext &&
        previous.runs.length === next.runs.length &&
        previous.runs.every(
          (run, index) =>
            run.line === next.runs[index].line &&
            run.anchor.side === next.runs[index].anchor.side &&
            run.anchor.line === next.runs[index].anchor.line &&
            run.row === next.runs[index].row,
        )
          ? previous
          : next,
      );
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(host, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        "inert",
        "data-line",
        "data-state",
        "data-operator",
        "data-line-num",
        "data-line-old-num",
        "data-line-new-num",
        "data-gd-focus-kind",
      ],
    });
    return () => observer.disconnect();
  }, [contentRef, path]);

  const previous = targetChange(
    changes.runs,
    cursor,
    false,
    changes.marked,
    changes.markedContext,
  );
  const next = targetChange(
    changes.runs,
    cursor,
    true,
    changes.marked,
    changes.markedContext,
  );
  function reveal(target: Change, forward: boolean) {
    if (scrollToChange && !scrollToChange(target.row)) return false;
    useUiStore.getState().noteUserInteraction();
    setCursor(target.anchor);
    if (!scrollToChange)
      target.row.scrollIntoView({ block: "center", inline: "nearest" });
    focusDiffChange(target.row, forward);
    return true;
  }

  function navigate(forward: boolean) {
    const host = contentRef.current;
    if (disabled || !host || host.closest("[inert]")) return;
    setEdgeHint(null);
    if (keyboard?.arrival) keyboard.clearArrival();
    const { runs, marked, markedContext } = readChanges(host, path);
    const target = targetChange(runs, cursor, forward, marked, markedContext);
    if (target) reveal(target, forward);
  }

  const landKeyboardArrival = useEffectEvent((rendered: Changes) => {
    // Rows can mount a paint after their loading marker has gone away.
    if (disabled || !keyboard?.arrival || !rendered.runs.length) return;
    const target = keyboard.arrival.forward
      ? rendered.runs[0]
      : rendered.runs.at(-1);
    if (target && reveal(target, keyboard.arrival.forward))
      keyboard.clearArrival();
  });
  const arrival = keyboard?.arrival;
  useEffect(() => {
    if (arrival && !disabled) landKeyboardArrival(changes);
  }, [arrival, changes, disabled]);

  const onViewerKey = useEffectEvent((event: KeyboardEvent) => {
    const host = contentRef.current;
    if (!host || disabled || !keyboardEnabled || event.defaultPrevented) return;
    if (
      event.isComposing ||
      event.getModifierState("AltGraph") ||
      hasChordModifier(event) ||
      !(event.target instanceof Element) ||
      event.target.closest(KEYBOARD_CONTROLS) ||
      host.querySelector("[data-diff-line-widget]")
    )
      return;

    if (event.key !== " ") {
      if (event.key !== "Shift") setEdgeHint(null);
      return;
    }
    const forward = !event.shiftKey;
    const neighbor = forward ? keyboard?.next : keyboard?.previous;
    // Holding Space must neither scroll the host nor confirm a file switch.
    if (event.repeat) {
      if (changes.loading || changes.runs.length || neighbor)
        event.preventDefault();
      return;
    }
    const { runs, capped, loading, marked, markedContext } = readChanges(
      host,
      path,
    );
    if (loading && !runs.length) {
      // A pending render isn't the end of the file; retain its arrival.
      event.preventDefault();
      setEdgeHint(null);
      return;
    }
    if (!runs.length && !neighbor) return;
    event.preventDefault();
    if (keyboard?.arrival) keyboard.clearArrival();

    const target =
      cursor === null && marked === null && !forward
        ? runs.at(-1)
        : targetChange(runs, cursor, forward, marked, markedContext);
    if (target) {
      setEdgeHint(null);
      reveal(target, forward);
      return;
    }
    if (!neighbor || (forward && capped && runs.length)) {
      setEdgeHint(null);
      return;
    }
    if (
      edgeHint?.forward === forward &&
      edgeHint.neighbor.path === neighbor.path
    ) {
      setEdgeHint(null);
      host.focus({ preventScroll: true });
      keyboard?.open(forward);
    } else {
      setEdgeHint({ forward, neighbor });
    }
  });

  const cancelViewerKey = useEffectEvent(() => {
    setEdgeHint(null);
    if (keyboard?.arrival) keyboard.clearArrival();
  });
  useEffect(() => {
    const host = contentRef.current;
    if (!host || !keyboardEnabled) return;
    const keydown = (event: KeyboardEvent) => onViewerKey(event);
    const cancel = () => cancelViewerKey();
    const blur = (event: FocusEvent) => {
      if (
        !(event.relatedTarget instanceof Node) ||
        !host.contains(event.relatedTarget)
      )
        cancel();
    };
    host.addEventListener("keydown", keydown);
    host.addEventListener("wheel", cancel, { passive: true });
    host.addEventListener("pointerdown", cancel);
    host.addEventListener("focusout", blur);
    return () => {
      host.removeEventListener("keydown", keydown);
      host.removeEventListener("wheel", cancel);
      host.removeEventListener("pointerdown", cancel);
      host.removeEventListener("focusout", blur);
    };
  }, [contentRef, keyboardEnabled]);

  useHotkeyAction(
    "diff-previous-change",
    () => navigate(false),
    !standalone && !disabled && previous !== undefined,
  );
  useHotkeyAction(
    "diff-next-change",
    () => navigate(true),
    !standalone && !disabled && next !== undefined,
  );
  const wait = "Wait for the file to finish opening.";
  const nextReason = disabled
    ? wait
    : changes.capped
      ? "More changes are hidden. Choose Show full diff to navigate them."
      : "No next change.";

  return (
    <span
      role="group"
      aria-label="Change navigation"
      className="inline-flex shrink-0 items-center gap-0.5"
    >
      <DisabledReasonButton
        variant="ghost"
        size="icon-xs"
        aria-label="Previous change"
        title={shortcutTitle(
          "Previous change",
          standalone ? undefined : bindings.get("diff-previous-change"),
        )}
        aria-keyshortcuts={shortcutAria(
          standalone ? undefined : bindings.get("diff-previous-change"),
        )}
        disabled={disabled || previous === undefined}
        reason={disabled ? wait : "No previous change."}
        onClick={() => navigate(false)}
      >
        <ArrowUpIcon aria-hidden />
      </DisabledReasonButton>
      <DisabledReasonButton
        variant="ghost"
        size="icon-xs"
        aria-label="Next change"
        title={shortcutTitle(
          "Next change",
          standalone ? undefined : bindings.get("diff-next-change"),
        )}
        aria-keyshortcuts={shortcutAria(
          standalone ? undefined : bindings.get("diff-next-change"),
        )}
        disabled={disabled || next === undefined}
        reason={nextReason}
        onClick={() => navigate(true)}
      >
        <ArrowDownIcon aria-hidden />
      </DisabledReasonButton>
      <span
        role="status"
        className={
          edgeHint && !disabled
            ? "pointer-events-none absolute end-2 top-full z-10 grid w-max max-w-[min(20rem,calc(100%_-_1rem))] gap-0.5 rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-sm"
            : "sr-only"
        }
      >
        {edgeHint && !disabled && (
          <>
            {t(
              edgeHint.forward
                ? "Press Space again for the next file"
                : "Press Shift+Space again for the previous file",
            )}
            <span className="truncate font-mono text-muted-foreground">
              {edgeHint.neighbor.sideLabel &&
                `${edgeHint.neighbor.sideLabel} · `}
              {edgeHint.neighbor.displayPath ?? edgeHint.neighbor.path}
            </span>
          </>
        )}
      </span>
    </span>
  );
}
