import { beforeEach, describe, expect, it, vi } from "vitest";
import { useMrChatStore } from "@/features/pulls/mr-chat/store";
import {
  getReviewChatSelection,
  rememberReviewChatSelection,
} from "@/features/pulls/mr-chat/window-selection";
import {
  captureReview,
  focusDetachedReview,
  forgetDetachedWindow,
  getReviewScroll,
  hydrateReview,
  rememberDetachedReview,
  saveReviewScroll,
  useDetachedReviews,
} from "@/features/review-windows/bridge";
import {
  receiveReturnedReview,
  relinquishMainReview,
} from "@/features/review-windows/useReviewWindows";
import { exportMrDrafts, importMrDrafts } from "@/lib/pulls/mr-document-drafts";
import { registerRepoShellWarmup, useUiStore } from "@/lib/stores/ui";
import { documentId, type MrDocument } from "@/lib/stores/work-documents";

const native = vi.hoisted(() => ({ invoke: vi.fn(async () => undefined) }));
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/core")>()),
  isTauri: () => true,
  invoke: native.invoke,
}));

const doc: MrDocument = {
  number: 42,
  host: "GitLab.Example",
  repoFullName: "demo/shop",
  title: "Test review",
  repoPath: "/demo/shop",
  repoName: "shop",
  section: "files",
  selectedPath: "src/cart.ts",
  selectedCommitOid: "a".repeat(40),
};
const id = documentId(doc);
const chat = {
  id: "session-1",
  mr: { ...doc, provider: "gitlab" as const },
  repoPath: doc.repoPath,
  agent: "codex" as const,
  model: "",
  effort: "",
  readOnly: true,
  nativeSessionId: "native-1",
  state: "active" as const,
  running: false,
  turns: [],
};

beforeEach(() => {
  native.invoke.mockClear();
  useDetachedReviews.setState({ labels: {}, dragActive: false });
  useMrChatStore.setState({ sessions: [], queued: {} });
});

describe("MR window transfer", () => {
  it("transfers only the chosen review's draft, file, scroll, and selected chat", () => {
    importMrDrafts(id, {
      [`${id}|comment`]: "Unsent note",
      "other|comment": "Not this review",
    });
    importMrDrafts("other", { "other|comment": "Other note" });
    useMrChatStore.setState({ sessions: [chat] });
    rememberReviewChatSelection(id, chat.id);
    saveReviewScroll(id, "diff", { top: 920, left: 42 });
    const snapshot = JSON.parse(JSON.stringify(captureReview(doc)));
    expect(snapshot.document).toMatchObject({
      section: "files",
      selectedPath: "src/cart.ts",
    });
    expect(snapshot.drafts).toEqual({ [`${id}|comment`]: "Unsent note" });
    importMrDrafts(id, {});
    useMrChatStore.setState({ sessions: [] });
    rememberReviewChatSelection(id, undefined);
    hydrateReview(snapshot);
    expect(exportMrDrafts("other")).toEqual({ "other|comment": "Other note" });
    expect(exportMrDrafts(id)).toEqual(snapshot.drafts);
    expect(getReviewScroll(id).diff).toEqual({ top: 920, left: 42 });
    expect(useMrChatStore.getState().sessions[0].nativeSessionId).toBe(
      "native-1",
    );
    expect(getReviewChatSelection(id)).toBe(chat.id);
  });

  it("protects a running agent channel during handoff", () => {
    useMrChatStore.setState({ sessions: [{ ...chat, running: true }] });
    expect(() => captureReview(doc)).toThrow("Wait for AI Chat");
  });

  it("focuses the one detached owner regardless of URL case until it closes", () => {
    rememberDetachedReview(id, "mr-review-1");
    expect(
      focusDetachedReview(documentId({ ...doc, repoFullName: "DEMO/SHOP" })),
    ).toBe(true);
    expect(native.invoke).toHaveBeenCalledWith("review_window_show", {
      label: "mr-review-1",
    });
    forgetDetachedWindow("mr-review-1");
    expect(focusDetachedReview(id)).toBe(false);
  });
});

