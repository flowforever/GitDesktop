// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import {
  AgentActivityStrip,
  AgentFileMark,
} from "@/features/agent-progress/ActivityIndicators";
import {
  type AgentFileEvent,
  fileActivityMarks,
  followableFiles,
  latestWorktreeActivityMs,
  recentWorktreesFirst,
  useWorktreeActivity,
} from "@/features/agent-progress/activity";
import { useFollowLatest } from "@/features/agent-progress/use-follow-latest";
import { AgentIntegrationsSection } from "@/features/settings/AgentIntegrationsSection";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/lib/tauri/invoke", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tauri/invoke")>()),
  invoke,
}));
vi.mock("@/lib/settings/queries", () => ({
  useSettings: () => ({
    data: { recentRepos: [{ path: "/repos/demo", name: "demo" }] },
  }),
  useAiEnabled: () => true,
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const patch: AgentFileEvent = {
  provider: "codex",
  sessionId: "a",
  toolUseId: "1",
  worktreePath: "/worktree/a",
  paths: ["src/app.ts"],
  status: "pending",
  timestamp: 100,
};

it("distinguishes an edit in progress, Git evidence, and overlapping sessions", () => {
  const changed = new Set(["src/app.ts"]);
  const completed = { ...patch, status: "reported" as const };
  expect(fileActivityMarks([patch], new Set()).get("src/app.ts")).toBe(
    "editing",
  );
  expect(fileActivityMarks([completed], new Set()).has("src/app.ts")).toBe(
    false,
  );
  expect(fileActivityMarks([completed], changed).get("src/app.ts")).toBe(
    "reported",
  );
  expect(
    fileActivityMarks(
      [completed, { ...patch, provider: "claude", sessionId: "b" }],
      changed,
    ).get("src/app.ts"),
  ).toBe("editing");
  expect(
    fileActivityMarks(
      [
        completed,
        { ...patch, provider: "claude", sessionId: "b", status: "reported" },
      ],
      changed,
    ).get("src/app.ts"),
  ).toBe("uncertain");
});

it("keeps the before-write path in an expandable activity strip, not in stage controls", async () => {
  const user = userEvent.setup();
  render(<AgentActivityStrip events={[patch]} changed={new Set()} />);
  await user.click(screen.getByText("Codex"));
  expect(screen.getByText("Waiting for a Git change")).toBeVisible();
  expect(screen.queryByRole("button", { name: /stage/i })).toBeNull();
});

it("previews Codex setup before install and keeps installed distinct from an event", async () => {
  const connection = {
    provider: "codex",
    configPath: "/home/demo/.codex/hooks.json",
    installed: false,
    lastEventAt: null,
  };
  let installed = false;
  invoke.mockImplementation(async (command, args) => {
    if (command === "agent_progress_settings")
      return { scopeRoots: [], providers: [{ ...connection, installed }] };
    if (command === "agent_progress_configure") {
      if (args.action === "install") installed = true;
      return { ...connection, installed, changes: ["PreToolUse: apply_patch"] };
    }
    throw new Error(command);
  });
  const user = userEvent.setup();
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <AgentIntegrationsSection />
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole("button", { name: "Connect" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText(connection.configPath)).toBeVisible();
  expect(installed).toBe(false);
  await user.click(
    within(dialog).getByRole("button", { name: "Install hooks" }),
  );
  expect(
    await screen.findByText("Installed · waiting for an event"),
  ).toBeVisible();
  expect(invoke).toHaveBeenCalledWith(
    "agent_progress_configure",
    expect.objectContaining({ action: "install", provider: "codex" }),
  );
  expect(screen.queryByText(/Last event/)).toBeNull();
});

it("opts into automatic tracking once and restores manual selections when turned off", async () => {
  let autoTrackRegistered = false;
  invoke.mockImplementation(async (command, args) => {
    if (command === "agent_progress_settings") {
      return {
        autoTrackRegistered,
        scopeRoots: ["/repos/demo"],
        providers: [],
      };
    }
    if (command === "agent_progress_set_auto_tracking") {
      autoTrackRegistered = args.enabled;
      return;
    }
    throw new Error(command);
  });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AgentIntegrationsSection />
    </QueryClientProvider>,
  );
  const setting = await screen.findByRole("switch", {
    name: "Automatically track added repositories",
  });
  expect(
    await screen.findByRole("button", { name: "Stop tracking: demo" }),
  ).toBeEnabled();
  expect(setting).not.toBeChecked();
  await user.click(setting);
  await waitFor(() => expect(setting).toBeChecked());
  expect(
    screen.queryByRole("button", { name: "Stop tracking: demo" }),
  ).toBeNull();
  expect(invoke).toHaveBeenCalledWith("agent_progress_set_auto_tracking", {
    enabled: true,
  });
  await user.click(setting);
  expect(
    await screen.findByRole("button", { name: "Stop tracking: demo" }),
  ).toBeEnabled();
  expect(setting).not.toBeChecked();
  expect(invoke.mock.calls.map(([command]) => command)).not.toContain(
    "agent_progress_set_scope",
  );
});

it("loads worktree activity in automatic mode with no manual selections", async () => {
  invoke.mockImplementation(async (command, args) => {
    if (command === "agent_progress_settings")
      return { autoTrackRegistered: true, scopeRoots: [], providers: [] };
    if (
      command === "agent_progress_read" &&
      args.repoPath === patch.worktreePath
    )
      return { scopeEnabled: true, events: [patch] };
    throw new Error(command);
  });
  function Worktree() {
    return (
      <output>{useWorktreeActivity(patch.worktreePath, true).length}</output>
    );
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Worktree />
    </QueryClientProvider>,
  );
  await waitFor(() =>
    expect(screen.getByRole("status")).toHaveTextContent("1"),
  );
});

it("sorts worktrees newest first using either observation, keeping the paths distinct", () => {
  const a = { path: "/worktree/a", lastActivityMs: 10 };
  const b = { path: "/worktree/b", lastActivityMs: 40 };
  const c = { path: "/worktree/c", lastActivityMs: null };
  expect(recentWorktreesFirst([c, a, b], [patch])).toEqual([a, b, c]);
  expect(recentWorktreesFirst([c, a, b], [])).toEqual([b, a, c]);
});

it("shows the edit pulse only until the tool is no longer editing", () => {
  const { container, rerender } = render(<AgentFileMark mark="editing" />);
  expect(screen.getByText("Editing")).toBeVisible();
  expect(container.querySelector("[data-agent-edit-pulse]")).not.toBeNull();
  rerender(<AgentFileMark mark="reported" />);
  expect(screen.getByText("Agent reported · Git change")).toBeVisible();
  expect(container.querySelector("[data-agent-edit-pulse]")).toBeNull();
});

it("follows only a fresh unambiguous event verified by a subsequent Git read", () => {
  const report = { ...patch, status: "reported" as const, timestamp: 200 };
  const changed = new Set(report.paths);
  expect(followableFiles([report], changed, 100, 199)).toEqual([]);
  expect(followableFiles([report], changed, 200, 201)).toEqual([]);
  expect(followableFiles([report], new Set(), 100, 201)).toEqual([]);
  expect(followableFiles([report], changed, 100, 201)[0]?.path).toBe(
    "src/app.ts",
  );
});

it("can pause Follow latest and opens only diff-confirmed history rows", async () => {
  const onFollowChange = vi.fn();
  const onOpenDiff = vi.fn();
  const user = userEvent.setup();
  render(
    <AgentActivityStrip
      events={[
        { ...patch, status: "reported" },
        { ...patch, toolUseId: "2", paths: ["src/wait.ts"] },
      ]}
      changed={new Set(["src/app.ts"])}
      following
      highlight={{ path: "src/app.ts", timestamp: 200 }}
      onFollowChange={onFollowChange}
      onOpenDiff={onOpenDiff}
    />,
  );
  await user.click(screen.getByText("Codex"));
  const follow = screen.getByRole("switch", { name: "Follow latest" });
  expect(follow).toHaveAttribute("aria-checked", "true");
  expect(screen.getByText("Just followed:")).toBeVisible();
  expect(onOpenDiff).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "src/wait.ts" })).toBeNull();
  await user.click(follow);
  expect(onFollowChange).toHaveBeenCalledWith(false);
  await user.click(screen.getByRole("button", { name: "src/app.ts" }));
  expect(onOpenDiff).toHaveBeenCalledExactlyOnceWith("src/app.ts");
});

