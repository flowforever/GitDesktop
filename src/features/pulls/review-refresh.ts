import { useEffect, useState } from "react";
import { usePrDetails, usePrDiff, useRevisionPrDiff } from "@/lib/git/queries";
import type { PrDetails, RemoteLens } from "@/lib/git/types";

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
  if (!incoming?.headSha) return accepted;
  if (
    accepted &&
    (accepted.details.headSha !== incoming.headSha ||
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
  visibleHead: string | undefined,
  enabled: boolean,
) {
  const legacyDiff = usePrDiff(
    repoPath,
    visibleHead ? null : shownNumber,
    lens,
  );
  const acceptedDiff = useRevisionPrDiff(
    repoPath,
    shownNumber,
    lens,
    visibleHead,
    enabled,
  );
  const [shownPatch, setShownPatch] = useState<{
    key: string;
    text: string;
  } | null>(null);
  const patchKey = JSON.stringify([repoPath, lens, shownNumber, visibleHead]);
  const patch = shownPatch?.key === patchKey ? shownPatch.text : undefined;
  if (
    visibleHead &&
    acceptedDiff.data !== undefined &&
    acceptedDiff.data !== patch
  ) {
    setShownPatch({ key: patchKey, text: acceptedDiff.data });
  }
  return visibleHead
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
