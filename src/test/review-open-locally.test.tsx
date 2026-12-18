// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ReviewOpenLocally } from "@/features/pulls/ReviewOpenLocally";

const m = vi.hoisted(() => ({
  prove: vi.fn(),
  list: vi.fn(),
  open: vi.fn(),
  editor: vi.fn(),
  create: vi.fn(),
  ask: vi.fn(),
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
  nativePrCreateReviewWorktree: m.create,
  openWithProgram: m.editor,
}));
vi.mock("@/lib/offline-writes", () => ({ refuseWhileOffline: () => false }));
vi.mock("@/lib/stores/confirm", () => ({
  useConfirm: { getState: () => ({ ask: m.ask }) },
}));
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

function worktreeSection(name: "Main Worktree" | "MR Worktree") {
  return within(screen.getByRole("group", { name: new RegExp(`^${name}`) }));
}

it("reuses the non-default clone and opens its matching worktree in VS Code", async () => {
  m.list.mockImplementation(async (root) =>
    root === alt
      ? [row(alt, "main", true), row(`${alt}/review`, "feature")]
      : [row(path, "main", true)],
  );
  const user = show();
  await user.click(screen.getByRole("button", { name: "Open locally" }));
  expect(await screen.findByText(`${alt}/review`)).toHaveAttribute(
    "title",
    `${alt}/review`,
  );
  expect(screen.getByText(path)).toHaveAttribute("title", path);
  expect(screen.getByText("Existing match")).toBeVisible();
  await user.click(
    worktreeSection("MR Worktree").getByRole("menuitem", {
      name: "Open in VS Code",
    }),
  );
  expect(m.editor).toHaveBeenCalledWith("/bin/code", `${alt}/review`);
  expect(m.create).not.toHaveBeenCalled();
});

async function missingForkMenu(editor = false) {
  m.list.mockImplementation(async (root) => [
    row(root, "main", true),
    row(`${root}/namesake`, "feature"),
  ]);
  const user = show(true);
  await user.click(screen.getByRole("button", { name: "Open locally" }));
  expect(await screen.findByText("Not created yet")).toBeVisible();
  const action = worktreeSection("MR Worktree").getByRole("menuitem", {
    name: editor ? /^Open in VS Code$/ : /^Open in GitEverything$/,
  });
  await user.click(action);
  await vi.waitFor(() => expect(m.ask).toHaveBeenCalledTimes(1));
}

it("reuses an exact fork from another clone but blocks creation at a different revision", async () => {
  const worktree = `${alt}/existing-fork`;
  let localHead = head;
  m.list.mockImplementation(async (root) => [
    row(root, "main", true),
    ...(root === alt
      ? [{ ...row(worktree, "forker/feature", false, localHead), dirty: true }]
      : []),
  ]);
  const user = show(true);
  await user.click(screen.getByRole("button", { name: "Open locally" }));
  expect(await screen.findByText(worktree)).toHaveAttribute("title", worktree);
  await user.click(
    worktreeSection("MR Worktree").getByRole("menuitem", {
      name: /^Open in GitEverything$/,
    }),
  );
  await vi.waitFor(() =>
    expect(m.open).toHaveBeenCalledWith(worktree, expect.any(Function), {
      tab: "changes",
    }),
  );
  expect(m.create).not.toHaveBeenCalled();

  // Either local commits or a new server tip leave different revisions.
  localHead = "1".repeat(40);
  await user.click(screen.getByRole("button", { name: "Open locally" }));
  expect(
    await screen.findByText(/Use Checkout options in Conversation/),
  ).toBeVisible();
  expect(screen.getByText(worktree)).toHaveAttribute("title", worktree);
  expect(screen.queryByText("Not created yet")).toBeNull();
  for (const name of [/^Open in GitEverything$/, /^Open in VS Code$/]) {
    const action = worktreeSection("MR Worktree").getByRole("menuitem", {
      name,
    });
    expect(action).toHaveAttribute("aria-disabled", "true");
    await user.click(action);
  }
  expect(m.open).toHaveBeenCalledTimes(1);
  expect(m.editor).not.toHaveBeenCalled();
  expect(m.ask).not.toHaveBeenCalled();
  expect(m.create).not.toHaveBeenCalled();
});