it("shows each confirmed file in a batch, waits before switching, and stops on manual scroll", () => {
  const openDiff = vi.fn(() => true);
  vi.useFakeTimers();
  vi.setSystemTime(1000);
  const changed = new Set(["src/a.ts", "src/z.ts"]);
  const repoPath = patch.worktreePath;
  const batch = (timestamp: number): AgentFileEvent => ({
    ...patch,
    status: "reported",
    timestamp,
    toolUseId: String(timestamp),
    paths: ["src/z.ts", "src/a.ts"],
  });
  const view = (
    events: AgentFileEvent[],
    confirmedAt: number,
    active = true,
  ) => ({
    repoPath,
    active,
    events,
    changed,
    confirmedAt,
    blocked: false,
    openDiff,
  });
  const { result, rerender, unmount } = renderHook(useFollowLatest, {
    initialProps: view([batch(999)], 1000),
  });
  try {
    expect(result.current.following).toBe(true);
    expect(openDiff).not.toHaveBeenCalled();
    rerender(view([batch(1010)], 1000));
    expect(openDiff).not.toHaveBeenCalled();
    rerender(view([batch(1010)], 1011));
    expect(openDiff).toHaveBeenCalledExactlyOnceWith("src/a.ts");
    expect(result.current.highlight?.path).toBe("src/a.ts");
    rerender(view([batch(1010)], 1020));
    act(() => vi.advanceTimersByTime(2499));
    expect(openDiff).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(1));
    expect(openDiff).toHaveBeenNthCalledWith(2, "src/z.ts");
    expect(result.current.highlight?.path).toBe("src/z.ts");
    act(() => vi.advanceTimersByTime(2500));
    expect(openDiff).toHaveBeenCalledTimes(2);
    expect(result.current.highlight).toBeUndefined();

    // A second batch begins. Pausing after its first diff drops its queue.
    rerender(view([batch(6010)], 6011));
    expect(openDiff).toHaveBeenNthCalledWith(3, "src/a.ts");

    // Browsing drops this sequence without changing the switch.
    vi.setSystemTime(6030);
    act(() => window.dispatchEvent(new Event("wheel")));
    expect(result.current.following).toBe(true);
    expect(result.current.highlight).toBeUndefined();
    rerender(view([{ ...batch(6035), toolUseId: "6010" }], 6036));
    act(() => vi.advanceTimersByTime(2500));
    expect(openDiff).toHaveBeenCalledTimes(3);

    // A later batch follows by itself. Only the toggle turns following off.
    rerender(view([batch(8601)], 8602));
    expect(openDiff).toHaveBeenNthCalledWith(4, "src/a.ts");
    vi.setSystemTime(8610);
    act(() => result.current.setFollowing(false));
    rerender(view([batch(8615)], 8616, false));
    rerender(view([batch(8615)], 8616));
    act(() => vi.advanceTimersByTime(2500));
    expect(result.current.following).toBe(false);
    expect(openDiff).toHaveBeenCalledTimes(4);
  } finally {
    unmount();
    vi.useRealTimers();
  }
});

it("uses the same checkout update time for display and order", () => {
  const tree = { path: "/worktree/a", lastActivityMs: 40 };
  const unknown = { path: "/worktree/c", lastActivityMs: null };
  const older = { ...patch, worktreePath: tree.path, timestamp: 10 };
  const newer = { ...patch, worktreePath: tree.path, timestamp: 90 };
  const unrelated = {
    ...patch,
    worktreePath: "/worktree/other",
    timestamp: 100,
  };
  expect(latestWorktreeActivityMs(tree, [older, unrelated])).toBe(40);
  expect(latestWorktreeActivityMs(tree, [older, unrelated, newer])).toBe(90);
  expect(
    latestWorktreeActivityMs(unknown, [older, unrelated, newer]),
  ).toBeNull();
  expect(recentWorktreesFirst([unknown, tree], [newer])).toEqual([
    tree,
    unknown,
  ]);
});
