import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useClipboardMergeRequest } from "@/features/mywork/useClipboardMergeRequest";
import type { MyWorkItem } from "@/lib/git/types/forge-repos";
import type { RecentRepo } from "@/lib/settings/api";
import { useUiStore } from "@/lib/stores/ui";
import { documentId } from "@/lib/stores/work-documents";
import { installTransport } from "@/lib/transport";

const native = vi.hoisted(() => ({
  focus: undefined as undefined | ((event: { payload: boolean }) => void),
  initiallyFocused: true,
  read: vi.fn<() => Promise<string | null>>(),
  resolve: vi.fn(),
  unlisten: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    isFocused: async () => native.initiallyFocused,
    onFocusChanged: async (listener: typeof native.focus) => {
      native.focus = listener;
      return native.unlisten;
    },
  }),
}));
vi.mock("@/lib/git/api/gitlab-work", () => ({
  gitlabClipboardMergeRequestUrl: native.read,
  gitlabResolveMergeRequest: native.resolve,
}));

const path = "/work/project";
const repo: RecentRepo = {
  path,
  name: "project",
  host: "git.example.test",
  owner: "sub",
  repoName: "project",
  provider: "gitlab",
  lastOpenedAt: "",
};
const item = {
  provider: "gitlab",
  host: "git.example.test",
  repoOwner: "sub",
  repoFullName: "team/sub/project",
  repoName: "project",
  number: 88,
  title: "Not in the My Work list",
  url: "https://git.example.test/team/sub/project/-/merge_requests/88",
  isPullRequest: true,
} satisfies Partial<MyWorkItem>;
const store = () => useUiStore.getState();
const originRead = vi.fn();
function start(recent: RecentRepo[], enabled = true) {
  const client = new QueryClient();
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useClipboardMergeRequest(enabled, false, recent), {
    wrapper,
  });
}
const focus = (focused: boolean) => {
  act(() => native.focus?.({ payload: focused }));
};

beforeEach(() => {
  vi.clearAllMocks();
  native.focus = undefined;
  native.initiallyFocused = true;
  native.read.mockResolvedValue(item.url);
  native.resolve.mockResolvedValue({ item });
  originRead.mockReturnValue({
    provider: "gitlab",
    host: item.host,
    authority: item.host,
    path: item.repoFullName,
  });
  useUiStore.setState(useUiStore.getInitialState(), true);
  installTransport({
    invoke: async <T,>(command: string, args?: Record<string, unknown>) => {
      if (command === "validate_repo")
        return { root: args?.path, name: "project" } as T;
      if (command === "repo_origin_path") return originRead() as T;
      throw new Error(`Unexpected command ${command}`);
    },
  });
});

describe("opening a copied MR in the app", () => {
  it("opens a verified MR outside the work list on startup", async () => {
    start([repo]);
    await waitFor(() => expect(store().selectedPr?.id).toBe("88"));
    expect(store().workDocuments.documents).toMatchObject([
      { number: 88, repoPath: path, title: item.title },
    ]);
    expect(native.resolve).toHaveBeenCalledWith(item.url);
    expect(originRead).toHaveBeenCalled();
  });

  it("reuses an existing tab on refocus, and does not steal it again", async () => {
    native.initiallyFocused = false;
    const document = {
      ...item,
      repoPath: path,
    };
    useUiStore.setState({
      workDocuments: { documents: [document], activeId: null },
    });
    const view = start([repo]);
    await waitFor(() => expect(native.focus).toBeTypeOf("function"));
    expect(native.read).not.toHaveBeenCalled();
    focus(true);
    await waitFor(() =>
      expect(store().workDocuments.activeId).toBe(documentId(document)),
    );
    expect(store().workDocuments.documents).toHaveLength(1);
    act(() => store().openMyWork());
    focus(false);
    focus(true);
    await waitFor(() => expect(native.read).toHaveBeenCalledTimes(2));
    expect(native.resolve).toHaveBeenCalledTimes(1);
    expect(store().view).toBe("mywork");
    view.unmount();
    await waitFor(() => expect(native.unlisten).toHaveBeenCalledOnce());
  });

  it("requires explicit checkout connection if the current origin disagrees", async () => {
    originRead.mockReturnValue({
      provider: "gitlab",
      host: item.host,
      authority: item.host,
      path: "someone/sub/project",
    });
    start([repo]);
    await waitFor(() =>
      expect(store().workDocumentConnection?.document.number).toBe(88),
    );
    expect(store().workDocuments.documents).toHaveLength(0);
    expect(store().selectedPr).toBeNull();
  });

  it("leaves the clipboard alone when switched off", () => {
    start([repo], false);
    focus(true);
    expect(native.focus).toBeUndefined();
    expect(native.read).not.toHaveBeenCalled();
  });
});
