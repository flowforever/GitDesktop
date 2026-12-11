import { useEffect, useState } from "react";
import { usePrDetails, usePrDiff, useRevisionPrDiff } from "@/lib/git/queries";
import type {
  ExpectedGitLabComparison,
  PrDetails,
  RemoteLens,
} from "@/lib/git/types";

export function reviewComparison(
  details: PrDetails | undefined,
): ExpectedGitLabComparison | undefined {
  if (!details?.headSha || !details.baseRefName) return undefined;
  return {
    headSha: details.headSha,
    targetBranch: details.baseRefName,
    refs: details.gitlabDiffRefs,
  };
}

export function sameReviewComparison(
  left: ExpectedGitLabComparison | undefined,
  right: ExpectedGitLabComparison | undefined,
): boolean {
  return (
    left?.headSha === right?.headSha &&
    left?.targetBranch === right?.targetBranch &&
    left?.refs?.baseSha === right?.refs?.baseSha &&
    left?.refs?.startSha === right?.refs?.startSha &&
    left?.refs?.headSha === right?.refs?.headSha
  );
}

export interface ReviewRevision {
  key: string;
  details: PrDetails;
  source: PrDetails;
}

/** Same-revision details update in place. A newer head never replaces the
 * accepted document implicitly, and a different MR never inherits its state. */
export function updateReviewRevision(
  previous: ReviewRevision | null,
  key: string,
  incoming: PrDetails | undefined,
): ReviewRevision | null {
  const accepted = previous?.key === key ? previous : null;
  if (!incoming || !reviewComparison(incoming)) return accepted;
  if (
    accepted &&
    (!sameReviewComparison(
      reviewComparison(accepted.details),
      reviewComparison(incoming),
    ) ||
      accepted.source === incoming)
  ) {
    return accepted;
  }
  return {
    key,
    source: incoming,
    details: accepted
      ? {
          ...incoming,
          // A partial read is not an empty section. Preserve the old rows but
          // keep the unknown flags so actions never treat them as current truth.
          ...(incoming.commentsUnknown &&
          !incoming.commentsTruncated &&
          !incoming.comments.length
            ? { comments: accepted.details.comments }
            : {}),
          ...(incoming.checksUnknown &&
          !incoming.checksTruncated &&
          !incoming.checks.length
            ? { checks: accepted.details.checks }
            : {}),
          ...(incoming.commitsUnknown &&
          !incoming.commitsTruncated &&
          !incoming.commits.length
            ? { commits: accepted.details.commits }
            : {}),
        }
      : incoming,
  };
}

/** Read-status projection, not mutation state. Keep previously accepted data
 * while observer updates still control retry/offline indicators. */
export function useShownReviewDetails(
  repoPath: string,
  shownNumber: number,
  lens: RemoteLens,
  retained: PrDetails | undefined,
) {
  const shownDetails = usePrDetails(repoPath, shownNumber, lens);
  return retained
    ? {
        data: retained,
        error: shownDetails.error,
        isError: shownDetails.isError,
        isPending: shownDetails.isPending,
        isPaused: shownDetails.isPaused,
        isFetching: shownDetails.isFetching,
        isSuccess: shownDetails.isSuccess,
        isPlaceholderData: false,
        refetch: shownDetails.refetch,
      }
    : shownDetails;
}

export function useShownReviewDiff(
  repoPath: string,
  shownNumber: number,
  lens: RemoteLens,
  comparison: ExpectedGitLabComparison | undefined,
  enabled: boolean,
) {
  const legacyDiff = usePrDiff(repoPath, comparison ? null : shownNumber, lens);
  const acceptedDiff = useRevisionPrDiff(
    repoPath,
    shownNumber,
    lens,
    comparison,
    enabled,
  );
  const [shownPatch, setShownPatch] = useState<{
    key: string;
    text: string;
  } | null>(null);
  const patchKey = JSON.stringify([repoPath, lens, shownNumber, comparison]);
  const patch = shownPatch?.key === patchKey ? shownPatch.text : undefined;
  if (
    comparison &&
    acceptedDiff.data !== undefined &&
    acceptedDiff.data !== patch
  ) {
    setShownPatch({ key: patchKey, text: acceptedDiff.data });
  }
  return comparison
    ? {
        data: acceptedDiff.data ?? patch,
        isError: acceptedDiff.isError,
        isPending: acceptedDiff.isPending,
        isPaused: acceptedDiff.isPaused,
        isFetching: acceptedDiff.isFetching,
        isPlaceholderData: false,
        refetch: acceptedDiff.refetch,
      }
    : legacyDiff;
}

export function useQuietRefreshSpinner(fetching: boolean): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!fetching) {
      setVisible(false);
      return;
    }
    const id = setTimeout(() => setVisible(true), 160);
    return () => clearTimeout(id);
  }, [fetching]);
  return fetching && visible;
}