describe("docking ownership", () => {
  const label = "mr-review-1";

  it("restores the detached owner while Settings is dirty, then docks on retry", async () => {
    const original = useUiStore.getState();
    try {
      const guard = vi.fn();
      useUiStore.setState({
        view: "settings",
        repoPath: doc.repoPath,
        settingsLeaveGuard: guard,
      });
      rememberDetachedReview(id, label);
      importMrDrafts(id, { [`${id}|comment`]: "Main draft before docking" });
      const snapshot = {
        ...captureReview(doc),
        drafts: { [`${id}|comment`]: "Detached comment" },
      };
      await receiveReturnedReview({ label, snapshot, dock: true });
      expect(useUiStore.getState().view).toBe("settings");
      expect(guard).not.toHaveBeenCalled();
      expect(exportMrDrafts(id)).toEqual({
        [`${id}|comment`]: "Main draft before docking",
      });
      expect(focusDetachedReview(id)).toBe(true);
      expect(native.invoke).not.toHaveBeenCalledWith("review_window_destroy", {
        label,
      });
      expect(native.invoke).toHaveBeenCalledWith("review_window_cancel_dock", {
        label,
        message: expect.stringContaining("Settings"),
      });

      useUiStore.setState({ settingsLeaveGuard: null });
      await receiveReturnedReview({ label, snapshot, dock: true });
      expect(useUiStore.getState().workDocuments.activeId).toBe(id);
      expect(exportMrDrafts(id)).toEqual(snapshot.drafts);
      expect(native.invoke).toHaveBeenLastCalledWith("review_window_destroy", {
        label,
      });
      expect(focusDetachedReview(id)).toBe(false);
    } finally {
      useUiStore.setState(original);
    }
  });

  it("keeps the detached owner during warm-up and restores it after a superseded move", async () => {
    const original = useUiStore.getState();
    vi.useFakeTimers();
    try {
      let settle: () => void = () => undefined;
      const settled = new Promise<void>((resolve) => {
        settle = resolve;
      });
      registerRepoShellWarmup(() => ({ settled, stillCurrent: () => false }));
      useUiStore.setState({ view: "mywork", repoPath: "/demo/other" });
      rememberDetachedReview(id, label);
      const done = receiveReturnedReview({
        label,
        snapshot: captureReview(doc),
        dock: true,
      });
      expect(focusDetachedReview(id)).toBe(true);
      expect(native.invoke).not.toHaveBeenCalledWith("review_window_destroy", {
        label,
      });
      settle();
      await vi.advanceTimersByTimeAsync(5000);
      await done;
      expect(useUiStore.getState().repoPath).toBe("/demo/other");
      expect(native.invoke).toHaveBeenLastCalledWith(
        "review_window_cancel_dock",
        {
          label,
          message: expect.stringContaining("interrupted"),
        },
      );
      expect(focusDetachedReview(id)).toBe(true);
    } finally {
      registerRepoShellWarmup(() => ({
        settled: Promise.resolve(),
        stillCurrent: () => true,
      }));
      useUiStore.setState(original);
      vi.useRealTimers();
    }
  });
});

describe("detaching from the main title bar", () => {
  it("waits for the deferred WebView transition before releasing the selected MR", async () => {
    const initial = useUiStore.getState();
    const saved = Object.getOwnPropertyDescriptor(
      document,
      "startViewTransition",
    );
    let apply: (() => void) | undefined;
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: (update: () => void) => {
        apply = update;
        return {
          ready: Promise.resolve(),
          finished: Promise.resolve(),
          skipTransition: () => undefined,
        };
      },
    });
    try {
      const other = { ...doc, number: 41 };
      useUiStore.setState({
        view: "repo",
        repoPath: doc.repoPath,
        repoTab: "pulls",
        selectedPr: { kind: "remote", id: String(doc.number) },
        workDocuments: { documents: [other, doc], activeId: id },
      });
      let released: boolean | undefined;
      const move = relinquishMainReview(id).then((ok) => {
        released = ok;
      });
      await Promise.resolve();
      expect(released).toBeUndefined();
      expect(useUiStore.getState().workDocuments.activeId).toBe(id);
      expect(apply).toBeTypeOf("function");
      apply?.();
      await move;
      expect(released).toBe(true);
      expect(useUiStore.getState().view).toBe("mywork");
      expect(useUiStore.getState().workDocuments).toMatchObject({
        documents: [other],
        activeId: null,
      });
    } finally {
      if (saved) Object.defineProperty(document, "startViewTransition", saved);
      else Reflect.deleteProperty(document, "startViewTransition");
      useUiStore.setState(initial);
    }
  });

  it("does not switch pages when moving a background MR", async () => {
    const initial = useUiStore.getState();
    const other = { ...doc, number: 41 };
    const otherId = documentId(other);
    try {
      useUiStore.setState({
        view: "repo",
        repoPath: doc.repoPath,
        repoTab: "pulls",
        selectedPr: { kind: "remote", id: String(other.number) },
        workDocuments: { documents: [other, doc], activeId: otherId },
      });
      await expect(relinquishMainReview(id)).resolves.toBe(true);
      expect(useUiStore.getState()).toMatchObject({
        view: "repo",
        selectedPr: { kind: "remote", id: String(other.number) },
        workDocuments: { documents: [other], activeId: otherId },
      });
    } finally {
      useUiStore.setState(initial);
    }
  });
});
