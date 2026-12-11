import { useEffect, useState } from "react";
import type { PrDetails } from "@/lib/git/types";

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
