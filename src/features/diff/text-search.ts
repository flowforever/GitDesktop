/** Literal, case-insensitive by default; match offsets stay in the original text. */
export function literalSearchPattern(
  query: string,
  matchCase = false,
): RegExp | null {
  return query === ""
    ? null
    : new RegExp(
        query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        matchCase ? "gu" : "giu",
      );
}

export interface DiffTextMatch {
  range?: Range;
  cell: HTMLElement;
  reveal?: () => void | (() => void);
}

const BLOCKED =
  '[inert],[hidden],[aria-hidden="true"],[data-diff-line-widget],.diff-line-widget';
const MAX_MATCHES = 10_000;

type SourceEditor = {
  text: string;
  reveal: (from: number, to: number) => void | (() => void);
};

const sourceEditors = new WeakMap<HTMLElement, SourceEditor>();

/** Virtualized source editors register the full document, not their DOM rows. */
export function registerFindSource(element: HTMLElement, editor: SourceEditor) {
  sourceEditors.set(element, editor);
  element.dataset.findSourceEditor = "";
  return () => {
    sourceEditors.delete(element);
    delete element.dataset.findSourceEditor;
  };
}

const SOURCE_SELECTOR = "[data-find-source], [data-find-source-editor]";
export type DiffFindScope = "diff" | "review" | "source";

export function revealDiffMatch(match: DiffTextMatch | undefined) {
  if (!match) return;
  if (match.reveal) return match.reveal();
  if (
    !match.range?.getBoundingClientRect ||
    !match.cell.closest(SOURCE_SELECTOR)
  ) {
    match.cell.scrollIntoView?.({ block: "center", inline: "nearest" });
    return;
  }
  // A whole-file <pre> may be much taller than the viewport. Reveal the actual
  // range, not the outline of the whole block.
  const range = match.range;
  for (
    let ancestor = match.cell.parentElement;
    ancestor;
    ancestor = ancestor.parentElement
  ) {
    if (ancestor.clientHeight <= 0) continue;
    const overflow = getComputedStyle(ancestor);
    const scrollY = /auto|scroll/.test(overflow.overflowY || overflow.overflow);
    const scrollX = /auto|scroll/.test(overflow.overflowX || overflow.overflow);
    const rect = range.getBoundingClientRect();
    const viewport = ancestor.getBoundingClientRect();
    if (scrollY && (rect.top < viewport.top || rect.bottom > viewport.bottom))
      ancestor.scrollTop += rect.top - viewport.top - ancestor.clientHeight / 2;
    if (scrollX && (rect.left < viewport.left || rect.right > viewport.right))
      ancestor.scrollLeft +=
        rect.left - viewport.left - ancestor.clientWidth / 2;
  }
}

