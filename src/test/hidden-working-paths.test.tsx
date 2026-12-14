import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AllWorkingFiles } from "@/features/repository/AllWorkingFiles";
import {
  hiddenWorkingRule,
  useWorkingPathVisibility,
  withoutHiddenWorkingPaths,
} from "@/features/repository/hidden-working-paths";
import { gitListTracked } from "@/lib/git/api/workingtree";

vi.mock("@/lib/git/repo-identity", async (original) => ({
  ...(await original<typeof import("@/lib/git/repo-identity")>()),
  repoIdentityStrict: vi.fn(async (repo: string) =>
    repo.startsWith("/shared") ? "/shared/main/.git" : `${repo}/.git`,
  ),
}));
vi.mock("@/lib/git/api/workingtree", async (original) => ({
  ...(await original<typeof import("@/lib/git/api/workingtree")>()),
  gitListTracked: vi.fn(),
  gitListUntracked: vi.fn(async () => []),
}));
vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 33,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        start: index * 33,
      })),
    scrollToIndex: () => undefined,
  }),
}));

function harness() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  };
}

beforeEach(() => localStorage.clear());

describe("Working changes view-only hide rules", () => {
  it("matches exact files and folder descendants without treating paths as globs", () => {
    const rules = new Set(["docs/", "settings[1].json", "file.txt"]);
    expect(hiddenWorkingRule(rules, "docs/nested/abc.md")).toEqual({
      path: "docs",
      folder: true,
    });
    expect(hiddenWorkingRule(rules, "docs-old/a.md")).toBeUndefined();
    expect(hiddenWorkingRule(rules, "docs", true)).toEqual({
      path: "docs",
      folder: true,
    });
    expect(hiddenWorkingRule(rules, "file.txt.bak")).toBeUndefined();
    expect(hiddenWorkingRule(rules, "settings1.json")).toBeUndefined();
    expect(hiddenWorkingRule(rules, "settings[1].json")?.path).toBe(
      "settings[1].json",
    );
  });

  it("shares persisted rules across linked worktrees but not independent clones", async () => {
    const wrapper = harness();
    const a = renderHook(() => useWorkingPathVisibility("/shared/main", true), {
      wrapper,
    });
    const b = renderHook(
      () => useWorkingPathVisibility("/shared/linked", true),
      { wrapper },
    );
    const c = renderHook(
      () => useWorkingPathVisibility("/elsewhere/clone", true),
      { wrapper },
    );
    await waitFor(() =>
      expect([
        a.result.current.ready,
        b.result.current.ready,
        c.result.current.ready,
      ]).toEqual([true, true, true]),
    );
    act(() => a.result.current.change({ path: "docs", folder: true }));
    await waitFor(() =>
      expect(b.result.current.obscured("docs/a.md")).toBe(true),
    );
    expect(c.result.current.obscured("docs/a.md")).toBe(false);
    a.unmount();
    const reloaded = renderHook(
      () => useWorkingPathVisibility("/shared/main", true),
      { wrapper },
    );
    await waitFor(() =>
      expect(reloaded.result.current.obscured("docs/a.md")).toBe(true),
    );
    act(() => b.result.current.toggleShowHidden());
    expect(b.result.current.obscured("docs/a.md")).toBe(false);
    expect(reloaded.result.current.obscured("docs/a.md")).toBe(true);
    expect(
      withoutHiddenWorkingPaths(
        [{ path: "docs/a.md" }, { path: "main.ts" }],
        b.result.current.ruleFor,
      ),
    ).toEqual([{ path: "main.ts" }]);
    act(() => b.result.current.change({ path: "docs/a.md", folder: false }));
    await waitFor(() =>
      expect(reloaded.result.current.obscured("docs/a.md")).toBe(false),
    );
  });

  it("hides and restores a directory through the All files right-click menu", async () => {
    vi.mocked(gitListTracked).mockResolvedValue([
      { path: "docs/README.md", undecodable: false },
      { path: "docs-other/index.md", undecodable: false },
      { path: "main.ts", undecodable: false },
    ]);
    const wrapper = harness();
    function Inventory() {
      const visibility = useWorkingPathVisibility("/shared/main", true);
      return (
        <>
          <button type="button" onClick={visibility.toggleShowHidden}>
            Show hidden
          </button>
          <AllWorkingFiles
            repoPath="/shared/main"
            entries={[]}
            tree
            mayStage={false}
            chosenPath={null}
            onPreview={vi.fn()}
            onDiff={vi.fn()}
            onToggle={vi.fn()}
            visibility={visibility}
          />
        </>
      );
    }
    render(<Inventory />, { wrapper });
    const folder = await screen.findByRole("button", {
      name: "docs",
    });
    fireEvent.contextMenu(folder);
    const hide = await screen.findByRole("menuitem", {
      name: "Hide folder in Changes",
    });
    await waitFor(() =>
      expect(hide).not.toHaveAttribute("aria-disabled", "true"),
    );
    fireEvent.click(hide);
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "docs" })).toBeNull(),
    );
    expect(screen.getByRole("button", { name: "docs-other" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Show hidden" }));
    const revealed = await screen.findByRole("button", {
      name: /docs.*Hidden in Changes|Hidden in Changes.*docs/,
    });
    fireEvent.contextMenu(revealed);
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Unhide folder in Changes" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "docs" })).toBeVisible(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Show hidden" }));
    expect(screen.getByRole("button", { name: "docs" })).toBeVisible();
  });
});
