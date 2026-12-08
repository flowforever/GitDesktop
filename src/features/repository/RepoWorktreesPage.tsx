import {
  FolderOpenIcon,
  PlusIcon,
  TrashIcon,
  TreeStructureIcon,
} from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { DisabledReasonButton } from "@/components/disabled-reason-button";
import { PathText } from "@/components/path-text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ActiveEditDot } from "@/features/agent-progress/ActivityIndicators";
import {
  type AgentFileEvent,
  latestWorktreeActivityMs,
  providerName,
  recentWorktreesFirst,
  useWorktreeActivity,
} from "@/features/agent-progress/activity";
import { useUserWorktrees } from "@/lib/git/queries";
import { repoStatusOptions } from "@/lib/git/queries/status";
import type { UserWorktree } from "@/lib/git/worktree";
import { isBareMainRow, sameCheckout } from "@/lib/git/worktree-default-path";
import { useLanguage, useT } from "@/lib/i18n/runtime";
import { listKeyboardNav } from "@/lib/list-keyboard-nav";
import { repoNameFromPath } from "@/lib/stores/notifications";
import { useUiStore } from "@/lib/stores/ui";
import {
  isWorktreePromoting,
  useIsRemovingWorktree,
} from "@/lib/stores/worktree-removal";
import { DeleteWorktreeDialog } from "./DeleteWorktreeDialog";
import { useOpenWorktree } from "./useOpenRepoByPath";
import { WorktreesDialog } from "./WorktreesDialog";

const PAGE_SIZE = 8;

function WorktreeStatus({ path, enabled }: { path: string; enabled: boolean }) {
  const { data, isError } = useQuery({ ...repoStatusOptions(path), enabled });
  if (!enabled)
    return <span className="text-muted-foreground">Bare repository</span>;
  if (!data || isError)
    return (
      <span className="text-muted-foreground">
        {isError ? "Status unavailable" : "Checking…"}
      </span>
    );
  const staged = data.entries.filter((entry) => entry.staged).length;
  const unstaged = data.entries.filter(
    (entry) => entry.unstaged || !entry.staged,
  ).length;
  return (
    <Badge
      variant="secondary"
      className={data.entries.length ? "text-warning" : "text-success"}
    >
      {data.entries.length
        ? [
            unstaged > 0 && `${unstaged} unstaged`,
            staged > 0 && `${staged} staged`,
          ]
            .filter(Boolean)
            .join(" · ")
        : "Clean"}
    </Badge>
  );
}

