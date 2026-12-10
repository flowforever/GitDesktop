import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useTrayWorktreeNavigation } from "@/features/agent-progress/use-tray-worktree-navigation";

const mock = vi.hoisted(() => ({
  listen: vi.fn(),
  open: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true }));
vi.mock("@tauri-apps/api/event", () => ({ listen: mock.listen }));
vi.mock("@/features/repository/useOpenRepoByPath", () => ({
  useOpenWorktree: () => mock.open,
}));

describe("tray worktree navigation", () => {
  it("opens the exact checkout in Changes and ignores stale or invalid events", async () => {
    mock.open.mockClear();
    mock.listen.mockClear();
    const off = vi.fn();
    mock.listen.mockResolvedValue(off);
    const hook = renderHook(
      ({ enabled }) => useTrayWorktreeNavigation(enabled),
      {
        initialProps: { enabled: true },
      },
    );
    const [event, notify] = mock.listen.mock.calls[0];
    expect(event).toBe("tray-open-worktree");
    act(() => {
      notify({ payload: "https://example.test/repo" });
      notify({ payload: { path: "/unexpected" } });
      notify({ payload: "/tmp/worktrees/review" });
      notify({ payload: "C:\\Projects\\checkout" });
    });
    expect(mock.open.mock.calls).toEqual([
      ["/tmp/worktrees/review", undefined, { tab: "changes" }],
      ["C:\\Projects\\checkout", undefined, { tab: "changes" }],
    ]);
    hook.rerender({ enabled: false });
    act(() => notify({ payload: "/tmp/hidden" }));
    hook.unmount();
    await waitFor(() => expect(off).toHaveBeenCalledTimes(1));
    act(() => notify({ payload: "/tmp/late" }));
    expect(mock.open).toHaveBeenCalledTimes(2);
  });
});
