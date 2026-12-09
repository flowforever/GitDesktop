// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RepositoryAutoScan } from "@/features/welcome/RepositoryAutoScan";

const io = vi.hoisted(() => ({
  pick: vi.fn(),
  scan: vi.fn(),
  open: vi.fn(),
  toastError: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: io.pick }));
vi.mock("@/lib/git/api", () => ({ scanLocalRepositories: io.scan }));
vi.mock("@/features/repository/useOpenRepoByPath", () => ({
  useOpenRepoByPath: () => io.open,
}));
vi.mock("@/lib/toast", () => ({ toastError: io.toastError }));

describe("Repositories Auto Scan", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(cleanup);

  it("picks a folder and opens a scanned checkout only after choosing its row", async () => {
    io.pick.mockResolvedValue("/demo/Projects");
    io.scan.mockResolvedValue({
      repositories: [
        {
          name: "checkout",
          path: "/demo/Projects/folder/checkout",
          bare: false,
        },
        { name: "backup.git", path: "/demo/Projects/backup.git", bare: true },
      ],
      skipped: 0,
      limited: false,
    });
    io.open.mockResolvedValue(true);
    render(<RepositoryAutoScan />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Auto Scan" }));
    expect(
      await screen.findByRole("dialog", { name: "Auto Scan results" }),
    ).toBeVisible();
    expect(io.pick).toHaveBeenCalledWith(
      expect.objectContaining({ directory: true, multiple: false }),
    );
    expect(io.scan).toHaveBeenCalledWith("/demo/Projects");
    expect(screen.getByText("/demo/Projects/folder/checkout")).toBeVisible();
    expect(screen.getByText("Bare repository")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Open backup.git" }),
    ).toBeNull();
    expect(io.open).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Open checkout" }));
    expect(io.open).toHaveBeenCalledWith(
      "/demo/Projects/folder/checkout",
      "picker",
    );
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
    io.pick.mockResolvedValue("/demo/Projects");
    io.scan
      .mockResolvedValueOnce({ repositories: [], skipped: 1, limited: true })
      .mockRejectedValueOnce(new Error("Drive disconnected"));
    render(<RepositoryAutoScan />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Auto Scan" }));
    expect(await screen.findByText("No Git repositories found.")).toBeVisible();
    expect(screen.getByText(/Scan stopped at its safety limit/)).toBeVisible();
    expect(screen.getByText(/paths could not be read/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Done" }));
    await user.click(screen.getByRole("button", { name: "Auto Scan" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not scan this folder.",
    );
  });
});
