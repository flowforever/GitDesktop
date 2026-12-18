import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkDocumentBar } from "@/features/mywork/WorkDocumentBar";
import { LinkedIssuesField } from "@/features/pulls/LinkedIssuesField";
import { RemotePrView } from "@/features/pulls/RemotePrView";
import { ReviewDocumentPanels } from "@/features/review-windows/ReviewDocumentPanels";
import { attachmentDiscard, attachmentStage } from "@/lib/attachments/api";
import {
  forgeIssueList,
  forgeIssueView,
  forgePrApprovals,
  forgePrComment,
  forgePrDiff,
  forgePrEdit,
  forgePrMergeability,
  forgePrRequestChanges,
  forgePrSetDraft,
  forgePrView,
  forgeStatus,
  gitBranches,
} from "@/lib/git/api";
import { gitlabWorkMrStatuses } from "@/lib/git/api/gitlab-work";
import { repoOriginPath, validateRepo } from "@/lib/git/api/repo";
import { prDetailsOptions, useSetPrDraft } from "@/lib/git/queries";
import type {
  Branch,
  ForgeStatus,
  IssueInfo,
  PrDetails,
} from "@/lib/git/types";
import { dispatchAction } from "@/lib/hotkeys/handler-registry";
import { getJiraLink } from "@/lib/jira/store";
import { loadSettings } from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { useConfirm } from "@/lib/stores/confirm";
import { useUiStore } from "@/lib/stores/ui";
import { documentId } from "@/lib/stores/work-documents";

vi.mock("@tauri-apps/plugin-opener", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/plugin-opener")>()),
  openUrl: vi.fn(async () => undefined),
}));

const setWindowTitle = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@tauri-apps/api/window", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/window")>()),
  getCurrentWindow: () => ({ setTitle: setWindowTitle }),
}));

vi.mock("@/lib/settings/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/settings/api")>()),
  loadSettings: vi.fn(),
}));
vi.mock("@/lib/git/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/api")>()),
  forgeStatus: vi.fn(),
  forgeIssueList: vi.fn(),
  forgeIssueView: vi.fn(),
  forgePrView: vi.fn(),
  forgePrApprovals: vi.fn(),
  forgePrComment: vi.fn(),
  forgePrDiff: vi.fn(),
  forgePrRequestChanges: vi.fn(async () => undefined),
  forgePrEdit: vi.fn(),
  forgePrMergeability: vi.fn(async () => ({
    state: "mergeable",
    detail: null,
  })),
  forgePrSetDraft: vi.fn(async () => undefined),
  gitBranches: vi.fn(),
}));
vi.mock("@/lib/git/api/repo", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/api/repo")>()),
  repoOriginPath: vi.fn(),
  validateRepo: vi.fn(),
}));
// The generator is observed at its hook; a test drives its draft callback.
const generateFromDiff = vi.hoisted(() => vi.fn());
vi.mock("@/features/pulls/useGeneratePrDescription", () => ({
  useGeneratePrDescription: () => ({
    generate: vi.fn(),
    generateFromDiff,
    cancel: vi.fn(),
    generating: false,
    pickingLabels: false,
  }),
}));
// The close is observed at its hook: the state write itself is named only by
// the hook that re-files its row (scripts/remote-row-state-wiring.test.mjs).
const closePr = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@/lib/git/queries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/queries")>()),
  useClosePr: () => ({ mutateAsync: closePr, isPending: false }),
}));
// The gate's CLI probe is not under test: attaching stays open.
vi.mock("@/lib/attachments/use-attachment-support", () => ({
  useAttachmentSupport: () => null,
}));
vi.mock("@/lib/attachments/api", () => ({
  attachmentStage: vi.fn(),
  attachmentDiscard: vi.fn(async () => undefined),
}));
// The repo's Jira link drives the Bitbucket mention cluster: unlinked unless a
// test links one.
vi.mock("@/lib/jira/store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/jira/store")>()),
  getJiraLink: vi.fn(),
}));

vi.mock("@/lib/git/api/gitlab-work", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/api/gitlab-work")>()),
  gitlabWorkMrStatuses: vi.fn(async () => []),
}));

const REPO = "C:/repo";
const ATTACHING = "Wait for the image to finish attaching.";

// GitLab carries the forge-only Request changes control beside the comment
// box, Close and Reopen; GitHub's lives in the Review menu.
const GITLAB = {
  provider: "gitlab",
  installed: true,
  authenticated: true,
  repo: "owner/repo",
  host: "gitlab.com",
  login: "me",
  capabilities: {},
  implemented: {
    mrComment: true,
    mrState: true,
    mrApprove: true,
    mrRequestChanges: true,
  },
} as unknown as ForgeStatus;

function pr(): PrDetails {
  return {
    id: "PR_7",
    number: 7,
    title: "Merge request seven",
    body: "",
    author: "someone",
    authorAvatarUrl: "",
    state: "OPEN",
    isDraft: false,
    baseRefName: "main",
    headRefName: "feat",
    additions: 0,
    deletions: 0,
    url: "https://gitlab.com/owner/repo/-/merge_requests/7",
    commits: [],
    files: [],
    reviews: [],
    comments: [],
    checks: [],
    checksUnknown: false,
    checksTruncated: false,
    commentsUnknown: false,
    commentsTruncated: false,
    commitsUnknown: false,
    commitsTruncated: false,
    headSha: null,
    filesUnknown: false,
    filesTruncated: false,
    reviewersUnknown: false,
    labels: [],
    assignees: [],
    reviewers: [],
    completedReviewers: [],
    mergeCommitAllowed: null,
    squashMergeAllowed: null,
    rebaseMergeAllowed: null,
    stackMembers: [],
    stackUnknown: false,
    membersUnknown: false,
  } as unknown as PrDetails;
}

let SESSION = "";
let sessionSeq = 0x200;

function staged(n: number) {
  return {
    session: SESSION,
    name: `image-${n}.png`,
    mime: "image/png",
    size: 2,
    width: 1,
    height: 1,
  };
}

function deferred<T>() {
  let resolve: (v: T) => void = () => undefined;
  let reject: (e: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  setWindowTitle.mockClear();
  sessionSeq += 1;
  SESSION = sessionSeq.toString(16).padStart(32, "0");
  vi.mocked(loadSettings).mockResolvedValue(DEFAULT_SETTINGS);
  vi.mocked(forgeStatus).mockResolvedValue(GITLAB);
  vi.mocked(validateRepo).mockResolvedValue({ root: REPO, name: "repo" });
  vi.mocked(repoOriginPath).mockResolvedValue({
    provider: "gitlab",
    host: "gitlab.com",
    authority: "gitlab.com",
    path: "owner/repo",
  });
  vi.mocked(forgePrView).mockImplementation(async () => pr());
  vi.mocked(forgePrDiff).mockResolvedValue("");
  vi.mocked(forgePrApprovals).mockResolvedValue({
    viewerHasApproved: false,
    approvedBy: [],
    approvalsRequired: 0,
    approvalsLeft: 0,
    viewerRequestedChanges: false,
  });
  vi.mocked(forgePrComment).mockReset();
  closePr.mockClear();
  vi.mocked(forgePrRequestChanges).mockClear();
  vi.mocked(attachmentStage).mockReset();
  vi.mocked(attachmentDiscard).mockClear();
  vi.mocked(forgePrEdit).mockReset();
  // The open-issues page the chips resolve against: unread unless a test lists one.
  vi.mocked(forgeIssueList).mockReset();
  vi.mocked(forgeIssueList).mockRejectedValue(new Error("not listed"));
  vi.mocked(forgeIssueView).mockReset();
  vi.mocked(forgeIssueView).mockRejectedValue(new Error("not read"));
  vi.mocked(getJiraLink).mockResolvedValue(null);
  vi.mocked(gitBranches).mockResolvedValue(
    ["main", "next", "old"].map(
      (name) =>
        ({
          name,
          isCurrent: false,
          archived: false,
          keepLocal: false,
        }) as Branch,
    ),
  );
  generateFromDiff.mockReset();
  useConfirm.setState({ request: null, requestHold: null });
  useUiStore.setState({ repoPath: REPO });
  URL.createObjectURL = vi.fn(() => "blob:pr-1");
  URL.revokeObjectURL = vi.fn();
});

afterEach(cleanup);

function mount(options: { windowTitleSuffix?: string } = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <RemotePrView repoPath={REPO} number={7} {...options} />
    </QueryClientProvider>,
  );
  return client;
}

it.each(
  [
    { change: "new source head", retarget: false, sameHead: false },
    { change: "same-head retarget", retarget: true, sameHead: true },
    { change: "same-head updated base", retarget: false, sameHead: true },
  ].flatMap((scenario) =>
    [false, true].map((fitHeight) => ({ ...scenario, fitHeight })),
  ),
)(
  "keeps the Review tab and draft through $change (Fit file height: $fitHeight)",
  async ({ retarget, sameHead, fitHeight }) => {
    const storeBefore = useUiStore.getState();
    const doc = {
      host: "gitlab.com",
      repoFullName: "owner/repo",
      number: 7,
      title: pr().title,
      repoPath: REPO,
      repoName: "repo",
      url: pr().url,
    };
    const id = documentId(doc);
    const headA = "a".repeat(40);
    const headB = sameHead ? headA : "b".repeat(40);
    const refsA = {
      baseSha: "1".repeat(40),
      startSha: "2".repeat(40),
      headSha: headA,
    };
    const refsB = {
      baseSha: "3".repeat(40),
      startSha: "4".repeat(40),
      headSha: headB,
    };
    const targetB = retarget ? "release" : "main";
    const path = "src/quiet-refresh.ts";
    const files = [{ path, additions: 1, deletions: 0 }];
    const nextPath = "src/quiet-refresh-next.ts";
    const nextFiles = [{ ...files[0], path: nextPath }];
    const patch = (name: string) =>
      `diff --git a/${name} b/${name}\n--- a/${name}\n+++ b/${name}\n@@ -0,0 +1 @@\n+content\n`;
    const nextDiff = deferred<string>();
    const server = deferred<PrDetails>();
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    const renderTabs = (focused: string | null) => (
      <QueryClientProvider client={client}>
        <ReviewDocumentPanels focused={focused} moving={null} />
      </QueryClientProvider>
    );
    const detailKey = prDetailsOptions(REPO, 7, "origin").queryKey;
    vi.mocked(forgePrView).mockResolvedValue({
      ...pr(),
      body: "Original overview",
      headSha: headA,
      gitlabDiffRefs: refsA,
      files,
    });
    vi.mocked(forgePrDiff).mockImplementation(
      (_repo, _number, _lens, comparison) =>
        comparison?.refs?.baseSha === refsB.baseSha
          ? nextDiff.promise
          : Promise.resolve(patch(path)),
    );

    try {
      useUiStore.setState({
        view: "repo",
        repoPath: REPO,
        repoTab: "pulls",
        selectedPr: { kind: "remote", id: "7" },
        workDocuments: { documents: [doc], activeId: id },
      });
      const view = render(renderTabs(id));
      await screen.findByText("Original overview");
      await waitFor(() =>
        expect(forgePrDiff).toHaveBeenCalledWith(REPO, 7, "origin", {
          headSha: headA,
          targetBranch: "main",
          refs: refsA,
        }),
      );
      const originalPanel = screen.getByRole("tabpanel");
      const originalComposer = box();
      fireEvent.change(originalComposer, {
        target: { value: "Unsent feedback" },
      });

      // Hidden tabs keep their pane and data even after inactive caches expire.
      view.rerender(renderTabs(null));
      expect(originalComposer).not.toBeVisible();
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      vi.mocked(forgePrView).mockReturnValue(server.promise);
      await act(async () => {
        await client.invalidateQueries({
          queryKey: detailKey,
          exact: true,
          refetchType: "none",
        });
      });
      view.rerender(renderTabs(id));
      expect(screen.getByRole("tabpanel")).toBe(originalPanel);
      expect(box()).toBe(originalComposer);
      expect(box()).toHaveValue("Unsent feedback");
      expect(screen.getByText("Original overview")).toBeVisible();
      const refreshing = await screen.findByRole("status", {
        name: "Refreshing review",
      });
      expect(refreshing).toBeVisible();

      await act(async () =>
        server.resolve({
          ...pr(),
          body: "Updated same revision",
          headSha: headA,
          gitlabDiffRefs: refsA,
          files,
        }),
      );
      await screen.findByText("Updated same revision");
      expect(
        screen.queryByRole("status", { name: "Refreshing review" }),
      ).toBeNull();

      vi.mocked(forgePrView).mockRejectedValueOnce(
        new Error("network unavailable"),
      );
      await act(async () => {
        await client.refetchQueries({ queryKey: detailKey, exact: true });
      });
      expect(
        await screen.findByRole("button", { name: "Retry refresh" }),
      ).toBeVisible();
      expect(box()).toBe(originalComposer);
      expect(screen.getByText("Updated same revision")).toBeVisible();

      fireEvent.click(button("Changes (1)"));
      const heightSwitch = await screen.findByRole("switch", {
        name: "Fit file height",
      });
      if ((heightSwitch.getAttribute("aria-checked") === "true") !== fitHeight)
        fireEvent.click(heightSwitch);
      const paneName = fitHeight ? "Continuous file changes" : "File changes";
      const changedPane = await screen.findByRole("region", {
        name: paneName,
      });
      const fileCard = (name: string) =>
        originalPanel.querySelector(`[data-review-flow-path="${name}"]`);
      await waitFor(() => expect(fileCard(path)).toBeVisible());
      changedPane.scrollTop = 42;

      if (retarget) {
        act(() =>
          client.setQueryData(detailKey, {
            ...pr(),
            baseRefName: targetB,
            headSha: headB,
            files: nextFiles,
          }),
        );
        expect(
          await screen.findByRole("button", { name: "Retry refresh" }),
        ).toBeVisible();
        expect(
          screen.queryByRole("button", { name: "Load new changes" }),
        ).toBeNull();
        expect(fileCard(path)).toBeVisible();
      }
      act(() =>
        client.setQueryData(detailKey, {
          ...pr(),
          body: "New revision overview",
          headSha: headB,
          baseRefName: targetB,
          gitlabDiffRefs: refsB,
          files: nextFiles,
        }),
      );
      await waitFor(() =>
        expect(forgePrDiff).toHaveBeenCalledWith(REPO, 7, "origin", {
          headSha: headB,
          targetBranch: targetB,
          refs: refsB,
        }),
      );
      expect(screen.queryByText("New revision overview")).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Load new changes" }),
      ).toBeNull();

      expect(fileCard(path)).toBeVisible();
      expect(screen.getByRole("region", { name: paneName })).toBe(changedPane);
      expect(changedPane.scrollTop).toBe(42);
      await act(async () => nextDiff.resolve(patch(nextPath)));
      expect(fileCard(path)).toBeVisible();
      expect(fileCard(nextPath)).toBeNull();
      fireEvent.click(
        await screen.findByRole("button", { name: "Load new changes" }),
      );
      await waitFor(() => expect(fileCard(nextPath)).toBeVisible());
      fireEvent.click(button("Conversation (0)"));
      await screen.findByText("New revision overview");
      expect(screen.getByRole("tabpanel")).toBe(originalPanel);
      expect(box()).toBe(originalComposer);
      expect(box()).toHaveValue("Unsent feedback");
    } finally {
      cleanup();
      useUiStore.setState(storeBefore);
      client.clear();
    }
  },
);