function WorktreeEntry({
  tree,
  repoPath,
  onFocus,
  onRemove,
  onOpen,
  activity,
  onShowChanges,
}: {
  tree: UserWorktree;
  repoPath: string;
  onFocus: () => void;
  onRemove: () => void;
  onOpen: () => void;
  activity: AgentFileEvent[];
  onShowChanges: () => void;
}) {
  const t = useT();
  const language = useLanguage();
  const updatedMs = latestWorktreeActivityMs(tree, activity);
  const updatedAt = updatedMs === null ? null : new Date(updatedMs);
  const current = sameCheckout(repoPath, tree.path);
  const bare = isBareMainRow(tree);
  const removing = useIsRemovingWorktree(repoPath, tree.path);
  const busy = removing || isWorktreePromoting(tree.path);
  const sources = Array.from(
    new Set(activity.map((event) => providerName(event.provider))),
  );
  const running = activity.some((event) => event.status === "pending");
  const removeReason = tree.isMain
    ? "The primary worktree can't be removed."
    : current
      ? "Switch to another worktree first."
      : tree.isLocked
        ? "Unlock this worktree before removing it."
        : busy
          ? "This worktree is busy."
          : undefined;
  return (
    <li
      className={`relative grid min-w-[680px] grid-cols-[1fr_1.3fr_1fr_auto] items-center gap-3 border-t px-3 py-2.5 text-xs ${running && !bare ? "bg-primary/10" : current ? "bg-primary/5" : ""}`}
    >
      {running && !bare && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-2 start-0 w-1 rounded-full bg-primary motion-safe:animate-[pulse_2s_ease-in-out_infinite]"
        />
      )}
      <div className="flex min-w-0 items-center gap-2">
        <TreeStructureIcon
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground"
        />
        <span className="truncate font-medium" title={tree.branch ?? tree.path}>
          {tree.branch || repoNameFromPath(tree.path)}
        </span>
        <Badge variant="secondary">
          {current ? "Current" : tree.isMain ? "Primary" : "Linked"}
        </Badge>
      </div>
      <div className="min-w-0 space-y-1">
        <PathText
          path={tree.path}
          className="block truncate font-mono text-muted-foreground"
        />
        <p className="text-2xs text-muted-foreground">
          {t("Last updated")}
          {": "}
          {updatedAt ? (
            <time className="tabular-nums" dateTime={updatedAt.toISOString()}>
              {updatedAt.toLocaleString(language, {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </time>
          ) : (
            t("Unavailable")
          )}
        </p>
      </div>
      <div className="min-w-0 space-y-1">
        <WorktreeStatus path={tree.path} enabled={!bare && !busy} />
        {!!sources.length && !bare && (
          <button
            type="button"
            className="block max-w-full truncate rounded text-left text-2xs font-medium text-muted-foreground hover:underline focus-visible:outline-ring"
            title={sources.join(" + ")}
            onClick={onShowChanges}
            disabled={busy}
          >
            {running && (
              <span className="mr-1.5 inline-flex align-middle">
                <ActiveEditDot />
              </span>
            )}
            {sources.join(" + ")}
            {" · "}
            {t(
              running
                ? "Editing · View changes"
                : "Recent activity · View changes",
            )}
          </button>
        )}
      </div>
      <div className="flex items-center gap-2 justify-self-end">
        <Button
          size="sm"
          variant="outline"
          type="button"
          data-wt-page-path={tree.path}
          onFocus={onFocus}
          onClick={onOpen}
          disabled={busy || bare || current}
        >
          <FolderOpenIcon data-icon="inline-start" />
          {t("Open worktree")}
        </Button>
        <DisabledReasonButton
          size="sm"
          variant="outline"
          className="text-destructive"
          disabled={!!removeReason}
          reason={removeReason}
          onClick={onRemove}
        >
          <TrashIcon data-icon="inline-start" />
          {t("Remove")}
        </DisabledReasonButton>
      </div>
    </li>
  );
}

export function RepoWorktreesPage({ repoPath }: { repoPath: string }) {
  const t = useT();
  const worktrees = useUserWorktrees(repoPath);
  const activity = useWorktreeActivity(repoPath, true);
  const openWorktree = useOpenWorktree();
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [highlightedPath, setHighlightedPath] = useState<string | null>(null);
  const [manage, setManage] = useState(false);
  const [newTree, setNewTree] = useState(false);
  const [deleting, setDeleting] = useState<UserWorktree | null>(null);
  const q = search.trim().toLowerCase();
  const matches = recentWorktreesFirst(worktrees.data ?? [], activity).filter(
    (w) => `${w.branch ?? ""} ${w.path}`.toLowerCase().includes(q),
  );
  const shown = matches.slice(0, limit);
  const keyNav = listKeyboardNav({
    items: shown,
    activeIndex: shown.findIndex((tree) => tree.path === highlightedPath),
    rowKey: (w) => w.path,
    rowAttr: "data-wt-page-path",
    onActivate: (tree) => setHighlightedPath(tree.path),
  });
  return (
    <section className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-6xl space-y-3 px-5 py-4 sm:px-7">
        <header className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-2xs font-semibold tracking-wider text-muted-foreground uppercase">
              Repository worktrees
            </div>
            <h2 className="text-lg font-semibold">{t("Worktrees")}</h2>
            <p className="text-xs text-muted-foreground">
              Switch checkouts without moving local changes between them.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => setManage(true)}>
            Manage
          </Button>
          <Button size="sm" onClick={() => setNewTree(true)}>
            <PlusIcon data-icon="inline-start" />
            New worktree
          </Button>
        </header>
        <div className="flex gap-2">
          <Input
            className="max-w-sm rounded-lg"
            value={search}
            aria-label="Search worktrees"
            placeholder="Search branch or path"
            onChange={(e) => {
              setSearch(e.target.value);
              setHighlightedPath(null);
              setLimit(PAGE_SIZE);
            }}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => void worktrees.refetch()}
          >
            {t("Refresh")}
          </Button>
        </div>
        <div className="overflow-x-auto rounded-lg border">
          <div className="grid min-w-[680px] grid-cols-[1fr_1.3fr_1fr_auto] gap-3 bg-muted/40 px-3 py-2 text-2xs font-medium tracking-wide text-muted-foreground uppercase">
            <span>Branch / worktree</span>
            <span>Local path</span>
            <span>Working status</span>
            <span className="min-w-40">Actions</span>
          </div>
          <ul onKeyDown={keyNav}>
            {shown.map((tree) => (
              <WorktreeEntry
                key={tree.path}
                tree={tree}
                repoPath={repoPath}
                onFocus={() => setHighlightedPath(tree.path)}
                onOpen={() =>
                  void openWorktree(tree.path, undefined, {
                    tab: "worktrees",
                  })
                }
                activity={activity.filter((event) =>
                  sameCheckout(event.worktreePath, tree.path),
                )}
                onShowChanges={() => {
                  if (sameCheckout(repoPath, tree.path))
                    useUiStore.getState().setRepoTab("changes");
                  else
                    void openWorktree(tree.path, undefined, { tab: "changes" });
                }}
                onRemove={() => setDeleting(tree)}
              />
            ))}
          </ul>
          {worktrees.isPending && (
            <p role="status" className="p-3 text-xs">
              Loading worktrees…
            </p>
          )}
          {worktrees.isError && (
            <p role="status" className="p-3 text-xs">
              Couldn’t load worktrees. Try Refresh.
            </p>
          )}
          {worktrees.isSuccess && shown.length === 0 && (
            <p className="p-3 text-xs text-muted-foreground">
              No matching worktrees.
            </p>
          )}
        </div>
        {shown.length < matches.length && (
          <Button
            variant="outline"
            onClick={() => setLimit((current) => current + PAGE_SIZE)}
          >
            Show more worktrees
          </Button>
        )}
        <p className="text-xs text-muted-foreground">
          Removing a linked checkout keeps its Git branch. Switch away before
          removing the current worktree.
        </p>
      </div>
      {manage && (
        <WorktreesDialog repoPath={repoPath} open onOpenChange={setManage} />
      )}
      {newTree && (
        <WorktreesDialog
          repoPath={repoPath}
          open
          onOpenChange={setNewTree}
          initialMode="create"
        />
      )}
      {deleting && (
        <DeleteWorktreeDialog
          key={deleting.path}
          repoPath={repoPath}
          worktree={deleting}
          onClose={() => setDeleting(null)}
          previewChanges
        />
      )}
    </section>
  );
}
