import {
  CaretDownIcon,
  DotsThreeIcon,
  FolderIcon,
  TreeStructureIcon,
} from "@phosphor-icons/react";
import { type ReactNode, useState } from "react";
import { PathText } from "@/components/path-text";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useUserWorktreesPeek } from "@/lib/git/queries/worktrees";
import { isSessionBranchName } from "@/lib/git/ref-name";
import type { UserWorktree } from "@/lib/git/worktree";
import { isBareMainRow, sameCheckout } from "@/lib/git/worktree-default-path";

export function RepoWorktreeMenu({
  repoPath,
  repoName,
  onSelectPath,
  onShownChange,
  disabled = false,
  workbenchActions,
  showLabel = false,
  compactHeaderLabel = false,
}: {
  repoPath: string;
  repoName: string;
  onSelectPath: (path: string) => void;
  onShownChange?: (shown: boolean) => void;
  disabled?: boolean;
  workbenchActions?: ReactNode;
  showLabel?: boolean;
  compactHeaderLabel?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<UserWorktree[] | null>(null);
  const worktrees = useUserWorktreesPeek(repoPath, open && !disabled);
  // The first answer may arrive after opening; later answers wait until the
  // next opening so a refetch cannot replace the item under the pointer.
  if (open && snapshot === null && worktrees.data !== undefined)
    setSnapshot(
      worktrees.data.filter((tree) => !isSessionBranchName(tree.branch)),
    );

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        if (next && disabled) return;
        setOpen(next);
        if (next) {
          setSnapshot(
            worktrees.data?.filter(
              (tree) => !isSessionBranchName(tree.branch),
            ) ?? null,
          );
          setSearch("");
          onShownChange?.(true);
        }
      }}
      onOpenChangeComplete={(shown) => {
        if (!shown) {
          setSnapshot(null);
          onShownChange?.(false);
        }
      }}
    >
      <DropdownMenuTrigger
        render={
          <Button
            variant={showLabel ? "outline" : "ghost"}
            size="sm"
            className="mr-1 h-7 gap-1 px-1.5"
            aria-label={`${workbenchActions ? "Actions" : "Worktrees"} for ${repoName}`}
            title={`${workbenchActions ? "Actions" : "Worktrees"} for ${repoName}`}
            disabled={disabled}
          />
        }
      >
        {workbenchActions ? (
          <DotsThreeIcon aria-hidden weight="bold" className="size-4" />
        ) : (
          <>
            <TreeStructureIcon aria-hidden className="size-3.5" />
            {showLabel && (
              <span
                className={
                  compactHeaderLabel
                    ? "max-w-28 truncate text-xs @max-[760px]/repo-header:hidden"
                    : "max-w-28 truncate text-xs"
                }
              >
                {repoName}
              </span>
            )}
            <CaretDownIcon aria-hidden className="size-3" />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        aria-label={`${workbenchActions ? "Actions" : "Worktrees"} for ${repoName}`}
        className="w-80 max-w-[calc(100vw-2rem)]"
      >
        {workbenchActions && (
          <>
            {workbenchActions}
            <DropdownMenuSeparator />
            <p className="px-2 py-1 text-[11px] font-medium text-muted-foreground">
              Open worktree
            </p>
          </>
        )}
        {showLabel && (
          <div className="p-1">
            <Input
              className="h-7 rounded-md"
              value={search}
              aria-label="Filter worktrees"
              placeholder="Filter by branch or path"
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Escape") event.stopPropagation();
              }}
            />
          </div>
        )}
        {snapshot === null ? (
          worktrees.isError ? (
            <>
              <p className="px-2 py-2 text-xs text-muted-foreground">
                Couldn't load worktrees.
              </p>
              <DropdownMenuItem
                closeOnClick={false}
                onClick={() => void worktrees.refetch()}
              >
                Retry
              </DropdownMenuItem>
            </>
          ) : (
            <p
              role="status"
              className="px-2 py-2 text-xs text-muted-foreground"
            >
              Loading worktrees…
            </p>
          )
        ) : snapshot.length === 0 ? (
          <p className="px-2 py-2 text-xs text-muted-foreground">
            No worktrees found.
          </p>
        ) : (
          snapshot
            .filter(
              (tree) =>
                !showLabel ||
                `${tree.branch ?? ""} ${tree.path}`
                  .toLowerCase()
                  .includes(search.trim().toLowerCase()),
            )
            .map((tree) => {
              const current = showLabel && sameCheckout(repoPath, tree.path);
              const bare = isBareMainRow(tree);
              const label = bare
                ? "Bare repository"
                : tree.isMain
                  ? "Main workspace"
                  : tree.isDetached
                    ? "Detached HEAD"
                    : tree.branch || "Worktree";
              return (
                <DropdownMenuItem
                  key={tree.path}
                  disabled={disabled || bare || current}
                  title={
                    bare
                      ? "A bare repository has no workspace to open"
                      : tree.path
                  }
                  onClick={() => {
                    if (!disabled && !bare) onSelectPath(tree.path);
                  }}
                >
                  {tree.isMain ? (
                    <FolderIcon aria-hidden className="size-3.5 shrink-0" />
                  ) : (
                    <TreeStructureIcon
                      aria-hidden
                      className="size-3.5 shrink-0"
                    />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs">
                      {label}
                      {current ? " · Current" : ""}
                      {tree.isMain && tree.branch && (
                        <span className="text-muted-foreground">
                          {" "}
                          · {tree.branch}
                        </span>
                      )}
                    </span>
                    <PathText
                      path={tree.path}
                      className="text-[11px] text-muted-foreground"
                    />
                  </span>
                </DropdownMenuItem>
              );
            })
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
