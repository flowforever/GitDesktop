import { type RefObject, useEffect } from "react";

type Side = "old" | "new";
const HOST = "[data-gd-diff-row-focus]";
const CELLS = ".diff-line-old-content, .diff-line-new-content";
const RAW = ".diff-line-content-raw, .diff-line-syntax-raw";
const ROW = "tr.diff-line[data-line]";
const CONTROLS =
  'button, input, textarea, select, [contenteditable], [role="textbox"], [data-diff-line-widget]';

function element(node: Node | null) {
  return node?.nodeType === 1 ? (node as Element) : node?.parentElement;
}

function cellFor(host: HTMLElement, node: Node | null) {
  const cell = element(node)?.closest(CELLS);
  return cell && cell.closest(HOST) === host ? cell : null;
}

function code(cell: Element) {
  const raw = cell.querySelector(RAW);
  return raw?.querySelector("[data-template]") ?? raw;
}

function sideOf(cell: Element): Side {
  return cell.classList.contains("diff-line-old-content") ? "old" : "new";
}

function rowNumber(node: Node | null) {
  const index = element(node)?.closest(ROW)?.getAttribute("data-line");
  return index == null ? null : Number(index);
}

/** A table with wrapped code interleaves the sides in DOM order. Native
 * ranges therefore cannot represent a single column on their own. */
export function installSplitTextSelection(host: HTMLElement) {
  const doc = host.ownerDocument;
  const read = () => doc.getSelection();
  let mouseDown = false;

  const sync = () => {
    const selection = read();
    const anchor = cellFor(host, selection?.anchorNode ?? null);
    if (!selection || !anchor || selection.isCollapsed) {
      if (!mouseDown) delete host.dataset.gdTextSide;
      return;
    }
    const side = sideOf(anchor);
    host.dataset.gdTextSide = side;
    // If the drag crosses the divider, keep the endpoint on the equivalent
    // row of the starting side. This also keeps selection consumers such as
    // the Review context action from seeing mismatched sides.
    const focus = cellFor(host, selection.focusNode);
    if (focus && sideOf(focus) === side) return;
    const end = rowNumber(selection.focusNode);
    const start = rowNumber(anchor);
    if (end === null || start === null || !selection.anchorNode) return;
    const forward = end === start ? side === "old" : end > start;
    let target: Element | null = null;
    let closest = start;
    for (const candidate of host.querySelectorAll(
      `.diff-line-${side}-content`,
    )) {
      if (candidate.closest(HOST) !== host) continue;
      const row = rowNumber(candidate);
      if (
        row === null ||
        (forward ? row < closest || row > end : row > closest || row < end)
      )
        continue;
      const line = code(candidate);
      if (!line) continue;
      target = line;
      closest = row;
      if (row === end) break;
    }
    if (!target) return;
    const edge = doc.createRange();
    edge.selectNodeContents(target);
    edge.collapse(!forward);
    selection.setBaseAndExtent(
      selection.anchorNode,
      selection.anchorOffset,
      edge.startContainer,
      edge.startOffset,
    );
  };

  const start = (event: MouseEvent) => {
    if (event.button !== 0) return;
    const target = element(event.target as Node | null);
    const anchor = !target?.closest(CONTROLS) && cellFor(host, target ?? null);
    if (!anchor) {
      delete host.dataset.gdTextSide;
      return;
    }
    mouseDown = true;
    const existing =
      event.shiftKey && cellFor(host, read()?.anchorNode ?? null);
    host.dataset.gdTextSide = sideOf(existing || anchor);
  };

  const stop = () => {
    if (!mouseDown) return;
    mouseDown = false;
    sync();
  };

  const copy = (event: ClipboardEvent) => {
    if (event.defaultPrevented || !event.clipboardData) return;
    if (element(event.target as Node | null)?.closest(CONTROLS)) return;
    sync();
    const selection = read();
    if (!selection || selection.isCollapsed || selection.rangeCount !== 1)
      return;
    if (element(selection.anchorNode)?.closest(CONTROLS)) return;
    const anchor = cellFor(host, selection.anchorNode);
    if (!anchor) return;
    const range = selection.getRangeAt(0);
    const pieces: string[] = [];
    for (const cell of host.querySelectorAll(
      `.diff-line-${sideOf(anchor)}-content`,
    )) {
      if (cell.closest(HOST) !== host || !range.intersectsNode(cell)) continue;
      const line = code(cell);
      if (!line || !range.intersectsNode(line)) continue;
      const piece = doc.createRange();
      piece.selectNodeContents(line);
      if (line.contains(range.startContainer))
        piece.setStart(range.startContainer, range.startOffset);
      if (line.contains(range.endContainer))
        piece.setEnd(range.endContainer, range.endOffset);
      pieces.push(piece.toString().replace(/\r?\n$/, ""));
    }
    if (!pieces.length) return;
    event.clipboardData.setData("text/plain", pieces.join("\n"));
    event.preventDefault();
  };

  host.addEventListener("mousedown", start, true);
  doc.addEventListener("mouseup", stop);
  doc.defaultView?.addEventListener("blur", stop);
  doc.addEventListener("selectionchange", sync);
  doc.addEventListener("copy", copy);
  return () => {
    host.removeEventListener("mousedown", start, true);
    doc.removeEventListener("mouseup", stop);
    doc.defaultView?.removeEventListener("blur", stop);
    doc.removeEventListener("selectionchange", sync);
    doc.removeEventListener("copy", copy);
    delete host.dataset.gdTextSide;
  };
}

export function useSplitTextSelection(
  ref: RefObject<HTMLElement | null>,
  split: boolean,
) {
  useEffect(() => {
    const host = ref.current;
    if (split && host) return installSplitTextSelection(host);
  }, [ref, split]);
}
