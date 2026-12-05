import { FileIcon, FolderIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { gitListTracked, gitListUntracked } from "@/lib/git/api/workingtree";
import { repoKeys } from "@/lib/git/queries";
import { useFileAtRev } from "@/lib/git/queries/workingtree";
import type { FileEntry } from "@/lib/git/types";
import { useT } from "@/lib/i18n/runtime";
import { listKeyboardNav } from "@/lib/list-keyboard-nav";
import { cn } from "@/lib/utils";

type PathInfo = { path: string; undecodable: boolean };
export type WorkingFile = PathInfo & { entry?: FileEntry };
export function mergeWorktreeFiles(
  paths: PathInfo[],
  entries: FileEntry[],
): WorkingFile[] {
  const map = new Map<string, WorkingFile>();
  for (const item of paths) {
    map.set(item.path, {
      ...item,
      undecodable: item.undecodable || map.get(item.path)?.undecodable === true,
    });
  }
  for (const entry of entries) {
    map.set(entry.path, {
      path: entry.path,
      undecodable: map.get(entry.path)?.undecodable === true,
      entry,
    });
  }
  return [...map.values()].sort((a, b) => a.path.localeCompare(b.path));
}
type TreeRow = {
  id: string;
  label: string;
  depth: number;
  dir?: string;
  file?: WorkingFile;
};
function treeRows(files: WorkingFile[], folded: Set<string>): TreeRow[] {
  const seen = new Set<string>();
  const result: TreeRow[] = [];
  for (const file of files) {
    const parts = file.path.replace(/\/$/, "").split("/");
    let hidden = false;
    for (let i = 0; i < parts.length - 1; i++) {
      const dir = parts.slice(0, i + 1).join("/");
      if (!seen.has(dir)) {
        seen.add(dir);
        result.push({ id: `dir:${dir}`, dir, label: parts[i], depth: i });
      }
      if (folded.has(dir)) {
        hidden = true;
        break;
      }
    }
    if (!hidden)
      result.push({
        id: `file:${file.path}`,
        file,
        label: parts.at(-1) ?? file.path,
        depth: parts.length - 1,
      });
  }
  return result;
}
export function AllWorkingFiles({
  repoPath,
  entries,
  tree,
  mayStage,
  chosenPath,
  onPreview,
  onDiff,
  onToggle,
}: {
  repoPath: string;
  entries: FileEntry[];
  tree: boolean;
  mayStage: boolean;
  chosenPath: string | null;
  onPreview: (path: string) => void;
  onDiff: (entry: FileEntry, staged: boolean) => void;
  onToggle: (entry: FileEntry, staged: boolean) => void;
}) {
  const t = useT();
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: [...repoKeys.status(repoPath), "file-inventory"],
    queryFn: async () => {
      const [tracked, untracked] = await Promise.all([
        gitListTracked(repoPath),
        gitListUntracked(repoPath),
      ]);
      return [...tracked, ...untracked];
    },
    networkMode: "always",
  });
  const [q, setQ] = useState("");
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [active, setActive] = useState(0);
  const scroll = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => {
    const matches = mergeWorktreeFiles(data ?? [], entries).filter((file) =>
      file.path.toLowerCase().includes(q.trim().toLowerCase()),
    );
    return tree
      ? treeRows(matches, folded)
      : matches.map(
          (file): TreeRow => ({
            id: `file:${file.path}`,
            label: file.path,
            depth: 0,
            file,
          }),
        );
  }, [data, entries, q, tree, folded]);
  const list = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroll.current,
    estimateSize: () => 33,
    overscan: 10,
  });
  const nav = listKeyboardNav({
    items: rows,
    activeIndex: active,
    rowKey: (row) => row.id,
    rowAttr: "data-inventory-row",
    onActivate: (_row, index) => {
      setActive(index);
      list.scrollToIndex(index, { align: "auto" });
    },
  });
  function activate(row: TreeRow) {
    if (row.dir) {
      const dir = row.dir;
      setFolded((old) => {
        const next = new Set(old);
        if (next.has(dir)) next.delete(dir);
        else next.add(dir);
        return next;
      });
    } else if (row.file && !row.file.undecodable) {
      const { entry, path } = row.file;
      if (entry) onDiff(entry, !!entry.staged && !entry.unstaged);
      else onPreview(path);
    }
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 border-b px-2 py-1">
        <Input
          aria-label="Filter repository files"
          className="h-7 rounded-md"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
          }}
          placeholder="Filter files by path"
        />
      </div>
      {isPending && (
        <p role="status" className="p-2 text-xs text-muted-foreground">
          Loading repository files…
        </p>
      )}
      {isError && (
        <div className="flex items-center gap-2 p-2 text-xs">
          Couldn’t load the file list.
          <Button size="xs" variant="outline" onClick={() => void refetch()}>
            {t("Retry")}
          </Button>
        </div>
      )}
      <div
        ref={scroll}
        onKeyDown={nav}
        className="min-h-0 flex-1 overflow-auto"
      >
        <div className="relative" style={{ height: list.getTotalSize() }}>
          {list.getVirtualItems().map((virtual) => {
            const row = rows[virtual.index];
            const entry = row.file?.entry;
            return (
              <div
                key={row.id}
                className={cn(
                  "absolute inset-x-0 top-0 flex h-[33px] items-center gap-1 pr-1",
                  row.file?.path === chosenPath && "bg-primary/10",
                )}
                style={{
                  transform: `translateY(${virtual.start}px)`,
                  paddingInlineStart: 5 + row.depth * 12,
                }}
              >
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-1.5 truncate rounded-md px-1 py-1 text-left text-xs hover:bg-muted"
                  data-inventory-row={row.id}
                  title={row.file?.path ?? row.dir}
                  disabled={row.file?.undecodable}
                  aria-expanded={row.dir ? !folded.has(row.dir) : undefined}
                  onFocus={() => setActive(virtual.index)}
                  onClick={() => activate(row)}
                >
                  {row.dir ? (
                    <FolderIcon className="size-4 shrink-0" aria-hidden />
                  ) : (
                    <FileIcon className="size-4 shrink-0" aria-hidden />
                  )}
                  <span className="truncate">{row.label}</span>
                </button>
                {entry?.unstaged && entry.staged && !row.file?.undecodable && (
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => onDiff(entry, true)}
                    aria-label={`View staged diff for ${entry.path}`}
                  >
                    Staged diff
                  </Button>
                )}
                {entry && !row.file?.undecodable && (
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={!mayStage}
                    onClick={() =>
                      onToggle(entry, !entry.unstaged && !!entry.staged)
                    }
                    aria-label={`${!entry.unstaged && entry.staged ? "Unstage" : "Stage"} ${entry.path}`}
                  >
                    {!entry.unstaged && entry.staged ? "−" : "+"}
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function WorktreeFilePreview({
  repoPath,
  path,
}: {
  repoPath: string;
  path: string;
}) {
  const t = useT();
  const file = useFileAtRev(repoPath, null, path, true);
  const data = file.data;
  const firstRead = file.isPending && file.errorUpdateCount === 0;
  const readFailed = file.errorUpdateCount > 0 || file.isError;
  let text: string | null = null;
  if (data?.base64 != null && !data.tooLarge && !data.mime) {
    try {
      const bytes = Uint8Array.from(atob(data.base64), (c) => c.charCodeAt(0));
      if (!bytes.includes(0))
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      /* not UTF-8 text */
    }
  }
  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="border-b px-4 py-3">
        <p className="break-all font-mono text-sm">{path}</p>
        <p className="text-xs text-muted-foreground">
          {t("Read-only file preview")}
        </p>
      </header>
      {text !== null ? (
        <pre className="min-h-0 flex-1 overflow-auto px-4 py-3 text-xs">
          {text}
        </pre>
      ) : (
        <p role="status" className="p-4 text-xs text-muted-foreground">
          {firstRead
            ? "Loading file…"
            : readFailed
              ? "Couldn’t read this file."
              : data?.tooLarge
                ? "This file is too large to preview."
                : "Text preview unavailable for this file."}
        </p>
      )}
    </section>
  );
}
