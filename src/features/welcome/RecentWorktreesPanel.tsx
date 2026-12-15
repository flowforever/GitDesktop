import { ArrowsClockwiseIcon, GitBranchIcon } from "@phosphor-icons/react";
import { useQueries } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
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
import { listedWorktrees } from "./recent-worktrees";

const WORKTREE_BATCH = 150;

export function RecentWorktreesPanel() {
  const t = useT();
  const settings = useSettings();
  const openWorktree = useOpenWorktree();
  const headingId = useId();
  const [limit, setLimit] = useState(WORKTREE_BATCH);
  const focusAfterLoad = useRef<number | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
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
  const entries = listedWorktrees(
    repos.map((repo, index) => ({ repo, worktrees: reads[index].data ?? [] })),
  );
  const visibleEntries = entries.slice(0, limit);
  const hasMore = visibleEntries.length < entries.length;
  const navigation = useRovingRows({
    items: visibleEntries,
    rowKey: (entry) => entry.key,
  });
  const loading = settings.isPending || reads.some((read) => read.isPending);
  const fetching = reads.some((read) => read.isFetching);
  const failed = settings.isError || reads.some((read) => read.isError);

  useEffect(() => {
    if (focusAfterLoad.current === null || focusAfterLoad.current > limit)
      return;
    const position = focusAfterLoad.current;
    focusAfterLoad.current = null;
    listRef.current
      ?.querySelector<HTMLElement>(`[aria-posinset="${position}"]`)
      ?.focus();
  }, [limit]);

  function showMore(focus: boolean) {
    if (!hasMore) return;
    if (focus) focusAfterLoad.current = limit + 1;
    setLimit((current) => Math.max(current, limit + WORKTREE_BATCH));
  }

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
            {t("All worktrees")}
          </h2>
          <div className="flex shrink-0 items-center gap-1">
            {entries.length > 0 && (
              <span className="repositories-count">{entries.length}</span>
            )}
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={t("Refresh worktrees")}
              title={t("Refresh worktrees")}
              aria-busy={fetching}
              disabled={reads.length === 0 || fetching}
              onClick={() => {
                for (const read of reads) void read.refetch();
              }}
            >
              <ArrowsClockwiseIcon
                aria-hidden
                className={fetching ? "motion-safe:animate-spin" : undefined}
              />
            </Button>
          </div>
        </div>
        <p className="text-[11px] text-muted-foreground">
          {t(
            "Linked worktrees in your local repositories, newest HEAD commit first.",
          )}
        </p>
      </div>
      {failed && (
        <div className="flex shrink-0 items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
          <p>
            {t("Couldn't load some worktrees. Showing available worktrees.")}
          </p>
          <Button size="xs" variant="ghost" onClick={retry}>
            {t("Retry")}
          </Button>
        </div>
      )}
      {loading && entries.length > 0 && (
        <p role="status" className="px-1 text-[11px] text-muted-foreground">
          {t("Loading more worktrees…")}
        </p>
      )}
      <ScrollArea
        className="repositories-worktrees-scroll min-h-0 overflow-hidden"
        onScrollCapture={(event) => {
          const viewport = event.target;
          if (
            viewport instanceof HTMLElement &&
            viewport.dataset.slot === "scroll-area-viewport" &&
            viewport.scrollHeight -
              viewport.scrollTop -
              viewport.clientHeight <=
              2
          ) {
            showMore(false);
          }
        }}
      >
        {entries.length > 0 ? (
          <>
            <ul
              ref={listRef}
              role="listbox"
              aria-label={t("All worktrees")}
              onKeyDown={navigation.onRowKeyDown}
            >
              {visibleEntries.map((entry, index) => {
                const { repo, worktree, commitMs } = entry;
                const name =
                  worktree.branch ||
                  worktree.path.split(/[\\/]/).filter(Boolean).at(-1) ||
                  t("Detached worktree");
                return (
                  <li key={entry.key} role="presentation">
                    <button
                      {...navigation.rowProps(entry)}
                      type="button"
                      role="option"
                      aria-posinset={index + 1}
                      aria-setsize={entries.length}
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
                      {commitMs !== null && (
                        <span className="shrink-0 text-[10px] text-muted-foreground">
                          <RelativeTime
                            date={new Date(commitMs).toISOString()}
                          />
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
            {hasMore && (
              <div className="flex justify-center px-3 py-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => showMore(true)}
                >
                  {t("Show more worktrees")}
                </Button>
              </div>
            )}
          </>
        ) : loading ? (
          <ListRowSkeletons rows={3} lines={3} name={t("worktrees")} />
        ) : !failed ? (
          <div className="px-3 py-6 text-center text-xs text-muted-foreground">
            {t("No worktrees to show.")}
          </div>
        ) : null}
      </ScrollArea>
    </section>
  );
}
