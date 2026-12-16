import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReviewDefinitionNavigation } from "@/features/pulls/definition/ReviewDefinitionNavigation";
import {
  readReviewSymbols,
  resolveReviewDefinition,
} from "@/features/pulls/definition/review-definition-engine";
import type { ReviewDefinitionInput } from "@/features/pulls/definition/review-definition-types";
import { isMac } from "@/lib/hotkeys/binding";
import { installTransport } from "@/lib/transport";

const HEAD = "a".repeat(40);
const BASE = "b".repeat(40);
const displayed = "export const result = total();";
const path = "src/main.ts";
const targetPath = "src/math.ts";
const leafPath = "src/leaf.ts";
const track = [path, targetPath, leafPath];
const source = 'import { total } from "./math";\n' + displayed;
const baseFiles = {
  [path]: source,
  [targetPath]:
    'import { leaf } from "./leaf";\n\nexport function total() { return 37 + leaf(); }',
  [leafPath]: "export function leaf() { return 123; }",
};
const headFiles = {
  [path]: source,
  [targetPath]:
    'export function total() { return 90; }\nimport { leaf } from "./leaf";',
  [leafPath]: "export function leaf() { return 456; }",
};

class TestWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror = null;
  postMessage(
    input:
      | ReviewDefinitionInput
      | { kind: "symbols"; path: string; text: string },
  ) {
    queueMicrotask(() =>
      this.onmessage?.({
        data:
          "kind" in input
            ? { symbols: readReviewSymbols(input.path, input.text) }
            : { result: resolveReviewDefinition(input) },
      }),
    );
  }
  terminate() {
    this.onmessage = null;
  }
}

function Fixture() {
  const contentRef = useRef<HTMLDivElement>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setQuickOpen(true)}>
        Quick Open
      </button>
      <ReviewDefinitionNavigation
        contentRef={contentRef}
        quickOpen={quickOpen}
        changedPaths={[path]}
        closeQuickOpen={() => setQuickOpen(false)}
        scope={{
          repoPath: "/repo",
          number: 7,
          headSha: HEAD,
          lens: "origin",
          path,
          enabled: true,
          comparisonSupported: true,
        }}
      />
      <div ref={contentRef} data-testid="review-scroll">
        <textarea
          aria-label="Unsent review draft"
          defaultValue="Keep this draft"
        />
        <div
          data-diff-file-path={path}
          data-diff-head-sha={HEAD}
          data-diff-before-revision={BASE}
          tabIndex={-1}
        >
          <table>
            <tbody>
              <tr className="diff-line">
                <td data-line-old-num="2">2</td>
                <td className="diff-line-old-content diff-line-content-raw">
                  <div data-template data-testid="old-code">
                    {displayed}
                  </div>
                </td>
                <td data-line-new-num="2">2</td>
                <td className="diff-line-new-content diff-line-content-raw">
                  <div data-template data-testid="new-code">
                    {displayed}
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

const originalCaret = Object.getOwnPropertyDescriptor(
  document,
  "caretPositionFromPoint",
);
afterEach(() => {
  vi.unstubAllGlobals();
  if (originalCaret)
    Object.defineProperty(document, "caretPositionFromPoint", originalCaret);
  else Reflect.deleteProperty(document, "caretPositionFromPoint");
});