it("opens a link clicked in an actual MR description in its own Review tab", async () => {
  const before = useUiStore.getState();
  const next = {
    ...pr(),
    id: "PR_8",
    number: 8,
    title: "Linked merge request",
    url: "https://gitlab.com/owner/repo/-/merge_requests/8",
  };
  vi.mocked(forgePrView).mockImplementation(async (_repo, number) =>
    number === 8 ? next : { ...pr(), body: "Related review: !8" },
  );
  try {
    act(() =>
      before.openPr({
        kind: "remote",
        ref: "7",
        repoPath: REPO,
        repoName: "repo",
        section: "conversation",
        document: {
          host: "gitlab.com",
          repoFullName: "owner/repo",
          number: 7,
          title: pr().title,
          repoPath: REPO,
          repoName: "repo",
          url: pr().url,
        },
      }),
    );
    mount();
    render(<WorkDocumentBar />);
    await userEvent
      .setup()
      .click(await screen.findByRole("link", { name: "!8" }));
    const targetTab = await screen.findByRole("tab", {
      name: /Linked merge request/,
    });
    expect(targetTab).toHaveAttribute("aria-selected", "true");
    expect(
      screen.getByRole("tab", { name: /Merge request seven/ }),
    ).toBeVisible();
    expect(useUiStore.getState().workDocuments.repositories ?? []).toHaveLength(
      0,
    );
  } finally {
    act(() => useUiStore.setState(before, true));
  }
});

const box = () =>
  screen.getByRole("textbox", {
    name: "Leave a comment",
  }) as HTMLTextAreaElement;
const button = (name: string | RegExp) => screen.getByRole("button", { name });

const statusSaysAttaching = () =>
  screen.getAllByRole("status").some((s) => s.textContent === ATTACHING);

const editBox = () =>
  screen.getByRole("textbox", { name: "Description" }) as HTMLTextAreaElement;
const reasonOf = (el: Element) =>
  (el.getAttribute("aria-describedby")?.split(" ") ?? [])
    .map((id) => document.getElementById(id)?.textContent)
    .join(" ");

/** Mounts PR 7 and opens its Edit dialog. */
async function openPrEdit(extra: Record<string, boolean> = {}) {
  const implemented = (GITLAB as unknown as { implemented: object })
    .implemented;
  vi.mocked(forgeStatus).mockResolvedValue({
    ...GITLAB,
    implemented: { ...implemented, mrEdit: true, ...extra },
  } as unknown as ForgeStatus);
  const client = mount();
  await screen.findByText("Merge request seven", undefined, { timeout: 3000 });
  fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
  await waitFor(() => expect(editBox()).toBeInTheDocument());
  return client;
}

describe("RemotePrView LGTM comment shortcut", () => {
  it("posts a plain comment when empty, without submitting an approval", async () => {
    const response = deferred<never>();
    vi.mocked(forgePrComment).mockReturnValue(response.promise);
    mount();
    const lgtm = await screen.findByRole("button", { name: "LGTM" });
    fireEvent.click(lgtm);
    await waitFor(() => expect(forgePrComment).toHaveBeenCalledOnce());
    expect(vi.mocked(forgePrComment).mock.calls[0]).toContain("LGTM");
    expect(box()).toHaveValue("");
    expect(vi.mocked(forgePrRequestChanges)).not.toHaveBeenCalled();
    await act(async () => response.reject(new Error("retry")));
    await waitFor(() => expect(box()).toHaveValue("LGTM"));
  });

  it("appends to an existing draft without posting it", async () => {
    mount();
    const lgtm = await screen.findByRole("button", { name: "LGTM" });
    box().scrollIntoView = vi.fn();
    fireEvent.change(box(), { target: { value: "Reviewed the tests.\n" } });
    fireEvent.click(lgtm);
    expect(box()).toHaveValue("Reviewed the tests.\nLGTM");
    expect(box()).toHaveFocus();
    expect(forgePrComment).not.toHaveBeenCalled();
  });
});

describe("RemotePrView MR-wide search", () => {
  it("starts with page search and switches scope without losing the query", async () => {
    const before = useUiStore.getState();
    const first = "src/first.ts";
    const second = "src/second.ts";
    vi.mocked(forgePrView).mockResolvedValue({
      ...pr(),
      headSha: "1".repeat(40),
      files: [first, second].map((path) => ({
        path,
        additions: 1,
        deletions: 0,
      })),
    });
    vi.mocked(forgePrDiff).mockResolvedValue(
      [first, second]
        .map(
          (path) =>
            `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -0,0 +1 @@\n+global-review-needle\n`,
        )
        .join(""),
    );
    try {
      useUiStore.setState({
        repoTab: "pulls",
        selectedPr: { kind: "remote", id: "7" },
      });
      mount();
      const user = userEvent.setup();
      await screen.findByRole("heading", { name: /Merge request seven/ });
      const nav = within(
        screen.getByRole("navigation", { name: "Review sections" }),
      );
      await user.click(nav.getByRole("button", { name: /^Changes/ }));
      const trigger = nav.getByRole("button", {
        name: "Find in review section",
      });
      expect(
        nav.queryByRole("button", { name: "Search MR changes" }),
      ).toBeNull();
      await user.click(trigger);
      const page = await screen.findByRole("search", {
        name: "Diff text search",
      });
      await user.type(
        within(page).getByRole("searchbox"),
        "global-review-needle",
      );
      await user.click(
        within(page).getByRole("button", { name: "Search entire MR" }),
      );
      const modal = await screen.findByRole("dialog", {
        name: "Search MR changes",
      });
      expect(within(modal).getByRole("searchbox")).toHaveValue(
        "global-review-needle",
      );
      expect(
        await within(modal).findByText("2 matching lines in 2 files"),
      ).toBeVisible();
      await user.click(
        within(modal).getByRole("button", {
          name: "Back to current page search",
        }),
      );
      const returned = await screen.findByRole("search", {
        name: "Diff text search",
      });
      expect(within(returned).getByRole("searchbox")).toHaveValue(
        "global-review-needle",
      );
      await user.click(nav.getByRole("button", { name: /^Commits/ }));
      expect(trigger).toBeVisible();
      act(() => {
        expect(dispatchAction("search-pr-changes")).toBe(true);
      });
      expect(
        await screen.findByRole("dialog", { name: "Search MR changes" }),
      ).toBeVisible();
    } finally {
      useUiStore.setState(before, true);
    }
  });
});

