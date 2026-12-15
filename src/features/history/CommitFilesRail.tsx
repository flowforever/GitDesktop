import { FilesIcon, ListIcon, TreeStructureIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  type PrFileListLayout,
  PrFilesTree,
  type PrTreeFile,
} from "@/features/pulls/PrFilesTree";
import { gitListFilesAtCommit } from "@/lib/git/api/workingtree";
import { FULL_OID_RE } from "@/lib/git/oid";
import type { DiffStatEntry, PathListingEntry } from "@/lib/git/types";
import { useT } from "@/lib/i18n/runtime";

type CommitRailFile = DiffStatEntry;

export function commitTreeFiles(
  changes: CommitRailFile[],
  snapshot: readonly PathListingEntry[] = [],
): PrTreeFile[] {
  const paths = new Set(changes.map((file) => file.path));
  return [
    ...changes.map((file) => ({
      path: file.path,
      additions: file.added,
      deletions: file.deleted,
      binaryKind: file.binaryKind,
    })),
    ...snapshot.flatMap((file, index) =>
      file.undecodable || !paths.has(file.path)
        ? [
            {
              path: file.path,
              sourceOnly: true as const,
              undecodable: file.undecodable,
              entryId: file.undecodable ? String(index) : undefined,
            },
          ]
        : [],
    ),
  ];
}

export function CommitFilesRail({
  repoPath,
  hash,
  files,
  effectivePath,
  onDiff,
  onSource,
  onHoverPath,
  className,
  available = true,
}: {
  repoPath: string;
  hash: string;
  files: CommitRailFile[];
  effectivePath: string | null;
  onDiff: (path: string) => void;
  onSource: (path: string | null) => void;
  onHoverPath?: (path: string) => void;
  className?: string;
  available?: boolean;
}) {
  const t = useT();
  const [layout, setLayout] = useState<PrFileListLayout>("tree");
  const scope = JSON.stringify([repoPath, hash]);
  const [allFilesScope, setAllFilesScope] = useState<string | null>(null);
  const allFiles = allFilesScope === scope;
  const canList = available && FULL_OID_RE.test(hash);
  const snapshot = useQuery({
    queryKey: ["repo", repoPath, "commit-inventory", hash],
    queryFn: () => gitListFilesAtCommit(repoPath, hash),
    enabled: allFiles && canList,
    networkMode: "always",
    staleTime: Infinity,
    retry: false,
  });
  const showingAll = allFiles && canList;
  const rows = useMemo(
    () => commitTreeFiles(files, showingAll ? snapshot.data : undefined),
    [files, showingAll, snapshot.data],
  );
  const changed = useMemo(
    () => new Set(files.map((file) => file.path)),
    [files],
  );
  const binaryPaths = useMemo(
    () =>
      new Set(files.filter((file) => file.isBinary).map((file) => file.path)),
    [files],
  );
  const allFilesLabel = t("All files");
  const flatLabel = t("Flat list");
  const treeLabel = t("Folder tree");
  return (
    <PrFilesTree
      key={scope}
      files={rows}
      repoPath={repoPath}
      blameRev={hash}
      effectivePath={effectivePath}
      layout={layout}
      allFiles={showingAll}
      binaryPaths={binaryPaths}
      onHoverPath={onHoverPath}
      className={className}
      onSelectPath={(path) => {
        if (changed.has(path)) {
          onSource(null);
          onDiff(path);
        } else if (showingAll) onSource(path);
      }}
      header={
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  size="icon-xs"
                  variant={showingAll ? "secondary" : "ghost"}
                  aria-label={allFilesLabel}
                  aria-pressed={showingAll}
                  disabled={!canList}
                  onClick={() => {
                    onSource(null);
                    setAllFilesScope(showingAll ? null : scope);
                  }}
                >
                  <FilesIcon />
                </Button>
              }
            />
            <TooltipContent>
              {canList
                ? allFilesLabel
                : t("All files requires a local copy of this commit")}
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  size="icon-xs"
                  variant={layout === "flat" ? "secondary" : "ghost"}
                  aria-label={flatLabel}
                  aria-pressed={layout === "flat"}
                  onClick={() => setLayout("flat")}
                >
                  <ListIcon />
                </Button>
              }
            />
            <TooltipContent>{flatLabel}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  size="icon-xs"
                  variant={layout === "tree" ? "secondary" : "ghost"}
                  aria-label={treeLabel}
                  aria-pressed={layout === "tree"}
                  onClick={() => setLayout("tree")}
                >
                  <TreeStructureIcon />
                </Button>
              }
            />
            <TooltipContent>{treeLabel}</TooltipContent>
          </Tooltip>
        </div>
      }
      notice={
        showingAll &&
        !snapshot.data &&
        (snapshot.isError ? (
          <div className="flex items-center gap-2 px-2 py-1 text-xs">
            <span role="alert">
              {t("Could not load files at this commit.")}
            </span>
            <Button
              size="xs"
              variant="outline"
              onClick={() => void snapshot.refetch()}
            >
              {t("Retry")}
            </Button>
          </div>
        ) : (
          <p role="status" className="px-2 py-1 text-xs text-muted-foreground">
            {t("Loading repository files…")}
          </p>
        ))
      }
    />
  );
}
