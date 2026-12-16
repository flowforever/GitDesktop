import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps, ReactNode } from "react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { PrFilesPane } from "@/features/pulls/RemotePrViewParts";
import { gitObjectsPresent } from "@/lib/git/api";
import {
  gitPrSnapshotComparison,
  gitPrSnapshotFile,
  gitPrSnapshotFiles,
} from "@/lib/git/api/pr-snapshot";
import type { FileDiff } from "@/lib/git/types";
import { dispatchAction } from "@/lib/hotkeys/handler-registry";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { stubCanvas } from "./canvas-stub";

const rendering = vi.hoisted(() => ({ defaultDiff: false }));

// Default diffs keep real review anchors without the canvas; Full file uses the
// real renderer so both versions and complete context are observable.
vi.mock("@/features/diff/DiffSurfaceLazy", async () => {
  const { useReportPaneSettled } = await import(
    "@/features/diff/diff-pane-hold"
  );
  const { DiffContent: FullDiff } = await import("@/features/diff/DiffSurface");
  return {
    DiffContent: (props: ComponentProps<typeof FullDiff>) => {
      useReportPaneSettled(true);
      if (
        props.fullContext ||
        props.externalChangeNavigation === false ||
        rendering.defaultDiff
      )
        return <FullDiff {...props} />;
      const { lineAnchors } = props;
      return (
        <>
          {lineAnchors?.map((anchor) => (
            <div key={`${anchor.side}:${anchor.line}`}>{anchor.render()}</div>
          ))}
        </>
      );
    },
  };
});
vi.mock("@/lib/git/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/api")>()),
  gitObjectsPresent: vi.fn(),
  // The editor's provider probe is independent of its local unsaved text.
  forgeStatus: vi.fn(() => new Promise(() => undefined)),
}));
vi.mock("@/lib/git/api/pr-snapshot", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/api/pr-snapshot")>()),
  gitPrSnapshotFiles: vi.fn(),
  gitPrSnapshotComparison: vi.fn(),
  gitPrSnapshotFile: vi.fn(),
}));

const REPO = "/repo";
const HEAD = "abcdef0123".repeat(4);
const BASE = "fedcba9876".repeat(4);
const NEXT_HEAD = "123456789a".repeat(4);
const PATH = "changed.txt";
const snapshot = vi.mocked(gitPrSnapshotFiles);
const bytes = vi.mocked(gitPrSnapshotFile);
const comparison = vi.mocked(gitPrSnapshotComparison);
const FILES = [
  { path: PATH, additions: 1, deletions: 1 },
  { path: "other.txt", additions: 2, deletions: 0 },
  { path: "deleted.txt", additions: 0, deletions: 2 },
];

// CommentEditor's autofocus scrolls its textarea; jsdom supplies no method.
Element.prototype.scrollIntoView ??= () => undefined;

function patch(path = PATH, deleted = false): FileDiff {
  return {
    filePath: path,
    text: deleted
      ? `diff --git a/${path} b/${path}\ndeleted file mode 100644\n--- a/${path}\n+++ /dev/null\n@@ -1 +0,0 @@\n-removed\n`
      : `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-before\n+after\n`,
    isBinary: false,
    isTruncated: false,
  };
}

function fileBytes(text: string) {
  return { base64: btoa(text), mime: null, tooLarge: false, size: text.length };
}
const NATIVE_PATCH = `diff --git a/old-blob b/new-blob\n--- a/old-blob\n+++ b/new-blob\n@@ -1,3 +1,3 @@\n prefix\n-before\n+after\n suffix\n`;
const clients: QueryClient[] = [];
beforeAll(stubCanvas);
beforeEach(() => {
  vi.clearAllMocks();
  rendering.defaultDiff = false;
  onlineManager.setOnline(true);
  vi.mocked(gitObjectsPresent).mockResolvedValue(false);
  snapshot.mockResolvedValue([
    { path: PATH, undecodable: false },
    { path: "other.txt", undecodable: false },
  ]);
  comparison.mockReset().mockResolvedValue({
    baseSha: BASE,
    headSha: HEAD,
    oldPath: PATH,
    newPath: PATH,
    before: fileBytes("prefix\nbefore\nsuffix\n"),
    after: fileBytes("prefix\nafter\nsuffix\n"),
    patch: NATIVE_PATCH,
  });
  bytes.mockResolvedValue({
    base64: btoa("complete MR head source"),
    mime: null,
    tooLarge: false,
    size: 23,
  });
});
afterEach(() => {
  if (vi.isMockFunction(Element.prototype.scrollIntoView))
    vi.mocked(Element.prototype.scrollIntoView).mockRestore();
  if (vi.isMockFunction(HTMLElement.prototype.getBoundingClientRect))
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockRestore();
  for (const client of clients.splice(0)) client.clear();
  onlineManager.setOnline(true);
  document
    .querySelectorAll("[data-test-line-composer]")
    .forEach((node) => node.remove());
});

type Props = ComponentProps<typeof PrFilesPane>;

