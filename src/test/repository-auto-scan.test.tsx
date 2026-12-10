// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RepositoryAutoScan } from "@/features/welcome/RepositoryAutoScan";

const io = vi.hoisted(() => ({
  pick: vi.fn(),
  scan: vi.fn(),
  validate: vi.fn(),
  directoryKey: vi.fn(),
  register: vi.fn(),
  settings: { recentRepos: [] as { path: string; name: string }[] },
  toastError: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: io.pick }));
vi.mock("@/lib/git/api", () => ({
  scanLocalRepositories: io.scan,
  validateRepo: io.validate,
}));
vi.mock("@/lib/settings/queries", () => ({
  useSettings: () => ({ data: io.settings }),
  useRegisterScannedRepos: () => ({ mutateAsync: io.register }),
}));
vi.mock("@/lib/tauri/invoke", () => ({
  invoke: (_cmd: string, { paths }: { paths: string[] }) =>
    Promise.resolve(paths.map((path) => io.directoryKey(path))),
}));
vi.mock("@/lib/toast", () => ({ toastError: io.toastError }));

const root = "/demo/Projects";
const repo = (path: string, bare = false) => ({
  name: path.split("/").at(-1) ?? path,
  path: root + "/" + path,
  bare,
});
const first = repo("team/checkout");
const second = repo("personal/checkout");
const known = repo("known");
const bare = repo("archive.git", true);
const picked = () => ({
  repositories: [first, second, known, bare],
  skipped: 0,
  limited: false,
});

async function begin(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Auto Scan" }));
  return within(
    await screen.findByRole("dialog", { name: "Auto Scan results" }),
  );
}

