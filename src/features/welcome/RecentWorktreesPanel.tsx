import { GitBranchIcon } from "@phosphor-icons/react";
import { useQueries } from "@tanstack/react-query";
import { useId } from "react";
import { ListRowSkeletons } from "@/components/list-row-skeleton";
import { RelativeTime } from "@/components/relative-time";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useOpenWorktree } from "@/features/repository/useOpenRepoByPath";
import { clipTitleFromText } from "@/lib/clip-title";
import { normPath } from "@/lib/git/path";
import {
  USER_WORKTREES_STALE_TIME,
  userWorktreesPeekOptions,
} from "@/lib/git/queries";
import { useT } from "@/lib/i18n/runtime";
import { useRovingRows } from "@/lib/list-keyboard-nav";
import { repoDisplayName } from "@/lib/settings/api";
import { useSettings } from "@/lib/settings/queries";
import { recentWorktrees } from "./recent-worktrees";

export function RecentWorktreesPanel() {
  const t = useT();
  const settings = useSettings();
  const openWorktree = useOpenWorktree();
  const headingId = useId();
  const seenRepos = new Set<string>();
  const repos = (settings.data?.recentRepos ?? []).filter((repo) => {
    const key = normPath(repo.path);
    if (seenRepos.has(key)) return false;
    seenRepos.add(key);
    return true;
  });
  const reads = useQueries({
    queries: repos.map((repo) => ({
      ...userWorktreesPeekOptions(repo.path),
      staleTime: USER_WORKTREES_STALE_TIME,
    })),
  });
  const entries = recentWorktrees(
    repos.map((repo, index) => ({ repo, worktrees: reads[index].data ?? [] })),
  );
  const navigation = useRovingRows({
    items: entries,
    rowKey: (entry) => entry.key,
  });
  const loading = settings.isPending || reads.some((read) => read.isPending);
  const failed = settings.isError || reads.some((read) => read.isError);

  function retry() {
    if (settings.isError) void settings.refetch();
    for (const read of reads) {
      if (read.isError) void read.refetch();
    }
  }

  return (
    <section
      aria-labelledby={headingId}
      className="repositories-card repositories-worktrees"
    >
      <div className="repositories-worktrees-heading">
        <div className="flex items-center justify-between gap-2">
          <h2 id={headingId} className="repositories-section-title">
            {t("Recent worktrees")}
          </h2>
          {entries.length > 0 && (
            <span className="repositories-count">{entries.length}</span>
          )}
        </div>
        <p className="text-[11px] text-muted-foreground">
          Reopen a branch without switching your main checkout.
        </p>
      </div>
      {failed && (
        <div className="flex shrink-0 items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
          <p>Couldn't load some worktrees. Showing available worktrees.</p>
          <Button size="xs" variant="ghost" onClick={retry}>
            {t("Retry")}
          </Button>
        </div>
      )}
      {loading && entries.length > 0 && (
        <p role="status" className="px-1 text-[11px] text-muted-foreground">
          Loading more worktrees…
        </p>
      )}
      <ScrollArea className="repositories-worktrees-scroll min-h-0 overflow-hidden">
        {entries.length > 0 ? (
          <ul
            role="listbox"
            aria-label={t("Recent worktrees")}
            onKeyDown={navigation.onRowKeyDown}
          >
            {entries.map((entry) => {
              const { repo, worktree, activityMs } = entry;
              const name =
                worktree.branch ||
                worktree.path.split(/[\\/]/).filter(Boolean).at(-1) ||
                "Detached worktree";
              return (
                <li key={entry.key} role="presentation">
                  <button
                    {...navigation.rowProps(entry)}
                    type="button"
                    role="option"
                    aria-selected={navigation.isActive(entry)}
                    className="repositories-worktree-row flex w-full min-w-0 items-center gap-2.5 px-3 py-2.5 text-left outline-none hover:bg-accent/50 focus-visible:bg-accent focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
                    title={worktree.path}
                    onClick={() => void openWorktree(worktree.path)}
                  >
                    <span className="repositories-worktree-icon">
                      <GitBranchIcon aria-hidden className="size-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className="block truncate font-mono text-[11.5px] font-semibold"
                        onMouseEnter={clipTitleFromText}
                      >
                        {name}
                      </span>
                      <span
                        className="mt-1 block truncate text-[11px] text-muted-foreground"
                        onMouseEnter={clipTitleFromText}
                      >
                        {repoDisplayName(repo)}
                      </span>
                      <span className="sr-only">{worktree.path}</span>
                    </span>
                    {activityMs !== null && (
                      <span className="shrink-0 text-[10px] text-muted-foreground">
                        <RelativeTime
                          date={new Date(activityMs).toISOString()}
                        />
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : loading ? (
          <ListRowSkeletons rows={3} lines={3} name="recent worktrees" />
        ) : !failed ? (
          <div className="px-3 py-6 text-center text-xs text-muted-foreground">
            No linked worktrees yet.
          </div>
        ) : null}
      </ScrollArea>
    </section>
  );
}
