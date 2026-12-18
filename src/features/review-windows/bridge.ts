import { invoke, isTauri } from "@tauri-apps/api/core";
import { create } from "zustand";
import { mrChatKey } from "@/features/pulls/mr-chat/context";
import {
  type MrChatSession,
  useMrChatStore,
} from "@/features/pulls/mr-chat/store";
import {
  exportMrChatUploads,
  importMrChatUploads,
} from "@/features/pulls/mr-chat/uploads";
import {
  getReviewChatSelection,
  receiveReviewChatSelection,
} from "@/features/pulls/mr-chat/window-selection";
import { hasReviewDraftAttachments } from "@/lib/attachments/store";
import { exportMrDrafts, importMrDrafts } from "@/lib/pulls/mr-document-drafts";
import { useDiffLayoutStore } from "@/lib/stores/diff-layout";
import { documentId, type MrDocument } from "@/lib/stores/work-documents";
import {
  navigateDetachedOwner,
  type ReviewDestination,
} from "./navigation-handoff";

export const REVIEW_WINDOW_PREFIX = "mr-review-";
export const REVIEW_OPEN_LOCAL_WORKTREE = "review-open-local-worktree";
export const REVIEW_LINK_DOCUMENT = "review-link-document";

export type ScrollPosition = { top: number; left: number };
export interface ReviewSnapshot {
  document: MrDocument;
  drafts: Record<string, string>;
  chatSessions: MrChatSession[];
  uploads: ReturnType<typeof exportMrChatUploads>;
  chatCollapsed: boolean;
  selectedChat?: string | null;
  scroll: Record<string, ScrollPosition>;
}

export const useDetachedReviews = create<{
  labels: Record<string, string>;
  dragActive: boolean;
}>(() => ({ labels: {}, dragActive: false }));

const scrolls = new Map<string, Record<string, ScrollPosition>>();
export function getReviewScroll(id: string) {
  return scrolls.get(id) ?? {};
}

export function saveReviewScroll(
  id: string,
  slot: string,
  pos: ScrollPosition,
) {
  scrolls.set(id, { ...getReviewScroll(id), [slot]: pos });
}

export function captureReview(doc: MrDocument): ReviewSnapshot {
  const id = documentId(doc);
  const chats = useMrChatStore.getState();
  const chatSessions = chats.sessions.filter((s) => mrChatKey(s.mr) === id);
  // An invoke Channel belongs to the original WebView. Never reopen an active
  // stream as idle or abandon a queued send midway through the move.
  if (
    chatSessions.some((s) => s.running || s.cancelling || chats.queued[s.id])
  ) {
    throw new Error("Wait for AI Chat to finish before moving this review.");
  }
  if (hasReviewDraftAttachments(doc.repoPath, doc.number)) {
    throw new Error(
      "Finish or remove staged review comment images before moving this review.",
    );
  }
  return {
    document: doc,
    drafts: exportMrDrafts(id),
    chatSessions,
    uploads: exportMrChatUploads(id),
    chatCollapsed: useDiffLayoutStore.getState().mrChatCollapsed,
    scroll: getReviewScroll(id),
    selectedChat: getReviewChatSelection(id),
  };
}

export function hydrateReview(snapshot: ReviewSnapshot) {
  const id = documentId(snapshot.document);
  importMrDrafts(id, snapshot.drafts);
  importMrChatUploads(id, snapshot.uploads);
  useMrChatStore.setState((state) => ({
    sessions: [
      ...state.sessions.filter((s) => mrChatKey(s.mr) !== id),
      ...snapshot.chatSessions,
    ],
  }));
  useDiffLayoutStore.getState().setMrChatCollapsed(snapshot.chatCollapsed);
  scrolls.set(id, snapshot.scroll);
  receiveReviewChatSelection(id, snapshot.selectedChat);
}

export function detachedReviewKey(id: string) {
  // A copied GitLab URL can spell the same host/project with different case.
  return id.toLowerCase();
}

export function rememberDetachedReview(id: string, label: string) {
  useDetachedReviews.setState(({ labels }) => ({
    labels: { ...labels, [detachedReviewKey(id)]: label },
  }));
}

export function forgetDetachedWindow(label: string) {
  useDetachedReviews.setState(({ labels }) => ({
    labels: Object.fromEntries(
      Object.entries(labels).filter(([, value]) => value !== label),
    ),
    dragActive: false,
  }));
}

/** All paths (My Work, clipboard, keyboard, programmatic MR opens) reuse the owner. */
export function focusDetachedReview(
  id: string,
  exceptLabel?: string,
  navigation?: ReviewDestination & {
    isCurrent: () => boolean;
    onApplied?: () => void;
  },
): boolean {
  const key = detachedReviewKey(id);
  const label = useDetachedReviews.getState().labels[key];
  if (!label || label === exceptLabel || !isTauri()) return false;
  if (navigation) {
    const isCurrent = () =>
      useDetachedReviews.getState().labels[key] === label &&
      navigation.isCurrent();
    void navigateDetachedOwner(
      label,
      key,
      { section: navigation.section, reviewId: navigation.reviewId },
      isCurrent,
    )
      .then((applied) => {
        if (applied && isCurrent()) navigation.onApplied?.();
      })
      .catch(() => undefined);
    return true;
  }
  void invoke("review_window_show", { label }).catch(() => {
    // A native close may race this click. The destruction receipt removes the label.
  });
  return true;
}
