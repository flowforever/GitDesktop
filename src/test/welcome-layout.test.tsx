import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WelcomeScreen } from "@/features/welcome/WelcomeScreen";
import { loadSettings, type RecentRepo } from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";

vi.mock("@/lib/settings/api", async (original) => ({
  ...(await original<typeof import("@/lib/settings/api")>()),
  loadSettings: vi.fn(),
}));
vi.mock("@/lib/last-checkout/store", async (original) => ({
  ...(await original<typeof import("@/lib/last-checkout/store")>()),
  lastCheckoutReady: vi.fn(async () => undefined),
}));
vi.mock("@/lib/git/worktree", async (original) => ({
  ...(await original<typeof import("@/lib/git/worktree")>()),
  listUserWorktrees: vi.fn(async () => []),
}));

// jsdom has no scrolling implementation; the real repository filter scrolls rows.
Element.prototype.scrollIntoView ??= () => undefined;

const RECENTS = ["alpha", "bravo"].map<RecentRepo>((name) => ({
  path: `/repos/${name}`,
  name,
  repoName: name,
  owner: "team",
  host: "git.test",
  provider: "gitlab",
  visibility: "private",
  isFork: false,
  lastOpenedAt: "2026-11-17T01:00:00Z",
}));
const ACTION_NAMES = [/^Open repository/, /^Clone$/, /^Create$/];

beforeEach(() => {
  useUiStore.setState(useUiStore.getInitialState(), true);
});

function show(recents: RecentRepo[] = RECENTS) {
  const settings = {
    ...structuredClone(DEFAULT_SETTINGS),
    autoCheckUpdates: false,
    seenGuideNudge: true,
    recentRepos: recents,
  };
  vi.mocked(loadSettings).mockResolvedValue(settings);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(settingsKeys.settings, settings);
  client.setQueryData(
    ["repo-owners", recents.map((repo) => repo.path).sort()],
    recents.map((repo) => ({
      path: repo.path,
      owner: repo.owner,
      host: repo.host,
      provider: repo.provider,
      repoName: repo.repoName,
    })),
  );
  render(
    <QueryClientProvider client={client}>
      <WelcomeScreen />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

describe("Repositories workbench", () => {
  it("puts primary actions in the header, with the repository list before recent worktrees", async () => {
    const user = show();
    expect(
      screen.getByRole("heading", { level: 1, name: "Repositories" }),
    ).toBeVisible();
    const actions = screen.getByRole("group", { name: "Repository actions" });
    for (const name of ACTION_NAMES) {
      expect(within(actions).getByRole("button", { name })).toBeVisible();
    }
    const library = screen.getByRole("region", { name: "Local repositories" });
    const worktrees = screen.getByRole("region", { name: "Recent worktrees" });
    expect(
      actions.compareDocumentPosition(library) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      library.compareDocumentPosition(worktrees) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await user.click(
      within(actions).getByRole("button", { name: "More repository actions" }),
    );
    for (const name of ["Explore repositories", "Settings", "User guide"]) {
      expect(await screen.findByRole("menuitem", { name })).toBeVisible();
    }
  });

  it("preserves the empty state and leaves the primary actions usable", () => {
    show([]);
    expect(screen.getByText(/No repositories yet/)).toBeVisible();
    const actions = screen.getByRole("group", { name: "Repository actions" });
    for (const name of ACTION_NAMES) {
      expect(within(actions).getByRole("button", { name })).toBeEnabled();
    }
  });

  it("lets a search find a repo even when its recent group is collapsed", async () => {
    const user = show();
    const recent = screen.getByRole("button", { name: /Recently opened/ });
    expect(recent).toHaveAttribute("aria-expanded", "true");
    await user.click(recent);
    expect(recent).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("option")).toBeNull();
    const filter = screen.getByRole("combobox", {
      name: "Filter repositories",
    });
    await user.type(filter, "bravo");
    expect(screen.getByRole("option", { name: /bravo/ })).toBeVisible();
    await user.clear(filter);
    expect(screen.queryByRole("option")).toBeNull();
    await user.type(filter, "no such repository");
    expect(screen.getByText("No repositories match.")).toBeVisible();
    expect(filter).toHaveFocus();
  });

  it("shows the current repo and keeps alias and worktree actions in the row menu", async () => {
    const user = show();
    act(() => useUiStore.setState({ repoPath: RECENTS[0].path }));
    expect(screen.getByText("Current")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Actions for alpha" }));
    expect(
      await screen.findByRole("menuitem", { name: "Create alias…" }),
    ).toBeVisible();
    expect(screen.getByText("Open worktree")).toBeVisible();
  });
});
