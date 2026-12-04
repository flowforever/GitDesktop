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
import { exportMrDrafts, importMrDrafts } from "@/lib/pulls/mr-document-drafts";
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
