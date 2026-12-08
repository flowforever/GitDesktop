import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  renderHook,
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
import { gitFileBase64, gitObjectsPresent } from "@/lib/git/api";
import {
  gitPrSnapshotComparison,
  gitPrSnapshotFile,
  gitPrSnapshotFiles,
  type PrSnapshotComparison,
} from "@/lib/git/api/pr-snapshot";
import { prSnapshotComparisonOptions } from "@/lib/git/queries/pr-snapshot";
import type { FileDiff, ReviewThreadOut } from "@/lib/git/types";
import { loadSettings } from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { stubCanvas } from "./canvas-stub";

// Keep the actual DiffSurface and native diff renderer: these are the same gap
// controls Local Changes gets from complete old/new file models.
vi.mock("@/lib/git/api", async (original) => ({
  ...(await original<typeof import("@/lib/git/api")>()),
  gitFileBase64: vi.fn(),
  gitObjectsPresent: vi.fn(),
  forgeStatus: vi.fn(() => new Promise(() => undefined)),
}));
vi.mock("@/lib/git/api/pr-snapshot", async (original) => ({
  ...(await original<typeof import("@/lib/git/api/pr-snapshot")>()),
  gitPrSnapshotFiles: vi.fn(),
  gitPrSnapshotFile: vi.fn(),
  gitPrSnapshotComparison: vi.fn(),
}));
vi.mock("@/lib/settings/api", async (original) => ({
  ...(await original<typeof import("@/lib/settings/api")>()),
  loadSettings: vi.fn(),
}));

const REPO = "/request-checkout";
const HEAD = "abcdef0123".repeat(4);
const BASE = "fedcba9876".repeat(4);
const NEXT_HEAD = "123456789a".repeat(4);
const PATH = "src/request.txt";
const OTHER = "src/other.txt";
const comparison = vi.mocked(gitPrSnapshotComparison);
const clients: QueryClient[] = [];
const originalScrollIntoView = Object.getOwnPropertyDescriptor(
  Element.prototype,
  "scrollIntoView",
);

function bytes(text: string) {
  return { base64: btoa(text), mime: null, tooLarge: false, size: text.length };
}

function fixture(
  path = PATH,
  oldPath = path,
  tag = "MR",
  bareBlankEol?: "\n" | "\r\n",
) {
  const before = Array.from(
    { length: 70 },
    (_, index) => `${tag} context ${String(index + 1).padStart(2, "0")}`,
  );
  const after = [...before];
  before[19] = `${tag} old first`;
  after[19] = `${tag} new first`;
  before[49] = `${tag} old second`;
  after[49] = `${tag} new second`;
  if (bareBlankEol)
    for (const index of [18, 20, 48, 50]) before[index] = after[index] = "";
  const carriage = bareBlankEol === "\r\n" ? "\r" : "";
  const header = `diff --git a/${oldPath} b/${path}\n--- a/${oldPath}\n+++ b/${path}\n`;
  const rows = (from: number, to: number, bare = false) =>
    before
      .slice(from, to)
      .flatMap((line, offset) =>
        line === after[from + offset]
          ? [`${bare && line === "" ? "" : " "}${line}${carriage}`]
          : [`-${line}${carriage}`, `+${after[from + offset]}${carriage}`],
      );
  const diff: FileDiff = {
    filePath: path,
    text: `${header}@@ -19,3 +19,3 @@\n${rows(18, 21, !!bareBlankEol).join("\n")}\n@@ -49,3 +49,3 @@\n${rows(48, 51, !!bareBlankEol).join("\n")}\n`,
    isBinary: false,
    isTruncated: false,
    ...(oldPath === path ? {} : { oldPath }),
  };
  const pair: PrSnapshotComparison = {
    baseSha: BASE,
    headSha: HEAD,
    oldPath,
    newPath: path,
    before: bytes(
      `${before.join(bareBlankEol ?? "\n")}${bareBlankEol ?? "\n"}`,
    ),
    after: bytes(`${after.join(bareBlankEol ?? "\n")}${bareBlankEol ?? "\n"}`),
    patch: `${header}@@ -1,70 +1,70 @@\n${rows(0, 70).join("\n")}\n`,
  };
  return { diff, pair };
}

type Props = ComponentProps<typeof PrFilesPane>;