describe("RemotePrView header disclosure", () => {
  it("distinguishes my review from unmet approval requirements in MR Detail", async () => {
    vi.mocked(gitlabWorkMrStatuses).mockResolvedValueOnce([
      {
        url: pr().url,
        pipelineStatus: "success",
        approved: false,
        myReview: "lgtm",
      },
    ]);
    mount();
    const badge = await screen.findByText("Reviewed by me");
    const heading = screen.getByRole("heading", {
      name: /Merge request seven/,
    });
    const header = heading.closest("header")!;
    expect(header.querySelector(".review-workbench-crumb")).toContainElement(
      badge,
    );
    expect(
      within(header).getByTitle("Approval requirements: Not met"),
    ).toBeVisible();
    expect(gitlabWorkMrStatuses).toHaveBeenCalledWith([pr().url]);
  });

  it("opens the explicit MR Link toolbar button in the browser", async () => {
    vi.mocked(openUrl).mockClear();
    mount();
    const link = await screen.findByRole("button", { name: "MR Link" });
    fireEvent.click(link);
    expect(openUrl).toHaveBeenCalledExactlyOnceWith(pr().url);
  });

  it("copies the full MR URL without opening the browser", async () => {
    const user = userEvent.setup();
    vi.mocked(openUrl).mockClear();
    mount();
    await user.click(
      await screen.findByRole("button", { name: "Copy MR Link" }),
    );
    await waitFor(async () => {
      expect(await navigator.clipboard.readText()).toBe(pr().url);
    });
    expect(openUrl).not.toHaveBeenCalled();
  });

  it("does not label a partial file list as the total number of changes", async () => {
    vi.mocked(forgePrView).mockResolvedValue({
      ...pr(),
      files: [{ path: "src/visible.ts", additions: 1, deletions: 0 }],
      filesTruncated: true,
    });
    mount();
    const changes = await screen.findByRole("button", { name: "Changes" });
    expect(changes).toBeVisible();
    expect(changes.querySelector(".review-workbench-tab-count")).toBeNull();
  });

  it("keeps one compact navigation and moves request actions to Conversation", async () => {
    useUiStore.setState({
      repoTab: "pulls",
      selectedPr: { kind: "remote", id: "7" },
    });
    const client = mount({ windowTitleSuffix: "GitDesktop (Dev)" });
    await waitFor(() =>
      expect(setWindowTitle).toHaveBeenLastCalledWith(
        "open · Merge request seven #7 — GitDesktop (Dev)",
      ),
    );
    const heading = screen.getByRole("heading", {
      name: /Merge request seven/,
    });
    expect(heading).toBeVisible();
    const header = heading.closest("header")!;
    const row = header.querySelector(".review-workbench-heading-toolbar")!;
    const navigation = screen.getByRole("navigation", {
      name: "Review sections",
    });
    const actions = screen.getByRole("group", { name: "MR actions" });
    for (const name of [
      "Conversation (0)",
      "Commits (0)",
      "Changes (0)",
      "Review",
    ]) {
      expect(navigation).toContainElement(button(name));
      expect(button(name)).toHaveTextContent(name.replace(/ \(0\)$/, ""));
      expect(header).not.toContainElement(button(name));
    }
    const changes = button("Changes (0)");
    expect(changes).toHaveAttribute("aria-pressed", "false");
    expect(
      changes.querySelector(".review-workbench-tab-count"),
    ).toHaveTextContent(/^0$/);
    expect(changes.parentElement).toBe(
      button("Conversation (0)").parentElement,
    );
    expect(changes.parentElement).not.toContainElement(button("MR Link"));
    expect(navigation).toContainElement(button("MR Link"));
    expect(navigation).toContainElement(button("Copy MR Link"));
    const openLocally = within(navigation).getByRole("button", {
      name: "Open locally",
    });
    expect(openLocally.nextElementSibling).toContainElement(button("MR Link"));
    const metadata = navigation.nextElementSibling as HTMLElement;
    expect(metadata).toHaveClass("review-workbench-nav-meta");
    expect(metadata).toHaveTextContent("@someone");
    expect(metadata).toHaveTextContent("feat");
    expect(metadata).toHaveTextContent("main");
    for (const name of ["Copy source branch name", "Copy target branch name"]) {
      expect(within(metadata).getByRole("button", { name })).toBeVisible();
      expect(within(navigation).queryByRole("button", { name })).toBeNull();
    }
    const scroller = header.closest('[data-slot="scroll-area-viewport"]');
    expect(scroller).not.toBeNull();
    expect(actions.closest('[data-slot="scroll-area-viewport"]')).toBe(
      scroller,
    );
    expect(scroller).not.toContainElement(navigation);
    expect(scroller).toContainElement(
      screen.getByRole("button", { name: "Description actions" }),
    );
    expect(navigation).toContainElement(button("Expand MR chat"));
    expect(screen.getByRole("group", { name: "MR chat pane" })).toHaveStyle({
      width: "0px",
    });
    expect(row).toContainElement(button("Close"));
    expect(row).toContainElement(actions);
    expect(navigation).toContainElement(button("MR Link"));
    expect(screen.queryByRole("button", { name: "GitLab" })).toBeNull();
    expect(heading).toHaveTextContent(/^Merge request seven$/);
    expect(header).toHaveTextContent("owner / repo");
    expect(header).toHaveTextContent("!7");
    const stateBadge = header.querySelector<HTMLElement>(
      ".review-workbench-badge",
    );
    expect(stateBadge).toBeVisible();
    expect(stateBadge).toHaveTextContent("Open");
    expect(row).not.toContainElement(stateBadge);
    fireEvent.click(button("Changes (0)"));
    expect(button("Changes (0)")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("navigation", { name: "Review sections" })).toBe(
      navigation,
    );
    expect(heading).not.toBeInTheDocument();
    expect(actions).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /show .* details|focus mode/i }),
    ).not.toBeInTheDocument();
    fireEvent.click(button("Commits (0)"));
    expect(button("Commits (0)")).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.queryByRole("group", { name: "MR actions" }),
    ).not.toBeInTheDocument();
    fireEvent.click(button("Conversation (0)"));
    expect(screen.getByRole("group", { name: "Assignees" })).toBeVisible();

    act(() =>
      client.setQueryData(prDetailsOptions(REPO, 7, "origin").queryKey, {
        ...pr(),
        title: "Renamed request",
        state: "CLOSED",
        isDraft: true,
      }),
    );
    await waitFor(() =>
      expect(setWindowTitle).toHaveBeenLastCalledWith(
        "closed · Renamed request #7 — GitDesktop (Dev)",
      ),
    );
    expect(screen.getByRole("group", { name: "MR actions" })).toContainElement(
      button("Reopen"),
    );
  });

  it("keeps the same right chat dock and Conversation viewport across section and metadata changes", async () => {
    useUiStore.setState({
      repoTab: "pulls",
      selectedPr: { kind: "remote", id: "7" },
    });
    mount();
    const chat = await screen.findByRole("group", { name: "MR chat pane" });
    const composer = box();
    const viewport = chat.previousElementSibling?.querySelector<HTMLElement>(
      '[data-slot="scroll-area-viewport"]',
    );
    expect(viewport).not.toBeNull();
    if (viewport) viewport.scrollTop = 120;
    expect(screen.getByRole("group", { name: "MR chat pane" })).toBe(chat);
    fireEvent.click(button("Changes (0)"));
    expect(screen.getByRole("group", { name: "MR chat pane" })).toBe(chat);
    expect(composer).not.toBeVisible();
    fireEvent.click(button("Conversation (0)"));
    expect(box()).toBe(composer);
    expect(
      chat.previousElementSibling?.querySelector(
        '[data-slot="scroll-area-viewport"]',
      ),
    ).toBe(viewport);
    expect(viewport?.scrollTop).toBe(120);
    expect(screen.getByRole("group", { name: "Assignees" })).toBeVisible();
  });

  it("keeps standalone section controls in the top row during loading", async () => {
    const pending = deferred<PrDetails>();
    vi.mocked(forgePrView).mockReturnValueOnce(pending.promise);
    useUiStore.setState({
      repoTab: "pulls",
      selectedPr: { kind: "remote", id: "7" },
    });
    mount({ windowTitleSuffix: "GitDesktop (Dev)" });
    const tab = await screen.findByRole("button", { name: "Conversation" });
    const row = screen.getByRole("navigation", { name: "Review sections" });
    expect(row).toContainElement(tab);
    expect(within(row).getAllByRole("button")).toHaveLength(4);
    expect(tab).toBeDisabled();
    expect(tab).toHaveTextContent("Conversation");
    expect(row.querySelector('[data-slot="badge"]')).toBeNull();
    await waitFor(() =>
      expect(setWindowTitle).toHaveBeenCalledWith(
        "merge request #7 — GitDesktop (Dev)",
      ),
    );
    await act(async () => pending.resolve(pr()));
    await waitFor(() =>
      expect(setWindowTitle).toHaveBeenLastCalledWith(
        "open · Merge request seven #7 — GitDesktop (Dev)",
      ),
    );
  });

  it("places draft, close and merge controls in the Conversation action strip", async () => {
    vi.mocked(forgeStatus).mockResolvedValue({
      ...GITLAB,
      implemented: {
        ...GITLAB.implemented,
        mrMerge: true,
        mrDraftToggle: true,
      },
    } as ForgeStatus);
    mount();
    const heading = await screen.findByRole("heading", {
      name: /Merge request seven/,
    });
    const header = heading.closest("header")!;
    const actions = screen.getByRole("group", { name: "MR actions" });
    for (const name of ["Convert to draft", "Close", "Merge"]) {
      const control = button(name);
      expect(actions).toContainElement(control);
      expect(header).toContainElement(control);
    }
    expect(header).not.toContainElement(button("MR Link"));
    expect(screen.queryByRole("button", { name: "GitLab" })).toBeNull();
    expect(actions).not.toContainElement(button("Find in review section"));
    expect(
      screen.getByRole("navigation", { name: "Review sections" }),
    ).toContainElement(button("Find in review section"));
  });

  it("hides the clean banner and still warns when the next check finds conflicts", async () => {
    vi.mocked(forgePrMergeability).mockResolvedValueOnce({
      state: "mergeable",
      detail: null,
    });
    const client = mount();
    await screen.findByRole("heading", { name: "Merge request seven" });
    await waitFor(() =>
      expect(
        screen.queryByText(/Checking for conflicts/),
      ).not.toBeInTheDocument(),
    );
    expect(screen.queryByText(/No conflicts with/)).not.toBeInTheDocument();
    vi.mocked(forgePrMergeability).mockResolvedValueOnce({
      state: "conflicting",
      detail: null,
    });
    await act(() =>
      client.refetchQueries({
        predicate: (q) => q.queryKey.at(-1) === "mergeability",
      }),
    );
    expect(await screen.findByText(/has conflicts with/)).toBeVisible();
  });

  it("puts the merge blocker ahead of the metadata even when CI passed", async () => {
    vi.mocked(forgePrView).mockResolvedValue({
      ...pr(),
      labels: [{ id: "", name: "Team", color: "553399" }],
      checks: [{ name: "CI build", status: "success" }],
    });
    vi.mocked(forgePrMergeability).mockResolvedValueOnce({
      state: "mergeable",
      detail: "discussions_not_resolved",
    });
    mount();
    const heading = await screen.findByRole("heading", {
      name: "Merge request seven",
    });
    const header = heading.closest("header")!;
    const blocked = await within(header).findByText("Merge blocked");
    expect(blocked.closest(".review-workbench-blocked")).toHaveTextContent(
      "all discussions must be resolved first",
    );
    const metadata = within(header).getByRole("group", { name: "Labels" });
    expect(
      blocked.compareDocumentPosition(metadata) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      within(metadata).getByText("Team").closest("[data-slot=badge]"),
    ).toHaveClass("rounded-[4px]");
    expect(
      screen.getByRole("group", { name: "Pipeline Status" }),
    ).toHaveTextContent("1 passed");
  });

  it("keeps the reopen action in the Conversation action strip of a closed MR", async () => {
    vi.mocked(forgePrView).mockResolvedValue({ ...pr(), state: "CLOSED" });
    mount();
    const heading = await screen.findByRole("heading", {
      name: /Merge request seven/,
    });
    expect(screen.getByRole("group", { name: "MR actions" })).toContainElement(
      button("Reopen"),
    );
    expect(heading.closest("header")).toContainElement(button("Reopen"));
  });

  it("keeps the compact title controls in place while the MR is loading", async () => {
    const pending = deferred<PrDetails>();
    vi.mocked(forgePrView).mockReturnValueOnce(pending.promise);
    mount();

    await screen.findByRole("navigation", { name: "Review sections" });
    expect(
      screen.queryByRole("button", { name: "Show merge request details" }),
    ).not.toBeInTheDocument();
    await act(async () => pending.resolve(pr()));
    await screen.findByText("Merge request seven");
    expect(screen.getByRole("group", { name: "Assignees" })).toBeVisible();
  });

  it("keeps the same stack expanded but starts another stack collapsed", async () => {
    const members = [7, 8].map((number, index) => ({
      number,
      title: `Stack member ${number}`,
      state: "open",
      position: index + 1,
      headRefName: `feat-${number}`,
      baseRefName: "main",
    }));
    const detailsFor = (number: number): PrDetails => ({
      ...pr(),
      number,
      title: `Merge request ${number}`,
      stack:
        number === 10
          ? null
          : {
              id: number === 9 ? "other-stack" : "shared-stack",
              position: 1,
              size: 2,
            },
      stackMembers: members,
    });
    vi.mocked(forgePrView).mockImplementation(async (_repo, number) =>
      detailsFor(number),
    );
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    for (const number of [7, 8, 9, 10]) {
      client.setQueryData(
        prDetailsOptions(REPO, number, "origin").queryKey,
        detailsFor(number),
      );
    }
    const tree = (number: number) => (
      <QueryClientProvider client={client}>
        <RemotePrView repoPath={REPO} number={number} />
      </QueryClientProvider>
    );
    const view = render(tree(7));
    const title = await screen.findByText("Merge request 7");
    const scroll = title.closest<HTMLElement>(
      '[data-slot="scroll-area-viewport"]',
    )!;
    scroll.scrollTop = 120;
    fireEvent.click(button("Show stack members"));
    view.rerender(tree(8));
    await screen.findByText("Merge request 8");
    expect(scroll.scrollTop).toBe(0);
    expect(button("Hide stack members")).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    view.rerender(tree(9));
    await screen.findByText("Merge request 9");
    expect(button("Show stack members")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    fireEvent.click(button("Show stack members"));
    view.rerender(tree(10));
    await screen.findByText("Merge request 10");
    view.rerender(tree(9));
    await screen.findByText("Merge request 9");
    expect(button("Show stack members")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("opens a clicked stack member in another MR tab and reuses that tab", async () => {
    const user = userEvent.setup();
    const saved = useUiStore.getState();
    const original = {
      host: "gitlab.com",
      repoFullName: "owner/repo",
      number: 7,
      title: "Merge request seven",
      repoPath: REPO,
      repoName: "repo",
    };
    vi.mocked(forgePrView).mockResolvedValue({
      ...pr(),
      stack: { id: "mr-7", position: 1, size: 2 },
      stackMembers: [
        {
          number: 7,
          title: "Merge request seven",
          state: "open",
          position: 1,
          headRefName: "feat",
          baseRefName: "main",
        },
        {
          number: 8,
          title: "Next stack member",
          state: "open",
          position: 2,
          headRefName: "next",
          baseRefName: "feat",
        },
      ],
    });
    try {
      act(() => {
        useUiStore.getState().openPr({
          kind: "remote",
          ref: "7",
          repoPath: REPO,
          repoName: "repo",
          section: "conversation",
          document: original,
        });
      });
      mount();
      await screen.findByRole("heading", { name: /Merge request seven/ });
      render(<WorkDocumentBar />);
      await user.click(button("Show stack members"));
      await user.click(button(/#8.*Next stack member/));
      await waitFor(() =>
        expect(
          screen.getByRole("tab", { name: /Next stack member/ }),
        ).toHaveAttribute("aria-selected", "true"),
      );
      expect(
        screen.getByRole("tab", { name: /Merge request seven/ }),
      ).toBeVisible();
      expect(useUiStore.getState().workDocuments.documents).toHaveLength(2);
      await act(async () =>
        useUiStore
          .getState()
          .activateWorkDocument(
            JSON.stringify(["gitlab.com", "owner/repo", 7]),
          ),
      );
      await user.click(button(/#8.*Next stack member/));
      await waitFor(() =>
        expect(useUiStore.getState().selectedPr?.id).toBe("8"),
      );
      expect(useUiStore.getState().workDocuments.documents).toHaveLength(2);
    } finally {
      act(() => useUiStore.setState(saved, true));
    }
  });

  it("opens checks from the standalone pipeline status row", async () => {
    vi.mocked(forgePrView).mockResolvedValue({
      ...pr(),
      checks: [{ name: "CI build", status: "success" }],
    });
    mount();
    await screen.findByRole("heading", { name: "Merge request seven" });
    const pipeline = screen.getByRole("group", { name: "Pipeline Status" });
    const disclosure = within(pipeline).getByRole("button", {
      name: /Pipeline Status/,
    });
    expect(disclosure).toHaveTextContent("1 passed");
    expect(disclosure).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(disclosure);
    expect(disclosure).toHaveAttribute("aria-expanded", "true");
    expect(within(pipeline).getByText("CI build")).toBeVisible();
  });

  it("keeps metadata visible and updates it when a different MR loads", async () => {
    vi.mocked(forgePrView).mockImplementation(async (_repo, number) => ({
      ...pr(),
      number,
      title: `Merge request ${number}`,
    }));
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const tree = (number: number) => (
      <QueryClientProvider client={client}>
        <RemotePrView repoPath={REPO} number={number} />
      </QueryClientProvider>
    );
    const view = render(tree(7));
    await screen.findByText("Merge request 7");
    expect(screen.getByRole("group", { name: "Assignees" })).toBeVisible();
    expect(
      screen.queryByRole("button", {
        name: /(?:show|hide) merge request details/i,
      }),
    ).not.toBeInTheDocument();
    view.rerender(tree(8));
    const title = await screen.findByText("Merge request 8");
    const overview = within(title.closest("header")!);
    const fields = overview
      .getByRole("group", { name: "Assignees" })
      .closest<HTMLElement>(".review-workbench-summary-fields")!;
    expect(
      within(fields)
        .getAllByRole("group")
        .map((group) => group.getAttribute("aria-label")),
    ).toEqual(["Assignees", "Reviewers", "Labels"]);
    const pipeline = screen.getByRole("group", { name: "Pipeline Status" });
    expect(pipeline).toBeVisible();
    expect(within(pipeline).getByText("No checks")).toBeVisible();
    expect(overview.queryByText("Pipeline Status")).not.toBeInTheDocument();
    expect(overview.getByRole("group", { name: "Assignees" })).toBeVisible();
    expect(
      overview.getByRole("button", { name: "Copy source branch name" }),
    ).toBeVisible();
    expect(
      overview.getByRole("button", { name: "Copy target branch name" }),
    ).toBeVisible();
    expect(button("Conversation (0)")).toBeVisible();
    expect(button("Changes (0)")).toBeVisible();
  });
});

describe("RemotePrView edit attachments", () => {
  it("holds Generate only while a save carrying images is pending (AC30)", async () => {
    vi.mocked(attachmentStage).mockImplementation(async () => staged(1));
    await openPrEdit();
    // Control: before any save Generate is live.
    expect(button("Generate")).not.toHaveAttribute("aria-disabled", "true");
    // A save with no image leaves it live (the recorded owner decision).
    const plain = deferred<{ failedAttachments: string[] }>();
    vi.mocked(forgePrEdit).mockReturnValueOnce(plain.promise);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(forgePrEdit).toHaveBeenCalledTimes(1));
    expect(vi.mocked(forgePrEdit).mock.calls[0][6]).toBeUndefined();
    expect(button("Generate")).not.toHaveAttribute("aria-disabled", "true");
    await act(async () => plain.reject(new Error("refused")));
    await waitFor(() => expect(button("Save")).not.toBeDisabled());

    fireEvent.paste(editBox(), {
      clipboardData: {
        files: [
          new File([new Uint8Array([1])], "a.png", { type: "image/png" }),
        ],
        types: ["Files"],
        getData: () => "",
      },
    });
    await waitFor(() => expect(editBox().value).toContain("](image-1.png)"));
    const save = deferred<{ failedAttachments: string[] }>();
    vi.mocked(forgePrEdit).mockReturnValueOnce(save.promise);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(forgePrEdit).toHaveBeenCalledTimes(2));
    expect(vi.mocked(forgePrEdit).mock.calls[1][6]).toEqual({
      session: SESSION,
      names: ["image-1.png"],
    });
    await waitFor(() =>
      expect(button("Generate")).toHaveAttribute("aria-disabled", "true"),
    );
    expect(reasonOf(button("Generate"))).toBe("Applying this change…");
    await act(async () => save.resolve({ failedAttachments: [] }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  const BODY_DROPPED =
    "The description wasn't saved because image-1.png didn't upload. Your other changes were saved. Save again to retry.";
  const PARTIAL_LINE =
    "Saved, but image-1.png didn't upload. It's still attached here. Save again to add it.";
  const titleBox = () => screen.getByRole("textbox", { name: "Title" });
  const baseArg = (call: number) => vi.mocked(forgePrEdit).mock.calls[call][5];
  const politeLine = () =>
    screen.getByRole("dialog").querySelector("form > span[aria-live='polite']")
      ?.textContent ?? null;

  async function pasteImage() {
    fireEvent.paste(editBox(), {
      clipboardData: {
        files: [
          new File([new Uint8Array([1])], "a.png", { type: "image/png" }),
        ],
        types: ["Files"],
        getData: () => "",
      },
    });
    await waitFor(() => expect(editBox().value).toContain("](image-1.png)"));
  }

  async function pickBase(
    user: ReturnType<typeof userEvent.setup>,
    name: string,
  ) {
    await user.click(screen.getByRole("combobox", { name: "Base branch" }));
    await user.click(
      await screen.findByRole("option", { name: new RegExp(`^${name}`) }),
    );
  }

  /** The generate binding, pressed with focus on the Title. */
  async function generateChord() {
    act(() => titleBox().focus());
    await userEvent.keyboard("{Control>}g{/Control}");
    await act(async () => undefined);
  }

  it("sends a base a partial save applied only after a new pick (AC21)", async () => {
    vi.mocked(attachmentStage).mockImplementation(async () => staged(1));
    const user = userEvent.setup();
    await openPrEdit();
    await pickBase(user, "next");
    await pasteImage();
    vi.mocked(forgePrEdit).mockResolvedValueOnce({
      failedAttachments: ["image-1.png"],
      body: "x ![image](image-1.png)",
    } as never);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(forgePrEdit).toHaveBeenCalledTimes(1));
    expect(baseArg(0)).toBe("next");
    await waitFor(() => expect(politeLine()).toBe(PARTIAL_LINE));
    vi.mocked(forgePrEdit).mockRejectedValueOnce(new Error("refused"));
    fireEvent.click(button("Save"));
    await waitFor(() => expect(forgePrEdit).toHaveBeenCalledTimes(2));
    expect(baseArg(1)).toBeUndefined();
    await waitFor(() => expect(button("Save")).not.toBeDisabled());
    await pickBase(user, "old");
    vi.mocked(forgePrEdit).mockResolvedValueOnce({
      failedAttachments: [],
      body: null,
    } as never);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(forgePrEdit).toHaveBeenCalledTimes(3));
    expect(baseArg(2)).toBe("old");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("sends no base after an Err that says the other changes were saved (AC21)", async () => {
    const user = userEvent.setup();
    await openPrEdit();
    await pickBase(user, "next");
    vi.mocked(forgePrEdit).mockRejectedValueOnce({
      kind: "gh",
      message: BODY_DROPPED,
    });
    fireEvent.click(button("Save"));
    await waitFor(() => expect(forgePrEdit).toHaveBeenCalledTimes(1));
    expect(baseArg(0)).toBe("next");
    await waitFor(() => expect(button("Save")).not.toBeDisabled());
    vi.mocked(forgePrEdit).mockResolvedValueOnce({
      failedAttachments: [],
      body: null,
    } as never);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(forgePrEdit).toHaveBeenCalledTimes(2));
    expect(baseArg(1)).toBeUndefined();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("re-seeds a partial save's read-back as text beside the issue chips (AC14)", async () => {
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: "Words\n\nCloses #3",
    }));
    vi.mocked(attachmentStage).mockImplementation(async () => staged(1));
    await openPrEdit({ issues: true });
    await pasteImage();
    vi.mocked(forgePrEdit).mockResolvedValueOnce({
      failedAttachments: ["image-1.png"],
      body: "x ![](image-1.png)\n\nCloses #3",
    } as never);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(editBox().value).toBe("x ![](image-1.png)"));
    expect(editBox().value).not.toContain("Closes #3");
    expect(
      within(screen.getByRole("dialog")).getAllByText(/#3\b/).length,
    ).toBeGreaterThan(0);
    // The Edit dialog composes the chips on Save, and says so.
    expect(
      within(screen.getByRole("dialog")).getByText(
        "Added to the description when you save.",
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("dialog")).queryByText(
        "Added to the description on create.",
      ),
    ).toBeNull();
    fireEvent.click(button("Cancel"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  const sentBody = (call: number) =>
    vi.mocked(forgePrEdit).mock.calls[call][3] as string;
  const chipButton = (n: number) =>
    screen.queryByRole("button", { name: new RegExp(`issue ${n}:`) });

  it("sends a typed reference the save turned into a chip once on the retry", async () => {
    let stored = "Words";
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: stored,
    }));
    await openPrEdit({ issues: true });
    fireEvent.change(editBox(), {
      target: { value: "Words edited\n\nCloses #5" },
    });
    // The write lands but its reply times out, so the re-read confirms it.
    vi.mocked(forgePrEdit).mockImplementationOnce(async () => {
      stored = "Words edited\n\nCloses #5";
      throw { kind: "timeout", message: "may have landed" };
    });
    fireEvent.click(button("Save"));
    await waitFor(() => expect(forgePrEdit).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(chipButton(5)).toBeTruthy());
    expect(editBox().value).toBe("Words edited\n\nCloses #5");
    vi.mocked(forgePrEdit).mockResolvedValueOnce({
      failedAttachments: [],
      body: null,
    } as never);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(forgePrEdit).toHaveBeenCalledTimes(2));
    expect(sentBody(1)).toBe("Words edited\n\nCloses #5");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("keeps the chip edits made while a partial save ran, and sends them next", async () => {
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: "Words\n\nCloses #3\nCloses #4",
    }));
    vi.mocked(attachmentStage).mockImplementation(async () => staged(1));
    await openPrEdit({ issues: true });
    await pasteImage();
    const pending = deferred<unknown>();
    vi.mocked(forgePrEdit).mockReturnValueOnce(pending.promise as never);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(forgePrEdit).toHaveBeenCalledTimes(1));
    expect(sentBody(0)).toMatch(/\n\nCloses #3\nCloses #4$/);
    fireEvent.click(button("Remove #3"));
    fireEvent.click(button(/^Closes issue 4:/));
    await waitFor(() => expect(button(/^Relates to issue 4:/)).toBeTruthy());
    await act(async () =>
      pending.resolve({
        failedAttachments: ["image-1.png"],
        body: sentBody(0),
      }),
    );
    await waitFor(() => expect(politeLine()).toBe(PARTIAL_LINE));
    expect(editBox().value).not.toMatch(/#[34]/);
    expect(chipButton(3)).toBeNull();
    expect(button(/^Relates to issue 4:/)).toBeTruthy();
    vi.mocked(forgePrEdit).mockResolvedValueOnce({
      failedAttachments: [],
      body: null,
    } as never);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(forgePrEdit).toHaveBeenCalledTimes(2));
    expect(sentBody(1)).toMatch(/\n\nRelates to #4$/);
    expect(sentBody(1)).not.toContain("#3");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("brings back no extracted chip removed before a partial save", async () => {
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      headRefName: "fix/42-thing",
    }));
    vi.mocked(forgeIssueList).mockResolvedValue([
      {
        number: 42,
        url: "",
        title: "Fix the thing",
        state: "OPEN",
        createdAt: "",
        updatedAt: "",
        author: null,
        labels: [],
      } satisfies IssueInfo,
    ]);
    vi.mocked(attachmentStage).mockImplementation(async () => staged(1));
    await openPrEdit({ issues: true });
    await waitFor(() => expect(chipButton(42)).toBeTruthy());
    fireEvent.click(button("Remove #42"));
    await waitFor(() => expect(chipButton(42)).toBeNull());
    await pasteImage();
    vi.mocked(forgePrEdit).mockResolvedValueOnce({
      failedAttachments: ["image-1.png"],
      body: "x ![](image-1.png)",
    } as never);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(editBox().value).toBe("x ![](image-1.png)"));
    await act(async () => undefined);
    await act(async () => undefined);
    expect(chipButton(42)).toBeNull();
  });

  it("keeps ref lines the text itself ended with through a partial save", async () => {
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: "Words\n\nCloses #3",
    }));
    vi.mocked(attachmentStage).mockImplementation(async () => staged(1));
    await openPrEdit({ issues: true });
    await pasteImage();
    const typed = `${editBox().value}\n\nRelates to #5`;
    fireEvent.change(editBox(), { target: { value: typed } });
    const pending = deferred<unknown>();
    vi.mocked(forgePrEdit).mockReturnValueOnce(pending.promise as never);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(forgePrEdit).toHaveBeenCalledTimes(1));
    // The typed ref and the chip's share one trailing block.
    expect(sentBody(0)).toBe(`${typed}\nCloses #3`);
    await act(async () =>
      pending.resolve({
        failedAttachments: ["image-1.png"],
        body: sentBody(0),
      }),
    );
    await waitFor(() => expect(politeLine()).toBe(PARTIAL_LINE));
    expect(editBox().value).toBe(typed);
    expect(button(/^Closes issue 3:/)).toBeTruthy();
    fireEvent.click(button("Cancel"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("keeps the base pick and issue chips with a running save's draft on a reopen", async () => {
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: "Words\n\nCloses #3",
    }));
    const user = userEvent.setup();
    await openPrEdit({ issues: true });
    // Switching the chip's keyword is an edit a re-peel of the body would undo.
    fireEvent.click(button(/^Closes issue 3:/));
    await waitFor(() => expect(button(/^Relates to issue 3:/)).toBeTruthy());
    await pickBase(user, "next");
    const pending = deferred<{ failedAttachments: string[] }>();
    vi.mocked(forgePrEdit).mockReturnValueOnce(pending.promise);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(forgePrEdit).toHaveBeenCalledTimes(1));
    expect(baseArg(0)).toBe("next");
    fireEvent.click(button("Cancel"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    await waitFor(() => expect(editBox()).toBeInTheDocument());
    expect(editBox().value).toBe("Words");
    expect(button(/^Relates to issue 3:/)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /^Closes issue 3:/ }),
    ).toBeNull();
    expect(
      screen.getByRole("combobox", { name: "Base branch" }),
    ).toHaveTextContent("next");
    // A running save's spinner prefixes its label ("Loading").
    const save = button(/^(Loading)?Save$/);
    expect(save).toHaveAttribute("aria-disabled", "true");
    expect(reasonOf(save)).toBe("Applying this change…");
    await act(async () => pending.resolve({ failedAttachments: [] }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(forgePrEdit).toHaveBeenCalledTimes(1);
  });

  it("keeps a save that failed while closed whole on the reopen, and Save again sends its images but not the base it applied", async () => {
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: "Words\n\nCloses #3",
    }));
    vi.mocked(attachmentStage).mockImplementation(async () => staged(1));
    const user = userEvent.setup();
    await openPrEdit({ issues: true });
    // The Closes #3 chip switches keyword, an edit a re-peel of the body would undo.
    fireEvent.click(button(/^Closes issue 3:/));
    await waitFor(() => expect(button(/^Relates to issue 3:/)).toBeTruthy());
    await pickBase(user, "next");
    await pasteImage();
    const typed = editBox().value;
    const refs = { session: SESSION, names: ["image-1.png"] };
    const pending = deferred<{ failedAttachments: string[] }>();
    vi.mocked(forgePrEdit).mockReturnValueOnce(pending.promise);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(forgePrEdit).toHaveBeenCalledTimes(1));
    expect(baseArg(0)).toBe("next");
    expect(vi.mocked(forgePrEdit).mock.calls[0][6]).toEqual(refs);
    fireEvent.click(button("Cancel"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await act(async () =>
      pending.reject({ kind: "gh", message: BODY_DROPPED }),
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    await waitFor(() => expect(editBox()).toBeInTheDocument());
    expect(editBox().value).toBe(typed);
    expect(button("Remove image-1.png")).toBeTruthy();
    expect(button(/^Relates to issue 3:/)).toBeTruthy();
    expect(
      screen.getByRole("combobox", { name: "Base branch" }),
    ).toHaveTextContent("next");
    expect(button("Save")).not.toHaveAttribute("aria-disabled", "true");
    vi.mocked(forgePrEdit).mockResolvedValueOnce({
      failedAttachments: [],
      body: null,
    } as never);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(forgePrEdit).toHaveBeenCalledTimes(2));
    // The failed save applied the base before its description (onPartialSaved
    // recorded it), so the retry leaves the base out.
    expect(baseArg(1)).toBeUndefined();
    expect(vi.mocked(forgePrEdit).mock.calls[1][6]).toEqual(refs);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("starts a generation from the chord unless a save carrying images is pending (AC30)", async () => {
    vi.mocked(attachmentStage).mockImplementation(async () => staged(1));
    await openPrEdit();
    // Before any save.
    await generateChord();
    expect(generateFromDiff).toHaveBeenCalledTimes(1);
    // During a save without images.
    const plain = deferred<unknown>();
    vi.mocked(forgePrEdit).mockReturnValueOnce(plain.promise as never);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(forgePrEdit).toHaveBeenCalledTimes(1));
    await generateChord();
    expect(generateFromDiff).toHaveBeenCalledTimes(2);
    await act(async () => plain.reject(new Error("refused")));
    await waitFor(() => expect(button("Save")).not.toBeDisabled());
    // During a save carrying an image.
    await pasteImage();
    const save = deferred<unknown>();
    vi.mocked(forgePrEdit).mockReturnValueOnce(save.promise as never);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(forgePrEdit).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(button("Generate")).toHaveAttribute("aria-disabled", "true"),
    );
    await generateChord();
    expect(generateFromDiff).toHaveBeenCalledTimes(2);
    await act(async () => save.resolve({ failedAttachments: [] }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("lets a generation's write retire the partial-save line", async () => {
    vi.mocked(attachmentStage).mockImplementation(async () => staged(1));
    await openPrEdit();
    await pasteImage();
    vi.mocked(forgePrEdit).mockResolvedValueOnce({
      failedAttachments: ["image-1.png"],
      body: "x ![image](image-1.png)",
    } as never);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(politeLine()).toBe(PARTIAL_LINE));
    await generateChord();
    expect(generateFromDiff).toHaveBeenCalledTimes(1);
    const onUpdate = generateFromDiff.mock.calls[0][4] as (d: object) => void;
    act(() =>
      onUpdate({
        title: "Generated",
        body: "Generated body",
        closes: [],
        relates: [],
        jiraMentions: [],
      }),
    );
    await waitFor(() => expect(politeLine()).toBe(""));
    fireEvent.click(button("Cancel"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("opens the edit dialog's picker from the palette over a composer focused last (AC27)", async () => {
    const implemented = (GITLAB as unknown as { implemented: object })
      .implemented;
    vi.mocked(forgeStatus).mockResolvedValue({
      ...GITLAB,
      implemented: { ...implemented, mrEdit: true },
    } as unknown as ForgeStatus);
    mount();
    await screen.findByText("Merge request seven", undefined, {
      timeout: 3000,
    });
    await waitFor(() => expect(box()).toBeInTheDocument());
    act(() => box().focus());
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    await waitFor(() => expect(editBox()).toBeInTheDocument());
    const clicked: HTMLInputElement[] = [];
    const click = vi
      .spyOn(HTMLInputElement.prototype, "click")
      .mockImplementation(function (this: HTMLInputElement) {
        clicked.push(this);
      });
    try {
      expect(dispatchAction("attach-image")).toBe(true);
      expect(clicked).toHaveLength(1);
      expect(clicked[0].type).toBe("file");
      expect(screen.getByRole("dialog").contains(clicked[0])).toBe(true);
    } finally {
      click.mockRestore();
    }
  });
});

describe("RemotePrView edit follows the pull request", () => {
  const sentBody = (call: number) =>
    vi.mocked(forgePrEdit).mock.calls[call][3] as string;
  const sentBase = (call: number) => vi.mocked(forgePrEdit).mock.calls[call][5];
  const chipButton = (n: number) =>
    screen.queryByRole("button", { name: new RegExp(`issue ${n}:`) });
  const baseBox = () => screen.getByRole("combobox", { name: "Base branch" });
  const issue = (number: number, title: string): IssueInfo => ({
    number,
    url: "",
    title,
    state: "OPEN",
    createdAt: "",
    updatedAt: "",
    author: null,
    labels: [],
  });

  /** Re-reads PR 7's details, answering with `next` over the base shape. */
  async function reread(client: QueryClient, next: Partial<PrDetails>) {
    vi.mocked(forgePrView).mockImplementation(
      async () => ({ ...pr(), ...next }) as PrDetails,
    );
    // The details entry is the one whose data is PR 7 itself (the diff key
    // extends it and holds text).
    const query = client
      .getQueryCache()
      .findAll()
      .find(
        (q) =>
          (q.state.data as { id?: string } | undefined)?.id === "PR_7" &&
          q.getObserversCount() > 0,
      );
    expect(query).toBeDefined();
    await act(async () => {
      await client.refetchQueries({
        queryKey: query?.queryKey,
        exact: true,
      });
    });
  }

  /** A re-read that also moves the base, waited on until the untouched picker
   *  shows it: the commit that delivered `next` has run every follow. */
  async function rereadLanded(client: QueryClient, next: Partial<PrDetails>) {
    await reread(client, { ...next, baseRefName: "next" });
    await waitFor(() => expect(baseBox()).toHaveTextContent("next"));
  }

  async function saveAndClose() {
    vi.mocked(forgePrEdit).mockResolvedValueOnce({
      failedAttachments: [],
      body: null,
    } as never);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(forgePrEdit).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  }

  it("follows the base into an untouched picker, and Save sends no base", async () => {
    const client = await openPrEdit();
    expect(baseBox()).toHaveTextContent("main");
    await reread(client, { baseRefName: "next" });
    await waitFor(() => expect(baseBox()).toHaveTextContent("next"));
    await saveAndClose();
    expect(sentBase(0)).toBeUndefined();
  });

  it("leaves a moved picker alone, and Save sends the pick", async () => {
    const user = userEvent.setup();
    const client = await openPrEdit();
    await user.click(baseBox());
    await user.click(await screen.findByRole("option", { name: /^old/ }));
    expect(baseBox()).toHaveTextContent("old");
    await reread(client, { baseRefName: "next" });
    expect(baseBox()).toHaveTextContent("old");
    await saveAndClose();
    expect(sentBase(0)).toBe("old");
  });

  it("follows the base into a picker moved and moved back to its seed", async () => {
    const user = userEvent.setup();
    const client = await openPrEdit();
    await user.click(baseBox());
    await user.click(await screen.findByRole("option", { name: /^old/ }));
    expect(baseBox()).toHaveTextContent("old");
    await user.click(baseBox());
    await user.click(await screen.findByRole("option", { name: /^main/ }));
    expect(baseBox()).toHaveTextContent("main");
    await reread(client, { baseRefName: "next" });
    await waitFor(() => expect(baseBox()).toHaveTextContent("next"));
    await saveAndClose();
    expect(sentBase(0)).toBeUndefined();
  });

  it("resets untouched chips to the re-read refs, and Save ends with them", async () => {
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: "Words\n\nCloses #3",
    }));
    const client = await openPrEdit({ issues: true });
    expect(chipButton(3)).toBeTruthy();
    await reread(client, { body: "Words\n\nCloses #5" });
    await waitFor(() => expect(chipButton(5)).toBeTruthy());
    expect(chipButton(3)).toBeNull();
    // The follow's reset probes the ref the open page lacks.
    expect(vi.mocked(forgeIssueView).mock.calls.some((c) => c[1] === 5)).toBe(
      true,
    );
    expect(editBox().value).toBe("Words");
    await saveAndClose();
    expect(sentBody(0)).toBe("Words\n\nCloses #5");
  });

  it("opens a block naming one issue under both keywords as one Closes chip, and Save keeps the close", async () => {
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: "Words\n\nCloses #6\nRelates to #6",
    }));
    await openPrEdit({ issues: true });
    await waitFor(() => expect(chipButton(6)).toBeTruthy());
    const chips = screen.getAllByRole("button", { name: /issue 6:/ });
    expect(chips).toHaveLength(1);
    expect(chips[0].getAttribute("aria-label")).toMatch(/^Closes issue 6:/);
    expect(editBox().value).toBe("Words");
    await saveAndClose();
    expect(sentBody(0)).toBe("Words\n\nCloses #6");
  });

  it("keeps the extracted chip through a follow on an untouched cluster", async () => {
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      headRefName: "fix/42-thing",
    }));
    vi.mocked(forgeIssueList).mockResolvedValue([issue(42, "Fix the thing")]);
    const client = await openPrEdit({ issues: true });
    await waitFor(() => expect(chipButton(42)).toBeTruthy());
    await reread(client, {
      headRefName: "fix/42-thing",
      body: "Words\n\nCloses #3",
    });
    await waitFor(() => expect(chipButton(3)).toBeTruthy());
    await waitFor(() => expect(chipButton(42)).toBeTruthy());
    expect(editBox().value).toBe("Words");
    await saveAndClose();
    expect(sentBody(0)).toMatch(/^Words\n\n/);
    expect(sentBody(0)).toContain("Closes #3");
    expect(sentBody(0)).toContain("Relates to #42");
  });

  it("never resets a cluster whose extracted chip was removed", async () => {
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      headRefName: "fix/42-thing",
    }));
    vi.mocked(forgeIssueList).mockResolvedValue([issue(42, "Fix the thing")]);
    const client = await openPrEdit({ issues: true });
    await waitFor(() => expect(chipButton(42)).toBeTruthy());
    fireEvent.click(button("Remove #42"));
    await waitFor(() => expect(chipButton(42)).toBeNull());
    await rereadLanded(client, {
      headRefName: "fix/42-thing",
      body: "Words\n\nCloses #3",
    });
    await act(async () => undefined);
    expect(editBox().value).toBe("Words");
    expect(chipButton(3)).toBeNull();
    expect(chipButton(42)).toBeNull();
    await saveAndClose();
    expect(sentBody(0)).toBe("Words");
  });

  it("never resets a cluster whose keyword was toggled", async () => {
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: "Words\n\nCloses #3",
    }));
    const client = await openPrEdit({ issues: true });
    fireEvent.click(button(/^Closes issue 3:/));
    await waitFor(() => expect(button(/^Relates to issue 3:/)).toBeTruthy());
    await rereadLanded(client, { body: "Words\n\nCloses #3\nCloses #5" });
    await act(async () => undefined);
    expect(chipButton(5)).toBeNull();
    expect(button(/^Relates to issue 3:/)).toBeTruthy();
    await saveAndClose();
    expect(sentBody(0)).toBe("Words\n\nRelates to #3");
  });

  it("never resets a cluster with a picked chip", async () => {
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: "Words\n\nCloses #3",
    }));
    vi.mocked(forgeIssueList).mockResolvedValue([
      issue(3, "Three"),
      issue(9, "Nine"),
    ]);
    const user = userEvent.setup();
    const client = await openPrEdit({ issues: true });
    await user.click(button("Link an issue"));
    await user.click(
      await screen.findByPlaceholderText("Search issues by # or title"),
    );
    await user.click(await screen.findByRole("option", { name: /#9/ }));
    await waitFor(() => expect(chipButton(9)).toBeTruthy());
    await rereadLanded(client, { body: "Words\n\nCloses #3\nCloses #5" });
    await act(async () => undefined);
    expect(chipButton(5)).toBeNull();
    expect(chipButton(3)).toBeTruthy();
    expect(chipButton(9)).toBeTruthy();
  });

  it("never resets a cluster an AI draft added a chip to", async () => {
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: "Words\n\nCloses #3",
    }));
    // The model's proposals land only from the candidates it was fed.
    vi.mocked(forgeIssueList).mockResolvedValue([
      issue(3, "Three"),
      issue(9, "Nine"),
    ]);
    const client = await openPrEdit({ issues: true });
    await waitFor(() => expect(button(/^Closes issue 3: Three/)).toBeTruthy());
    act(() => screen.getByRole("textbox", { name: "Title" }).focus());
    await userEvent.keyboard("{Control>}g{/Control}");
    await act(async () => undefined);
    expect(generateFromDiff).toHaveBeenCalledTimes(1);
    const onUpdate = generateFromDiff.mock.calls[0][4] as (d: object) => void;
    act(() =>
      onUpdate({
        title: "Generated",
        body: "Generated body",
        closes: [],
        relates: [9],
        jiraMentions: [],
      }),
    );
    await waitFor(() => expect(chipButton(9)).toBeTruthy());
    await rereadLanded(client, { body: "Words\n\nCloses #3\nCloses #5" });
    await act(async () => undefined);
    expect(chipButton(5)).toBeNull();
    expect(chipButton(3)).toBeTruthy();
    expect(chipButton(9)).toBeTruthy();
  });

  it("does not reset chips when a re-read carries the same refs", async () => {
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: "Words\n\nCloses #3",
    }));
    const client = await openPrEdit({ issues: true });
    fireEvent.change(editBox(), { target: { value: "Typed" } });
    await reread(client, {
      title: "Renamed elsewhere",
      body: "Words\n\nCloses #3",
    });
    await waitFor(() =>
      expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue(
        "Renamed elsewhere",
      ),
    );
    // A reset would probe #3 again (it is on no open page).
    expect(forgeIssueView).not.toHaveBeenCalled();
    expect(button(/^Closes issue 3:/)).toBeTruthy();
  });

  it("follows the Jira cluster while untouched, never after a removal", async () => {
    const link = {
      siteHost: "acme.atlassian.net",
      projectKey: "ABC",
      projectName: "Acme",
    };
    vi.mocked(getJiraLink).mockResolvedValue(link);
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: "Words\n\nRelates to ABC-1",
    }));
    const bitbucket = {
      ...GITLAB,
      provider: "bitbucket",
      host: "bitbucket.org",
      implemented: { mrEdit: true },
    } as unknown as ForgeStatus;
    vi.mocked(forgeStatus).mockResolvedValue(bitbucket);
    let client = mount();
    await screen.findByText("Merge request seven", undefined, {
      timeout: 3000,
    });
    const openEdit = async () => {
      await waitFor(() => expect(getJiraLink).toHaveBeenCalled());
      fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
      await waitFor(() => expect(editBox()).toBeInTheDocument());
      await waitFor(() => expect(button("Remove ABC-1")).toBeTruthy());
    };
    await openEdit();
    expect(editBox().value).toBe("Words");
    await reread(client, { body: "Words\n\nRelates to ABC-2" });
    await waitFor(() => expect(button("Remove ABC-2")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Remove ABC-1" })).toBeNull();

    cleanup();
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: "Words\n\nRelates to ABC-1",
    }));
    client = mount();
    await screen.findByText("Merge request seven", undefined, {
      timeout: 3000,
    });
    await openEdit();
    fireEvent.click(button("Remove ABC-1"));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Remove ABC-1" })).toBeNull(),
    );
    await rereadLanded(client, { body: "Words\n\nRelates to ABC-2" });
    await act(async () => undefined);
    expect(screen.queryByRole("button", { name: "Remove ABC-2" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove ABC-1" })).toBeNull();
  });

  it("keeps the chip row and the sent description through its own save and an ordinary failure", async () => {
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      headRefName: "fix/42-thing",
    }));
    vi.mocked(forgeIssueList).mockResolvedValue([issue(42, "Fix the thing")]);
    const client = await openPrEdit({ issues: true });
    await waitFor(() => expect(chipButton(42)).toBeTruthy());
    const chipNames = () =>
      screen
        .getAllByRole("button", { name: /issue \d+:/ })
        .map((b) => b.getAttribute("aria-label")?.split(":")[0]);
    expect(chipNames()).toEqual(["Relates to issue 42"]);
    const pending = deferred<unknown>();
    vi.mocked(forgePrEdit).mockReturnValueOnce(pending.promise as never);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(forgePrEdit).toHaveBeenCalledTimes(1));
    expect(sentBody(0)).toBe("Relates to #42");
    // The save's own patch puts the composed description in the cache.
    await waitFor(() =>
      expect(
        client
          .getQueryCache()
          .findAll()
          .some(
            (q) =>
              (q.state.data as PrDetails | undefined)?.id === "PR_7" &&
              q.getObserversCount() > 0 &&
              (q.state.data as PrDetails).body === "Relates to #42",
          ),
      ).toBe(true),
    );
    await act(async () => undefined);
    await waitFor(() => expect(chipNames()).toEqual(["Relates to issue 42"]));
    await act(async () => pending.reject(new Error("refused")));
    await waitFor(() =>
      expect(button("Save")).not.toHaveAttribute("aria-disabled", "true"),
    );
    await waitFor(() => expect(chipButton(42)).toBeTruthy());
    expect(chipNames()).toEqual(["Relates to issue 42"]);
    vi.mocked(forgePrEdit).mockResolvedValueOnce({
      failedAttachments: [],
      body: null,
    } as never);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(forgePrEdit).toHaveBeenCalledTimes(2));
    expect(sentBody(1)).toBe(sentBody(0));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("takes the Jira block up into chips when the link lands after Edit opened, and Save keeps the line", async () => {
    const link = {
      siteHost: "acme.atlassian.net",
      projectKey: "ABC",
      projectName: "Acme",
    };
    const linkRead = deferred<Awaited<ReturnType<typeof getJiraLink>>>();
    vi.mocked(getJiraLink).mockReturnValue(linkRead.promise);
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: "Words\n\nRelates to ABC-1",
    }));
    vi.mocked(forgeStatus).mockResolvedValue({
      ...GITLAB,
      provider: "bitbucket",
      host: "bitbucket.org",
      implemented: { mrEdit: true },
    } as unknown as ForgeStatus);
    mount();
    await screen.findByText("Merge request seven", undefined, {
      timeout: 3000,
    });
    await waitFor(() => expect(getJiraLink).toHaveBeenCalled());
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    await waitFor(() => expect(editBox()).toBeInTheDocument());
    // No cluster yet: the description holds the stored body whole.
    expect(editBox().value).toBe("Words\n\nRelates to ABC-1");
    expect(screen.queryByRole("button", { name: "Remove ABC-1" })).toBeNull();
    await act(async () => linkRead.resolve(link));
    await waitFor(() => expect(button("Remove ABC-1")).toBeTruthy());
    expect(editBox().value).toBe("Words");
    await saveAndClose();
    expect(sentBody(0)).toBe("Words\n\nRelates to ABC-1");
  });

  it("takes the issue block up into chips when the forge status lands after Edit opened, and Save keeps the line", async () => {
    // Pending status means no detected provider, which leaves Edit available.
    const status = deferred<ForgeStatus>();
    vi.mocked(forgeStatus).mockReturnValue(status.promise);
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: "Words\n\nCloses #3",
    }));
    mount();
    await screen.findByText("Merge request seven", undefined, {
      timeout: 3000,
    });
    await waitFor(() => expect(forgeStatus).toHaveBeenCalled());
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    await waitFor(() => expect(editBox()).toBeInTheDocument());
    expect(editBox().value).toBe("Words\n\nCloses #3");
    expect(chipButton(3)).toBeNull();
    const implemented = (GITLAB as unknown as { implemented: object })
      .implemented;
    await act(async () =>
      status.resolve({
        ...GITLAB,
        implemented: { ...implemented, mrEdit: true, issues: true },
      } as unknown as ForgeStatus),
    );
    await waitFor(() => expect(chipButton(3)).toBeTruthy());
    expect(editBox().value).toBe("Words");
    await saveAndClose();
    expect(sentBody(0)).toBe("Words\n\nCloses #3");
  });

  it("leaves the issue block with a description typed before the forge status lands, and Save sends it once", async () => {
    const status = deferred<ForgeStatus>();
    vi.mocked(forgeStatus).mockReturnValue(status.promise);
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: "Words\n\nCloses #3",
    }));
    mount();
    await screen.findByText("Merge request seven", undefined, {
      timeout: 3000,
    });
    await waitFor(() => expect(forgeStatus).toHaveBeenCalled());
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    await waitFor(() => expect(editBox()).toBeInTheDocument());
    const typed = "Words edited\n\nCloses #3";
    fireEvent.change(editBox(), { target: { value: typed } });
    expect(
      screen.queryByRole("button", { name: "Link an issue" }),
    ).not.toBeInTheDocument();
    const implemented = (GITLAB as unknown as { implemented: object })
      .implemented;
    await act(async () =>
      status.resolve({
        ...GITLAB,
        implemented: { ...implemented, mrEdit: true, issues: true },
      } as unknown as ForgeStatus),
    );
    // The cluster's field is on screen: the flip has reached the view.
    await waitFor(() => expect(button("Link an issue")).toBeTruthy());
    await act(async () => undefined);
    expect(chipButton(3)).toBeNull();
    // A reset would probe #3 (it is on no open page).
    expect(vi.mocked(forgeIssueView).mock.calls.some((c) => c[1] === 3)).toBe(
      false,
    );
    expect(editBox().value).toBe(typed);
    await saveAndClose();
    expect(sentBody(0)).toBe(typed);
  });

  it("leaves the Jira block with a description typed before the link lands, and Save sends it once", async () => {
    const linkRead = deferred<Awaited<ReturnType<typeof getJiraLink>>>();
    vi.mocked(getJiraLink).mockReturnValue(linkRead.promise);
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: "Words\n\nRelates to ABC-1",
    }));
    vi.mocked(forgeStatus).mockResolvedValue({
      ...GITLAB,
      provider: "bitbucket",
      host: "bitbucket.org",
      implemented: { mrEdit: true },
    } as unknown as ForgeStatus);
    mount();
    await screen.findByText("Merge request seven", undefined, {
      timeout: 3000,
    });
    await waitFor(() => expect(getJiraLink).toHaveBeenCalled());
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    await waitFor(() => expect(editBox()).toBeInTheDocument());
    const typed = "Words edited\n\nRelates to ABC-1";
    fireEvent.change(editBox(), { target: { value: typed } });
    expect(
      screen.queryByRole("button", { name: "Link an issue" }),
    ).not.toBeInTheDocument();
    await act(async () =>
      linkRead.resolve({
        siteHost: "acme.atlassian.net",
        projectKey: "ABC",
        projectName: "Acme",
      }),
    );
    await waitFor(() => expect(button("Link an issue")).toBeTruthy());
    await act(async () => undefined);
    expect(screen.queryByRole("button", { name: "Remove ABC-1" })).toBeNull();
    expect(editBox().value).toBe(typed);
    await saveAndClose();
    expect(sentBody(0)).toBe(typed);
  });

  it("brings back no issue chip for a reference deleted before the forge status lands, and Save leaves it out", async () => {
    const status = deferred<ForgeStatus>();
    vi.mocked(forgeStatus).mockReturnValue(status.promise);
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: "Words\n\nCloses #3",
    }));
    mount();
    await screen.findByText("Merge request seven", undefined, {
      timeout: 3000,
    });
    await waitFor(() => expect(forgeStatus).toHaveBeenCalled());
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    await waitFor(() => expect(editBox()).toBeInTheDocument());
    expect(editBox().value).toBe("Words\n\nCloses #3");
    fireEvent.change(editBox(), { target: { value: "Words" } });
    const implemented = (GITLAB as unknown as { implemented: object })
      .implemented;
    await act(async () =>
      status.resolve({
        ...GITLAB,
        implemented: { ...implemented, mrEdit: true, issues: true },
      } as unknown as ForgeStatus),
    );
    await waitFor(() => expect(button("Link an issue")).toBeTruthy());
    await act(async () => undefined);
    expect(chipButton(3)).toBeNull();
    expect(vi.mocked(forgeIssueView).mock.calls.some((c) => c[1] === 3)).toBe(
      false,
    );
    expect(editBox().value).toBe("Words");
    await saveAndClose();
    expect(sentBody(0)).toBe("Words");
  });

  it("brings back no Jira chip for a reference deleted before the link lands, and Save leaves it out", async () => {
    const linkRead = deferred<Awaited<ReturnType<typeof getJiraLink>>>();
    vi.mocked(getJiraLink).mockReturnValue(linkRead.promise);
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: "Words\n\nRelates to ABC-1",
    }));
    vi.mocked(forgeStatus).mockResolvedValue({
      ...GITLAB,
      provider: "bitbucket",
      host: "bitbucket.org",
      implemented: { mrEdit: true },
    } as unknown as ForgeStatus);
    mount();
    await screen.findByText("Merge request seven", undefined, {
      timeout: 3000,
    });
    await waitFor(() => expect(getJiraLink).toHaveBeenCalled());
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    await waitFor(() => expect(editBox()).toBeInTheDocument());
    expect(editBox().value).toBe("Words\n\nRelates to ABC-1");
    fireEvent.change(editBox(), { target: { value: "Words" } });
    await act(async () =>
      linkRead.resolve({
        siteHost: "acme.atlassian.net",
        projectKey: "ABC",
        projectName: "Acme",
      }),
    );
    await waitFor(() => expect(button("Link an issue")).toBeTruthy());
    await act(async () => undefined);
    expect(screen.queryByRole("button", { name: "Remove ABC-1" })).toBeNull();
    expect(editBox().value).toBe("Words");
    await saveAndClose();
    expect(sentBody(0)).toBe("Words");
  });

  const GITLAB_EDIT = {
    ...(GITLAB as unknown as { implemented: object }).implemented,
    mrEdit: true,
  };
  /** Re-reads the forge status, answering with `implemented` over GitLab's,
   *  and returns once the view has rendered the answer: react-query tells its
   *  observers on a zero-delay timer, so a bare `refetchQueries` returns while
   *  the view still shows the previous status. */
  async function restatus(client: QueryClient, issues: boolean) {
    vi.mocked(forgeStatus).mockResolvedValue({
      ...GITLAB,
      implemented: issues ? { ...GITLAB_EDIT, issues: true } : GITLAB_EDIT,
    } as unknown as ForgeStatus);
    await act(async () => {
      await client.refetchQueries({
        predicate: (q) =>
          (q.state.data as { implemented?: unknown } | undefined)
            ?.implemented !== undefined,
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
  const linkShown = () =>
    screen.queryByRole("button", { name: "Link an issue" }) !== null;
  const STORED = "Text\n\nCloses #6\nRelates to #7";
  /** Opens Edit on a stored body whose block holds #6 and #7 as chips. */
  async function openWithBlock() {
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: STORED,
    }));
    const client = await openPrEdit({ issues: true });
    await waitFor(() => expect(chipButton(6)).toBeTruthy());
    expect(chipButton(7)).toBeTruthy();
    expect(editBox().value).toBe("Text");
    return client;
  }
  async function clusterOff(client: QueryClient) {
    await restatus(client, false);
    await waitFor(() => expect(linkShown()).toBe(false));
    await act(async () => undefined);
  }

  it("keeps both reference lines when the issue cluster turns off after the description was typed (AC1b)", async () => {
    const client = await openWithBlock();
    fireEvent.change(editBox(), { target: { value: "Typed" } });
    await clusterOff(client);
    expect(editBox().value).toBe("Typed");
    await saveAndClose();
    expect(sentBody(0)).toBe("Typed\n\nCloses #6\nRelates to #7");
  });

  it("keeps the Jira line when the link goes away after the description was typed (AC1c)", async () => {
    const link = {
      siteHost: "acme.atlassian.net",
      projectKey: "KEY",
      projectName: "Key",
    };
    vi.mocked(getJiraLink).mockResolvedValue(link);
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: "Text\n\nRelates to KEY-1",
    }));
    vi.mocked(forgeStatus).mockResolvedValue({
      ...GITLAB,
      provider: "bitbucket",
      host: "bitbucket.org",
      implemented: { mrEdit: true },
    } as unknown as ForgeStatus);
    const client = mount();
    await screen.findByText("Merge request seven", undefined, {
      timeout: 3000,
    });
    await waitFor(() => expect(getJiraLink).toHaveBeenCalled());
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    await waitFor(() => expect(button("Remove KEY-1")).toBeTruthy());
    fireEvent.change(editBox(), { target: { value: "Typed" } });
    vi.mocked(getJiraLink).mockResolvedValue(null);
    await act(async () => {
      await client.refetchQueries({
        predicate: (q) =>
          (q.state.data as { siteHost?: unknown } | null | undefined)
            ?.siteHost !== undefined,
      });
    });
    await waitFor(() => expect(linkShown()).toBe(false));
    await act(async () => undefined);
    await saveAndClose();
    expect(sentBody(0)).toBe("Typed\n\nRelates to KEY-1");
  });

  it("writes only the chips left when a chip was removed before the cluster turned off (AC1d)", async () => {
    const client = await openWithBlock();
    fireEvent.click(button("Remove #6"));
    await waitFor(() => expect(chipButton(6)).toBeNull());
    fireEvent.change(editBox(), { target: { value: "Typed" } });
    await clusterOff(client);
    await saveAndClose();
    expect(sentBody(0)).toBe("Typed\n\nRelates to #7");
  });

  it("never writes back a removed chip's line over an untouched description when the cluster turns off (AC1e)", async () => {
    const client = await openWithBlock();
    fireEvent.click(button("Remove #6"));
    await waitFor(() => expect(chipButton(6)).toBeNull());
    await clusterOff(client);
    expect(editBox().value).toBe("Text");
    await saveAndClose();
    expect(sentBody(0)).toBe("Text\n\nRelates to #7");
  });

  it("sends the stored body when only the title changed before the cluster turned off (AC1e2)", async () => {
    const client = await openWithBlock();
    fireEvent.change(screen.getByRole("textbox", { name: "Title" }), {
      target: { value: "Renamed" },
    });
    await clusterOff(client);
    await saveAndClose();
    expect(sentBody(0)).toBe(STORED);
  });

  it("lets untouched chips follow the stored block while the cluster is off (AC1e3)", async () => {
    const client = await openWithBlock();
    fireEvent.change(editBox(), { target: { value: "Typed" } });
    await clusterOff(client);
    await rereadLanded(client, { body: "Text\n\nRelates to #7" });
    await act(async () => undefined);
    await saveAndClose();
    expect(sentBody(0)).toBe("Typed\n\nRelates to #7");
  });

  it("keeps the chips and description through the cluster turning off and on again (AC1e4, AC2b)", async () => {
    const client = await openWithBlock();
    fireEvent.click(button("Remove #6"));
    await waitFor(() => expect(chipButton(6)).toBeNull());
    await clusterOff(client);
    await restatus(client, true);
    await waitFor(() => expect(linkShown()).toBe(true));
    await act(async () => undefined);
    expect(chipButton(6)).toBeNull();
    expect(chipButton(7)).toBeTruthy();
    expect(editBox().value).toBe("Text");
    fireEvent.change(editBox(), { target: { value: "Typed" } });
    await saveAndClose();
    expect(sentBody(0)).toBe("Typed\n\nRelates to #7");
  });

  it("neither adds nor marks chips from a generation while the cluster is off (AC1f)", async () => {
    const client = await openWithBlock();
    await clusterOff(client);
    act(() => screen.getByRole("textbox", { name: "Title" }).focus());
    await userEvent.keyboard("{Control>}g{/Control}");
    await act(async () => undefined);
    expect(generateFromDiff).toHaveBeenCalledTimes(1);
    const onUpdate = generateFromDiff.mock.calls[0][4] as (d: object) => void;
    act(() =>
      onUpdate({
        title: "Generated",
        body: "Generated body",
        closes: [9],
        relates: [],
        jiraMentions: [],
      }),
    );
    // Untouched chips still follow the stored block.
    await rereadLanded(client, { body: "Text\n\nRelates to #7" });
    await act(async () => undefined);
    await saveAndClose();
    expect(sentBody(0)).toBe("Generated body\n\nRelates to #7");
  });

  it("takes no chip and no touched mark from a chunk that lands after the cluster turned off mid-generation (F3)", async () => {
    // #9 is fed as a candidate, so a chunk the gate let through would add it.
    vi.mocked(forgeIssueList).mockResolvedValue([
      issue(6, "Six"),
      issue(7, "Seven"),
      issue(9, "Nine"),
    ]);
    const client = await openWithBlock();
    act(() => screen.getByRole("textbox", { name: "Title" }).focus());
    await userEvent.keyboard("{Control>}g{/Control}");
    await act(async () => undefined);
    expect(generateFromDiff).toHaveBeenCalledTimes(1);
    const onUpdate = generateFromDiff.mock.calls[0][4] as (d: object) => void;
    await clusterOff(client);
    act(() =>
      onUpdate({
        title: "Generated",
        body: "Generated body",
        closes: [9],
        relates: [],
        jiraMentions: [],
      }),
    );
    // Untouched chips still follow the stored block.
    await rereadLanded(client, { body: "Text\n\nRelates to #7" });
    await act(async () => undefined);
    await saveAndClose();
    expect(sentBody(0)).toBe("Generated body\n\nRelates to #7");
  });

  it("marks the Jira cluster touched from a generation while it is on (F6)", async () => {
    vi.mocked(getJiraLink).mockResolvedValue({
      siteHost: "acme.atlassian.net",
      projectKey: "KEY",
      projectName: "Key",
    });
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: "Text\n\nRelates to KEY-1",
    }));
    vi.mocked(forgeStatus).mockResolvedValue({
      ...GITLAB,
      provider: "bitbucket",
      host: "bitbucket.org",
      implemented: { mrEdit: true },
    } as unknown as ForgeStatus);
    const client = mount();
    await screen.findByText("Merge request seven", undefined, {
      timeout: 3000,
    });
    await waitFor(() => expect(getJiraLink).toHaveBeenCalled());
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    await waitFor(() => expect(button("Remove KEY-1")).toBeTruthy());
    act(() => screen.getByRole("textbox", { name: "Title" }).focus());
    await userEvent.keyboard("{Control>}g{/Control}");
    await act(async () => undefined);
    expect(generateFromDiff).toHaveBeenCalledTimes(1);
    const onUpdate = generateFromDiff.mock.calls[0][4] as (d: object) => void;
    act(() =>
      onUpdate({
        title: "Generated",
        body: "Generated body",
        closes: [],
        relates: [],
        jiraMentions: [],
      }),
    );
    // A touched cluster no longer follows the stored block.
    await rereadLanded(client, { body: "Text\n\nRelates to KEY-2" });
    await act(async () => undefined);
    expect(button("Remove KEY-1")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove KEY-2" })).toBeNull();
  });

  it("shows no chip an earlier session picked when the cluster turns on after a reopen (AC2a)", async () => {
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: "Words\n\nCloses #3",
    }));
    vi.mocked(forgeIssueList).mockResolvedValue([
      issue(3, "Three"),
      issue(9, "Nine"),
    ]);
    const user = userEvent.setup();
    const client = await openPrEdit({ issues: true });
    await user.click(button("Link an issue"));
    await user.click(
      await screen.findByPlaceholderText("Search issues by # or title"),
    );
    await user.click(await screen.findByRole("option", { name: /#9/ }));
    await waitFor(() => expect(chipButton(9)).toBeTruthy());
    fireEvent.click(button("Cancel"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await restatus(client, false);
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    await waitFor(() => expect(editBox()).toBeInTheDocument());
    expect(editBox().value).toBe("Words\n\nCloses #3");
    fireEvent.change(editBox(), { target: { value: "Typed" } });
    await restatus(client, true);
    await waitFor(() => expect(linkShown()).toBe(true));
    await act(async () => undefined);
    expect(chipButton(9)).toBeNull();
    await saveAndClose();
    expect(sentBody(0)).toBe("Typed");
  });

  /** Opens Edit with no cluster active on "Words\n\nCloses #3", pastes an image,
   *  lets a partial save read `stored` back (image-1.png failed), then turns
   *  the issue cluster on. */
  async function partialSaveThenClusterOn(stored: string) {
    const status = deferred<ForgeStatus>();
    vi.mocked(forgeStatus).mockReturnValue(status.promise);
    vi.mocked(forgePrView).mockImplementation(async () => ({
      ...pr(),
      body: "Words\n\nCloses #3",
    }));
    vi.mocked(attachmentStage).mockImplementation(async () => staged(1));
    mount();
    await screen.findByText("Merge request seven", undefined, {
      timeout: 3000,
    });
    await waitFor(() => expect(forgeStatus).toHaveBeenCalled());
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    await waitFor(() => expect(editBox()).toBeInTheDocument());
    fireEvent.paste(editBox(), {
      clipboardData: {
        files: [
          new File([new Uint8Array([1])], "a.png", { type: "image/png" }),
        ],
        types: ["Files"],
        getData: () => "",
      },
    });
    await waitFor(() => expect(editBox().value).toContain("](image-1.png)"));
    vi.mocked(forgePrEdit).mockResolvedValueOnce({
      failedAttachments: ["image-1.png"],
      body: stored,
    } as never);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(editBox().value).toContain(stored));
    await act(async () =>
      status.resolve({
        ...GITLAB,
        implemented: { ...GITLAB_EDIT, issues: true },
      } as unknown as ForgeStatus),
    );
    await waitFor(() => expect(linkShown()).toBe(true));
    await act(async () => undefined);
  }
  async function saveAgainAndClose() {
    vi.mocked(forgePrEdit).mockResolvedValueOnce({
      failedAttachments: [],
      body: null,
    } as never);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(forgePrEdit).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  }
  const countOf = (text: string, line: string) => text.split(line).length - 1;

  it("writes no reference removed from the chips after a partial save re-seeded the block and the cluster turned on (F1a, AC2c)", async () => {
    await partialSaveThenClusterOn("Words ![image](image-1.png)\n\nCloses #3");
    await waitFor(() => expect(chipButton(3)).toBeTruthy());
    expect(editBox().value).toBe("Words ![image](image-1.png)");
    fireEvent.click(button("Remove #3"));
    await waitFor(() => expect(chipButton(3)).toBeNull());
    await saveAgainAndClose();
    expect(sentBody(1)).not.toContain("Closes #3");
  });

  it("writes each reference once when failed-image lines follow the re-seeded block and the cluster turns on (F1b)", async () => {
    await partialSaveThenClusterOn("Words\n\nCloses #3");
    expect(editBox().value).not.toBe("Words\n\nCloses #3");
    await saveAgainAndClose();
    expect(countOf(sentBody(1), "Closes #3")).toBe(1);
  });

  it("holds a fresh form's Save while another write cancels the host's re-read (AC3)", async () => {
    const client = await openPrEdit();
    fireEvent.change(screen.getByRole("textbox", { name: "Title" }), {
      target: { value: "Typed title" },
    });
    const save = deferred<unknown>();
    vi.mocked(forgePrEdit).mockReturnValueOnce(save.promise as never);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(forgePrEdit).toHaveBeenCalledTimes(1));
    fireEvent.click(button("Cancel"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const read = deferred<PrDetails>();
    let reads = 0;
    vi.mocked(forgePrView).mockImplementation(() => {
      reads += 1;
      return read.promise;
    });
    await act(async () => save.resolve({ failedAttachments: [], body: null }));
    await waitFor(() => expect(reads).toBeGreaterThan(0));
    // Another optimistic write on the same pull request cancels its re-read.
    const draft = renderHook(() => useSetPrDraft(REPO), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await act(async () => {
      void draft.result.current
        .mutateAsync({ number: 7, lens: "origin", draft: true })
        .catch(() => undefined);
    });
    await waitFor(() => expect(forgePrSetDraft).toHaveBeenCalledTimes(1));
    await act(async () => undefined);
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    await waitFor(() => expect(editBox()).toBeInTheDocument());
    const saveButton = () =>
      screen.getByRole("button", { name: /^(Loading)?Save$/ });
    expect(saveButton()).toHaveAttribute("aria-disabled", "true");
    expect(reasonOf(saveButton())).toBe("Applying this change…");
    await act(async () => read.resolve({ ...pr(), title: "Typed title" }));
    await waitFor(() =>
      expect(saveButton()).not.toHaveAttribute("aria-disabled", "true"),
    );
  });

  it("holds a fresh form's Save through the host's re-read after a save that left the screen", async () => {
    await openPrEdit();
    fireEvent.change(screen.getByRole("textbox", { name: "Title" }), {
      target: { value: "Typed title" },
    });
    const save = deferred<unknown>();
    vi.mocked(forgePrEdit).mockReturnValueOnce(save.promise as never);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(forgePrEdit).toHaveBeenCalledTimes(1));
    fireEvent.click(button("Cancel"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const read = deferred<PrDetails>();
    let reads = 0;
    vi.mocked(forgePrView).mockImplementation(() => {
      reads += 1;
      return read.promise;
    });
    await act(async () => save.resolve({ failedAttachments: [], body: null }));
    await waitFor(() => expect(reads).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    await waitFor(() => expect(editBox()).toBeInTheDocument());
    const saveButton = () =>
      screen.getByRole("button", { name: /^(Loading)?Save$/ });
    expect(saveButton()).toHaveAttribute("aria-disabled", "true");
    expect(reasonOf(saveButton())).toBe("Applying this change…");
    await act(async () => read.resolve({ ...pr(), title: "Typed title" }));
    await waitFor(() =>
      expect(saveButton()).not.toHaveAttribute("aria-disabled", "true"),
    );
    expect(saveButton()).not.toBeDisabled();
  });
});

/** Mounts PR 7 and leaves one pasted image's stage in flight. */
async function stageInFlight() {
  mount();
  await screen.findByText("Merge request seven", undefined, { timeout: 3000 });
  await waitFor(() => expect(box()).toBeInTheDocument());
  const stage = deferred<ReturnType<typeof staged>>();
  vi.mocked(attachmentStage).mockReturnValueOnce(stage.promise);
  fireEvent.paste(box(), {
    clipboardData: {
      files: [
        new File([new Uint8Array([1])], "shot.png", { type: "image/png" }),
      ],
      types: ["Files"],
      getData: () => "",
    },
  });
  await waitFor(() => expect(attachmentStage).toHaveBeenCalledTimes(1));
  return stage;
}

const expectHeld = (el: HTMLElement) => {
  expect(el).toHaveAttribute("aria-disabled", "true");
  expect(el).toHaveAccessibleDescription(ATTACHING);
};

describe("a stage in flight holds every post of the pull request draft", () => {
  it("with no stage in flight, the riding Close is not held and opens its confirmation", async () => {
    mount();
    await screen.findByText("Merge request seven", undefined, {
      timeout: 3000,
    });
    await waitFor(() => expect(box()).toBeInTheDocument());
    fireEvent.change(box(), { target: { value: "Text" } });
    expect(button("Close with comment")).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
    fireEvent.click(button("Close with comment"));
    await waitFor(() => expect(useConfirm.getState().request).not.toBeNull());
  });

  it("holds Comment and the riding Close, and the keyboard submit notes why", async () => {
    const stage = await stageInFlight();
    fireEvent.change(box(), { target: { value: "No image yet" } });
    await waitFor(() => expectHeld(button("Comment")));
    expectHeld(button("LGTM"));
    fireEvent.click(button("LGTM"));
    expectHeld(button("Close with comment"));
    fireEvent.click(button("Comment"));
    fireEvent.click(button("Close with comment"));
    expect(statusSaysAttaching()).toBe(false);
    act(() => box().focus());
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await waitFor(() => expect(statusSaysAttaching()).toBe(true));
    await act(async () => undefined);
    expect(forgePrComment).not.toHaveBeenCalled();
    expect(closePr).not.toHaveBeenCalled();
    expect(useConfirm.getState().request).toBeNull();

    await act(async () => stage.resolve(staged(1)));
    expect(
      await screen.findByRole("button", { name: "Remove image-1.png" }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(button("Comment")).not.toHaveAttribute("aria-disabled", "true"),
    );
    expect(button("Close with comment")).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(statusSaysAttaching()).toBe(false);
  });

  it("frees Comment and the riding Close when the stage is refused", async () => {
    const stage = await stageInFlight();
    fireEvent.change(box(), { target: { value: "Text" } });
    await waitFor(() => expectHeld(button("Close with comment")));
    await act(async () => stage.reject(new Error("refused")));
    await waitFor(() =>
      expect(button("Comment")).not.toHaveAttribute("aria-disabled", "true"),
    );
    expect(button("Close with comment")).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(forgePrComment).not.toHaveBeenCalled();
  });

  it("holds Request changes over an empty draft until the stage settles", async () => {
    const stage = await stageInFlight();
    await waitFor(() => expectHeld(button("Request changes")));
    fireEvent.click(button("Request changes"));
    await act(async () => undefined);
    expect(forgePrRequestChanges).not.toHaveBeenCalled();
    await act(async () => stage.reject(new Error("refused")));
    await waitFor(() =>
      expect(button("Request changes")).not.toHaveAttribute(
        "aria-disabled",
        "true",
      ),
    );
  });
});

describe("linked-issue hint", () => {
  it("says the create wording when the caller names no save (the create dialogs)", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <LinkedIssuesField
          repoPath={REPO}
          lens="origin"
          chips={[
            {
              number: 3,
              title: "Three",
              state: "OPEN",
              keyword: "closes",
              source: "manual",
              aiSuggestedClose: false,
            },
          ]}
          onToggleKeyword={() => undefined}
          onRemove={() => undefined}
          onPick={() => undefined}
        />
      </QueryClientProvider>,
    );
    expect(
      screen.getByText("Added to the description on create."),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Added to the description when you save."),
    ).toBeNull();
  });

  it("says the save wording on the Jira field when asked for save", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <LinkedIssuesField
          variant="jira"
          repoPath={REPO}
          link={null}
          jiraChips={[
            {
              key: "ABC-1",
              summary: "One",
              statusCategory: "new",
              source: "manual",
            },
          ]}
          onRemove={() => undefined}
          onPick={() => undefined}
          appliedOn="save"
        />
      </QueryClientProvider>,
    );
    expect(
      screen.getByText("Added to the description when you save."),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Added to the description on create."),
    ).toBeNull();
  });
});

describe("RemotePrView names the forge's item in its Edit copy (AC4)", () => {
  it.each([
    ["gitlab", "Merge request", "merge request"],
    ["github", "Pull request", "pull request"],
    ["bitbucket", "Pull request", "pull request"],
  ])("on %s", async (provider, noun, lower) => {
    const success = vi.spyOn(toast, "success");
    try {
      vi.mocked(forgeStatus).mockResolvedValue({
        ...GITLAB,
        provider,
        implemented: {
          ...(GITLAB as unknown as { implemented: object }).implemented,
          mrEdit: true,
          mrDraftToggle: true,
        },
      } as unknown as ForgeStatus);
      mount();
      await screen.findByText("Merge request seven", undefined, {
        timeout: 3000,
      });
      await waitFor(() =>
        expect(button("Convert to draft")).toHaveAttribute(
          "title",
          `Turn this ${lower} back into a draft`,
        ),
      );
      fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
      await waitFor(() => expect(editBox()).toBeInTheDocument());
      vi.mocked(forgePrEdit).mockResolvedValueOnce({
        failedAttachments: [],
        body: null,
      } as never);
      fireEvent.click(button("Save"));
      await waitFor(() =>
        expect(success).toHaveBeenCalledWith(`${noun} updated`),
      );
    } finally {
      success.mockRestore();
    }
  });

  it("names the merge request in the warning when an image didn't upload and nothing was read back", async () => {
    const warning = vi.spyOn(toast, "warning");
    try {
      vi.mocked(attachmentStage).mockImplementation(async () => staged(1));
      await openPrEdit();
      fireEvent.paste(editBox(), {
        clipboardData: {
          files: [
            new File([new Uint8Array([1])], "a.png", { type: "image/png" }),
          ],
          types: ["Files"],
          getData: () => "",
        },
      });
      await waitFor(() => expect(editBox().value).toContain("](image-1.png)"));
      vi.mocked(forgePrEdit).mockResolvedValueOnce({
        failedAttachments: ["image-1.png"],
        body: null,
      } as never);
      fireEvent.click(button("Save"));
      await waitFor(() =>
        expect(warning).toHaveBeenCalledWith(
          "Merge request updated, but image-1.png didn't upload. Edit the description to add it again.",
        ),
      );
    } finally {
      warning.mockRestore();
    }
  });
});
