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
import { resolveReviewReferences } from "@/features/pulls/definition/review-reference-engine";
import { isMac } from "@/lib/hotkeys/binding";
import { useUiStore } from "@/lib/stores/ui";
import { focusedRepositorySource } from "@/lib/stores/work-documents";
import { installTransport } from "@/lib/transport";

const settingsMock = vi.hoisted(() => ({
  repos: [] as { path: string; name: string }[],
}));
vi.mock("@/lib/settings/api", async (original) => ({
  ...(await original<typeof import("@/lib/settings/api")>()),
  loadSettings: async () => ({ recentRepos: settingsMock.repos }),
}));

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
            : {
                result:
                  input.mode === "references"
                    ? { read: [], ...resolveReviewReferences(input) }
                    : resolveReviewDefinition(input),
              },
      }),
    );
  }
  terminate() {
    this.onmessage = null;
  }
}

function Fixture({ local }: { local?: { old?: string; new?: string } } = {}) {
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
          local,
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
  settingsMock.repos = [];
  useUiStore.setState(useUiStore.getInitialState(), true);
  if (originalCaret)
    Object.defineProperty(document, "caretPositionFromPoint", originalCaret);
  else Reflect.deleteProperty(document, "caretPositionFromPoint");
});

describe("go to definition in a Review tab", () => {
  it.each([
    ["old", "HEAD", HEAD, "HEAD"],
    ["new", "index", "index", "Index"],
    ["new", "worktree", "worktree", "Working copy"],
    ["old", `${HEAD}~1`, BASE, "Parent"],
    ["new", HEAD, HEAD, "Commit"],
  ])(
    "uses the %s local side from %s, reading %s",
    async (side, revision, expected, label) => {
      vi.stubGlobal("Worker", TestWorker);
      const run = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
        if (cmd === "git_code_snapshot_listing") {
          expect(args?.revision).toBe(revision);
          return {
            revision: expected,
            paths: track.map((path) => ({ path, undecodable: false })),
          };
        }
        if (cmd === "git_code_snapshot_file") {
          expect(args?.revision).toBe(expected);
          const text =
            headFiles[String(args?.filePath) as keyof typeof headFiles];
          return { base64: btoa(text), size: text.length, tooLarge: false };
        }
        throw new Error(`Not a local snapshot command: ${cmd}`);
      });
      installTransport({
        invoke: <T,>(cmd: string, args?: Record<string, unknown>) =>
          run(cmd, args) as Promise<T>,
      });
      const scope = side === "old" ? { old: revision } : { new: revision };
      render(
        <QueryClientProvider client={new QueryClient()}>
          <Fixture local={scope} />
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
      fireEvent.contextMenu(code);
      fireEvent.click(screen.getByRole("button", { name: "Find References" }));
      const panel = await screen.findByRole("region", {
        name: "Find References",
      });
      expect(panel).toHaveTextContent(label);
      expect(run.mock.calls.some(([cmd]) => cmd.startsWith("git_pr_"))).toBe(
        false,
      );
    },
  );

  it.each(["old", "new"] as const)(
    "finds %s-side references in unchanged files and restores the review",
    async (side) => {
      vi.stubGlobal("Worker", TestWorker);
      const sha = side === "old" ? BASE : HEAD;
      const caller = "src/retry.ts";
      const run = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
        if (cmd === "git_pr_snapshot_comparison")
          return { baseSha: BASE, headSha: HEAD, oldPath: path };
        if (cmd === "git_pr_snapshot_files")
          return [...track, caller].map((entry) => ({
            path: entry,
            undecodable: false,
          }));
        if (cmd === "git_pr_snapshot_file") {
          if (args?.headSha !== sha) throw new Error("Wrong snapshot");
          const files = {
            ...(side === "old" ? baseFiles : headFiles),
            [caller]:
              'import { total } from "./math";\nexport const retry = total();',
          };
          const text = files[String(args?.filePath) as keyof typeof files];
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
      Object.defineProperty(document, "caretPositionFromPoint", {
        configurable: true,
        value: () => ({
          offsetNode: code.firstChild,
          offset: displayed.indexOf("total"),
        }),
      });
      fireEvent.contextMenu(code);
      fireEvent.click(screen.getByRole("button", { name: "Find References" }));
      const view = await screen.findByRole("region", {
        name: "Find References",
      });
      expect(view).toHaveTextContent(sha.slice(0, 8));
      const group = within(view).getByRole("group", {
        name: "Unchanged files",
      });
      fireEvent.click(
        within(group).getByRole("button", { name: /retry.ts:2/ }),
      );
      expect(view).toHaveTextContent("export const retry = total();");
      fireEvent.click(
        within(view).getByRole("button", { name: "Back to review" }),
      );
      expect(
        screen.getByRole("textbox", { name: "Unsent review draft" }),
      ).toHaveValue("Keep this draft");
      expect(scroller.scrollTop).toBe(120);
    },
  );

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

it.each(["commit", "version-tag"] as const)(
  "uses %s to open the exact external definition without replacing the diff",
  async (kind) => {
    const commit = "c".repeat(40);
    const target = "packages/sdk/src/index.ts";
    const manifest = "packages/sdk/package.json";
    settingsMock.repos = [{ path: "/package", name: "sdk" }];
    vi.stubGlobal("Worker", TestWorker);
    const invoke = vi.fn(
      async (command: string, args?: Record<string, unknown>) => {
        if (command === "git_code_source_commit") {
          if (
            kind === "version-tag" &&
            args?.name !== "v2.4.1" &&
            args?.ref !== "v2.4.1"
          )
            throw new Error("Tag does not exist");
          return commit;
        }
        if (command === "git_code_source_refs") return ["v2.4.1"];
        if (command === "git_code_snapshot_listing") {
          const external = args?.repoPath === "/package";
          return {
            revision: external ? commit : HEAD,
            paths: (external
              ? [target, manifest]
              : [path, "package-lock.json"]
            ).map((path) => ({
              path,
              undecodable: false,
            })),
          };
        }
        if (command === "git_code_snapshot_file") {
          const text =
            args?.repoPath === "/repo"
              ? args?.filePath === "package-lock.json"
                ? '{"packages":{"node_modules/@team/sdk":{"version":"2.4.1","resolved":"https://registry.npmjs.org/@team/sdk/-/sdk-2.4.1.tgz"}}}'
                : 'import { total } from "@team/sdk";\n' + displayed
              : args?.filePath === manifest
                ? '{"name":"@team/sdk","version":"2.4.1","exports":"./src/index.ts"}'
                : "\nexport function total() { return 91; }";
          return { size: text.length, base64: btoa(text), tooLarge: false };
        }
        throw new Error(command);
      },
    );
    installTransport({
      invoke: <T,>(cmd: string, args?: Record<string, unknown>) =>
        invoke(cmd, args) as Promise<T>,
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Fixture local={{ new: HEAD }} />
      </QueryClientProvider>,
    );
    const code = screen.getByTestId("new-code");
    Object.defineProperty(document, "caretPositionFromPoint", {
      configurable: true,
      value: () => ({
        offsetNode: code.firstChild,
        offset: displayed.indexOf("total"),
      }),
    });
    fireEvent.contextMenu(code);
    fireEvent.click(screen.getByRole("button", { name: "Go to definition" }));
    await screen.findByText("Choose source revision");
    if (kind === "commit")
      fireEvent.click(screen.getByRole("button", { name: "Commit" }));
    fireEvent.change(screen.getByLabelText("Repository"), {
      target: { value: "/package" },
    });
    if (kind === "commit") {
      fireEvent.change(screen.getByLabelText("Full commit ID"), {
        target: { value: commit },
      });
      fireEvent.click(screen.getByRole("button", { name: "Open source" }));
    } else {
      fireEvent.click(
        screen.getByRole("button", { name: "Use matching version tag" }),
      );
    }
    await waitFor(() =>
      expect(focusedRepositorySource(useUiStore.getState())).toMatchObject({
        repoPath: "/package",
        sourceSnapshot: { commit, path: target, line: 2 },
      }),
    );
    expect(screen.getByLabelText("Unsent review draft")).toHaveValue(
      "Keep this draft",
    );
  },
);
