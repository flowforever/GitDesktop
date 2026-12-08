import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createEvent,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReviewDefinitionNavigation } from "@/features/pulls/definition/ReviewDefinitionNavigation";
import { resolveReviewDefinition } from "@/features/pulls/definition/review-definition-engine";
import type { ReviewDefinitionInput } from "@/features/pulls/definition/review-definition-types";
import { isMac } from "@/lib/hotkeys/binding";
import { installTransport } from "@/lib/transport";

const HEAD = "a".repeat(40);
const BASE = "b".repeat(40);
const displayed = "export const result = total();";
const path = "src/main.ts";
const targetPath = "src/math.ts";
const track = [path, targetPath];
const source = 'import { total } from "./math";\n' + displayed;
const baseFiles = {
  [path]: source,
  [targetPath]: "\n\nexport function total() { return 37; }",
};
const headFiles = {
  [path]: source,
  [targetPath]: "export function total() { return 90; }",
};

class TestWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror = null;
  postMessage(input: ReviewDefinitionInput) {
    queueMicrotask(() =>
      this.onmessage?.({ data: { result: resolveReviewDefinition(input) } }),
    );
  }
  terminate() {
    this.onmessage = null;
  }
}

function Fixture() {
  const contentRef = useRef<HTMLDivElement>(null);
  return (
    <div>
      <ReviewDefinitionNavigation
        contentRef={contentRef}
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
      <div ref={contentRef}>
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
      fireEvent.click(
        within(view).getByRole("button", { name: "Back to review" }),
      );
      expect(screen.queryByRole("region", { name: "Definition" })).toBeNull();
      expect(code).toBeInTheDocument();
    },
  );
});
