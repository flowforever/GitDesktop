// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  RepoWorkbenchTabs,
  readRepoWorkbenchPins,
} from "@/features/repository/RepoWorkbenchTabs";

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
  localStorage.clear();
  launch.settings.externalEditor = "/tools/code";
});

const checkout = "/demo/worktrees/review";
function renderTabs(
  onSelect = vi.fn(),
  tools: React.ComponentProps<typeof RepoWorkbenchTabs>["tools"] = [],
) {
  render(
    <RepoWorkbenchTabs
      repoPath={checkout}
      tab="changes"
      tools={tools}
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

describe("Customize repository tabs", () => {
  it("reorders and unpins visible views without losing the stored preference", async () => {
    const tools = [
      { tab: "compare", label: "Compare", binding: null },
      { tab: "actions", label: "Actions", binding: null },
      { tab: "issues", label: "Issues", binding: null },
    ] as const;
    renderTabs(vi.fn(), [...tools]);
    const user = userEvent.setup();
    const open = async () => {
      await user.click(
        screen.getByRole("button", { name: "Repository tools" }),
      );
      await user.click(
        await screen.findByRole("menuitem", { name: "Customize Tabs" }),
      );
      return screen.findByRole("dialog", { name: "Customize repository tabs" });
    };
    await open();
    expect(screen.queryByText("Analysis & agents")).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Compare" })).toBeChecked();
    expect(
      screen.getByRole("button", { name: "Move View history up" }),
    ).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Move Actions up" }));
    expect(readRepoWorkbenchPins()).toEqual(["history", "actions", "compare"]);

    await user.click(screen.getByRole("checkbox", { name: "Compare" }));
    await user.click(screen.getByRole("checkbox", { name: "Actions" }));
    await user.click(screen.getByRole("checkbox", { name: "View history" }));
    expect(screen.getByText(/No tools pinned/)).toBeInTheDocument();
    const issues = screen.getByRole("checkbox", { name: "Issues" });
    issues.focus();
    await user.keyboard(" ");
    expect(issues).toBeChecked();
    expect(readRepoWorkbenchPins()).toEqual(["issues"]);
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(
      await screen.findByRole("tab", { name: "Issues" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("tab", { name: "Compare" }),
    ).not.toBeInTheDocument();
    await open();
    expect(screen.getByRole("checkbox", { name: "Issues" })).toBeChecked();
  });
});

it("uses the same checkout tools in the menu and dialog and reuses the worktree actions when pinned", async () => {
  const onSelect = renderTabs();
  const user = userEvent.setup();
  const menu = screen.getByRole("button", { name: "Repository tools" });
  const labels = [
    "Open in Visual Studio Code",
    "Open in terminal",
    "View history",
  ];
  await user.click(menu);
  for (const name of labels)
    expect(await screen.findByRole("menuitem", { name })).toBeVisible();
  await user.click(screen.getByRole("menuitem", { name: "Customize Tabs" }));
  for (const name of labels.slice(0, 2))
    await user.click(await screen.findByRole("checkbox", { name }));
  expect(screen.getByRole("checkbox", { name: "View history" })).toBeChecked();
  await user.click(screen.getByRole("button", { name: "Done" }));
  expect(screen.getAllByRole("tab", { name: "View history" })).toHaveLength(1);
  await user.click(screen.getByRole("tab", { name: "View history" }));
  expect(onSelect).toHaveBeenCalledWith("history");
  await user.click(screen.getByRole("button", { name: labels[0] }));
  await user.click(screen.getByRole("button", { name: labels[1] }));
  expect(launch.editor).toHaveBeenCalledWith("/tools/code", checkout);
  expect(launch.terminal.mock.calls[0]?.[0]).toBe(checkout);
  cleanup();
  renderTabs();
  expect(screen.getByRole("button", { name: labels[0] })).toBeVisible();
  expect(screen.getByRole("button", { name: labels[1] })).toBeVisible();
});

it("uses the same file-manager fallback when no editor is configured", async () => {
  launch.settings.externalEditor = "";
  renderTabs();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Repository tools" }));
  expect(
    await screen.findByRole("menuitem", { name: "Show in Explorer" }),
  ).toBeVisible();
  await user.click(screen.getByRole("menuitem", { name: "Customize Tabs" }));
  await user.click(
    await screen.findByRole("checkbox", { name: "Show in Explorer" }),
  );
  await user.click(screen.getByRole("button", { name: "Done" }));
  await user.click(screen.getByRole("button", { name: "Show in Explorer" }));
  expect(launch.reveal).toHaveBeenCalledWith(checkout);
});