function mountPane(
  overrides: Partial<Props> = {},
  mode: "split" | "unified" = "unified",
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  clients.push(client);
  client.setQueryData(settingsKeys.settings, {
    ...DEFAULT_SETTINGS,
    diffViewMode: mode,
  });
  let props: Props = {
    files: FILES,
    effectivePath: PATH,
    onSelectPath: vi.fn(),
    fileDiff: patch(),
    isPending: false,
    isError: false,
    isFetching: false,
    repoPath: REPO,
    lens: "origin",
    number: 7,
    blameRev: HEAD,
    provider: "gitlab",
    ...overrides,
  };
  const view = render(<PrFilesPane {...props} />, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  return {
    ...view,
    client,
    props,
    update(next: Partial<Props>) {
      props = { ...props, ...next };
      view.rerender(<PrFilesPane {...props} />);
    },
  };
}

async function fullSource() {
  await waitFor(() => {
    const full = screen.getByRole("region", {
      name: `Full comparison of ${PATH}`,
    });
    const rendered = within(full).getByRole("group", {
      name: `Diff of ${PATH}`,
    });
    expect(rendered).toHaveTextContent("prefix");
    expect(rendered).toHaveTextContent("before");
    expect(rendered).toHaveTextContent("after");
    expect(rendered).toHaveTextContent("suffix");
  });
}

function separatedChanges(lines = 18) {
  const before = Array.from(
    { length: lines },
    (_, index) => `context-${index}`,
  );
  const after = [...before];
  before[3] = "first-old";
  after[3] = "first-new";
  before[6] = after[6] = "-literal-context";
  before[7] = after[7] = "+literal-context";
  const second = lines - 4;
  before[second] = "second-old";
  after[second] = "second-new";
  const rows = before.flatMap((line, index) =>
    line === after[index] ? [` ${line}`] : [`-${line}`, `+${after[index]}`],
  );
  return {
    before: fileBytes(`${before.join("\n")}\n`),
    after: fileBytes(`${after.join("\n")}\n`),
    patch: `diff --git a/old-blob b/new-blob\n--- a/old-blob\n+++ b/new-blob\n@@ -1,${lines} +1,${lines} @@\n${rows.join("\n")}\n`,
  };
}

describe("changed-file full source", () => {
  it("defaults to a partial Diff while preparing only its selected file pair", async () => {
    const view = mountPane();

    expect(screen.getByRole("button", { name: "Diff" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "Full file" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(snapshot).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(comparison).toHaveBeenCalledExactlyOnceWith(
        REPO,
        7,
        HEAD,
        PATH,
        "origin",
      ),
    );
    expect(bytes).not.toHaveBeenCalled();
    expect(view.props.onSelectPath).not.toHaveBeenCalled();
  });

  it("prepares the exact MR head before opening Full file and reuses its selected pair", async () => {
    let resolveHead!: (
      files: Awaited<ReturnType<typeof gitPrSnapshotFiles>>,
    ) => void;
    snapshot.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveHead = resolve;
        }),
    );
    const view = mountPane();
    await userEvent.click(screen.getByRole("button", { name: "Full file" }));

    expect(snapshot).toHaveBeenCalledExactlyOnceWith(REPO, 7, HEAD, "origin");
    expect(comparison).toHaveBeenCalledExactlyOnceWith(
      REPO,
      7,
      HEAD,
      PATH,
      "origin",
    );
    expect(screen.getByRole("button", { name: "Full file" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await act(async () => resolveHead([{ path: PATH, undecodable: false }]));
    await fullSource();

    expect(comparison).toHaveBeenCalledExactlyOnceWith(
      REPO,
      7,
      HEAD,
      PATH,
      "origin",
    );
    expect(
      screen.queryByRole("region", { name: `Source of ${PATH}` }),
    ).toBeNull();
    expect(bytes).not.toHaveBeenCalled();
    expect(screen.queryByText("No MR changes")).toBeNull();
    expect(view.props.onSelectPath).not.toHaveBeenCalled();
  });

  it("switches back to Diff without changing selection and reuses the prepared source cache", async () => {
    const user = userEvent.setup();
    const view = mountPane();
    await user.click(screen.getByRole("button", { name: "Full file" }));
    await fullSource();
    await user.click(screen.getByRole("button", { name: "Diff" }));

    expect(screen.getByRole("button", { name: "Diff" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      screen.queryByRole("region", { name: `Full comparison of ${PATH}` }),
    ).toBeNull();
    expect(view.props.onSelectPath).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Full file" }));
    await fullSource();
    expect(snapshot).toHaveBeenCalledTimes(1);
    expect(comparison).toHaveBeenCalledTimes(1);
  });

  it.each([
    { lens: "upstream" as const },
    { number: 8 },
    { blameRev: NEXT_HEAD },
    { repoPath: "/another-repo" },
    { effectivePath: "other.txt", fileDiff: patch("other.txt") },
  ])(
    "returns to Diff when the file or MR identity changes: %j",
    async (next) => {
      const view = mountPane();
      await userEvent.click(screen.getByRole("button", { name: "Full file" }));
      await fullSource();

      view.update(next);

      expect(screen.getByRole("button", { name: "Diff" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(
        screen.queryByRole("region", { name: `Full comparison of ${PATH}` }),
      ).toBeNull();
      expect(snapshot).toHaveBeenCalledTimes(1);
      expect(comparison).toHaveBeenCalledWith(REPO, 7, HEAD, PATH, "origin");
      if (next.lens !== "upstream")
        await waitFor(() =>
          expect(comparison).toHaveBeenCalledWith(
            next.repoPath ?? REPO,
            next.number ?? 7,
            next.blameRev ?? HEAD,
            next.effectivePath ?? PATH,
            "origin",
          ),
        );
    },
  );

  it("pages from Full file in both directions with only code inside the scroll region", async () => {
    const files = [
      { path: "a.txt", additions: 1, deletions: 1 },
      ...FILES.slice(0, 2),
    ];
    mountPane({
      files,
      continuous: { follow: false, lineWidgetFor: () => undefined },
      fileDiffLookup: (path) => patch(path).text,
    });
    const full = () => screen.getByRole("button", { name: "Full file" });
    await userEvent.click(full());
    await fullSource();

    const pane = screen.getByRole("region", { name: "File changes" });
    expect(full().closest("[data-review-file-header]")).toBeVisible();
    expect(pane).not.toContainElement(full());
    Object.defineProperties(pane, {
      clientHeight: { value: 400 },
      scrollHeight: { value: 900 },
    });
    const current = () =>
      pane
        .querySelector('[data-flow-current="true"]')
        ?.getAttribute("data-review-flow-path");
    const code = () => pane.querySelector("[data-diff-file-path]") ?? pane;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    try {
      const gesture = (direction: 1 | -1) => {
        for (const delta of [5, 8, 6, 9, 7, 8, 6, 9, 6, 8, 7, 8, 9, 6]) {
          fireEvent.wheel(code(), { deltaY: direction * delta });
          act(() => vi.advanceTimersByTime(16));
        }
      };
      pane.scrollTop = 230;
      gesture(1);
      expect(current()).toBe(PATH);
      pane.scrollTop = 500;
      gesture(1);
      // Reaching the edge mid-gesture must not page, even with noisy deltas.
      expect(current()).toBe(PATH);
      act(() => vi.advanceTimersByTime(88));
      gesture(1);
      expect(current()).toBe("other.txt");
      expect(full()).toHaveAttribute("aria-pressed", "false");
      expect(pane.scrollTop).toBe(0);
      act(() => vi.advanceTimersByTime(88));
      gesture(-1);
      expect(current()).toBe(PATH);
      expect(full()).toHaveAttribute("aria-pressed", "true");
      expect(pane.scrollTop).toBe(500);
      act(() => vi.advanceTimersByTime(88));
      pane.scrollTop = 0;
      gesture(-1);
      expect(current()).toBe("a.txt");
      expect(full()).toHaveAttribute("aria-pressed", "false");
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    { position: "first", direction: 1 as const },
    { position: "last", direction: -1 as const },
  ])(
    "pages inward from the $position Full file after a gradual renewed push",
    async ({ direction }) => {
      const files = FILES.slice(0, 2);
      if (direction < 0) files.reverse();
      mountPane({
        files,
        continuous: { follow: false, lineWidgetFor: () => undefined },
        fileDiffLookup: (path) => patch(path).text,
      });
      const full = () => screen.getByRole("button", { name: "Full file" });
      await userEvent.click(full());
      await fullSource();

      const pane = screen.getByRole("region", { name: "File changes" });
      Object.defineProperties(pane, {
        clientHeight: { value: 400 },
        scrollHeight: { value: 900 },
      });
      const current = () =>
        pane
          .querySelector('[data-flow-current="true"]')
          ?.getAttribute("data-review-flow-path");
      const code = () => pane.querySelector("[data-diff-file-path]") ?? pane;
      vi.useFakeTimers({
        toFake: ["setTimeout", "clearTimeout", "performance"],
      });
      try {
        const send = (delta: number) => {
          fireEvent.wheel(code(), { deltaY: direction * delta });
          act(() => vi.advanceTimersByTime(16));
        };
        pane.scrollTop = direction > 0 ? 480 : 20;
        send(30);
        pane.scrollTop = direction > 0 ? 500 : 0;
        for (const delta of [21, 13, 7, 4]) send(delta);
        expect(current()).toBe(PATH);
        expect(
          screen.queryByText(direction > 0 ? "Next file" : "Previous file"),
        ).toBeNull();
        for (const delta of [5, 6, 7, 8, ...Array<number>(18).fill(8)])
          send(delta);
        expect(current()).toBe("other.txt");
        expect(full()).toHaveAttribute("aria-pressed", "false");
        expect(pane.scrollTop).toBe(direction > 0 ? 0 : 500);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("keeps each file's mode through continuous scroll and lazy remount", async () => {
    const user = userEvent.setup();
    const missing = "deleted.txt";
    const view = mountPane({
      continuous: { follow: true, lineWidgetFor: () => undefined },
      fileDiffLookup: (path) => (path === missing ? "" : patch(path).text),
    });
    comparison.mockImplementation(async (_repo, _number, headSha, path) => ({
      baseSha: BASE,
      headSha,
      oldPath: path,
      newPath: path,
      before: fileBytes("prefix\nbefore\nsuffix\n"),
      after: fileBytes("prefix\nafter\nsuffix\n"),
      patch: NATIVE_PATCH,
    }));
    const host = screen.getByRole("region", {
      name: "Continuous file changes",
    });
    Object.defineProperties(host, {
      clientHeight: { value: 600 },
      scrollHeight: { value: 3000 },
    });
    vi.spyOn(host, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 800, 600),
    );
    const cards = Array.from(
      host.querySelectorAll<HTMLElement>("[data-review-flow-path]"),
    );
    cards.forEach((card, index) => {
      vi.spyOn(card, "getBoundingClientRect").mockImplementation(
        () => new DOMRect(0, index * 760 - host.scrollTop, 800, 760),
      );
    });
    const full = () => screen.getByRole("button", { name: "Full file" });
    const isFull = (value: boolean) =>
      expect(full()).toHaveAttribute("aria-pressed", String(value));
    const scroll = async (index: number, path: string) => {
      host.scrollTop = index * 760;
      await act(async () => {
        fireEvent.scroll(host);
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => resolve()),
        );
      });
      expect(host.querySelector('[data-flow-current="true"]')).toHaveAttribute(
        "data-review-flow-path",
        path,
      );
    };
    const activeHeader = () =>
      host.querySelector(
        '[data-flow-current="true"] [data-review-file-header]',
      );
    expect(activeHeader()).toContainElement(full());
    expect(
      view.container.querySelector(".review-workbench-file-controls"),
    ).toBeNull();
    await user.click(full());
    await fullSource();
    fireEvent.blur(full(), { relatedTarget: document.body });
    await scroll(1, "other.txt");
    isFull(false);
    expect(
      host.querySelector(`[data-review-flow-path="${PATH}"]`),
    ).toHaveAttribute("data-review-flow-body", "false");
    await user.click(full());
    expect(
      await screen.findByRole("region", {
        name: "Full comparison of other.txt",
      }),
    ).toBeTruthy();

    await scroll(2, missing);
    isFull(false);
    const expand = await screen.findByRole("button", { name: "Expand file" });
    expect(expand.closest("[data-diff-file-path]")).toHaveAttribute(
      "data-diff-file-path",
      missing,
    );
    expect(expand.closest("[data-diff-file-path]")).toHaveAttribute(
      "data-diff-head-sha",
      HEAD,
    );
    expect(comparison).not.toHaveBeenCalledWith(
      REPO,
      7,
      HEAD,
      missing,
      "origin",
    );
    await user.click(expand);
    expect(
      await screen.findByRole("group", { name: `Diff of ${missing}` }),
    ).toHaveTextContent("suffix");
    expect(comparison).toHaveBeenCalledWith(REPO, 7, HEAD, missing, "origin");

    await scroll(0, PATH);
    isFull(true);
    await fullSource();
    await scroll(2, missing);
    isFull(false);
    expect(activeHeader()).toContainElement(full());
    expect(
      await screen.findByRole("group", { name: `Diff of ${missing}` }),
    ).toHaveTextContent("suffix");
    expect(screen.queryByRole("button", { name: "Expand file" })).toBeNull();
    const painted = host
      .querySelector('[data-flow-current="true"]')
      ?.querySelector("[data-diff-file-path]");
    expect(painted).toHaveAttribute("data-diff-file-path", missing);
    expect(painted).toHaveAttribute("data-diff-after-revision", HEAD);

    await scroll(0, PATH);
    isFull(true);
    await fullSource();
    await user.click(screen.getByRole("button", { name: "Diff" }));
    await scroll(1, "other.txt");
    isFull(true);
    await scroll(0, PATH);
    isFull(false);
    view.update({ blameRev: NEXT_HEAD });
    isFull(false);
  });

  it("puts Fit file height beside the active file's view switch", async () => {
    rendering.defaultDiff = true;
    const toggle = vi.fn();
    const continuous = {
      follow: false,
      onToggleHeight: toggle,
      lineWidgetFor: () => undefined,
    };
    const view = mountPane({
      continuous,
      fileDiffLookup: (path) => patch(path).text,
    });
    const full = screen.getByRole("button", { name: "Full file" });
    const height = screen.getByRole("switch", { name: "Fit file height" });
    const header = full.closest("[data-review-file-header]");
    expect(header).toContainElement(height);
    const options = await screen.findByRole("button", { name: "Diff options" });
    expect(header).toContainElement(options);
    expect(
      height.compareDocumentPosition(options) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      full.compareDocumentPosition(height) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(height).toHaveAttribute("aria-checked", "false");
    await userEvent.click(height);
    expect(toggle).toHaveBeenCalledTimes(1);
    view.update({ continuous: { ...continuous, follow: true } });
    const newHeight = screen.getByRole("switch", { name: "Fit file height" });
    expect(newHeight).toHaveAttribute("aria-checked", "true");
    expect(newHeight).toHaveFocus();
  });

  it("offers retry when head preparation fails and leaves Diff reachable", async () => {
    snapshot.mockRejectedValueOnce(new Error("Head fetch unavailable"));
    mountPane();
    await userEvent.click(screen.getByRole("button", { name: "Full file" }));
    const retry = await screen.findByRole("button", {
      name: "Retry loading full file",
    });

    expect(comparison).toHaveBeenCalledExactlyOnceWith(
      REPO,
      7,
      HEAD,
      PATH,
      "origin",
    );
    expect(screen.getByRole("button", { name: "Diff" })).toBeEnabled();
    await userEvent.click(retry);
    await fullSource();
    expect(snapshot).toHaveBeenCalledTimes(2);
    expect(comparison).toHaveBeenCalledExactlyOnceWith(
      REPO,
      7,
      HEAD,
      PATH,
      "origin",
    );
  });

  it("shows an explicit offline state instead of fetching source before head preparation", async () => {
    onlineManager.setOnline(false);
    mountPane();
    await userEvent.click(screen.getByRole("button", { name: "Full file" }));

    expect(
      await screen.findByText(
        "You're offline — this file will load once you're back online.",
      ),
    ).toBeVisible();
    expect(snapshot).not.toHaveBeenCalled();
    expect(comparison).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Diff" }));
    expect(screen.getByRole("button", { name: "Diff" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("shows the complete real before version for a deleted file with an absent after side", async () => {
    comparison.mockResolvedValueOnce({
      baseSha: BASE,
      headSha: HEAD,
      oldPath: "deleted.txt",
      newPath: null,
      before: fileBytes("removed-one\nremoved-two\n"),
      after: null,
      patch: null,
    });
    mountPane({
      effectivePath: "deleted.txt",
      fileDiff: patch("deleted.txt", true),
    });
    await userEvent.click(screen.getByRole("button", { name: "Full file" }));

    await waitFor(() => {
      const full = screen.getByRole("region", {
        name: "Full comparison of deleted.txt",
      });
      expect(full).toHaveTextContent("removed-one");
      expect(full).toHaveTextContent("removed-two");
    });
    expect(comparison).toHaveBeenCalledExactlyOnceWith(
      REPO,
      7,
      HEAD,
      "deleted.txt",
      "origin",
    );
    expect(bytes).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Diff" }));
    expect(screen.getByRole("button", { name: "Diff" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("holds Full file while a line-comment draft is open and rechecks at activation", async () => {
    mountPane();
    const full = screen.getByRole("button", { name: "Full file" });
    const composer = document.createElement("div");
    composer.dataset.diffLineWidget = "layout";
    composer.dataset.testLineComposer = "true";
    const draft = document.createElement("textarea");
    draft.value = "Keep this line-comment draft";
    composer.append(draft);
    document.body.append(composer);

    fireEvent.click(full);

    expect(full).toHaveAttribute("aria-pressed", "false");
    expect(snapshot).not.toHaveBeenCalled();
    expect(comparison).toHaveBeenCalledTimes(1);
    expect(draft.value).toBe("Keep this line-comment draft");
    await waitFor(() => expect(full).toHaveAttribute("aria-disabled", "true"));
    expect(full).toHaveAccessibleDescription(/line comment/);
    composer.remove();
    await waitFor(() =>
      expect(full).not.toHaveAttribute("aria-disabled", "true"),
    );
    await userEvent.click(full);
    await fullSource();
  });

  it("holds Full file when the MR head metadata is unavailable", () => {
    mountPane({ blameRev: undefined });
    expect(screen.getByRole("button", { name: "Full file" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(snapshot).not.toHaveBeenCalled();
    expect(comparison).not.toHaveBeenCalled();
  });

  it("preserves unsaved edits to a real pending-review draft until the editor is closed", async () => {
    const user = userEvent.setup();
    mountPane({
      drafts: [
        {
          id: "draft-one",
          path: PATH,
          line: 1,
          side: "new",
          body: "Saved pending comment",
          createdAt: "2026-01-01T00:00:00Z",
        },
      ],
    });
    await user.click(screen.getByRole("button", { name: "Edit" }));
    const editor = screen.getByRole("textbox", {
      name: "Edit pending comment",
    });
    await waitFor(() => expect(editor).toHaveFocus());
    await user.clear(editor);
    await user.type(editor, "Unsaved pending-comment revision");
    const full = screen.getByRole("button", { name: "Full file" });

    await user.click(full);
    act(() => dispatchAction("pr-toggle-full-file"));

    expect(
      screen.getByRole("textbox", { name: "Edit pending comment" }),
    ).toHaveValue("Unsaved pending-comment revision");
    expect(full).toHaveAttribute("aria-pressed", "false");
    expect(full).toHaveAttribute("aria-disabled", "true");
    expect(full).toHaveAccessibleDescription(/line comment/);
    expect(snapshot).not.toHaveBeenCalled();
    expect(comparison).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(full).not.toHaveAttribute("aria-disabled", "true"),
    );
    await user.click(full);
    await fullSource();
    await user.click(screen.getByRole("button", { name: "Diff" }));

    expect(await screen.findByText("Saved pending comment")).toBeVisible();
    expect(screen.getByRole("button", { name: "Edit" })).toBeVisible();
  });

  it("dispatches file-view palette actions only while this request is interactive", async () => {
    const view = mountPane();
    const expand = screen.queryByRole("button", { name: "Expand file list" });
    if (expand) await userEvent.click(expand);

    act(() => dispatchAction("pr-toggle-all-files"));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "File scope: All files" }),
      ).toHaveAttribute("aria-pressed", "true"),
    );
    act(() => dispatchAction("pr-toggle-full-file"));
    await fullSource();

    view.update({ interactionEnabled: false });
    act(() => {
      dispatchAction("pr-toggle-all-files");
      dispatchAction("pr-toggle-full-file");
    });

    expect(
      screen.getByRole("button", { name: "File scope: All files" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Full file" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(view.props.onSelectPath).not.toHaveBeenCalled();
    view.update({ interactionEnabled: true });
    act(() => dispatchAction("pr-toggle-full-file"));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Diff" })).toHaveAttribute(
        "aria-pressed",
        "true",
      ),
    );
  });

  it.each(["unified", "split"] as const)(
    "navigates separate real change blocks inside one complete %s hunk",
    async (mode) => {
      comparison.mockResolvedValueOnce({
        baseSha: BASE,
        headSha: HEAD,
        oldPath: PATH,
        newPath: PATH,
        ...separatedChanges(),
      });
      const view = mountPane({}, mode);
      await userEvent.click(screen.getByRole("button", { name: "Full file" }));
      const full = await screen.findByRole("region", {
        name: `Full comparison of ${PATH}`,
      });
      await waitFor(() => expect(full).toHaveTextContent("second-new"));
      const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
      const previous = screen.getByRole("button", { name: "Previous change" });
      const next = screen.getByRole("button", { name: "Next change" });
      await waitFor(() =>
        expect(next).not.toHaveAttribute("aria-disabled", "true"),
      );

      const initial = full.querySelector("[data-gd-focus-kind]")?.closest("tr");
      expect(initial).toHaveTextContent(
        mode === "split" ? "first-new" : "first-old",
      );
      expect(previous).toHaveAttribute("aria-disabled", "true");
      await userEvent.click(next);
      expect(scroll.mock.contexts.at(-1)).toHaveTextContent("second-old");
      scroll.mockClear();
      act(() => dispatchAction("diff-next-change"));
      expect(scroll).not.toHaveBeenCalled();
      expect(next).toHaveAttribute("aria-disabled", "true");
      await userEvent.click(previous);
      expect(scroll.mock.contexts.at(-1)).toHaveTextContent("first-old");
      expect(previous).toHaveAttribute("aria-disabled", "true");
      expect(view.props.onSelectPath).not.toHaveBeenCalled();

      view.update({ interactionEnabled: false });
      scroll.mockClear();
      act(() => dispatchAction("diff-next-change"));
      fireEvent.click(next);
      expect(scroll).not.toHaveBeenCalled();
      scroll.mockRestore();
    },
  );

  it("explains capped change navigation and discovers later blocks after Show full diff", async () => {
    rendering.defaultDiff = true;
    const complete = separatedChanges(350);
    mountPane({
      fileDiff: { ...patch(), text: complete.patch },
    });
    const expand = await screen.findByRole("button", {
      name: "Show full diff",
    });
    const next = screen.getByRole("button", { name: "Next change" });
    await waitFor(() =>
      expect(next).toHaveAccessibleDescription(/Show full diff/),
    );
    expect(
      document.querySelector("[data-gd-focus-kind]")?.closest("tr"),
    ).toHaveTextContent("first-old");
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    expect(next).toHaveAttribute("aria-disabled", "true");
    act(() => dispatchAction("diff-next-change"));
    expect(scroll).not.toHaveBeenCalled();

    await userEvent.click(expand);
    await waitFor(() =>
      expect(next).not.toHaveAttribute("aria-disabled", "true"),
    );
    await userEvent.click(next);

    expect(scroll.mock.contexts.at(-1)).toHaveTextContent("second-old");
    scroll.mockRestore();
  }, 12_000);

  it.each(["unified", "split"] as const)(
    "keeps the logical change position after rebuilding %s into the other layout",
    async (mode) => {
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        bottom: 800,
        right: 1200,
        width: 1200,
        height: 800,
        toJSON: () => ({}),
      });
      comparison.mockResolvedValueOnce({
        baseSha: BASE,
        headSha: HEAD,
        oldPath: PATH,
        newPath: PATH,
        ...separatedChanges(),
      });
      const view = mountPane({}, mode);
      await userEvent.click(screen.getByRole("button", { name: "Full file" }));
      const full = await screen.findByRole("region", {
        name: `Full comparison of ${PATH}`,
      });
      await waitFor(() => expect(full).toHaveTextContent("second-new"));
      const next = screen.getByRole("button", { name: "Next change" });
      await waitFor(() =>
        expect(next).not.toHaveAttribute("aria-disabled", "true"),
      );
      const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
      await userEvent.click(next);
      await userEvent.click(next);
      expect(scroll.mock.contexts.at(-1)).toHaveTextContent("second-old");

      const otherMode = mode === "unified" ? "split" : "unified";
      await act(async () => {
        view.client.setQueryData(settingsKeys.settings, {
          ...DEFAULT_SETTINGS,
          diffViewMode: otherMode,
        });
      });
      await waitFor(() => {
        const rendered = within(full).getByRole("group", {
          name: `Diff of ${PATH}`,
        });
        expect(rendered).toHaveTextContent("second-new");
        expect(
          rendered.querySelector("td.diff-line-old-content") !== null,
        ).toBe(otherMode === "split");
      });

      expect(next).toHaveAttribute("aria-disabled", "true");
      scroll.mockClear();
      act(() => dispatchAction("diff-next-change"));
      expect(scroll).not.toHaveBeenCalled();
      await userEvent.click(
        screen.getByRole("button", { name: "Previous change" }),
      );
      expect(scroll.mock.contexts.at(-1)).toHaveTextContent("first-old");
      expect(
        screen.getByRole("button", { name: "Previous change" }),
      ).toHaveAttribute("aria-disabled", "true");
      scroll.mockRestore();
    },
  );

  it("keeps held and preparing file slots out of change navigation", async () => {
    rendering.defaultDiff = true;
    const complete = separatedChanges();
    let resolveHead!: (
      files: Awaited<ReturnType<typeof gitPrSnapshotFiles>>,
    ) => void;
    snapshot.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveHead = resolve;
        }),
    );
    mountPane({ fileDiff: { ...patch(), text: complete.patch } });
    const next = screen.getByRole("button", { name: "Next change" });
    await waitFor(() =>
      expect(next).not.toHaveAttribute("aria-disabled", "true"),
    );
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");

    await userEvent.click(screen.getByRole("button", { name: "Full file" }));
    const fullNext = screen.getByRole("button", { name: "Next change" });
    await waitFor(() =>
      expect(fullNext).toHaveAttribute("aria-disabled", "true"),
    );
    scroll.mockClear();
    fireEvent.click(fullNext);
    act(() => dispatchAction("diff-next-change"));

    expect(scroll).not.toHaveBeenCalled();
    await act(async () => resolveHead([{ path: PATH, undecodable: false }]));
    await fullSource();
    const full = screen.getByRole("region", {
      name: `Full comparison of ${PATH}`,
    });
    await waitFor(() => {
      expect(
        full.querySelector("[data-gd-focus-kind]")?.closest("tr"),
      ).toHaveTextContent("before");
      expect(fullNext).toHaveAttribute("aria-disabled", "true");
    });
    await userEvent.click(fullNext);
    expect(scroll).not.toHaveBeenCalled();
    scroll.mockRestore();
  });

  it("routes changed-file controls through the active-request and live draft guards", async () => {
    const view = mountPane();
    const expand = screen.queryByRole("button", { name: "Expand file list" });
    if (expand) await userEvent.click(expand);
    const next = screen.getByRole("button", { name: "Next changed file" });

    await userEvent.click(next);
    expect(view.props.onSelectPath).toHaveBeenCalledExactlyOnceWith(
      "deleted.txt",
    );
    vi.mocked(view.props.onSelectPath).mockClear();
    view.update({ interactionEnabled: false });
    act(() => dispatchAction("pr-next-changed-file"));
    fireEvent.click(next);
    expect(view.props.onSelectPath).not.toHaveBeenCalled();

    view.update({ interactionEnabled: true });
    const composer = document.createElement("div");
    composer.dataset.diffLineWidget = "layout";
    composer.dataset.testLineComposer = "true";
    document.body.append(composer);
    fireEvent.click(next);
    act(() => dispatchAction("pr-next-changed-file"));

    expect(view.props.onSelectPath).not.toHaveBeenCalled();
    await waitFor(() => expect(next).toBeDisabled());
  });

  it.each([{ provider: "github" as const }, { lens: "upstream" as const }])(
    "explains why a comparison is unavailable for %j",
    (unsupported) => {
      mountPane(unsupported);
      const full = screen.getByRole("button", { name: "Full file" });

      expect(full).toHaveAttribute("aria-disabled", "true");
      expect(full).toHaveAccessibleDescription(/GitLab.*origin/);
      act(() => dispatchAction("pr-toggle-full-file"));
      expect(full).toHaveAttribute("aria-pressed", "false");
      expect(snapshot).not.toHaveBeenCalled();
      expect(comparison).not.toHaveBeenCalled();
    },
  );

  it("refreshes request data and the native pair when comparison loading fails", async () => {
    const onRetry = vi.fn();
    comparison.mockRejectedValue(
      new Error("MR head moved; refresh the request"),
    );
    mountPane({ onRetry });
    await userEvent.click(screen.getByRole("button", { name: "Full file" }));
    const retry = await screen.findByRole("button", {
      name: "Retry full comparison",
    });

    const readsBeforeRetry = comparison.mock.calls.length;
    comparison.mockResolvedValue({
      baseSha: BASE,
      headSha: HEAD,
      oldPath: PATH,
      newPath: PATH,
      before: fileBytes("prefix\nbefore\nsuffix\n"),
      after: fileBytes("prefix\nafter\nsuffix\n"),
      patch: NATIVE_PATCH,
    });
    await userEvent.click(retry);
    await fullSource();

    expect(onRetry).toHaveBeenCalledOnce();
    expect(comparison).toHaveBeenCalledTimes(readsBeforeRetry + 1);
    expect(bytes).not.toHaveBeenCalled();
  });

  it("labels the readable side when the other is too large and offers one-click return to Diff", async () => {
    comparison.mockResolvedValueOnce({
      baseSha: BASE,
      headSha: HEAD,
      oldPath: PATH,
      newPath: PATH,
      before: { base64: null, mime: null, tooLarge: true, size: 20_000_001 },
      after: fileBytes("after-source-only"),
      patch: null,
    });
    mountPane();
    await userEvent.click(screen.getByRole("button", { name: "Full file" }));

    expect(
      await screen.findByText(
        "Full comparison is too large. Showing one version at a time.",
      ),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "After source" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: "Before source" })).toBeNull();
    await screen.findByText("after-source-only");
    expect(bytes).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Back to Diff" }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Back to Diff" })).toBeNull(),
    );
    expect(screen.getByRole("button", { name: /^Diff$/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});

describe("GitLab changes omitted from the loaded patch", () => {
  it.each([
    [
      "a hunk-less generated file",
      `diff --git a/${PATH} b/${PATH}\n--- a/${PATH}\n+++ b/${PATH}\n`,
    ],
    ["an ordinary changed file with a missing section", ""],
  ])(
    "expands %s from the exact MR versions only on demand",
    async (_name, text) => {
      const user = userEvent.setup();
      mountPane({
        files: [{ path: PATH, additions: 0, deletions: 0 }],
        fileDiff: { ...patch(), text },
      });
      const expand = await screen.findByRole("button", { name: "Expand file" });
      expect(screen.getByText(/This file’s diff wasn’t loaded/)).toBeVisible();
      expect(comparison).not.toHaveBeenCalled();
      expand.focus();
      await user.keyboard("{Enter}");
      await fullSource();
      expect(comparison).toHaveBeenCalledTimes(1);
      expect(comparison).toHaveBeenCalledWith(REPO, 7, HEAD, PATH, "origin");
      expect(screen.queryByText("No changes to show")).not.toBeInTheDocument();
    },
  );

  it("expands just the requested file in continuous Changes", async () => {
    mountPane({
      files: FILES,
      fileDiff: { ...patch(), text: "" },
      continuous: { follow: false, lineWidgetFor: () => undefined },
      fileDiffLookup: (path) => (path === PATH ? "" : patch(path).text),
    });
    const expand = await screen.findByRole("button", { name: "Expand file" });
    expect(expand.closest("[data-review-flow-path]")).toHaveAttribute(
      "data-review-flow-path",
      PATH,
    );
    expect(comparison).not.toHaveBeenCalled();
    await userEvent.click(expand);
    await fullSource();
    expect(comparison).toHaveBeenCalledTimes(1);
    expect(comparison).toHaveBeenCalledWith(REPO, 7, HEAD, PATH, "origin");
  });

  it.each([
    {
      oldPath: null,
      newPath: PATH,
      before: null,
      after: "added line\n",
      text: "added line",
    },
    {
      oldPath: PATH,
      newPath: null,
      before: "deleted line\n",
      after: null,
      text: "deleted line",
    },
    {
      oldPath: "old.txt",
      newPath: PATH,
      before: "prefix\nbefore\nsuffix\n",
      after: "prefix\nafter\nsuffix\n",
      text: "after",
    },
  ])(
    "recovers pinned additions, deletions and renames ($oldPath -> $newPath)",
    async ({ oldPath, newPath, before, after, text }) => {
      comparison.mockResolvedValue({
        baseSha: BASE,
        headSha: HEAD,
        oldPath,
        newPath,
        before: before === null ? null : fileBytes(before),
        after: after === null ? null : fileBytes(after),
        patch: before !== null && after !== null ? NATIVE_PATCH : null,
      });
      mountPane({ fileDiff: { ...patch(), text: "" } });
      await userEvent.click(
        await screen.findByRole("button", { name: "Expand file" }),
      );
      expect(
        await screen.findByRole("group", { name: `Diff of ${PATH}` }),
      ).toHaveTextContent(text);
      expect(comparison).toHaveBeenCalledTimes(1);
    },
  );

  it("does not guess a patch when comparison belongs to an older revision", async () => {
    comparison.mockResolvedValue({
      baseSha: BASE,
      headSha: NEXT_HEAD,
      oldPath: PATH,
      newPath: PATH,
      before: fileBytes("prefix\nbefore\nsuffix\n"),
      after: fileBytes("prefix\nafter\nsuffix\n"),
      patch: NATIVE_PATCH,
    });
    mountPane({ fileDiff: { ...patch(), text: "" } });
    await userEvent.click(
      await screen.findByRole("button", { name: "Expand file" }),
    );
    expect(
      await screen.findByText(/Could not display this file comparison safely/),
    ).toBeVisible();
    expect(
      screen.queryByRole("group", { name: `Diff of ${PATH}` }),
    ).not.toBeInTheDocument();
  });

  it.each([
    ["a normal patch", patch().text],
    [
      "a mode-only change",
      `diff --git a/${PATH} b/${PATH}\nold mode 100644\nnew mode 100755\n`,
    ],
    [
      "a binary patch",
      `diff --git a/${PATH} b/${PATH}\nBinary files a/${PATH} and b/${PATH} differ\n`,
    ],
  ])("keeps %s on its normal rendering path", (_name, text) => {
    mountPane({ fileDiff: { ...patch(), text } });
    expect(
      screen.queryByRole("button", { name: "Expand file" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/This file’s diff wasn’t loaded/),
    ).not.toBeInTheDocument();
  });

  it("leaves non-GitLab requests and loading states alone", () => {
    const { update } = mountPane({
      provider: "github",
      fileDiff: { ...patch(), text: "" },
    });
    expect(
      screen.queryByRole("button", { name: "Expand file" }),
    ).not.toBeInTheDocument();
    update({ provider: "gitlab", isPending: true });
    expect(
      screen.queryByRole("button", { name: "Expand file" }),
    ).not.toBeInTheDocument();
  });
});

describe("#195 synthetic MR truncation reproduction", () => {
  it("recovers a late patch beyond the aggregate cap without loading other files", async () => {
    const { splitUnifiedDiff } = await import("@/lib/git/diff-split");
    const lead = Array.from({ length: 40 }, (_, i) => {
      const path = "earlier-" + i + ".txt";
      const old = Array.from(
        { length: 510 },
        (_, line) => "-" + line + " " + "a".repeat(50) + "\n",
      ).join("");
      const next = Array.from(
        { length: 510 },
        (_, line) => "+" + line + " " + "b".repeat(50) + "\n",
      ).join("");
      return (
        "diff --git a/" +
        path +
        " b/" +
        path +
        "\n--- a/" +
        path +
        "\n+++ b/" +
        path +
        "\n@@ -1,510 +1,510 @@\n" +
        old +
        next
      );
    });
    const before = Array.from(
      { length: 12_000 },
      (_, i) => "unchanged-" + i + "-" + "p".repeat(50),
    );
    const after = [...before];
    const hunks = [3, 4200, 11000].map((i) => {
      after[i] = "new-content-" + i;
      return (
        "@@ -" +
        (i + 1) +
        " +" +
        (i + 1) +
        " @@\n-" +
        before[i] +
        "\n+" +
        after[i] +
        "\n"
      );
    });
    const late =
      "diff --git a/" +
      PATH +
      " b/" +
      PATH +
      "\n--- a/" +
      PATH +
      "\n+++ b/" +
      PATH +
      "\n" +
      hunks.join("");
    const complete = lead.join("") + late;
    expect(Buffer.byteLength(complete)).toBeGreaterThan(2_000_000);
    expect(splitUnifiedDiff(complete).get(PATH)).toContain("new-content-11000");
    // ASCII fixture: byte truncation behaves identically to slicing the string.
    const displayed = splitUnifiedDiff(complete.slice(0, 2_000_000));
    expect(displayed.get(PATH)).toBeUndefined();
    comparison.mockResolvedValue({
      baseSha: BASE,
      headSha: HEAD,
      oldPath: PATH,
      newPath: PATH,
      before: fileBytes(before.join("\n") + "\n"),
      after: fileBytes(after.join("\n") + "\n"),
      patch: late,
    });
    mountPane({
      files: [
        ...lead.map((_diff, i) => ({
          path: "earlier-" + i + ".txt",
          additions: 510,
          deletions: 510,
        })),
        { path: PATH, additions: 0, deletions: 0 },
      ],
      fileDiff: { ...patch(), text: displayed.get(PATH) ?? "" },
      fileDiffLookup: (path) => displayed.get(path),
    });
    expect(
      await screen.findByText(/This file’s diff wasn’t loaded/),
    ).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Expand file" }));
    expect(
      await screen.findByRole("group", { name: `Diff of ${PATH}` }),
    ).toHaveTextContent("new-content-11000");
    await userEvent.click(
      screen.getByRole("button", { name: "Full file", exact: true }),
    );
    expect(
      await screen.findByText(/Showing one version at a time/),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "After source" })).toBeVisible();
    await userEvent.click(
      screen.getByRole("button", { name: "Diff", exact: true }),
    );
    expect(
      await screen.findByRole("group", { name: `Diff of ${PATH}` }),
    ).toHaveTextContent("new-content-11000");
    expect(comparison).toHaveBeenCalledTimes(1);
    expect(comparison).toHaveBeenCalledWith(REPO, 7, HEAD, PATH, "origin");
  });
});