describe("Repositories Auto Scan", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    io.settings.recentRepos = [known];
    io.pick.mockResolvedValue(root);
    io.scan.mockResolvedValue(picked());
    io.directoryKey.mockReturnValue(null);
    io.validate.mockImplementation(async (path: string) => ({
      root: path,
      name: path.split("/").at(-1),
    }));
    io.register.mockImplementation(async (rows) => ({
      recentRepos: [...io.settings.recentRepos, ...rows],
    }));
  });
  afterEach(cleanup);

  it("hides existing checkouts and adds only the selected checkout, not its same-name sibling", async () => {
    render(<RepositoryAutoScan />);
    const user = userEvent.setup();
    const dialog = await begin(user);
    const checkbox = await dialog.findByRole("checkbox", {
      name: "checkout · team/checkout",
    });
    expect(io.scan).toHaveBeenCalledWith(root);
    expect(dialog.queryByText("known")).not.toBeInTheDocument();
    expect(dialog.getByText("Bare repository")).toBeVisible();
    expect(
      dialog.getByRole("checkbox", { name: /archive.git/ }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      dialog.getByRole("button", { name: "Add selected (0)" }),
    ).toBeDisabled();
    expect(io.register).not.toHaveBeenCalled();
    await user.click(checkbox);
    expect(
      dialog.getByRole("checkbox", {
        name: "Select all available repositories",
      }),
    ).toHaveAttribute("aria-checked", "mixed");
    await user.click(dialog.getByRole("button", { name: "Add selected (1)" }));
    expect(await dialog.findByText("Repositories added: 1.")).toBeVisible();
    expect(io.validate).toHaveBeenCalledExactlyOnceWith(first.path);
    expect(io.register).toHaveBeenCalledExactlyOnceWith([
      { path: first.path, name: first.name },
    ]);
    expect(
      dialog.queryByRole("checkbox", { name: "checkout · team/checkout" }),
    ).not.toBeInTheDocument();
    expect(
      dialog.getByRole("checkbox", { name: "checkout · personal/checkout" }),
    ).toBeVisible();
  });

  it("hides only the saved checkout and its filesystem alias, not case-distinct or linked checkouts", async () => {
    const saved = repo("Project");
    const alias = repo("Project-alias");
    const distinct = repo("project");
    const linked = repo("project-linked");
    io.settings.recentRepos = [saved];
    io.directoryKey.mockImplementation((path: string) =>
      path === saved.path || path === alias.path ? "volume:1" : null,
    );
    io.scan.mockResolvedValue({
      repositories: [saved, alias, distinct, linked],
      skipped: 0,
      limited: false,
    });
    render(<RepositoryAutoScan />);
    const user = userEvent.setup();
    const dialog = await begin(user);
    await user.click(
      await dialog.findByRole("button", { name: "Add all (2)" }),
    );
    expect(
      dialog.queryByRole("checkbox", { name: "Project · Project" }),
    ).toBeNull();
    expect(
      dialog.queryByRole("checkbox", { name: /Project-alias/ }),
    ).toBeNull();
    expect(await dialog.findByText("Repositories added: 2.")).toBeVisible();
    expect(io.register).toHaveBeenCalledExactlyOnceWith([
      { path: distinct.path, name: distinct.name },
      { path: linked.path, name: linked.name },
    ]);
  });

  it("adds all eligible results on one click and selects only failed items for retry", async () => {
    io.validate.mockRejectedValueOnce(new Error("directory missing"));
    render(<RepositoryAutoScan />);
    const user = userEvent.setup();
    const dialog = await begin(user);
    await user.click(
      await dialog.findByRole("button", { name: "Add all (2)" }),
    );
    expect(
      await dialog.findByText("Could not add: 1. You can retry."),
    ).toBeVisible();
    expect(io.register).toHaveBeenNthCalledWith(1, [
      { path: second.path, name: second.name },
    ]);
    expect(
      dialog.getByRole("checkbox", { name: "checkout · team/checkout" }),
    ).toBeChecked();
    await user.click(dialog.getByRole("button", { name: "Add selected (1)" }));
    expect(await dialog.findByText("Repositories added: 2.")).toBeVisible();
    expect(io.register).toHaveBeenNthCalledWith(2, [
      { path: first.path, name: first.name },
    ]);
  });

  it("selects and clears all eligible checkouts via the header", async () => {
    render(<RepositoryAutoScan />);
    const user = userEvent.setup();
    const dialog = await begin(user);
    const selectAll = await dialog.findByRole("checkbox", {
      name: "Select all available repositories",
    });
    await user.click(selectAll);
    expect(
      dialog.getByRole("button", { name: "Add selected (2)" }),
    ).toBeEnabled();
    await user.click(selectAll);
    expect(
      dialog.getByRole("button", { name: "Add selected (0)" }),
    ).toBeDisabled();
  });

  it("warns before an oversized batch and allows selecting a smaller batch", async () => {
    io.settings.recentRepos = Array.from({ length: 199 }, (_, i) =>
      repo("known-" + i),
    );
    io.scan.mockResolvedValue({
      repositories: [first, second],
      skipped: 0,
      limited: false,
    });
    render(<RepositoryAutoScan />);
    const user = userEvent.setup();
    const dialog = await begin(user);
    expect(
      await dialog.findByRole("button", { name: "Add all (2)" }),
    ).toBeDisabled();
    expect(dialog.getByText(/room for 1 more/)).toBeVisible();
    await user.click(
      dialog.getByRole("checkbox", { name: "checkout · team/checkout" }),
    );
    expect(
      dialog.getByRole("button", { name: "Add selected (1)" }),
    ).toBeEnabled();
    expect(io.register).not.toHaveBeenCalled();
  });

  it("does not scan if the native folder picker is cancelled", async () => {
    io.pick.mockResolvedValue(null);
    render(<RepositoryAutoScan />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Auto Scan" }));
    expect(io.scan).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("distinguishes empty results from an incomplete scan and failure", async () => {
    io.scan
      .mockResolvedValueOnce({ repositories: [], skipped: 1, limited: true })
      .mockRejectedValueOnce(new Error("Drive disconnected"));
    render(<RepositoryAutoScan />);
    const user = userEvent.setup();
    const dialog = await begin(user);
    expect(await dialog.findByText("No Git repositories found.")).toBeVisible();
    expect(dialog.getByText(/Scan stopped at its safety limit/)).toBeVisible();
    expect(dialog.getByText(/paths could not be read/)).toBeVisible();
    await user.click(dialog.getByRole("button", { name: "Done" }));
    await begin(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not scan this folder.",
    );
  });
});