it("previews the exact local clone and destination and never creates on cancel", async () => {
  let answer: (value: boolean) => void = () => undefined;
  m.ask.mockReturnValue(
    new Promise<boolean>((resolve) => {
      answer = resolve;
    }),
  );
  await missingForkMenu();
  const [options] = m.ask.mock.calls[0];
  const preview = render(options.body);
  expect(within(preview.container).getByText(path)).toBeTruthy();
  expect(within(preview.container).getByText(slash)).toBeTruthy();
  expect(options.confirmLabel).toBe("Create and open in GitEverything");
  expect(m.create).not.toHaveBeenCalled();
  expect(m.open).not.toHaveBeenCalled();
  answer(false);
  await vi.waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Open locally" }),
    ).not.toBeDisabled(),
  );
  expect(m.create).not.toHaveBeenCalled();
  expect(m.open).not.toHaveBeenCalled();
});

it("creates after confirmation and opens in the originally selected VS Code", async () => {
  m.ask.mockResolvedValue(true);
  await missingForkMenu(true);
  await vi.waitFor(() =>
    expect(m.editor).toHaveBeenCalledWith("/bin/code", slash),
  );
  expect(m.create).toHaveBeenCalledWith(path, 7, "origin", slash);
  expect(m.open).not.toHaveBeenCalled();
});

it("does not create after the confirmed destination changes", async () => {
  let answer: (value: boolean) => void = () => undefined;
  m.ask.mockReturnValue(
    new Promise<boolean>((resolve) => {
      answer = resolve;
    }),
  );
  await missingForkMenu();
  m.list.mockImplementation(async (root) => [
    row(`${root}-new-main`, "main", true),
  ]);
  answer(true);
  await vi.waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Open locally" }),
    ).not.toBeDisabled(),
  );
  expect(m.create).not.toHaveBeenCalled();
  expect(m.open).not.toHaveBeenCalled();
});

it("rechecks for an unverified fork from another clone after confirming", async () => {
  let answer: (value: boolean) => void = () => undefined;
  m.ask.mockReturnValue(
    new Promise<boolean>((resolve) => {
      answer = resolve;
    }),
  );
  await missingForkMenu();
  m.list.mockImplementation(async (root) => [
    row(root, "main", true),
    ...(root === alt
      ? [row(`${alt}/new-fork`, "forker/feature", false, "1".repeat(40))]
      : []),
  ]);
  answer(true);
  await vi.waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Open locally" }),
    ).not.toBeDisabled(),
  );
  expect(m.create).not.toHaveBeenCalled();
  expect(m.open).not.toHaveBeenCalled();
});

it("does not open if creation fails", async () => {
  m.ask.mockResolvedValue(true);
  m.create.mockRejectedValue(new Error("checkout unavailable"));
  await missingForkMenu();
  await vi.waitFor(() => expect(m.create).toHaveBeenCalledTimes(1));
  await vi.waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Open locally" }),
    ).not.toBeDisabled(),
  );
  expect(m.open).not.toHaveBeenCalled();
  expect(m.editor).not.toHaveBeenCalled();
});

it("uses Git's main worktree rather than the branch named main", async () => {
  m.list.mockResolvedValue([
    row("/dev/primary", "release", true),
    row(path, "main"),
  ]);
  const user = show();
  await user.click(screen.getByRole("button", { name: "Open locally" }));
  expect(await screen.findByText("/dev/primary")).toBeVisible();
  const action = worktreeSection("Main Worktree").getByRole("menuitem", {
    name: /^Open in GitEverything$/,
  });
  await vi.waitFor(() =>
    expect(action.getAttribute("aria-disabled")).not.toBe("true"),
  );
  await user.click(action);
  await vi.waitFor(() =>
    expect(m.open).toHaveBeenCalledWith("/dev/primary", expect.any(Function), {
      tab: "changes",
    }),
  );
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
