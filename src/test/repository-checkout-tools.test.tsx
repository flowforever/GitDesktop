// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RepoWorkbenchTabs } from "@/features/repository/RepoWorkbenchTabs";

const launch = vi.hoisted(() => ({
  editor: vi.fn().mockResolvedValue(undefined),
  reveal: vi.fn().mockResolvedValue(undefined),
  terminal: vi.fn().mockResolvedValue(undefined),
  settings: {
    externalEditor: "/tools/code",
    externalEditorName: "Visual Studio Code",
  },
}));

vi.mock("@/features/actions/BranchCiBadge", () => ({
  BranchCiBadge: () => null,
}));
vi.mock("@/lib/git/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/api")>()),
  openInTerminal: launch.terminal,
  openWithDefault: launch.reveal,
  openWithProgram: launch.editor,
}));
vi.mock("@/lib/settings/queries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/settings/queries")>()),
  useSettings: () => ({ data: launch.settings }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  launch.settings.externalEditor = "/tools/code";
});

const checkout = "/demo/worktrees/review";
function renderTabs(onSelect = vi.fn()) {
  render(
    <RepoWorkbenchTabs
      repoPath={checkout}
      tab="changes"
      tools={[]}
      onSelect={onSelect}
      showAutomation={false}
      taskRunning={false}
    />,
  );
  return onSelect;
}

describe("checkout actions in repository Tools", () => {
  it("runs the configured editor and terminal against the active worktree", async () => {
    renderTabs();
    const user = userEvent.setup();
    const menu = screen.getByRole("button", { name: "Repository tools" });
    await user.click(menu);
    await user.click(
      await screen.findByRole("menuitem", {
        name: "Open in Visual Studio Code",
      }),
    );
    expect(launch.editor).toHaveBeenCalledWith("/tools/code", checkout);
    await user.click(menu);
    await user.click(
      await screen.findByRole("menuitem", { name: "Open in terminal" }),
    );
    expect(launch.terminal.mock.calls[0]?.[0]).toBe(checkout);
  });

  it("keeps checkout actions searchable and opens the History tab", async () => {
    const onSelect = renderTabs();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Repository tools" }));
    fireEvent.change(
      await screen.findByRole("textbox", { name: "Find a tool" }),
      { target: { value: "history" } },
    );
    expect(
      screen.queryByRole("menuitem", { name: "Open in terminal" }),
    ).toBeNull();
    await user.click(screen.getByRole("menuitem", { name: "View history" }));
    expect(onSelect).toHaveBeenCalledWith("history");
  });

  it("reveals the current worktree when no editor is configured", async () => {
    launch.settings.externalEditor = "";
    renderTabs();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Repository tools" }));
    await user.click(
      await screen.findByRole("menuitem", { name: "Show in Explorer" }),
    );
    expect(launch.reveal).toHaveBeenCalledWith(checkout);
  });
});