/** Read code only, leaving syntax spans, comment widgets and selection intact. */
export function findDiffText(
  host: HTMLElement,
  query: string,
  matchCase: boolean,
  scope: DiffFindScope = "diff",
) {
  const pattern = literalSearchPattern(query, matchCase);
  const matches: DiffTextMatch[] = [];
  if (!pattern || host.closest(BLOCKED)) return { matches, capped: false };
  const columns = host.closest(".gd-diff-columns");
  const reviewBlocks = "p,li,pre,td,h1,h2,h3,h4,blockquote";
  const isCurrent = (node: HTMLElement) =>
    !node.closest(BLOCKED) &&
    node.closest('[data-flow-current="false"]') === null;
  const sources = Array.from(
    host.querySelectorAll<HTMLElement>(SOURCE_SELECTOR),
  ).filter(isCurrent);
  const sourceOnly =
    scope === "source" ||
    (scope === "diff" &&
      (sources.length > 0 ||
        Array.from(
          host.querySelectorAll<HTMLElement>("[data-find-file-preview]"),
        ).some(isCurrent)));

  const blocks = sourceOnly
    ? sources.flatMap((source) =>
        source.dataset.findSource === "rendered"
          ? Array.from(
              source.querySelectorAll<HTMLElement>(
                "p,li,pre,td,th,h1,h2,h3,h4,h5,h6,blockquote",
              ),
            ).filter(
              (block) =>
                !block.querySelector(
                  "p,li,pre,td,th,h1,h2,h3,h4,h5,h6,blockquote",
                ),
            )
          : [source],
      )
    : host.querySelectorAll<HTMLElement>(
        scope === "review"
          ? reviewBlocks
          : ".diff-line-content-raw, .diff-line-syntax-raw",
      );
  for (const code of blocks) {
    const editor = sourceEditors.get(code);
    if (sourceOnly && editor) {
      pattern.lastIndex = 0;
      for (
        let match = pattern.exec(editor.text);
        match;
        match = pattern.exec(editor.text)
      ) {
        if (matches.length === MAX_MATCHES) return { matches, capped: true };
        const from = match.index;
        const to = from + match[0].length;
        matches.push({ cell: code, reveal: () => editor.reveal(from, to) });
      }
      continue;
    }
    // Search leaf prose blocks in a review, never edit controls or text from
    // hidden sections or a portalled dialog. Nested Markdown counts only once.
    if (
      scope === "review" &&
      (code.querySelector(reviewBlocks) ||
        code.closest(
          '[contenteditable="true"],[role="dialog"],[data-diff-line-widget]',
        ))
    )
      continue;
    if (code.closest(BLOCKED)) continue;
    if (columns && code.closest(".gd-diff-columns") !== columns) continue;
    const nodes: { node: Text; start: number; end: number }[] = [];
    let text = "";
    const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (
        node.parentElement?.closest(
          "[data-no-newline-at-end-of-file-symbol]",
        ) ||
        (sourceOnly &&
          node.parentElement?.closest(`${BLOCKED},button,[role="toolbar"]`))
      )
        continue;
      const value = node.textContent ?? "";
      nodes.push({
        node: node as Text,
        start: text.length,
        end: text.length + value.length,
      });
      text += value;
    }
    pattern.lastIndex = 0;
    let startIndex = 0;
    let endIndex = 0;
    for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
      if (matches.length === MAX_MATCHES) return { matches, capped: true };
      const from = match.index;
      const to = from + match[0].length;
      while (nodes[startIndex] && nodes[startIndex].end <= from) startIndex++;
      while (nodes[endIndex] && nodes[endIndex].end < to) endIndex++;
      const start = nodes[startIndex];
      const end = nodes[endIndex];
      if (!start || !end) continue;
      const range = document.createRange();
      range.setStart(start.node, from - start.start);
      range.setEnd(end.node, to - end.start);
      matches.push({ range, cell: code.closest<HTMLElement>("td") ?? code });
    }
  }
  return { matches, capped: false };
}

const owners = new Map<string, { matches: DiffTextMatch[]; active: number }>();

function paintHighlights() {
  if (
    typeof CSS === "undefined" ||
    !CSS.highlights ||
    typeof Highlight === "undefined"
  )
    return;
  if (owners.size === 0) {
    CSS.highlights.delete("gd-diff-find");
    CSS.highlights.delete("gd-diff-find-current");
    return;
  }
  const all = new Highlight();
  const current = new Highlight();
  for (const value of owners.values()) {
    for (const match of value.matches) if (match.range) all.add(match.range);
    const active = value.matches[value.active];
    if (active?.range) current.add(active.range);
  }
  current.priority = 1;
  CSS.highlights.set("gd-diff-find", all);
  CSS.highlights.set("gd-diff-find-current", current);
}

export function highlightDiffMatches(
  owner: string,
  matches: DiffTextMatch[],
  active: number,
) {
  owners.set(owner, { matches, active });
  paintHighlights();
  const match = matches[active];
  const cell = match?.range ? match.cell : undefined;
  cell?.classList.add("gd-diff-find-current");
  return () => {
    cell?.classList.remove("gd-diff-find-current");
    owners.delete(owner);
    paintHighlights();
  };
}
