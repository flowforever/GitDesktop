import { type RefObject, useEffect, useRef } from "react";
import { useT } from "@/lib/i18n/runtime";

const ROW = "tr.diff-line[data-line]";
const GUTTER = ".diff-line-num, .diff-line-old-num, .diff-line-new-num";
const HOST = "[data-gd-diff-row-focus]";
const EVENT = "gd-diff-change-landing";
const ACTIVE = "[data-gd-focus-kind]";
type Side = "old" | "new";
type Direction = 1 | -1;
type Pick = { line: number; side: Side; kind: "click" | "change" };
type Row = {
  row: HTMLElement;
  cell: HTMLElement;
  line: number;
  side: Side;
  index: number;
  changed: boolean;
};

export function focusDiffChange(row: HTMLElement, forward: boolean) {
  row.dispatchEvent(
    new CustomEvent(EVENT, { bubbles: true, detail: forward ? 1 : -1 }),
  );
}

export function markedDiffRow(host: Element): HTMLElement | null {
  return (
    Array.from(host.querySelectorAll(ACTIVE))
      .find((cell) => !cell.closest("[inert]"))
      ?.closest<HTMLElement>(ROW) ?? null
  );
}

function entries(row: HTMLElement, split: boolean): Row[] {
  if (row.dataset.state !== "diff" && row.dataset.state !== "plain") return [];
  const result: Row[] = [];
  for (const cell of row.querySelectorAll<HTMLElement>(GUTTER)) {
    const unified = cell.matches(".diff-line-num");
    const sides: Side[] = unified
      ? ["new", "old"]
      : cell.matches(".diff-line-new-num")
        ? ["new"]
        : ["old"];
    for (const side of sides) {
      const attr = unified ? `data-line-${side}-num` : "data-line-num";
      const num = cell.querySelector(`[${attr}]`);
      const line = Number(num?.getAttribute(attr));
      if (!Number.isSafeInteger(line) || line <= 0) continue;
      const content = cell.nextElementSibling;
      const changed =
        content?.querySelector(
          `.diff-line-content-operator[data-operator="${side === "new" ? "+" : "-"}"]`,
        ) != null;
      result.push({
        row,
        cell,
        line,
        side,
        index: Number(row.dataset.line),
        changed,
      });
      if (!split && changed) break;
    }
  }
  return result;
}

function changeRange(all: Row[], target: Row, split: boolean): Row[] {
  const relevant = all.filter((r) => !split || r.side === target.side);
  const i = relevant.indexOf(target);
  let start = i;
  let end = i;
  const adjacent = (a: Row, b: Row) =>
    a.changed &&
    b.changed &&
    b.index === a.index + 1 &&
    (!split || b.line === a.line + 1);
  while (start > 0 && adjacent(relevant[start - 1], relevant[start])) start--;
  while (
    end + 1 < relevant.length &&
    adjacent(relevant[end], relevant[end + 1])
  )
    end++;
  return relevant.slice(start, end + 1);
}

