import { useQuery } from "@tanstack/react-query";
import {
  type ComponentProps,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import {
  DegradedListNotice,
  useRetryFocusRescue,
} from "@/features/conversations/ConversationListPanel";
import {
  detailNoticeMessage,
  offlinePendingMessage,
  refreshFailed,
  resolveDetailPane,
} from "@/features/conversations/remote-section-state";
import { DiffPlaceholder } from "@/features/diff/DiffPlaceholder";
import type { DiffLineAnchor } from "@/features/diff/DiffSurface";
import { DiffContent } from "@/features/diff/DiffSurfaceLazy";
import { useReportPaneSettled } from "@/features/diff/diff-pane-hold";
import { type SlotRead, useSlotRead } from "@/features/diff/file-slot";
import { presentError } from "@/lib/error-summary";
import type { PrSnapshotComparison } from "@/lib/git/api/pr-snapshot";
import { FULL_OID_RE } from "@/lib/git/oid";
import { prSnapshotComparisonOptions } from "@/lib/git/queries/pr-snapshot";
import type { RemoteLens, ReviewThreadOut } from "@/lib/git/types";
import { useT } from "@/lib/i18n/runtime";
import {
  type DiffThreadWiring,
  groupInlineDiscussions,
  type InlineDiscussionExpansion,
  InlineDiscussionGutters,
  InlineReviewThreads,
} from "./InlineReviewDiscussions";
import { PrCodeImportLinks } from "./PrCodeImportLinks";
import {
  PrFileContextMarker,
  prComparisonVersions,
} from "./PrFileContextMarker";
import { PrFullFileLoading } from "./PrFullFileLoading";
import {
  buildPrSnapshotContext,
  type FullContextRefusal,
} from "./pr-full-context";
import {
  type RecoveryLineCounts,
  recoveryLineCounts,
} from "./recovery-line-counts";
import { ReviewComparisonContext } from "./review-comparison-context";

const SnapshotSourceBody = lazy(() =>
  import("./PrSourceFile").then((module) => ({
    default: module.PrSnapshotSourceBody,
  })),
);

function OversizedComparisonSource({
  pair,
  onUseDiff,
}: {
  pair: PrSnapshotComparison;
  onUseDiff?: () => void;
}) {
  const t = useT();
  const [choice, setChoice] = useState<"before" | "after" | null>(null);
  const before =
    pair.oldPath &&
    pair.before &&
    !pair.before.tooLarge &&
    typeof pair.before.base64 === "string"
      ? { path: pair.oldPath, data: pair.before }
      : null;
  const after =
    pair.newPath &&
    pair.after &&
    !pair.after.tooLarge &&
    typeof pair.after.base64 === "string"
      ? { path: pair.newPath, data: pair.after }
      : null;
  const side = choice ?? (after ? "after" : "before");
  const source = side === "before" ? before : after;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-1.5 text-xs">
        <span className="mr-auto text-muted-foreground">
          {source
            ? t("Full comparison is too large. Showing one version at a time.")
            : t("Full comparison is too large to display safely.")}
        </span>
        {before && (
          <Button
            size="sm"
            variant={side === "before" ? "secondary" : "ghost"}
            aria-pressed={side === "before"}
            onClick={() => setChoice("before")}
          >
            {t("Before source")}
          </Button>
        )}
        {after && (
          <Button
            size="sm"
            variant={side === "after" ? "secondary" : "ghost"}
            aria-pressed={side === "after"}
            onClick={() => setChoice("after")}
          >
            {t("After source")}
          </Button>
        )}
        {onUseDiff && (
          <Button size="sm" variant="outline" onClick={onUseDiff}>
            {t("Back to Diff")}
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1">
        {source ? (
          <Suspense
            fallback={<PrFullFileLoading message={t("Loading file source…")} />}
          >
            <SnapshotSourceBody
              key={side}
              path={source.path}
              data={source.data}
            />
          </Suspense>
        ) : (
          <DiffPlaceholder
            message={t(
              "The source versions are too large to preview. Use Diff to review the changes.",
            )}
          />
        )}
      </div>
    </div>
  );
}

const REFUSAL: Record<FullContextRefusal, string> = {
  "too-large":
    "Full comparison is too large to display safely. Use Diff to review its changes.",
  binary:
    "Full comparison is unavailable for binary or non-UTF-8 files. Use Diff to review its changes.",
  invalid:
    "Could not verify both complete versions. Refresh the comparison or use Diff.",
  mismatch:
    "Could not verify both complete versions. Refresh the comparison or use Diff.",
};
const EMPTY = {
  added: "Added empty file",
  deleted: "Deleted empty file",
  unchanged: "Both versions are empty.",
};

function ComparisonReadGate({ settled }: { settled: boolean }) {
  useReportPaneSettled(settled);
  return null;
}

/** Read-only complete before/after context from authoritative native versions.
 *  Successful comparisons settle through the renderer, including its lazy load. */
export function PrFullFileDiff({
  repoPath,
  number,
  headSha,
  path,
  lens,
  reportRead,
  discussions,
  onRetry,
  onUseDiff,
  onOpenImport,
  importDisabled,
  recovery = false,
  onRecoveredStats,
}: {
  repoPath: string;
  number: number;
  headSha: string;
  path: string;
  lens: RemoteLens;
  reportRead: (read: SlotRead) => void;
  discussions?: {
    threads?: ReviewThreadOut[];
    expansion: InlineDiscussionExpansion;
  } & DiffThreadWiring;
  onRetry?: () => void;
  onUseDiff?: () => void;
  onOpenImport?: ComponentProps<typeof PrCodeImportLinks>["onOpen"];
  importDisabled?: boolean;
  recovery?: boolean;
  onRecoveredStats?: (path: string, stats: RecoveryLineCounts) => void;
}) {
  const t = useT();
  const review = useContext(ReviewComparisonContext);
  const enabled = repoPath !== "" && number > 0 && FULL_OID_RE.test(headSha);
  const read = useQuery({
    ...prSnapshotComparisonOptions(
      repoPath,
      number,
      headSha,
      path,
      lens,
      review.comparison,
    ),
    enabled: enabled && !review.held,
  });
  useSlotRead(reportRead, {
    isPlaceholderData: read.isPlaceholderData,
    isPending: enabled && read.isPending,
    isPaused: read.isPaused,
  });
  const result = useMemo(
    () =>
      read.data === undefined
        ? null
        : buildPrSnapshotContext(read.data, path, headSha),
    [read.data, path, headSha],
  );
  const fileContent = useMemo(
    () =>
      result?.kind === "ready" && read.data
        ? {
            ...result.content,
            versions: {
              before: { path: read.data.oldPath, revision: read.data.baseSha },
              after: { path: read.data.newPath, revision: read.data.headSha },
            },
          }
        : undefined,
    [result, read.data],
  );
  const pane = resolveDetailPane({
    pending: read.isPending,
    error: read.isError,
    hasData: read.data !== undefined,
    paused: read.isPaused,
    fetching: read.isFetching,
  });
  const failed = refreshFailed(read);
  const retryable =
    pane === "error" ||
    (result?.kind === "unavailable" &&
      (result.reason === "invalid" || result.reason === "mismatch"));
  const { hostRef, retryRef } = useRetryFocusRescue(retryable);
  const retry = () => {
    onRetry?.();
    void read.refetch();
  };
  const retryButton = (
    <Button
      ref={retryRef}
      variant="outline"
      size="sm"
      aria-label="Retry full comparison"
      onClick={retry}
    >
      Retry
    </Button>
  );
  const identical =
    recovery &&
    result?.kind === "ready" &&
    result.content.old === result.content.new;
  const ready = enabled && result?.kind === "ready" && !identical;
  const versions = prComparisonVersions(read.data, path, headSha);
  // Only the bounded native blob-to-blob patch may bypass the much smaller
  // Full file render budget. Never reuse a truncated aggregate MR section.
  const nativePatch = read.data?.patch;
  const recoveredDiff =
    recovery && !read.isPlaceholderData && versions && !identical
      ? typeof nativePatch === "string" &&
        nativePatch.length <= 500_000 &&
        nativePatch.startsWith("diff --git ") &&
        nativePatch.endsWith("\n") &&
        !nativePatch.includes("\ndiff --git ") &&
        /^@@ /m.test(nativePatch) &&
        !nativePatch.includes("\0") &&
        (result?.kind === "ready" ||
          (result?.kind === "unavailable" &&
            result.reason === "too-large" &&
            read.data?.before?.mime === null &&
            read.data?.after?.mime === null))
        ? {
            filePath: path,
            oldPath: read.data?.oldPath ?? undefined,
            text: nativePatch,
            isBinary: false,
            isTruncated: false,
          }
        : result?.kind === "ready" &&
            (read.data?.oldPath === null || read.data?.newPath === null)
          ? result.data
          : null
      : null;
  const recoveredPatchText = recoveredDiff?.text;
  useEffect(() => {
    if (!onRecoveredStats || !recoveredPatchText || review.held) return;
    const counts = recoveryLineCounts(recoveredPatchText);
    if (counts) onRecoveredStats(path, counts);
  }, [onRecoveredStats, path, recoveredPatchText, review.held]);
  const showRecoveredDiff = recoveredDiff !== null;
  const oldPath = versions?.before?.path;
  const discussionThreads = discussions?.threads;
  const groups = useMemo(
    () => groupInlineDiscussions(discussionThreads, path, oldPath),
    [discussionThreads, path, oldPath],
  );
  const lineAnchors = useMemo<DiffLineAnchor[] | undefined>(() => {
    if (!discussions || (!ready && !showRecoveredDiff)) return undefined;
    const { expansion, threads: _threads, mentions, ...wiring } = discussions;
    return [...groups.values()].flatMap((group) => {
      const open = group.threads.filter(expansion.open);
      return open.length
        ? [
            {
              side: group.side,
              line: group.line,
              render: () => (
                <InlineReviewThreads
                  threads={open}
                  expansion={expansion}
                  mentions={mentions}
                  {...wiring}
                />
              ),
            },
          ]
        : [];
    });
  }, [discussions, groups, ready, showRecoveredDiff]);
  const oversizedPair =
    (!recovery || recoveredDiff !== null) &&
    !read.isPlaceholderData &&
    result?.kind === "unavailable" &&
    result.reason === "too-large" &&
    read.data &&
    versions &&
    (read.data.newPath ?? read.data.oldPath) === path
      ? read.data
      : null;
  let body;
  if (!enabled)
    body = (
      <DiffPlaceholder message="The MR versions are unavailable. Reload this request." />
    );
  else if (pane === "offline")
    body = (
      <DiffPlaceholder message={offlinePendingMessage("this comparison")} />
    );
  else if (pane === "skeleton")
    body = <PrFullFileLoading message="Loading both file versions…" />;
  else if (pane === "error")
    body = (
      <DiffPlaceholder
        message="Could not load both file versions"
        action={
          <div className="flex max-w-md flex-col items-center gap-2 px-4 text-center text-xs">
            <p>{presentError(read.error).summary}</p>
            <Button
              ref={retryRef}
              variant="outline"
              size="sm"
              aria-label="Retry full comparison"
              onClick={retry}
            >
              Retry
            </Button>
          </div>
        }
      />
    );
  else if (identical)
    body = (
      <DiffPlaceholder
        message={t("The two MR versions have identical text.")}
      />
    );
  else if (recoveredDiff || result?.kind === "ready") {
    body = (
      <DiffContent
        externalChangeNavigation={!showRecoveredDiff}
        key={`${read.data?.baseSha}:${headSha}:${showRecoveredDiff ? "diff" : "full"}`}
        filePath={path}
        data={
          recoveredDiff ?? (result?.kind === "ready" ? result.data : undefined)
        }
        isPending={false}
        isError={false}
        repoPath={repoPath}
        anchorCommit={headSha}
        fullContext={!showRecoveredDiff}
        fileContent={showRecoveredDiff ? undefined : fileContent}
        lineAnchors={lineAnchors}
      />
    );
    if (discussions)
      body = (
        <InlineDiscussionGutters
          path={path}
          groups={groups}
          expansion={discussions.expansion}
          enabled={(ready || showRecoveredDiff) && !read.isPlaceholderData}
        >
          {body}
        </InlineDiscussionGutters>
      );
    if (onOpenImport)
      body = (
        <PrCodeImportLinks
          path={path}
          oldPath={read.data?.oldPath ?? undefined}
          onOpen={onOpenImport}
          disabled={importDisabled}
        >
          {body}
        </PrCodeImportLinks>
      );
  } else if (oversizedPair) {
    body = (
      <OversizedComparisonSource
        key={JSON.stringify([
          repoPath,
          lens,
          oversizedPair.baseSha,
          headSha,
          path,
        ])}
        pair={oversizedPair}
        onUseDiff={onUseDiff}
      />
    );
  } else if (result?.kind === "empty")
    body = <DiffPlaceholder message={EMPTY[result.change]} />;
  else
    body = (
      <DiffPlaceholder
        message={
          recovery
            ? t(
                "Could not display this file comparison safely. Open MR Link to review it in GitLab.",
              )
            : REFUSAL[
                result?.kind === "unavailable" ? result.reason : "invalid"
              ]
        }
        action={retryable ? retryButton : undefined}
      />
    );

  return (
    <section
      ref={hostRef}
      tabIndex={-1}
      aria-label={`Full comparison of ${path}`}
      data-review-full-file-comparison
      className="ph-no-capture flex h-full min-h-0 flex-col outline-none"
    >
      {!ready && !showRecoveredDiff && (
        <div
          role="group"
          aria-label="File path"
          tabIndex={0}
          className="shrink-0 overflow-x-auto border-b px-3 py-1.5 font-mono text-xs whitespace-nowrap text-muted-foreground"
        >
          {path}
        </div>
      )}
      {!ready && (
        <ComparisonReadGate
          settled={
            !enabled ||
            ((!read.isPending || read.isPaused) && !read.isPlaceholderData)
          }
        />
      )}
      <DegradedListNotice
        noun="full comparison"
        degraded={pane === "content-degraded"}
        message={detailNoticeMessage({
          noun: "full comparison",
          isError: failed,
          stale: read.isPlaceholderData,
        })}
        onRetry={failed ? retry : undefined}
        className="border-b px-3 py-1.5"
      />
      {ready && !showRecoveredDiff ? (
        <div className="min-h-0 flex-1">{body}</div>
      ) : (
        <PrFileContextMarker
          className="min-h-0 flex-1"
          path={path}
          headSha={headSha}
          oldPath={read.data?.oldPath ?? undefined}
          versions={versions}
          pending={
            !enabled ||
            read.isPending ||
            read.isPlaceholderData ||
            !versions ||
            (oversizedPair !== null && !showRecoveredDiff)
          }
        >
          {body}
        </PrFileContextMarker>
      )}
    </section>
  );
}
