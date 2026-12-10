import { invoke } from "@tauri-apps/api/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { scopeRepoWindow } from "@/features/repo-windows/ownership";
import {
  captureRepoWindow,
  landRepoWindow,
  readRepoReloadSnapshot,
  writeRepoReloadSnapshot,
} from "@/features/repo-windows/snapshot";
import { type CommitDraft, useUiStore } from "@/lib/stores/ui";
import { repositoryDocumentId } from "@/lib/stores/work-documents";

vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/core")>()),
  invoke: vi.fn(async () => undefined),
}));

const checkout = { root: "/repos/project", name: "project" };
const worktree = { root: "/repos/project-fix", name: "project-fix" };
const ui = () => useUiStore.getState();
const id = repositoryDocumentId({ repoPath: checkout.root });

beforeEach(() => useUiStore.setState(useUiStore.getInitialState(), true));

describe("repository window store handoff", () => {
  it("relinquishes only the chosen background checkout", () => {
    ui().openRepo(checkout);
    ui().openRepo(worktree);
    const onApplied = vi.fn();
    ui().openMyWork({
      id,
      kind: "repository",
      stillValid: () => true,
      onApplied,
    });
    expect(onApplied).toHaveBeenCalledOnce();
    expect(ui().repoPath).toBe(worktree.root);
    expect(ui().workDocuments.repositories?.map((doc) => doc.repoPath)).toEqual(
      [worktree.root],
    );
  });

  it("does not remove a tab if the move is refused or the tab kind mismatches", () => {
    ui().openRepo(checkout);
    const onApplied = vi.fn();
    ui().openMyWork({
      id,
      kind: "repository",
      stillValid: () => false,
      onApplied,
    });
    ui().openMyWork({ id, stillValid: () => true, onApplied });
    expect(onApplied).not.toHaveBeenCalled();
    expect(ui().workDocuments.activeId).toBe(id);
  });

  it("restores the transferred view, but never applies that view to another checkout", () => {
    ui().openRepo(checkout);
    ui().openCommit("a".repeat(40));
    const saved = ui().workDocuments.repositories?.[0];
    expect(saved?.viewState?.repoTab).toBe("history");
    ui().openMyWork({
      id,
      kind: "repository",
      stillValid: () => true,
      onApplied: vi.fn(),
    });
    expect(ui().view).toBe("mywork");
    ui().openRepo(worktree, { returningRepository: saved });
    expect(ui().view).toBe("mywork");
    ui().openRepo(checkout, { returningRepository: saved });
    expect(ui().workDocuments.activeId).toBe(id);
    expect(ui().repoTab).toBe("history");
    expect(ui().selectedCommitHash).toBe("a".repeat(40));
  });

  it("imports draft changes only when the owning checkout accepts the landing", () => {
    const newDraft: CommitDraft = {
      title: "New draft",
      body: "",
      coAuthors: [],
      aiGenerated: false,
      amendingHash: null,
      amendingBranch: null,
    };
    const key = checkout.root + ":main";
    ui().openRepo(checkout);
    useUiStore.setState({ commitDrafts: { [key]: newDraft } });
    const snapshot = captureRepoWindow(id);
    if (!snapshot) throw new Error("Missing fixture snapshot");
    useUiStore.setState({ commitDrafts: {} });
    landRepoWindow(snapshot, checkout, { stillValid: () => false });
    expect(ui().commitDrafts).toEqual({});
    landRepoWindow(snapshot, worktree);
    expect(ui().commitDrafts).toEqual({});
    landRepoWindow(snapshot, checkout);
    expect(ui().commitDrafts).toEqual({ [key]: newDraft });
  });
});

describe("detached repository navigation and reload", () => {
  it("routes a different worktree and secondary menus without dropping the current checkout", () => {
    ui().openRepo(checkout);
    const cleanup = scopeRepoWindow(id);
    try {
      ui().openRepo(worktree, { tab: "changes" });
      ui().openSettings("accounts");
      ui().openHelp();
      expect(ui().workDocuments.activeId).toBe(id);
      expect(ui().repoPath).toBe(checkout.root);
      expect(ui().view).toBe("repo");
      expect(vi.mocked(invoke).mock.calls).toEqual([
        [
          "repo_window_navigate_main",
          {
            request: { kind: "checkout", path: worktree.root, tab: "changes" },
          },
        ],
        [
          "repo_window_navigate_main",
          { request: { kind: "settings", target: "accounts" } },
        ],
        ["repo_window_navigate_main", { request: { kind: "help" } }],
      ]);
    } finally {
      cleanup();
    }
  });

  it("recovers a local snapshot only for the registered window and checkout", () => {
    ui().openRepo(checkout);
    ui().openCommit("a".repeat(40));
    const snapshot = captureRepoWindow(id);
    if (!snapshot) throw new Error("Missing fixture snapshot");
    writeRepoReloadSnapshot("repo-work-1", snapshot);
    expect(readRepoReloadSnapshot("repo-work-1", id)).toEqual(snapshot);
    expect(readRepoReloadSnapshot("repo-work-2", id)).toBeNull();
    expect(
      readRepoReloadSnapshot(
        "repo-work-1",
        repositoryDocumentId({ repoPath: worktree.root }),
      ),
    ).toBeNull();
    sessionStorage.clear();
  });
});
