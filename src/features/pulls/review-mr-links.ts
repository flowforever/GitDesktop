import type { QueryClient } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { emitTo } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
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
import type { AppSettings, RecentRepo } from "@/lib/settings/api";
import { settingsKeys } from "@/lib/settings/queries";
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
  /^(\/(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+)\/-\/merge_requests\/([1-9]\d{0,9})(?:\/(diffs|commits))?\/?$/;

/** Accept only forge MR routes. Never pass credentials, query or fragment
 * through to the resolver; the native command also authorizes the host. */
function parseMrLink(target: string, base?: string) {
  if (
    !/^(?:https?:\/\/|\/(?!\/))/i.test(target) ||
    /[\\\s]/.test(target) ||
    (!base && !/^https?:\/\//i.test(target))
  )
    return null;
  try {
    const url = new URL(target, base);
    const route = MR_PATH.exec(url.pathname);
    if (
      !route ||
      url.username ||
      url.password ||
      !["http:", "https:"].includes(url.protocol)
    )
      return null;
    const repoFullName = route[1].slice(1);
    const number = Number(route[2]);
    const section =
      route[3] === "diffs"
        ? "files"
        : route[3] === "commits"
          ? "commits"
          : url.hash.startsWith("#note_")
            ? "conversation"
            : undefined;
    return {
      url: new URL(`${route[1]}/-/merge_requests/${number}`, url.origin),
      repoFullName,
      number,
      section,
    } as const;
  } catch {
    return null;
  }
}

interface WorkspaceMrLinkOptions {
  queryClient: QueryClient;
  mounted: () => boolean;
}

interface ReviewMrLinkOptions extends WorkspaceMrLinkOptions {
  current: MrDocument;
  recents: RecentRepo[];
}

/** An absolute MR link can originate outside a review (e.g. AI chat or a README). */
export function followWorkspaceMrLink(
  target: string,
  options: WorkspaceMrLinkOptions,
): boolean {
  const parsed = parseMrLink(target);
  return parsed ? followMrLink(parsed, options) : false;
}

/** Relative links and shorthand use the active review's GitLab origin. */
export function followReviewMrLink(
  target: number | string,
  options: ReviewMrLinkOptions,
): boolean {
  const { current } = options;
  if (!current.url) return false;
  const source = parseMrLink(current.url);
  if (!source) return false;
  const href =
    typeof target === "number"
      ? `/${source.repoFullName}/-/merge_requests/${target}`
      : target;
  const parsed = parseMrLink(href, source.url.origin);
  return parsed ? followMrLink(parsed, options, options) : false;
}

function followMrLink(
  {
    url,
    repoFullName,
    number,
    section,
  }: NonNullable<ReturnType<typeof parseMrLink>>,
  { queryClient, mounted }: WorkspaceMrLinkOptions,
  review?: ReviewMrLinkOptions,
): boolean {
  const { current } = review ?? {};
  const recents =
    review?.recents ??
    queryClient.getQueryData<AppSettings>(settingsKeys.settings)?.recentRepos ??
    [];
  const requested = { host: url.host, repoFullName, number };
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
    if (
      current &&
      url.origin === parseMrLink(current.url ?? "")?.url.origin &&
      repoFullName.toLowerCase() === current.repoFullName.toLowerCase()
    ) {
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
        await dispatchReviewLinkDocument(
          section ? { ...document, section } : document,
        );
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
            ...(section ? { section } : {}),
          });
          return;
        }
        // Open the existing in-app checkout connection flow for this exact MR.
        if (stillCurrent())
          await dispatchReviewLinkDocument({
            ...requested,
            title: item.title,
            url: item.url,
            repoPath: "",
            repoName: item.repoName,
            ...(section ? { section } : {}),
          });
        return;
      }
    }
    if (stillCurrent())
      toastError(new Error("Could not resolve this GitLab merge request."));
  })().catch((error) => {
    if (stillCurrent()) toastError(error);
  });
  return true;
}
