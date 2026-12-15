import { afterEach, describe, expect, it, vi } from "vitest";
import { installSplitTextSelection } from "@/features/diff/split-text-selection";

const rows = [0, 1, 2];
type Side = "old" | "new";
const cell = (side: Side, row: number) =>
  `<td class="diff-line-${side}-content"><span class="diff-line-syntax-raw"><span data-template><b>${side}</b>-${row}</span></span></td>`;
let cleanup: (() => void) | undefined;

afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  document.getSelection()?.removeAllRanges();
  document.body.innerHTML = "";
});

function mount(wrap: boolean) {
  const host = document.createElement("div");
  host.dataset.gdDiffRowFocus = "";
  const table = (sides: Side[]) =>
    `<table><tbody>${rows.map((row) => `<tr class="diff-line" data-line="${row}">${sides.map((side) => cell(side, row)).join("")}</tr>`).join("")}</tbody></table>`;
  host.innerHTML =
    (wrap ? table(["old", "new"]) : table(["old"]) + table(["new"])) +
    '<textarea aria-label="Reply"></textarea>';
  document.body.append(host);
  cleanup = installSplitTextSelection(host);
  return host;
}

function token(host: HTMLElement, side: Side, row: number) {
  const found = host.querySelector(
    `[data-line="${row}"] .diff-line-${side}-content b`,
  )?.firstChild;
  if (!found) throw new Error("missing fixture token");
  return found;
}

function copy(target: HTMLElement) {
  const event = new Event("copy", { bubbles: true, cancelable: true });
  const setData = vi.fn();
  Object.defineProperty(event, "clipboardData", { value: { setData } });
  target.dispatchEvent(event);
  return { event, setData };
}

describe.each([true, false])("split selection with wrap=%s", (wrap) => {
  it.each(["old", "new"] as const)(
    "copies one column starting on %s",
    (side) => {
      const host = mount(wrap);
      const other = side === "old" ? "new" : "old";
      const selection = document.getSelection();
      selection?.setBaseAndExtent(
        token(host, side, 0),
        1,
        token(host, side, 2),
        2,
      );
      document.dispatchEvent(new Event("selectionchange"));
      expect(host.dataset.gdTextSide).toBe(side);
      const { event, setData } = copy(host);
      expect(event.defaultPrevented).toBe(true);
      expect(setData).toHaveBeenCalledWith(
        "text/plain",
        `${side.slice(1)}-0\n${side}-1\n${side.slice(0, 2)}`,
      );
      expect(setData.mock.calls[0]?.[1]).not.toContain(other);
    },
  );

  it.each(["old", "new"] as const)(
    "clamps an upward cross-divider selection starting on %s",
    (side) => {
      const host = mount(wrap);
      const other = side === "old" ? "new" : "old";
      const selection = document.getSelection();
      selection?.setBaseAndExtent(
        token(host, side, 2),
        2,
        token(host, other, 0),
        1,
      );
      document.dispatchEvent(new Event("selectionchange"));
      expect(
        selection?.focusNode?.parentElement?.closest(
          `.diff-line-${side}-content`,
        ),
      ).not.toBeNull();
      expect(copy(host).setData).toHaveBeenCalledWith(
        "text/plain",
        `${side}-0\n${side}-1\n${side.slice(0, 2)}`,
      );
    },
  );

  it.each(["old", "new"] as const)(
    "clamps a downward cross-divider selection starting on %s",
    (side) => {
      const host = mount(wrap);
      const other = side === "old" ? "new" : "old";
      const start = token(host, side, 0);
      start.parentElement?.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, button: 0 }),
      );
      expect(host.dataset.gdTextSide).toBe(side);
      const selection = document.getSelection();
      selection?.setBaseAndExtent(start, 1, token(host, other, 2), 1);
      document.dispatchEvent(new MouseEvent("mouseup"));
      expect(copy(host).setData).toHaveBeenCalledWith(
        "text/plain",
        `${side.slice(1)}-0\n${side}-1\n${side}-2`,
      );
    },
  );

  it("leaves a comment editor's Copy untouched even with a retained code range", () => {
    const host = mount(wrap);
    document
      .getSelection()
      ?.setBaseAndExtent(token(host, "old", 0), 0, token(host, "old", 2), 2);
    const editor = host.querySelector("textarea");
    if (!editor) throw new Error("missing editor");
    const { event, setData } = copy(editor);
    expect(event.defaultPrevented).toBe(false);
    expect(setData).not.toHaveBeenCalled();
  });
});
