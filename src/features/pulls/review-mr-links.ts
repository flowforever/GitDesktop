import type { QueryClient } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { emitTo } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { openUrl } from "@tauri-apps/plugin-opener";
import { matchLocalRepos } from "@/features/mywork/mywork-utils";
import {
  proveWorkRepoCheckout,
  reviewRepoCandidates,
} from "@/features/mywork/work-repo-checkout";
import {
  focusDetachedReview,
  REVIEW_LINK_DOCUMENT,
  REVIEW_WINDOW_PREFIX,
} from "@/features/review-windows/bridge";
import { gitlabResolveMergeRequest } from "@/lib/git/api/gitlab-work";
import { prDetailsOptions } from "@/lib/git/queries";
import type { RecentRepo } from "@/lib/settings/api";
import { useUiStore } from "@/lib/stores/ui";
import {
  documentId,
  focusedWorkDocument,
  type MrDocument,
} from "@/lib/stores/work-documents";
import { toastError } from "@/lib/toast";
import { repoReviewDocument } from "./repo-review-document";

/** Detached windows only own one Review; another MR belongs in a main tab. */
async function dispatchReviewLinkDocument(document: MrDocument) {
  if (isTauri() && getCurrentWindow().label.startsWith(REVIEW_WINDOW_PREFIX)) {
    await emitTo(
      { kind: "WebviewWindow", label: "main" },
      REVIEW_LINK_DOCUMENT,
      document,
    );
  } else {
    await useUiStore.getState().activateWorkDocument(document);
  }
}

const MR_PATH =
  /^(\/(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+)\/-\/merge_requests\/([1-9]\d{0,9})\/?$/;

function directMr(url: URL) {
  return MR_PATH.exec(url.pathname);
}

// Other sites, browser deep links and non-MR links keep their existing route.
function targetUrl(current: URL, target: number | string): URL | null {
  const route = directMr(current);
  if (!route) return null;
  if (typeof target === "number")
    return new URL(`${route[1]}/-/merge_requests/${target}`, current.origin);
  if (!/^(?:https?:\/\/|\/(?!\/))/.test(target) || /[\\\s]/.test(target))
    return null;
  try {
    const url = new URL(target, current.origin);
    if (
      url.origin !== current.origin ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !directMr(url)
    )
      return null;
    return url;
  } catch {
    return null;
  }
}

interface ReviewMrLinkOptions {
  queryClient: QueryClient;
  current: MrDocument;
  recents: RecentRepo[];
  mounted: () => boolean;
}

/** Claims only direct MR links from a GitLab review. Older navigation cannot
 * land after a newer click or after the originating review disappears. */
export function followReviewMrLink(
  target: number | string,
  { queryClient, current, recents, mounted }: ReviewMrLinkOptions,
): boolean {
  if (!current.url) return false;
  const source = new URL(current.url);
  const url = targetUrl(source, target);
  if (!url) return false;
  const route = directMr(url);
  if (!route) return false;
  const targetProject = route[1].slice(1);
  const number = Number(route[2]);
  const requested = {
    host: url.host,
    repoFullName: targetProject,
    number,
  };
  const state = useUiStore.getState();
  state.noteUserInteraction();
  const epoch = useUiStore.getState().interactionEpoch;
  const stillCurrent = () =>
    mounted() && useUiStore.getState().interactionEpoch === epoch;

  void (async () => {
    const id = documentId(requested);
    if (focusDetachedReview(id)) return;
    const existing = state.workDocuments.documents.find(
      (doc) => documentId(doc).toLowerCase() === id.toLowerCase(),
    );
    if (existing) {
      if (focusedWorkDocument(state) !== documentId(existing))
        await dispatchReviewLinkDocument(existing);
      return;
    }
    if (targetProject.toLowerCase() === current.repoFullName.toLowerCase()) {
      const details =
        number === current.number
          ? { number, url: current.url ?? url.href, title: current.title }
          : await queryClient.fetchQuery(
              prDetailsOptions(current.repoPath, number, "origin"),
            );
      if (!stillCurrent()) return;
      const document = repoReviewDocument(
        details,
        current.repoPath,
        current.repoName,
      );
      if (document && documentId(document).toLowerCase() === id.toLowerCase()) {
        await dispatchReviewLinkDocument(document);
        return;
      }
    } else {
      const { item } = await gitlabResolveMergeRequest(url.href);
      if (!stillCurrent()) return;
      if (
        item.provider === "gitlab" &&
        item.isPullRequest &&
        documentId(item).toLowerCase() === id.toLowerCase()
      ) {
        const candidates = reviewRepoCandidates(
          item,
          recents,
          matchLocalRepos(item, recents),
        );
        for (const candidate of candidates) {
          if (!stillCurrent()) return;
          const checkout = await proveWorkRepoCheckout(
            item,
            candidate.path,
            stillCurrent,
          );
          if (!checkout || !stillCurrent()) continue;
          await dispatchReviewLinkDocument({
            ...requested,
            title: item.title,
            url: item.url,
            repoPath: checkout.root,
            repoName: checkout.name,
          });
          return;
        }
      }
    }
    // A direct link without a usable checkout still works as a browser link.
    if (stillCurrent()) await openUrl(url.href);
  })().catch((error) => {
    if (stillCurrent()) toastError(error);
  });
  return true;
}
