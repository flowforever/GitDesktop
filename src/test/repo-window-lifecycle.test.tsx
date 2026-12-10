import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DetachedRepoWindow } from "@/features/repo-windows/DetachedRepoWindow";
import {
  forgetRepoWindow,
  rememberRepoWindow,
  repoWindowMatches,
} from "@/features/repo-windows/ownership";
import { captureRepoWindow } from "@/features/repo-windows/snapshot";
import { useRepoWindows } from "@/features/repo-windows/useRepoWindows";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { repositoryDocumentId } from "@/lib/stores/work-documents";

const mocked = vi.hoisted(() => ({
  call: vi.fn<
    (name: string, data?: Record<string, unknown>) => Promise<unknown>
  >(),
  listeners: new Map<string, (event: { payload: unknown }) => void>(),
}));

vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/core")>()),
  invoke: mocked.call,
  isTauri: () => true,
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (
    event: string,
    handler: (value: { payload: unknown }) => void,
  ) => {
    mocked.listeners.set(event, handler);
    return () => mocked.listeners.delete(event);
  },
}));
vi.mock("@tauri-apps/api/window", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/window")>()),
  getCurrentWindow: () => ({
    label: "repo-work-20",
    onFocusChanged: async () => () => undefined,
  }),
}));
vi.mock("@/features/repository/RepositoryView", async () => {
  const { useUiStore: store } = await import("@/lib/stores/ui");
  return {
    RepositoryView: () => <div>{store((state) => state.repoTab)}</div>,
  };
});
vi.mock("@/lib/git/api/repo", async (original) => ({
  ...(await original<typeof import("@/lib/git/api/repo")>()),
  validateRepo: async (path: string) => ({ root: path, name: "project" }),
}));
vi.mock("@/lib/toast", async (original) => ({
  ...(await original<typeof import("@/lib/toast")>()),
  toastError: vi.fn(),
}));
const label = "repo-work-20";
const checkout = { root: "/repos/project", name: "project" };
const id = repositoryDocumentId({ repoPath: checkout.root });
const ui = () => useUiStore.getState();
const emit = (name: string, payload: unknown) => {
  const listener = mocked.listeners.get(name);
  if (!listener) throw new Error(`No listener: ${name}`);
  listener({ payload });
};
function setDraft(title: string) {
  useUiStore.setState({
    commitDrafts: {
      [`${checkout.root}:main`]: {
        title,
        body: "",
        coAuthors: [],
        aiGenerated: false,
        amendingHash: null,
        amendingBranch: null,
      },
    },
  });
}
beforeEach(() => {
  mocked.call.mockReset();
  useUiStore.setState(useUiStore.getInitialState(), true);
  ui().openRepo(checkout);
});
afterEach(() => {
  cleanup();
  forgetRepoWindow(label);
  mocked.listeners.clear();
});

