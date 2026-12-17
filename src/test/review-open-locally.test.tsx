// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ReviewOpenLocally } from "@/features/pulls/ReviewOpenLocally";

const m = vi.hoisted(() => ({
  prove: vi.fn(),
  list: vi.fn(),
  open: vi.fn(),
  editor: vi.fn(),
  create: vi.fn(),
}));
vi.mock("@/features/mywork/work-repo-checkout", () => ({
  proveWorkRepoCheckout: m.prove,
}));
vi.mock("@/features/repository/useOpenRepoByPath", () => ({
  useOpenWorktree: () => m.open,
}));
vi.mock("@/lib/git/worktree", () => ({ listUserWorktrees: m.list }));
vi.mock("@/lib/git/api", () => ({
  detectEditors: async () => [
    { name: "Visual Studio Code", path: "/bin/code" },
  ],
  nativePrCheckoutWorktree: m.create,
  openWithProgram: m.editor,
}));
vi.mock("@/lib/offline-writes", () => ({ refuseWhileOffline: () => false }));
vi.mock("@/lib/stores/worktree-removal", () => ({
  promotionBlocksCheckout: () => false,
}));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => false }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const path = "/dev/project";
const alt = "/dev/another-clone";
const slash = "/dev/project/.gitdesktop/worktrees/pr-7";
const head = "9".repeat(40);
const row = (path: string, branch: string, isMain = false, oid = head) => ({
  path,
  branch,
  isMain,
  head: oid,
  isDetached: false,
});
const recents = [{ path: alt, name: "project", lastOpenedAt: "" }];

function show(fork = false) {
  m.prove.mockImplementation(async (_identity, root) => ({ root }));
  const user = userEvent.setup();
  render(
    <ReviewOpenLocally
      identity={{
        host: "git.example.test",
        repoFullName: "team/project",
        number: 7,
      }}
      url="https://git.example.test/team/project/-/merge_requests/7"
      provider="gitlab"
      repoPath={path}
      recents={recents}
      lens="origin"
      headRefName="feature"
      headSha={head}
      crossRepository={fork}
      headRepositoryOwner={fork ? "forker" : null}
      canCreate
    />,
  );
  return user;
}

it("reuses the non-default clone and opens its matching worktree in VS Code", async () => {
  m.list.mockImplementation(async (root) =>
    root === alt
      ? [row(alt, "main", true), row(`${alt}/review`, "feature")]
      : [row(path, "main", true)],
  );
  const user = show();
  await user.click(screen.getByRole("button", { name: "Open locally" }));
  await user.click(
    await screen.findByRole("menuitem", {
      name: "Open MR Worktree in VS Code",
    }),
  );
  expect(m.editor).toHaveBeenCalledWith("/bin/code", `${alt}/review`);
  expect(m.create).not.toHaveBeenCalled();
});

it("does not open a fork namesake at the wrong revision", async () => {
  m.list.mockImplementation(async (root) => [
    row(root, "main", true),
    row(`${root}/namesake`, "feature", false, "a".repeat(40)),
  ]);
  const user = show(true);
  await user.click(screen.getByRole("button", { name: "Open locally" }));
  const action = await screen.findByRole("menuitem", {
    name: "Create and open MR Worktree",
    exact: true,
  });
  await vi.waitFor(() =>
    expect(action.getAttribute("aria-disabled")).not.toBe("true"),
  );
  await user.click(action);
  expect(m.create).toHaveBeenCalledWith(
    path,
    7,
    "origin",
    ".gitdesktop/worktrees/pr-7",
    false,
    undefined,
    true,
  );
  expect(m.open).toHaveBeenCalledWith(slash, expect.any(Function), {
    tab: "changes",
  });
});

it("uses Git's main worktree rather than the branch named main", async () => {
  m.list.mockResolvedValue([
    row("/dev/primary", "release", true),
    row(path, "main"),
  ]);
  const user = show();
  await user.click(screen.getByRole("button", { name: "Open locally" }));
  const action = await screen.findByRole("menuitem", {
    name: "Open Main Worktree",
    exact: true,
  });
  await vi.waitFor(() =>
    expect(action.getAttribute("aria-disabled")).not.toBe("true"),
  );
  await user.click(action);
  expect(m.open).toHaveBeenCalledWith("/dev/primary", expect.any(Function), {
    tab: "changes",
  });
});

it("shows the missing-clone reason without creating a checkout", async () => {
  const user = show();
  m.prove.mockResolvedValue(null);
  await user.click(screen.getByRole("button", { name: "Open locally" }));
  expect(
    await screen.findByRole("menuitem", { name: "No matching local clone" }),
  ).toBeTruthy();
  expect(m.list).not.toHaveBeenCalled();
  expect(m.create).not.toHaveBeenCalled();
});
