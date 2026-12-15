import { normPath } from "@/lib/git/path";
import { isSessionBranchName } from "@/lib/git/ref-name";
import type { UserWorktree } from "@/lib/git/worktree";
import type { RecentRepo } from "@/lib/settings/api";
import { validEpochMs } from "@/lib/time";

export interface RecentWorktree {
  key: string;
  repo: RecentRepo;
  worktree: UserWorktree;
  commitMs: number | null;
}

export function listedWorktrees(
  sources: readonly { repo: RecentRepo; worktrees: readonly UserWorktree[] }[],
): RecentWorktree[] {
  const ordered = sources.flatMap(({ repo, worktrees }) =>
    worktrees
      .filter(
        (worktree) => !worktree.isMain && !isSessionBranchName(worktree.branch),
      )
      .map((worktree) => ({
        key: normPath(worktree.path),
        repo,
        worktree,
        commitMs:
          typeof worktree.headCommitMs === "number" &&
          validEpochMs(worktree.headCommitMs)
            ? worktree.headCommitMs
            : null,
      })),
  );
  ordered.sort((left, right) => {
    if (left.commitMs === null) return right.commitMs === null ? 0 : 1;
    if (right.commitMs === null) return -1;
    return right.commitMs - left.commitMs;
  });
  const seen = new Set<string>();
  return ordered.filter((entry) => {
    if (seen.has(entry.key)) return false;
    seen.add(entry.key);
    return true;
  });
}
