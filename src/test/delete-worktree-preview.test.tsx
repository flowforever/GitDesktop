import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DeleteWorktreeDialog } from "@/features/repository/DeleteWorktreeDialog";
import { gitStatus } from "@/lib/git/api";
import type { FileEntry } from "@/lib/git/types";
import type { UserWorktree } from "@/lib/git/worktree";
import { useWorktreeRemovalStore } from "@/lib/stores/worktree-removal";

vi.mock("@/lib/git/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/api")>()),
  gitStatus: vi.fn(),
}));

const tree: UserWorktree = {
  path: "/fixtures/linked",
  branch: "feature",
  head: "",
  isMain: false,
  isDetached: false,
  isLocked: false,
  lockReason: "",
  lastActivityMs: null,
};

const staged: FileEntry = {
  path: "src/new.ts",
  origPath: "src/old.ts",
  staged: "renamed",
  unstaged: "modified",
};
const untracked: FileEntry = {
  path: "notes/next.txt",
  staged: null,
  unstaged: "untracked",
};

function status(entries: FileEntry[]) {
  return { entries, branch: { name: "feature" } } as Awaited<
    ReturnType<typeof gitStatus>
  >;
}

function open(target = tree) {
  const store = useWorktreeRemovalStore.getState();
  const start = vi.spyOn(store, "startRemoval").mockReturnValue(null);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <DeleteWorktreeDialog
        repoPath="/fixtures/main"
        worktree={target}
        onClose={vi.fn()}
        previewChanges
      />
    </QueryClientProvider>,
  );
  return start;
}

afterEach(() => {
  vi.mocked(gitStatus).mockReset();
  vi.restoreAllMocks();
});

describe("Worktrees tab removal preview", () => {
  it("shows both statuses of a renamed file and untracked files, then explicitly forces removal", async () => {
    vi.mocked(gitStatus).mockResolvedValue(status([staged, untracked]));
    const start = open();
    const list = await screen.findByRole("list", {
      name: "Files with uncommitted changes",
    });
    expect(within(list).getByText("src/old.ts → src/new.ts")).toBeVisible();
    for (const label of ["Staged", "Unstaged", "Untracked", "notes/next.txt"]) {
      expect(within(list).getByText(label)).toBeVisible();
    }
    expect(start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Force remove" }));
    await waitFor(() =>
      expect(start).toHaveBeenCalledWith(
        expect.objectContaining({
          force: true,
          path: tree.path,
          archiveWhenDone: false,
        }),
      ),
    );
    expect(gitStatus).toHaveBeenCalledTimes(2);
  });

  it("requires a new confirmation when a new path appears", async () => {
    vi.mocked(gitStatus)
      .mockResolvedValueOnce(status([staged]))
      .mockResolvedValue(status([staged, untracked]));
    const start = open();
    fireEvent.click(
      await screen.findByRole("button", { name: "Force remove" }),
    );
    expect(
      await screen.findByText(
        "Worktree status changed. Review the updated list before removing.",
      ),
    ).toBeVisible();
    expect(screen.getByText("notes/next.txt")).toBeVisible();
    expect(start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Force remove" }));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
  });

  it("does not force a clean worktree", async () => {
    vi.mocked(gitStatus).mockResolvedValue(status([]));
    const start = open();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Remove worktree" }),
      ).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove worktree" }));
    await waitFor(() =>
      expect(start).toHaveBeenCalledWith(
        expect.objectContaining({ force: false }),
      ),
    );
  });

  it("prevents removal if the status read fails", async () => {
    vi.mocked(gitStatus).mockRejectedValue(new Error("status unavailable"));
    const start = open();
    expect(
      await screen.findByText("Couldn’t verify the checkout’s status."),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Remove worktree" }),
    ).toBeDisabled();
    expect(start).not.toHaveBeenCalled();
  });

  it("keeps locked worktrees protected even with a known list", async () => {
    vi.mocked(gitStatus).mockResolvedValue(status([staged]));
    const start = open({ ...tree, isLocked: true });
    expect(
      await screen.findByRole("button", { name: "Force remove" }),
    ).toBeDisabled();
    expect(start).not.toHaveBeenCalled();
  });
});
