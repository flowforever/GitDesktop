import { DiffFile } from "@git-diff-view/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DiffViewer } from "@/features/diff/DiffViewer";
import {
  gitBlobSizes,
  gitDiffFile,
  gitFileBase64,
  gitStatus,
} from "@/lib/git/api";
import type { FileDiff, RepoStatus } from "@/lib/git/types";
import { loadSettings } from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { stubCanvas } from "./canvas-stub";

vi.mock("@/lib/git/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/api")>()),
  gitStatus: vi.fn(),
  gitDiffFile: vi.fn(),
  gitBlobSizes: vi.fn(),
  gitFileBase64: vi.fn(),
}));

vi.mock("@/lib/settings/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/settings/api")>()),
  loadSettings: vi.fn(),
}));

beforeAll(stubCanvas);

/** A symlink at x replaced by a binary file, unstaged: one FileDiff whose text
 *  holds a text half and a binary half. */
const TYPECHANGE =
  "diff --git a/x b/x\ndeleted file mode 120000\nindex 3333ccc..0000000\n" +
  "--- a/x\n+++ /dev/null\n@@ -1 +0,0 @@\n-target\n" +
  "diff --git a/x b/x\nnew file mode 100644\nindex 0000000..4444ddd\n" +
  "Binary files /dev/null and b/x differ\n";
const TEXT =
  "diff --git a/x b/x\nindex 1111aaa..2222bbb 100644\n--- a/x\n+++ b/x\n" +
  "@@ -1 +1 @@\n-target\n+other\n";

const STAGING = /Stage|Unstage|Discard/;
/** The line-staging hint the staging view leads with. Its hunk buttons ride
 *  the diff renderer's rows, which jsdom never lays out. */
const LINE_STAGING_HINT = /Drag across the line numbers to/;

function renderViewer(diff: FileDiff, mode: "unified" | "split" = "unified") {
  vi.mocked(gitDiffFile).mockResolvedValue(diff);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(settingsKeys.settings, {
    ...DEFAULT_SETTINGS,
    diffViewMode: mode,
  });
  return render(
    <QueryClientProvider client={client}>
      <DiffViewer repoPath="/repo" />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(loadSettings).mockResolvedValue(DEFAULT_SETTINGS);
  vi.mocked(gitFileBase64).mockResolvedValue({
    base64: null,
    tooLarge: false,
    mime: null,
    size: null,
  });
  vi.mocked(gitBlobSizes).mockResolvedValue({ oldSize: null, newSize: 7 });
  vi.mocked(gitStatus).mockResolvedValue({
    branch: { name: "main", detached: false, oid: null, upstream: null },
    entries: [{ path: "x", staged: null, unstaged: "modified" }],
  } as unknown as RepoStatus);
  useUiStore.setState({
    selectedFile: { path: "x", staged: false, untracked: false },
  });
});

describe("DiffViewer on a typechange with a binary half", () => {
  it("never offers to stage, unstage or discard half of it", async () => {
    renderViewer({
      filePath: "x",
      text: TYPECHANGE,
      isBinary: true,
      isTruncated: false,
    });
    expect(await screen.findByText("Binary file added")).toBeTruthy();
    expect(await screen.findByText("target")).toBeTruthy();
    const names = screen.queryAllByRole("button").map((b) => b.textContent);
    expect(names.filter((name) => STAGING.test(name ?? ""))).toEqual([]);
    expect(screen.queryByText(LINE_STAGING_HINT)).toBeNull();
    expect(screen.queryByRole("button", { name: "Full file" })).toBeNull();
  });

  // The control: the same harness over a text diff reaches the staging view,
  // so the assertion above bites on DiffViewer's isBinary gate.
  it("offers hunk staging on the same file as a text diff", async () => {
    renderViewer({
      filePath: "x",
      text: TEXT,
      isBinary: false,
      isTruncated: false,
    });
    expect(await screen.findByText(LINE_STAGING_HINT)).toBeTruthy();
    expect(screen.queryByText("Binary file added")).toBeNull();
  });
});

describe("one-sided layout in the local staging viewer", () => {
  it.each([
    "--- /dev/null\n+++ b/x\n@@ -0,0 +1 @@\n+new-line\n",
    "--- a/x\n+++ /dev/null\n@@ -1 +0,0 @@\n-old-line\n",
  ])("uses Unified despite a saved Split preference (%s)", async (patch) => {
    renderViewer(
      {
        filePath: "x",
        text: `diff --git a/x b/x\n${patch}`,
        isBinary: false,
        isTruncated: false,
      },
      "split",
    );
    expect(await screen.findByText(LINE_STAGING_HINT)).toBeTruthy();
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Diff options" }));
    expect(screen.getByRole("radio", { name: "Unified" })).toBeChecked();
    expect(
      screen.queryByRole("separator", {
        name: "Resize old and new diff panes",
      }),
    ).toBeNull();
  });
});

describe("full file inside local changes", () => {
  it.each([false, true])(
    "shows unchanged source and keeps the staging diff (staged=%s)",
    async (staged) => {
      const build = vi.spyOn(DiffFile, "createInstance");
      const context = Array.from(
        { length: 22 },
        (_, i) => `context-line-${i + 1}`,
      );
      const old =
        context.map((line, i) => (i === 9 ? "old-value" : line)).join("\n") +
        "\n";
      const next = old.replace("old-value", "new-value");
      useUiStore.setState({
        selectedFile: { path: "x", staged, untracked: false },
      });
      vi.mocked(gitFileBase64).mockImplementation(async (_repo, rev) => ({
        base64: btoa(rev === (staged ? "HEAD" : ":0") ? old : next),
        tooLarge: false,
        mime: null,
        size: old.length,
      }));
      renderViewer({
        filePath: "x",
        text: "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -7,7 +7,7 @@\n context-line-7\n context-line-8\n context-line-9\n-old-value\n+new-value\n context-line-11\n context-line-12\n context-line-13\n",
        isBinary: false,
        isTruncated: false,
      });
      const toggle = await screen.findByRole("button", { name: "Full file" });
      expect(toggle).toBeEnabled();
      // jsdom does not lay out virtual rows. Inspect the exact DiffFile
      // built by the mounted viewer and used for the full-context toggle.
      const rendered = build.mock.results
        .map((result) => result.value)
        .filter((file) =>
          file?.getOldFileContent()?.includes("context-line-22"),
        )
        .at(-1);
      expect(rendered).toBeDefined();
      const unifiedLineHidden = (line: number) =>
        rendered?.getUnifiedLine(
          rendered.getUnifiedLineIndexByLineNumber(line, "old"),
        ).isHidden;
      expect(unifiedLineHidden(1)).toBe(true);
      expect(unifiedLineHidden(22)).toBe(true);
      await userEvent.click(toggle);
      expect(toggle).toHaveAttribute("aria-pressed", "true");
      expect(rendered?.hasExpandSplitAll).toBe(true);
      expect(unifiedLineHidden(1)).toBe(false);
      expect(unifiedLineHidden(22)).toBe(false);
      expect(screen.getByText(LINE_STAGING_HINT)).toBeInTheDocument();
      await userEvent.click(toggle);
      expect(toggle).toHaveAttribute("aria-pressed", "false");
      expect(unifiedLineHidden(1)).toBe(true);
      expect(unifiedLineHidden(22)).toBe(true);
      expect(vi.mocked(gitFileBase64).mock.calls.map(([, rev]) => rev)).toEqual(
        expect.arrayContaining(staged ? ["HEAD", ":0"] : [":0", null]),
      );
      build.mockRestore();
    },
  );
});