describe("repository window lifecycle", () => {
  it("waits for native ready before relinquishing, then returns the newer draft once", async () => {
    setDraft("main draft");
    let ready!: () => void;
    const readyRequest = new Promise<void>((resolve) => {
      ready = resolve;
    });
    let returnSnapshot = captureRepoWindow(id);
    if (!returnSnapshot) throw new Error("Missing fixture snapshot");
    returnSnapshot = {
      ...returnSnapshot,
      drafts: Object.fromEntries(
        Object.entries(returnSnapshot.drafts).map(([key, draft]) => [
          key,
          { ...draft, title: "detached draft" },
        ]),
      ),
    };
    mocked.call.mockImplementation(async (name) => {
      if (name === "repo_window_manifest") return [];
      if (name === "repo_window_open") {
        await readyRequest;
        emit("repo-window-ready", label);
        return label;
      }
      if (name === "repo_window_activate") {
        expect(ui().workDocuments.repositories).toHaveLength(0);
        return;
      }
      if (name === "repo_window_read_return") return returnSnapshot;
    });

    const { result } = renderHook(useRepoWindows);
    await waitFor(() => expect(result.current.detach).toBeDefined());
    let transfer: Promise<void> | undefined;
    act(() => {
      transfer = result.current.detach?.(id);
    });
    expect(result.current.moving).toBe(id);
    expect(ui().workDocuments.activeId).toBe(id);
    await act(async () => {
      ready();
      await transfer;
    });
    expect(repoWindowMatches(id, label)).toBe(true);
    await act(async () => {
      emit("repo-window-returned", label);
      emit("repo-window-returned", label);
    });
    expect(ui().workDocuments.activeId).toBe(id);
    expect(ui().commitDrafts[`${checkout.root}:main`]?.title).toBe(
      "detached draft",
    );
    expect(
      mocked.call.mock.calls.filter(
        ([name]) => name === "repo_window_read_return",
      ),
    ).toHaveLength(1);
    expect(mocked.call).toHaveBeenLastCalledWith("repo_window_finish", {
      label,
      landed: true,
    });
    expect(repoWindowMatches(id, label)).toBe(false);
  });

  it("restores the source draft if the native window cannot activate", async () => {
    setDraft("keep this");
    mocked.call.mockImplementation(async (name) => {
      if (name === "repo_window_manifest") return [];
      if (name === "repo_window_open") {
        emit("repo-window-ready", label);
        return label;
      }
      if (name === "repo_window_activate") throw new Error("show failed");
    });
    const { result } = renderHook(useRepoWindows);
    await waitFor(() => expect(result.current.detach).toBeDefined());
    await act(async () => {
      await result.current.detach?.(id);
    });
    expect(ui().workDocuments.activeId).toBe(id);
    expect(ui().commitDrafts[`${checkout.root}:main`]?.title).toBe("keep this");
    expect(result.current.moving).toBeNull();
    expect(repoWindowMatches(id, label)).toBe(false);
    expect(mocked.call).toHaveBeenLastCalledWith("repo_window_finish", {
      label,
      landed: false,
    });
  });

  it("waits for the Settings leave decision before focusing the owner on Changes", async () => {
    mocked.call.mockResolvedValue(true);
    rememberRepoWindow(id, label);
    useUiStore.setState(useUiStore.getInitialState(), true);
    ui().openSettings("notifications");
    let resume: (() => void) | undefined;
    const guard = vi.fn((proposed: () => void) => {
      resume = proposed;
    });
    ui().setSettingsLeaveGuard(guard);
    const onApplied = vi.fn();

    ui().openRepo(checkout, { tab: "changes", onApplied });
    expect(guard).toHaveBeenCalledOnce();
    expect(mocked.call).not.toHaveBeenCalled();
    expect(onApplied).not.toHaveBeenCalled();
    expect(ui().view).toBe("settings");

    // Cancelling this choice means the guard does not run its resume callback.
    resume = undefined;
    ui().openRepo(checkout, { tab: "changes", onApplied });
    expect(mocked.call).not.toHaveBeenCalled();
    expect(resume).toBeDefined();
    ui().setSettingsLeaveGuard(null);
    await act(async () => resume?.());

    expect(mocked.call).toHaveBeenCalledExactlyOnceWith("repo_window_focus", {
      id,
      tab: "changes",
    });
    expect(onApplied).toHaveBeenCalledOnce();
    expect(ui().workDocuments.repositories ?? []).toHaveLength(0);
    expect(ui().view).toBe("settings");
  });

  it("lands on Changes in the existing detached window and preserves the draft after a refused return", async () => {
    ui().setRepoTab("worktrees");
    setDraft("draft stays in detached window");
    const snapshot = captureRepoWindow(id);
    useUiStore.setState(useUiStore.getInitialState(), true);
    mocked.call.mockImplementation(async (command) => {
      if (command === "repo_window_boot") return { phase: "active", snapshot };
    });

    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity } },
    });
    client.setQueryData(settingsKeys.settings, DEFAULT_SETTINGS);
    render(
      <QueryClientProvider client={client}>
        <DetachedRepoWindow />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("worktrees")).toBeVisible();
    act(() => emit("repo-window-focus-tab", "changes"));
    expect(screen.getByText("changes")).toBeVisible();
    expect(ui().workDocuments.activeId).toBe(id);

    const dock = screen.getByRole("button", { name: "Move to Main Window" });
    await act(async () => fireEvent.click(dock));
    expect(dock).toBeDisabled();
    act(() => emit("repo-window-return-cancelled", label));
    expect(dock).toBeEnabled();
    expect(ui().repoTab).toBe("changes");
    expect(ui().commitDrafts[`${checkout.root}:main`]?.title).toBe(
      "draft stays in detached window",
    );
    sessionStorage.clear();
  });

  it("recovers an in-flight return while the main store remounts", async () => {
    setDraft("return after reload");
    const snapshot = captureRepoWindow(id);
    useUiStore.setState(useUiStore.getInitialState(), true);
    mocked.call.mockImplementation(async (name) => {
      if (name === "repo_window_manifest") {
        emit("repo-window-returned", label);
        return [{ label, id, returning: true }];
      }
      if (name === "repo_window_read_return") return snapshot;
    });
    renderHook(useRepoWindows);
    await waitFor(() => expect(ui().workDocuments.activeId).toBe(id));
    expect(ui().commitDrafts[`${checkout.root}:main`]?.title).toBe(
      "return after reload",
    );
    expect(
      mocked.call.mock.calls.filter(
        ([name]) => name === "repo_window_read_return",
      ),
    ).toHaveLength(1);
  });
});
