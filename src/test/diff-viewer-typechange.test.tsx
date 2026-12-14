import { createDiffMultiSelectManager, DiffFile } from "@git-diff-view/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DiffViewer } from "@/features/diff/DiffViewer";
import {
  gitApplyPartial,
  gitBlobSizes,
  gitDiffFile,
  gitFileBase64,
  gitStatus,
} from "@/lib/git/api";
import type { FileDiff, RepoStatus } from "@/lib/git/types";
import { dispatchAction } from "@/lib/hotkeys/handler-registry";
import { loadSettings } from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { type SelectedFile, useUiStore } from "@/lib/stores/ui";
import { stubCanvas } from "./canvas-stub";

vi.mock("@/lib/git/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/api")>()),
  gitStatus: vi.fn(),
  gitApplyPartial: vi.fn(),
  gitDiffFile: vi.fn(),
  gitBlobSizes: vi.fn(),
  gitFileBase64: vi.fn(),
}));

vi.mock("@/lib/settings/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/settings/api")>()),
  loadSettings: vi.fn(),
}));

vi.mock("@git-diff-view/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@git-diff-view/react")>();
  return {
    ...actual,
    createDiffMultiSelectManager: vi.fn(actual.createDiffMultiSelectManager),
  };
});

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

function renderViewer(
  diff: FileDiff,
  mode: "unified" | "split" = "unified",
  browsingRows?: SelectedFile[],
  previewPath?: string,
) {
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
      <DiffViewer
        repoPath="/repo"
        browsingRows={browsingRows}
        previewPath={previewPath}
      />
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

it("uses shared file paging and retains Full file independently for index and worktree", async () => {
  vi.mocked(gitStatus).mockResolvedValue({
    branch: { name: "main", detached: false, oid: null, upstream: null },
    entries: [{ path: "x", staged: "modified", unstaged: "modified" }],
  } as unknown as RepoStatus);
  const staged = { path: "x", staged: true, untracked: false };
  const unstaged = { path: "x", staged: false, untracked: false };
  useUiStore.setState({ selectedFile: staged });
  const before =
    Array.from({ length: 24 }, (_, i) =>
      i === 9 ? "old-value" : `context-${i + 1}`,
    ).join("\n") + "\n";
  const after = before.replace("old-value", "new-value");
  vi.mocked(gitFileBase64).mockImplementation(async (_repo, rev) => ({
    base64: btoa(rev === "HEAD" || rev === ":0" ? before : after),
    tooLarge: false,
    mime: null,
    size: before.length,
  }));
  renderViewer(
    {
      filePath: "x",
      text: "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -7,7 +7,7 @@\n context-7\n context-8\n context-9\n-old-value\n+new-value\n context-11\n context-12\n context-13\n",
      isBinary: false,
      isTruncated: false,
    },
    "unified",
    [staged, unstaged],
  );
  const viewer = await screen.findByRole("region", { name: "File changes" });
  const header = viewer
    .closest("[data-review-paged-frame]")
    ?.querySelector("header");
  if (!(header instanceof HTMLElement))
    throw new Error("Missing shared header");
  const fullButton = await within(header).findByRole("button", {
    name: "Full file",
  });
  expect(viewer.contains(header)).toBe(false);
  await userEvent.click(fullButton);
  expect(fullButton).toHaveAttribute("aria-pressed", "true");
  expect(within(header).getByText("Staged")).toBeVisible();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  try {
    for (const delta of [5, 8, 6, 9, 7, 8, 6, 9, 6, 8, 7, 8, 9, 6]) {
      fireEvent.wheel(viewer, { deltaY: delta });
      act(() => vi.advanceTimersByTime(16));
    }
    expect(useUiStore.getState().selectedFile).toEqual(unstaged);
  } finally {
    vi.useRealTimers();
  }
  expect(within(header).getByText("Unstaged")).toBeVisible();
  expect(
    await within(header).findByRole("button", { name: "Full file" }),
  ).toHaveAttribute("aria-pressed", "false");
  act(() => useUiStore.getState().selectFile(staged));
  expect(
    await within(header).findByRole("button", { name: "Full file" }),
  ).toHaveAttribute("aria-pressed", "true");
});
it("confirms keyboard paging between staged and unstaged copies without staging", async () => {
  const staged = { path: "x", staged: true, untracked: false };
  const unstaged = { path: "x", staged: false, untracked: false };
  useUiStore.setState({ selectedFile: staged });
  vi.mocked(gitStatus).mockResolvedValue({
    branch: { name: "main", detached: false, oid: null, upstream: null },
    entries: [{ path: "x", staged: "modified", unstaged: "modified" }],
  } as unknown as RepoStatus);
  renderViewer(
    { filePath: "x", text: TEXT, isBinary: false, isTruncated: false },
    "unified",
    [staged, unstaged],
  );
  const viewport = await screen.findByRole("region", { name: "File changes" });
  await within(viewport).findByRole("button", { name: "Unstage hunk" });
  await waitFor(() => {
    expect(viewport.querySelector("[data-gd-focus-kind]")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Next change" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });
  viewport.focus();
  await userEvent.keyboard("[Space]");
  expect(
    within(screen.getByRole("group", { name: "Change navigation" })).getByRole(
      "status",
    ),
  ).toHaveTextContent("Unstaged · x");
  expect(useUiStore.getState().selectedFile).toEqual(staged);
  await userEvent.keyboard("[Space]");
  expect(useUiStore.getState().selectedFile).toEqual(unstaged);
  expect(gitApplyPartial).not.toHaveBeenCalled();
  expect(
    await within(viewport).findByRole("button", { name: "Stage hunk" }),
  ).toBeVisible();
});

it("keeps a clean All files preview read-only through both viewport modes", async () => {
  useUiStore.setState({ selectedFile: null });
  vi.mocked(gitStatus).mockResolvedValue({
    branch: { name: "main", detached: false, oid: null, upstream: null },
    entries: [],
  } as unknown as RepoStatus);
  vi.mocked(gitFileBase64).mockResolvedValue({
    base64: btoa("read-only text"),
    tooLarge: false,
    mime: null,
    size: 14,
  });
  renderViewer(
    { filePath: "x", text: "", isBinary: false, isTruncated: false },
    "unified",
    [],
    "docs.txt",
  );
  const outer = await screen.findByRole("region", { name: "File changes" });
  expect(await within(outer).findByText("read-only text")).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Close preview: docs.txt" }),
  ).toBeEnabled();
  expect(gitDiffFile).not.toHaveBeenCalled();
  await userEvent.click(
    screen.getByRole("switch", { name: "Fit file height" }),
  );
  expect(
    await screen.findByRole("region", { name: "Continuous file changes" }),
  ).toBeVisible();
  await userEvent.click(
    screen.getByRole("switch", { name: "Fit file height" }),
  );
  expect(
    await screen.findByRole("region", { name: "File changes" }),
  ).toBeVisible();
});

it("routes the line staging shortcut only to the active side with both same-path cards mounted", async () => {
  const key = "gitdesktop.review.follow-file-content";
  localStorage.setItem(key, "true");
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      private readonly callback: IntersectionObserverCallback;
      constructor(callback: IntersectionObserverCallback) {
        this.callback = callback;
      }
      observe(target: Element) {
        this.callback(
          [{ target, isIntersecting: true } as IntersectionObserverEntry],
          this as unknown as IntersectionObserver,
        );
      }
      disconnect() {
        // The fixture has no browser observer to release.
      }
    },
  );
  const staged = { path: "x", staged: true, untracked: false };
  const unstaged = { path: "x", staged: false, untracked: false };
  useUiStore.setState({ selectedFile: staged });
  vi.mocked(gitStatus).mockResolvedValue({
    branch: { name: "main", detached: false, oid: null, upstream: null },
    entries: [{ path: "x", staged: "modified", unstaged: "modified" }],
  } as unknown as RepoStatus);
  vi.mocked(gitApplyPartial).mockImplementation(
    () =>
      new Promise(() => {
        // Hold status steady so the simulated first mutation cannot remove either card.
      }),
  );
  const stagedDiff = {
    filePath: "x",
    text: TEXT,
    isBinary: false,
    isTruncated: false,
  };
  const unstagedDiff = {
    ...stagedDiff,
    text: TEXT.replace("+other", "+worktree-only"),
  };
  try {
    const { unmount } = renderViewer(stagedDiff, "unified", [staged, unstaged]);
    vi.mocked(gitDiffFile).mockImplementation(async (_repo, _path, cached) =>
      cached ? stagedDiff : unstagedDiff,
    );
    const viewport = await screen.findByRole("region", {
      name: "Continuous file changes",
    });
    await within(viewport).findByRole("button", { name: "Unstage hunk" });
    await within(viewport).findByRole("button", { name: "Stage hunk" });
    const selectAddition = (path: string) => {
      const call = vi
        .mocked(createDiffMultiSelectManager)
        .mock.calls.findLast(
          ([node]) =>
            node
              .closest("[data-review-flow-path]")
              ?.getAttribute("data-review-flow-path") === path,
        );
      const cb = call?.[2]?.onSelectionComplete;
      if (!cb) throw new Error(`No selection callback for ${path}`);
      type Result = NonNullable<Parameters<typeof cb>[0]>;
      act(() => cb({ lines: [{ isAdd: true, lineNumber: 1 }] } as Result));
    };
    // Prepare both local selections; only the current card may own the chord.
    selectAddition("staged:x");
    selectAddition("unstaged:x");
    act(() => expect(dispatchAction("stage-selected-lines")).toBe(true));
    await waitFor(() =>
      expect(gitApplyPartial).toHaveBeenCalledExactlyOnceWith(
        "/repo",
        stagedDiff.text,
        [{ side: "new", line: 1 }],
        true,
        true,
      ),
    );
    act(() => useUiStore.getState().selectFile(unstaged));
    selectAddition("unstaged:x");
    act(() => expect(dispatchAction("stage-selected-lines")).toBe(true));
    await waitFor(() => expect(gitApplyPartial).toHaveBeenCalledTimes(2));
    expect(gitApplyPartial).toHaveBeenLastCalledWith(
      "/repo",
      unstagedDiff.text,
      [{ side: "new", line: 1 }],
      true,
      false,
    );
    unmount();
  } finally {
    localStorage.removeItem(key);
    vi.unstubAllGlobals();
  }
});