function mount(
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
    files: [
      { path: PATH, additions: 2, deletions: 2 },
      { path: OTHER, additions: 2, deletions: 2 },
    ],
    effectivePath: PATH,
    onSelectPath: vi.fn(),
    fileDiff: fixture().diff,
    isPending: false,
    isError: false,
    isFetching: false,
    repoPath: REPO,
    lens: "origin",
    number: 17,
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
    update(next: Partial<Props>) {
      props = { ...props, ...next };
      view.rerender(<PrFilesPane {...props} />);
    },
  };
}

beforeAll(stubCanvas);
beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });
  onlineManager.setOnline(true);
  vi.mocked(loadSettings).mockResolvedValue(DEFAULT_SETTINGS);
  vi.mocked(gitObjectsPresent).mockResolvedValue(false);
  vi.mocked(gitFileBase64).mockRejectedValue(
    new Error("Never substitute the checkout"),
  );
  vi.mocked(gitPrSnapshotFile).mockRejectedValue(
    new Error("Use the authoritative pair"),
  );
  vi.mocked(gitPrSnapshotFiles).mockResolvedValue([
    { path: PATH, undecodable: false },
    { path: OTHER, undecodable: false },
  ]);
  comparison.mockReset().mockResolvedValue(fixture().pair);
});
afterEach(() => {
  for (const client of clients.splice(0)) client.clear();
  onlineManager.setOnline(true);
  if (originalScrollIntoView)
    Object.defineProperty(
      Element.prototype,
      "scrollIntoView",
      originalScrollIntoView,
    );
  else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

describe("MR Diff context expansion", () => {
  it("shows nearby-code preparation without hiding the partial diff", async () => {
    let resolvePair!: (pair: PrSnapshotComparison) => void;
    comparison.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePair = resolve;
        }),
    );
    mount();
    const group = await screen.findByRole("group", { name: `Diff of ${PATH}` });
    await waitFor(() => expect(group).toHaveTextContent("MR old first"));
    expect(
      screen.getByRole("status", { name: "Nearby code" }),
    ).toHaveTextContent("Loading nearby code…");
    expect(
      within(group).queryByRole("button", { name: "Expand Up" }),
    ).toBeNull();

    await act(async () => resolvePair(fixture().pair));

    await within(group).findAllByRole("button", { name: "Expand Up" });
    expect(screen.queryByRole("status", { name: "Nearby code" })).toBeNull();
    expect(group).not.toHaveTextContent("MR context 01");
  });

  it("retries nearby-code loading while keeping the displayed partial diff", async () => {
    comparison.mockRejectedValueOnce(new Error("Temporary snapshot failure"));
    mount();
    const group = await screen.findByRole("group", { name: `Diff of ${PATH}` });
    const retry = await screen.findByRole("button", {
      name: "Retry loading nearby code",
    });
    expect(group).toHaveTextContent("MR old first");
    expect(
      within(group).queryByRole("button", { name: "Expand Up" }),
    ).toBeNull();

    await userEvent.click(retry);

    await within(group).findAllByRole("button", { name: "Expand Up" });
    expect(comparison).toHaveBeenCalledTimes(2);
    expect(
      screen.queryByRole("button", { name: "Retry loading nearby code" }),
    ).toBeNull();
    expect(group).not.toHaveTextContent("MR context 01");
  });

  it("keeps the partial diff while nearby code waits for the connection", async () => {
    onlineManager.setOnline(false);
    mount();
    const group = await screen.findByRole("group", { name: `Diff of ${PATH}` });
    await waitFor(() => expect(group).toHaveTextContent("MR old first"));
    expect(
      screen.getByRole("status", { name: "Nearby code" }),
    ).toHaveTextContent("nearby code will load once you're back online");
    expect(comparison).not.toHaveBeenCalled();

    await act(async () => onlineManager.setOnline(true));

    await within(group).findAllByRole("button", { name: "Expand Up" });
    expect(screen.queryByRole("status", { name: "Nearby code" })).toBeNull();
    expect(group).not.toHaveTextContent("MR context 01");
  });

  it.each(["failed", "offline"] as const)(
    "keeps verified nearby code usable through a %s background refresh",
    async (refresh) => {
      const view = mount();
      const group = await screen.findByRole("group", {
        name: `Diff of ${PATH}`,
      });
      await within(group).findAllByRole("button", { name: "Expand Up" });
      const options = prSnapshotComparisonOptions(REPO, 17, HEAD, PATH);
      const observed = renderHook(
        () => useQuery({ ...options, enabled: false }),
        {
          wrapper: ({ children }: { children: ReactNode }) => (
            <QueryClientProvider client={view.client}>
              {children}
            </QueryClientProvider>
          ),
        },
      );
      if (refresh === "offline") onlineManager.setOnline(false);
      else
        comparison.mockRejectedValue(new Error("Background refresh failure"));

      await act(async () => {
        await view.client.invalidateQueries({
          queryKey: options.queryKey,
        });
      });
      await waitFor(() => {
        if (refresh === "offline")
          expect(observed.result.current.isPaused).toBe(true);
        else expect(observed.result.current.isError).toBe(true);
      });

      expect(screen.queryByRole("status", { name: "Nearby code" })).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Retry loading nearby code" }),
      ).toBeNull();
      await userEvent.click(
        within(group).getAllByRole("button", { name: "Expand Up" })[0],
      );
      expect(group).toHaveTextContent("MR context 18");
      expect(group).not.toHaveTextContent("MR context 22");
    },
  );

  it.each([
    { label: "LF", eol: "\n" as const, mode: "unified" as const },
    { label: "CRLF", eol: "\r\n" as const, mode: "split" as const },
  ])(
    "expands a GitLab partial patch with bare empty $label context rows",
    async ({ eol, mode }) => {
      const data = fixture(PATH, PATH, "GitLab", eol);
      comparison.mockResolvedValue(data.pair);
      mount({ fileDiff: data.diff }, mode);
      const group = await screen.findByRole("group", {
        name: `Diff of ${PATH}`,
      });
      const leading = await within(group).findAllByRole("button", {
        name: "Expand Up",
      });

      expect(group).toHaveTextContent("GitLab old first");
      expect(group).toHaveTextContent("GitLab new second");
      expect(group).not.toHaveTextContent("GitLab context 01");
      expect(group).not.toHaveTextContent("GitLab context 22");
      expect(group).not.toHaveTextContent("GitLab context 70");
      await userEvent.click(leading[0]);
      expect(group).toHaveTextContent("GitLab context 01");
      expect(group).not.toHaveTextContent("GitLab context 22");
      await userEvent.click(
        within(group).getAllByRole("button", { name: "Expand All" })[0],
      );
      expect(group).toHaveTextContent("GitLab context 22");
      expect(group).not.toHaveTextContent("GitLab context 70");
      await userEvent.click(
        within(group).getAllByRole("button", { name: "Expand Down" }).at(-1)!,
      );
      expect(group).toHaveTextContent("GitLab context 70");
      expect(comparison).toHaveBeenCalledExactlyOnceWith(
        REPO,
        17,
        HEAD,
        PATH,
        "origin",
      );
      expect(vi.mocked(gitFileBase64)).not.toHaveBeenCalled();
    },
  );

  it.each(["unified", "split"] as const)(
    "keeps omitted code collapsed and expands leading, middle and trailing gaps in %s",
    async (mode) => {
      const user = userEvent.setup();
      mount({}, mode);
      const group = await screen.findByRole("group", {
        name: `Diff of ${PATH}`,
      });
      await within(group).findAllByRole("button", { name: "Expand Up" });

      expect(screen.getByRole("button", { name: "Diff" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(screen.getByRole("button", { name: "Full file" })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
      expect(group).toHaveTextContent("MR old first");
      expect(group).toHaveTextContent("MR new second");
      expect(group).not.toHaveTextContent("MR context 01");
      expect(group).not.toHaveTextContent("MR context 22");
      expect(group).not.toHaveTextContent("MR context 70");

      await user.click(
        within(group).getAllByRole("button", { name: "Expand Up" })[0],
      );
      expect(group).toHaveTextContent("MR context 01");
      expect(group).toHaveTextContent("MR context 18");
      expect(group).not.toHaveTextContent("MR context 22");
      expect(group).not.toHaveTextContent("MR context 70");

      // The native renderer uses Expand All for this 27-line middle gap,
      // which is shorter than its 40-line expansion step.
      await user.click(
        within(group).getAllByRole("button", { name: "Expand All" })[0],
      );
      expect(group).toHaveTextContent("MR context 22");
      expect(group).not.toHaveTextContent("MR context 70");

      const trailing = within(group)
        .getAllByRole("button", { name: "Expand Down" })
        .at(-1);
      expect(trailing).toBeDefined();
      await user.click(trailing!);
      expect(group).toHaveTextContent("MR context 52");
      expect(group).toHaveTextContent("MR context 70");

      expect(comparison).toHaveBeenCalledTimes(1);
      expect(comparison).toHaveBeenCalledWith(REPO, 17, HEAD, PATH, "origin");
      expect(vi.mocked(gitFileBase64)).not.toHaveBeenCalled();
      expect(vi.mocked(gitPrSnapshotFile)).not.toHaveBeenCalled();
    },
  );

  it("uses the authoritative old path for a renamed file", async () => {
    const renamed = fixture(PATH, "before/request.txt", "renamed MR");
    comparison.mockResolvedValue(renamed.pair);
    mount({ fileDiff: renamed.diff });
    const group = await screen.findByRole("group", { name: `Diff of ${PATH}` });
    const leading = await within(group).findAllByRole("button", {
      name: "Expand Up",
    });

    await userEvent.click(leading[0]);

    expect(group).toHaveTextContent("renamed MR context 18");
    expect(comparison).toHaveBeenCalledWith(REPO, 17, HEAD, PATH, "origin");
    expect(vi.mocked(gitFileBase64)).not.toHaveBeenCalled();
  });

  it("retains the partial patch when the paired versions cannot be read", async () => {
    comparison.mockRejectedValue(new Error("Snapshot is unavailable"));
    mount();
    const group = await screen.findByRole("group", { name: `Diff of ${PATH}` });
    await waitFor(() => expect(comparison).toHaveBeenCalledTimes(1));

    expect(group).toHaveTextContent("MR old first");
    expect(group).toHaveTextContent("MR new second");
    expect(group).not.toHaveTextContent("MR context 18");
    expect(
      within(group).queryByRole("button", { name: "Expand Up" }),
    ).toBeNull();
    expect(vi.mocked(gitFileBase64)).not.toHaveBeenCalled();
  });

  it("refuses context from another head instead of pairing it with the shown patch", async () => {
    comparison.mockResolvedValue({ ...fixture().pair, headSha: NEXT_HEAD });
    mount();
    const group = await screen.findByRole("group", { name: `Diff of ${PATH}` });
    await waitFor(() => expect(comparison).toHaveBeenCalledTimes(1));

    expect(group).toHaveTextContent("MR new first");
    expect(group).not.toHaveTextContent("MR context 18");
    expect(
      within(group).queryByRole("button", { name: "Expand Up" }),
    ).toBeNull();
  });

  it("does not turn a silently omitted changed hunk into unchanged context", async () => {
    const original = fixture().diff;
    mount({
      fileDiff: {
        ...original,
        text: original.text.slice(0, original.text.indexOf("@@ -49")),
      },
    });
    const group = await screen.findByRole("group", { name: `Diff of ${PATH}` });
    await waitFor(() => expect(comparison).toHaveBeenCalledTimes(1));

    expect(group).toHaveTextContent("MR new first");
    expect(group).not.toHaveTextContent("MR context 22");
    expect(
      within(group).queryByRole("button", { name: "Expand Up" }),
    ).toBeNull();
  });

  it("keeps a real pending-comment edit mounted when context arrives", async () => {
    let resolvePair!: (pair: PrSnapshotComparison) => void;
    comparison.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePair = resolve;
        }),
    );
    mount({
      drafts: [
        {
          id: "context-draft",
          path: PATH,
          line: 20,
          side: "new",
          body: "Saved comment",
          createdAt: "2026-01-01T00:00:00Z",
        },
      ],
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Edit" }));
    const editor = screen.getByRole("textbox", {
      name: "Edit pending comment",
    });
    await user.clear(editor);
    await user.type(editor, "Unsaved review comment");

    await act(async () => resolvePair(fixture().pair));

    expect(screen.getByRole("textbox", { name: "Edit pending comment" })).toBe(
      editor,
    );
    expect(editor).toHaveValue("Unsaved review comment");
    expect(screen.queryByRole("button", { name: "Expand Up" })).toBeNull();
    expect(
      screen.getByRole("status", { name: "Nearby code" }),
    ).toHaveTextContent("Loading nearby code…");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await screen.findAllByRole("button", { name: "Expand Up" });
    expect(screen.queryByRole("status", { name: "Nearby code" })).toBeNull();
  });

  it("does not attach an old selection's late context to the next selected file", async () => {
    let resolveFirst!: (pair: PrSnapshotComparison) => void;
    const first = new Promise<PrSnapshotComparison>((resolve) => {
      resolveFirst = resolve;
    });
    const other = fixture(OTHER, OTHER, "NEXT");
    comparison.mockImplementation((_repo, _number, _head, path) =>
      path === PATH ? first : Promise.resolve(other.pair),
    );
    const view = mount();
    await waitFor(() =>
      expect(comparison).toHaveBeenCalledWith(REPO, 17, HEAD, PATH, "origin"),
    );

    view.update({ effectivePath: OTHER, fileDiff: other.diff });
    await act(async () => resolveFirst(fixture().pair));
    const group = await screen.findByRole("group", {
      name: `Diff of ${OTHER}`,
    });
    const leading = await within(group).findAllByRole("button", {
      name: "Expand Up",
    });
    await userEvent.click(leading[0]);

    expect(group).toHaveTextContent("NEXT context 18");
    expect(group).not.toHaveTextContent("MR context 18");
    expect(group).not.toHaveTextContent("MR old first");
    expect(comparison).toHaveBeenCalledTimes(2);
  });
});

describe("inline review discussions", () => {
  const people = ["lina", "mon", "ari", "joy"];
  function discussion(
    side: "old" | "new",
    path = PATH,
    isResolved = false,
  ): ReviewThreadOut {
    return {
      id: side,
      reviewId: "",
      path,
      line: 20,
      startLine: 0,
      side,
      isResolved,
      isOutdated: false,
      diffHunk: "",
      comments: people.map((author, i) => ({
        author,
        authorAvatarUrl: `https://gitlab.example.test/avatars/${author}.png`,
        state: "",
        body: `${side} note by ${author}`,
        date: "",
        id: `${side}-${i}`,
        url: "",
        viewerDidAuthor: false,
        isMinimized: false,
        minimizedReason: "",
        reviewId: "",
      })),
    };
  }

  it("uses avatars in the real line gutter without an extend row when collapsed, preserving state in Full file", async () => {
    const result = mount({ threads: [discussion("new")] });
    const toggle = await screen.findByRole(
      "button",
      { name: /Collapse discussion on new line 20: @lina, @mon, @ari, @joy/ },
      { timeout: 5000 },
    );
    expect(screen.getByText("new note by lina")).toBeVisible();
    expect(toggle.closest("tr.diff-line")).not.toBeNull();
    fireEvent.click(toggle);
    expect(
      await screen.findByRole("button", {
        name: /Expand discussion on new line 20/,
      }),
    ).toHaveTextContent("+1");
    await waitFor(() =>
      expect(
        result.container.querySelector("[data-diff-annotation]"),
      ).toBeNull(),
    );
    expect(screen.queryByText("new note by lina")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Full file" }));
    const inFull = await screen.findByRole(
      "button",
      { name: /Expand discussion on new line 20/ },
      { timeout: 5000 },
    );
    expect(inFull).toHaveAttribute("aria-expanded", "false");
    expect(inFull.closest("tr.diff-line")).not.toBeNull();
    fireEvent.click(inFull);
    expect(await screen.findByText("new note by lina")).toBeVisible();
    expect(screen.getByRole("button", { name: /@lina on/ })).toBeVisible();
  });

  it("anchors an old-side thread to its old path in the full comparison after a rename", async () => {
    const oldPath = "src/old-request.txt";
    const { pair, diff } = fixture(PATH, oldPath);
    comparison.mockResolvedValue(pair);
    mount(
      { fileDiff: diff, threads: [discussion("old", oldPath, true)] },
      "split",
    );
    await userEvent.click(screen.getByRole("button", { name: "Full file" }));
    const toggle = await screen.findByRole(
      "button",
      { name: /Expand discussion on old line 20/ },
      { timeout: 5000 },
    );
    expect(toggle.closest("tr.diff-line")?.textContent).toContain(
      "MR old first",
    );
    expect(
      screen.queryByRole("button", { name: /discussion on new line 20/ }),
    ).toBeNull();
    fireEvent.click(toggle);
    expect(await screen.findByText("old note by lina")).toBeVisible();
  });
});