describe("go to definition in a Review tab", () => {
  it.each(["old", "new"] as const)(
    "uses the %s snapshot for a target outside the changed-file list and returns to review",
    async (side) => {
      vi.stubGlobal("Worker", TestWorker);
      const run = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
        if (cmd === "git_pr_snapshot_comparison")
          return { baseSha: BASE, headSha: HEAD, oldPath: path };
        if (cmd === "git_pr_snapshot_files")
          return track.map((entry) => ({ path: entry, undecodable: false }));
        if (cmd === "git_pr_snapshot_file") {
          const snapshot =
            args?.headSha === BASE
              ? baseFiles
              : args?.headSha === HEAD
                ? headFiles
                : null;
          if (!snapshot) throw new Error("live checkout read");
          const text =
            snapshot[String(args?.filePath) as keyof typeof headFiles];
          return { base64: btoa(text), size: text.length, tooLarge: false };
        }
        throw new Error(`Unexpected command: ${cmd}`);
      });
      installTransport({
        invoke: <T,>(cmd: string, args?: Record<string, unknown>) =>
          run(cmd, args) as Promise<T>,
      });
      render(
        <QueryClientProvider client={new QueryClient()}>
          <Fixture />
        </QueryClientProvider>,
      );
      const code = screen.getByTestId(`${side}-code`);
      const scroller = screen.getByTestId("review-scroll");
      scroller.scrollTop = 120;
      const originalRow = code.closest("[data-diff-file-path]");
      Object.defineProperty(document, "caretPositionFromPoint", {
        configurable: true,
        value: () => ({
          offsetNode: code.firstChild,
          offset: displayed.indexOf("total"),
        }),
      });
      if (side === "old") {
        fireEvent.contextMenu(code);
        fireEvent.click(
          screen.getByRole("button", { name: "Go to definition" }),
        );
      } else {
        const event = createEvent.click(code);
        Object.defineProperty(event, "getModifierState", {
          value: (key: string) => key === (isMac ? "Meta" : "Control"),
        });
        fireEvent(code, event);
      }
      const view = await screen.findByRole("region", { name: "Definition" });
      const commit = side === "old" ? BASE : HEAD;
      expect(view).toHaveTextContent(`${targetPath}:${side === "old" ? 3 : 1}`);
      expect(view).toHaveTextContent(commit.slice(0, 8));
      expect(view).toHaveTextContent(
        side === "old" ? "return 37" : "return 90",
      );
      expect(run).toHaveBeenCalledWith("git_pr_snapshot_file", {
        repoPath: "/repo",
        headSha: commit,
        filePath: targetPath,
        lens: "origin",
      });
      const definition = view.querySelector<HTMLElement>(
        side === "old"
          ? '[data-peek-line="3"] [data-peek-content]'
          : '[data-peek-line="2"] [data-peek-content]',
      );
      if (!definition) throw new Error("Missing definition code");
      const walker = document.createTreeWalker(
        definition,
        NodeFilter.SHOW_TEXT,
      );
      let node = walker.nextNode();
      while (node && !node.textContent?.includes("leaf"))
        node = walker.nextNode();
      if (!node) throw new Error("Missing referenced symbol");
      Object.defineProperty(document, "caretPositionFromPoint", {
        configurable: true,
        value: () => ({
          offsetNode: node,
          offset: node?.textContent?.indexOf("leaf"),
        }),
      });
      const event = createEvent.click(node.parentElement ?? definition);
      Object.defineProperty(event, "getModifierState", {
        value: (key: string) => key === (isMac ? "Meta" : "Control"),
      });
      fireEvent(node.parentElement ?? definition, event);
      const leaf = await screen.findByText(`${leafPath}:1`);
      const nested = screen.getByRole("region", { name: "Definition" });
      expect(leaf).toBeVisible();
      expect(nested).toHaveTextContent(
        side === "old" ? "return 123" : "return 456",
      );
      expect(run).toHaveBeenCalledWith(
        "git_pr_snapshot_file",
        expect.objectContaining({ headSha: commit, filePath: leafPath }),
      );
      fireEvent.click(
        within(nested).getByRole("button", { name: "Back in Peek history" }),
      );
      expect(
        screen.getByText(`${targetPath}:${side === "old" ? 3 : 1}`),
      ).toBeVisible();
      fireEvent.click(
        screen.getByRole("button", { name: "Forward in Peek history" }),
      );
      expect(screen.getByText(`${leafPath}:1`)).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "Back to review" }));
      expect(
        screen.getByRole("textbox", { name: "Unsent review draft" }),
      ).toHaveValue("Keep this draft");
      expect(screen.queryByRole("region", { name: "Definition" })).toBeNull();
      expect(code).toBeInTheDocument();
      expect(scroller.scrollTop).toBe(120);
      await waitFor(() => expect(originalRow).toHaveFocus());
      fireEvent.click(screen.getByRole("button", { name: "Quick Open" }));
      expect(
        await screen.findByRole("button", { name: leafPath }),
      ).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "Changed files" }));
      expect(screen.queryByRole("button", { name: leafPath })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "MR snapshot" }));
      const input = screen.getByRole("textbox", {
        name: "Find a file by path",
      });
      fireEvent.change(input, { target: { value: "math.ts:2" } });
      fireEvent.keyDown(input, { key: "Enter" });
      const quick = await screen.findByRole("region", { name: "Definition" });
      expect(quick).toHaveTextContent(`${targetPath}:2`);
      expect(quick).toHaveTextContent("return 90");
      expect(quick).toHaveTextContent(HEAD.slice(0, 8));
      fireEvent.change(
        within(quick).getByRole("textbox", {
          name: "Find symbol in this file",
        }),
        { target: { value: "@total" } },
      );
      fireEvent.click(
        await within(quick).findByRole("button", { name: "total · 1" }),
      );
      expect(quick).toHaveTextContent(`${targetPath}:1`);
    },
  );
});
