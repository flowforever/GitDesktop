// @vitest-environment jsdom

import { CopyIcon } from "@phosphor-icons/react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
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
  extra?: Pick<
    React.ComponentProps<typeof RepoWorkbenchTabs>,
    "renderHeader" | "repositoryActions"
  >,
) {
  render(
    <RepoWorkbenchTabs
      repoPath={checkout}
      tab="changes"
      tools={tools}
      onSelect={onSelect}
      showAutomation={false}
      repositoryActions={{
        groups: [],
        onToolsOpenChange: vi.fn(),
        openAutomations: vi.fn(),
        openAutomationHistory: vi.fn(),
      }}
      {...extra}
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
  it("keeps Customize in the menu footer when search has no matches", async () => {
    renderTabs();
    const user = userEvent.setup();
    const trigger = screen.getByRole("button", { name: "Repository tools" });
    await user.click(trigger);
    const menu = await screen.findByRole("menu");
    const list = menu.querySelector("[data-repository-tools-scroll]");
    expect(list).not.toBeNull();
    expect(
      list?.querySelector('[data-repository-tools-column="left"]'),
    ).not.toBeNull();
    const customize = within(menu).getByRole("menuitem", {
      name: "Customize Tabs",
    });
    expect(list).not.toContainElement(customize);
    const search = within(menu).getByRole("textbox", { name: "Find a tool" });
    expect(list).not.toContainElement(search);
    await user.type(search, "unmatched-command");
    expect(within(menu).getByRole("status")).toHaveTextContent(
      "No matching tools",
    );
    expect(
      within(menu).queryByRole("menuitem", { name: "View history" }),
    ).toBeNull();
    await user.click(customize);
    const dialog = await screen.findByRole("dialog", {
      name: "Customize repository tabs",
    });
    expect(
      within(dialog).getByRole("checkbox", { name: "View history" }),
    ).toBeChecked();
    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(trigger).toBeVisible();
    await user.click(trigger);
    expect(
      await screen.findByRole("textbox", { name: "Find a tool" }),
    ).toHaveValue("");
  });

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

it("places one Tools trigger in the host header and searches repository actions alongside views", async () => {
  const copy = vi.fn();
  const remove = vi.fn();
  const onToolsOpenChange = vi.fn();
  renderTabs(
    vi.fn(),
    [
      { tab: "insights", label: "Insights", binding: null },
      { tab: "history", label: "View history", binding: null },
      { tab: "compare", label: "Compare", binding: null },
      { tab: "actions", label: "Actions", binding: null },
    ],
    {
      renderHeader: (tools, navigation) => (
        <header>
          {navigation}
          {tools({ pushBusy: false })}
        </header>
      ),
      repositoryActions: {
        groups: [
          {
            label: "Identity & references",
            entries: [
              {
                key: "copy-path",
                label: "Copy repository path",
                icon: CopyIcon,
                run: copy,
              },
              {
                key: "copy-branch",
                label: "Copy branch name",
                reason: "Detached HEAD",
                icon: CopyIcon,
                run: copy,
              },
            ],
          },
          {
            label: "Repository management",
            entries: [
              {
                key: "remove-repository",
                label: "Remove…",
                icon: CopyIcon,
                run: remove,
                destructive: true,
              },
            ],
          },
        ],
        onToolsOpenChange,
        openAutomations: vi.fn(),
        openAutomationHistory: vi.fn(),
      },
    },
  );
  const user = userEvent.setup();
  const header = screen.getByRole("banner");
  for (const name of [
    "Changes",
    "Merge Requests",
    "Worktrees",
    "View history",
    "Compare",
    "Actions",
  ]) {
    const tab = screen.getByRole("tab", { name });
    expect(header).toContainElement(tab);
  }
  const menu = within(header).getByRole("button", { name: "Repository tools" });
  expect(
    screen.getAllByRole("button", { name: "Repository tools" }),
  ).toHaveLength(1);
  expect(
    screen.queryByRole("button", { name: "Repository actions" }),
  ).toBeNull();
  await user.click(menu);
  await screen.findByRole("menu");
  expect(onToolsOpenChange).toHaveBeenLastCalledWith(true);
  expect(screen.getAllByRole("menuitem", { name: "Insights" })).toHaveLength(1);
  expect(
    screen.getAllByRole("menuitem", { name: "Open in terminal" }),
  ).toHaveLength(1);
  expect(screen.getByRole("menuitem", { name: "Remove…" })).toHaveAttribute(
    "data-variant",
    "destructive",
  );
  const input = screen.getByRole("textbox", { name: "Find a tool" });
  await user.type(input, "copy");
  expect(screen.queryByRole("menuitem", { name: "Insights" })).toBeNull();
  expect(
    screen.getByRole("menuitem", { name: /Copy branch name.*Detached HEAD/ }),
  ).toHaveAttribute("aria-disabled", "true");
  await user.click(
    screen.getByRole("menuitem", { name: "Copy repository path" }),
  );
  expect(copy).toHaveBeenCalledTimes(1);
  expect(remove).not.toHaveBeenCalled();
  expect(onToolsOpenChange).toHaveBeenLastCalledWith(false);
});
