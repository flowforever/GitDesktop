import { FULL_OID_RE } from "@/lib/git/oid";

const code =
  ".diff-line-content-raw [data-template],.diff-line-syntax-raw [data-template],[data-diff-content-side] pre,[data-diff-content-side] .cm-line";
const blocked =
  '[inert],[hidden],[aria-hidden="true"],[data-diff-line-widget],.diff-line-widget,.diff-line-extend,textarea,[contenteditable="true"],a,button';

export interface ReviewDefinitionPosition {
  path: string;
  shownPath: string;
  line: number;
  column: number;
  lineText: string;
  side: "old" | "new";
  paintedHead: string;
  paintedBefore?: string;
}

function sideLine(row: Element, side: "old" | "new") {
  const marker = row.querySelector(
    `[data-line-${side}-num],.diff-line-${side}-num [data-line-num]`,
  );
  const count = Number(
    marker?.getAttribute(`data-line-${side}-num`) ??
      marker?.getAttribute("data-line-num"),
  );
  return Number.isSafeInteger(count) && count > 0 ? count : null;
}

export function readReviewDefinitionPosition(
  host: HTMLElement,
  node: Node,
  offset: number,
  localIdentity?: string,
): ReviewDefinitionPosition | null {
  const element = node instanceof Element ? node : node.parentElement;
  const island = element?.closest<HTMLElement>(code);
  const marker = island?.closest<HTMLElement>("[data-diff-file-path]");
  if (!island || !marker || !host.contains(island) || element?.closest(blocked))
    return null;
  const shownPath = marker.dataset.diffFilePath;
  const paintedHead = localIdentity ?? marker.dataset.diffHeadSha;
  if (
    !shownPath ||
    !paintedHead ||
    (!localIdentity && !FULL_OID_RE.test(paintedHead))
  )
    return null;
  const row = island.closest("tr.diff-line");
  const cell = island.closest(
    '[data-side="old"],[data-side="new"],.diff-line-old-content,.diff-line-new-content',
  );
  const side =
    cell?.getAttribute("data-side") === "old" ||
    cell?.classList.contains("diff-line-old-content") ||
    (row && !cell && sideLine(row, "new") === null)
      ? "old"
      : "new";
  const path =
    side === "old"
      ? (marker.dataset.diffBeforePath ??
        marker.dataset.diffOldFilePath ??
        shownPath)
      : (marker.dataset.diffAfterPath ?? shownPath);
  if (!path) return null;
  if (island.classList.contains("cm-line")) return null;
  const prefix = document.createRange();
  prefix.selectNodeContents(island);
  prefix.setEnd(node, offset);
  const parts = prefix.toString().split(/\r?\n/);
  const column = parts.at(-1)?.length ?? 0;
  const line = row ? sideLine(row, side) : parts.length;
  if (line === null) return null;
  const rendered = island.textContent ?? "";
  const lineText = row
    ? rendered.replace(/\r?\n$/, "")
    : rendered.split(/\r?\n/)[line - 1];
  if (!lineText || column >= lineText.length) return null;
  return {
    path,
    shownPath,
    line,
    column,
    lineText,
    side,
    paintedHead,
    paintedBefore: marker.dataset.diffBeforeRevision,
  };
}