function installFocus(
  host: HTMLElement,
  split: boolean,
  state: { pick?: Pick },
  nextHint: string,
  previousHint: string,
) {
  let current = state.pick;
  const glyph = host.ownerDocument.createElement("span");
  glyph.dataset.gdFocusGlyph = "";
  const tooltip = host.ownerDocument.createElement("span");
  tooltip.dataset.gdFocusTooltip = "";
  tooltip.setAttribute("role", "tooltip");
  for (const [shortcut, label] of [
    ["Space", nextHint],
    ["Shift+Space", previousHint],
  ]) {
    const row = host.ownerDocument.createElement("span");
    const key = host.ownerDocument.createElement("kbd");
    key.textContent = shortcut;
    row.append(key, label);
    tooltip.append(row);
  }
  glyph.append(tooltip);
  let painted: Row | undefined;
  let ranged: HTMLElement[] = [];
  let frame: number | undefined;
  let rangeTimer: number | undefined;
  const rows = () =>
    Array.from(host.querySelectorAll<HTMLElement>(ROW))
      .filter((row) => row.closest(HOST) === host)
      .flatMap((row) => entries(row, split))
      .sort((a, b) => a.index - b.index);
  const clearRange = () => {
    if (rangeTimer !== undefined) window.clearTimeout(rangeTimer);
    rangeTimer = undefined;
    for (const c of ranged) delete c.dataset.gdFocusRange;
    ranged = [];
  };
  const clearMarker = () => {
    if (!painted) return;
    delete painted.cell.dataset.gdFocusKind;
    delete painted.cell.dataset.gdFocusPlain;
    painted.cell.style.removeProperty("--gd-row-marker-start");
    delete painted.cell.dataset.gdFocusMotion;
    glyph.remove();
  };
  const paint = (
    next: Row,
    kind: Pick["kind"],
    all: Row[],
    move?: Direction,
  ) => {
    const previous = painted;
    const same = previous?.cell === next.cell && current?.kind === kind;
    const range = kind === "change" ? changeRange(all, next, split) : [];
    const hasMultipleLines =
      range.filter((r) => r.side === "old").length > 1 ||
      range.filter((r) => r.side === "new").length > 1;
    const rangeCells = hasMultipleLines ? range.map((r) => r.cell) : [];
    if (
      same &&
      (rangeTimer !== undefined ||
        (rangeCells.length === ranged.length &&
          rangeCells.every((cell, i) => cell === ranged[i])))
    )
      return;
    clearRange();
    if (!same) clearMarker();
    current = { line: next.line, side: next.side, kind };
    state.pick = current;
    painted = next;
    next.cell.dataset.gdFocusKind = kind;
    if (glyph.parentElement !== next.cell) next.cell.append(glyph);
    if (!next.changed) next.cell.dataset.gdFocusPlain = "";
    else delete next.cell.dataset.gdFocusPlain;
    let delay = 0;
    if (
      move &&
      !same &&
      !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      const dy = previous?.cell.isConnected
        ? previous.cell.getBoundingClientRect().top -
          next.cell.getBoundingClientRect().top
        : 0;
      const near = previous?.side === next.side || !split;
      const start = near && dy && Math.abs(dy) <= 120 ? dy : -move * 14;
      next.cell.style.setProperty("--gd-row-marker-start", `${start}px`);
      next.cell.dataset.gdFocusMotion = "";
      delay = 160;
    }
    const applyRange = () => {
      rangeTimer = undefined;
      ranged = rangeCells;
      for (const cell of ranged) cell.dataset.gdFocusRange = "";
    };
    if (delay && rangeCells.length)
      rangeTimer = window.setTimeout(applyRange, delay);
    else applyRange();
  };
  const refresh = () => {
    frame = undefined;
    // Repaint after an async renderer/layout change, not on ordinary scrolling.
    const all = rows();
    const next =
      current &&
      all.find((r) => r.line === current?.line && r.side === current?.side);
    const first = all.find((r) => r.changed);
    const firstTarget =
      first && split
        ? (all.find(
            (r) => r.index === first.index && r.side === "new" && r.changed,
          ) ?? first)
        : first;
    if (next && current) paint(next, current.kind, all);
    else if (firstTarget) paint(firstTarget, "change", all);
    else {
      clearRange();
      clearMarker();
      painted = undefined;
    }
  };
  const click = (event: MouseEvent) => {
    const el = event.target;
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      !(el instanceof Element) ||
      el.closest(
        "button, a[href], input, select, textarea, [role=button], [contenteditable], [data-gd-focus-glyph], [inert]",
      ) ||
      host.ownerDocument.getSelection()?.toString()
    )
      return;
    const row = el.closest<HTMLElement>(ROW);
    if (!row || row.closest(HOST) !== host) return;
    const cell = el.closest("td");
    if (!cell) return;
    const candidates = entries(row, split);
    const number = el.closest("[data-line-old-num], [data-line-new-num]");
    const target =
      candidates.find(
        (r) =>
          r.cell.contains(number) &&
          number?.hasAttribute(`data-line-${r.side}-num`),
      ) ??
      candidates.find(
        (r) => r.cell === cell || r.cell.nextElementSibling === cell,
      );
    if (!target) return;
    paint(
      target,
      "click",
      [],
      painted && target.index < painted.index ? -1 : 1,
    );
  };
  const land = (event: Event) => {
    if (
      !(event instanceof CustomEvent) ||
      !(event.target instanceof HTMLElement) ||
      event.target.closest(HOST) !== host ||
      host.closest("[inert]")
    )
      return;
    const all = rows();
    const targetIndex = Number(event.target.dataset.line);
    const found = all.filter(
      (r) =>
        r.changed && (split ? r.index === targetIndex : r.row === event.target),
    );

    const target = found.find((r) => r.side === "new") ?? found[0];
    if (target) paint(target, "change", all, event.detail === -1 ? -1 : 1);
  };
  const observer = new MutationObserver((records) => {
    const hasRendererChanges = records.some(
      (record) =>
        record.type === "attributes" ||
        [...record.addedNodes, ...record.removedNodes].some(
          (node) => node !== glyph,
        ),
    );
    if (hasRendererChanges && frame === undefined)
      frame = requestAnimationFrame(refresh);
  });
  observer.observe(host, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: [
      "data-line",
      "data-state",
      "data-line-num",
      "data-line-new-num",
      "data-line-old-num",
      "data-operator",
    ],
  });
  host.addEventListener("click", click);
  host.addEventListener(EVENT, land);
  refresh();
  return () => {
    observer.disconnect();
    host.removeEventListener("click", click);
    host.removeEventListener(EVENT, land);
    if (frame !== undefined) cancelAnimationFrame(frame);
    clearRange();
    clearMarker();
  };
}

export function useDiffRowFocus(
  ref: RefObject<HTMLDivElement | null>,
  mode: "split" | "unified",
  identity?: string,
) {
  const state = useRef<{ identity?: string; pick?: Pick }>({});
  const t = useT();
  const nextHint = t("Next change");
  const previousHint = t("Previous change");
  useEffect(() => {
    if (state.current.identity !== identity) state.current = { identity };
    const host = ref.current;
    if (!host) return;
    return installFocus(
      host,
      mode === "split",
      state.current,
      nextHint,
      previousHint,
    );
  }, [ref, mode, identity, nextHint, previousHint]);
}
