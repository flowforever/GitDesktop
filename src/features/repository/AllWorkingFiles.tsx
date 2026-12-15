import { EyeSlashIcon, FileIcon, FolderIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Input } from "@/components/ui/input";
import { AgentFileMark } from "@/features/agent-progress/ActivityIndicators";
import type { FileActivityMark } from "@/features/agent-progress/activity";
import { copyText } from "@/lib/clipboard";
import { suppressContextMenu } from "@/lib/context-menu";
import {
  openWithDefault,
  openWithProgram,
  pathKind,
  revealInExplorer,
} from "@/lib/git/api";
import { gitListTracked, gitListUntracked } from "@/lib/git/api/workingtree";
import { repoKeys } from "@/lib/git/queries";
import { pathHasReservedComponent } from "@/lib/git/reserved-device-name";
import type { FileEntry } from "@/lib/git/types";
import { isWindows } from "@/lib/hotkeys/binding";
import { useT } from "@/lib/i18n/runtime";
import { listKeyboardNav } from "@/lib/list-keyboard-nav";
import { useSettings } from "@/lib/settings/queries";
import { toastError } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { HiddenWorkingPathItem } from "./HiddenWorkingPathItem";
import type {
  HiddenWorkingPath,
  WorkingPathVisibility,
} from "./hidden-working-paths";

type PathInfo = { path: string; undecodable: boolean; tracked?: boolean };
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
      tracked: map.get(entry.path)?.tracked,
      entry,
    });
  }
  return [...map.values()].sort((a, b) => a.path.localeCompare(b.path));
}
/** Only an addressable Git path gets local file-manager/program actions. */
export function workingInventoryAbsolutePath(
  repo: string,
  relative: string,
  windows = isWindows,
) {
  const clean = relative.replace(/\/$/, "");
  const segments = clean.split("/");
  if (segments.some((s) => !s || s === "." || s === ".." || s.includes("\0")))
    return null;
  if (
    windows &&
    (/[\\:]/.test(clean) ||
      segments.some((s) => /[. ]$/.test(s)) ||
      pathHasReservedComponent(clean, windows))
  )
    return null;
  const sep = windows ? "\\" : "/";
  return `${repo}${sep}${segments.join(sep)}`;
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
  activityMarks,
  visibility,
  chosenPath,
  onPreview,
  onDiff,
  onToggle,
  onHistory,
  onBlame,
}: {
  repoPath: string;
  entries: FileEntry[];
  tree: boolean;
  mayStage: boolean;
  activityMarks?: ReadonlyMap<string, FileActivityMark>;
  visibility?: WorkingPathVisibility;
  chosenPath: string | null;
  onPreview: (path: string) => void;
  onDiff: (entry: FileEntry, staged: boolean) => void;
  onToggle: (entry: FileEntry, staged: boolean) => void;
  onHistory?: (path: string) => void;
  onBlame?: (path: string) => void;
}) {
  const t = useT();
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: [...repoKeys.status(repoPath), "file-inventory"],
    queryFn: async () => {
      const [tracked, untracked] = await Promise.all([
        gitListTracked(repoPath),
        gitListUntracked(repoPath),
      ]);
      return [
        ...tracked.map((file) => ({ ...file, tracked: true })),
        ...untracked,
      ];
    },
    networkMode: "always",
  });
  const [q, setQ] = useState("");
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [active, setActive] = useState(0);
  const [menuItem, setMenuItem] = useState<
    (HiddenWorkingPath & { tracked: boolean }) | null
  >(null);
  const settings = useSettings();
  const editor = (settings.data?.externalEditor ?? "").trim();
  const editorName =
    (settings.data?.externalEditorName ?? "").trim() || "editor";
  const obscured = visibility?.obscured;
  const scroll = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => {
    const matches = mergeWorktreeFiles(data ?? [], entries).filter(
      (file) =>
        !obscured?.(file.path) &&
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
  }, [data, entries, q, tree, folded, obscured]);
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
  const absolutePath = menuItem
    ? workingInventoryAbsolutePath(repoPath, menuItem.path)
    : null;
  async function openLocal(
    path: string,
    absolute: string,
    kind: "reveal" | "editor" | "default",
  ) {
    try {
      const actual = await pathKind(repoPath, path.replace(/\/$/, ""));
      if (actual === "missing") throw new Error(t("File no longer exists."));
      if (kind === "reveal") await revealInExplorer(absolute);
      else if (actual === "file" || actual === "symlink") {
        if (kind === "editor") await openWithProgram(editor, absolute);
        else await openWithDefault(absolute);
      }
    } catch (error) {
      toastError(error);
    }
  }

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
      <ContextMenu>
        <ContextMenuTrigger
          render={
            <div
              ref={scroll}
              onKeyDown={nav}
              className="min-h-0 flex-1 overflow-auto"
              onContextMenuCapture={(event) => {
                const target =
                  event.target instanceof Element
                    ? event.target.closest<HTMLElement>("[data-inventory-path]")
                    : null;
                const path = target?.dataset.inventoryPath;
                if (!path || target?.dataset.inventoryUnreadable === "true") {
                  setMenuItem(null);
                  suppressContextMenu(event);
                  return;
                }
                setMenuItem(
                  path
                    ? {
                        path,
                        folder: target?.dataset.inventoryFolder === "true",
                        tracked: target?.dataset.inventoryTracked === "true",
                      }
                    : null,
                );
              }}
            />
          }
        >
          <div className="relative" style={{ height: list.getTotalSize() }}>
            {list.getVirtualItems().map((virtual) => {
              const row = rows[virtual.index];
              const entry = row.file?.entry;
              const path = row.dir ?? row.file?.path ?? "";
              const folder = !!row.dir || path.endsWith("/");
              const hidden = visibility?.ruleFor(path, folder);
              return (
                <div
                  key={row.id}
                  data-inventory-path={path}
                  data-inventory-folder={folder}
                  data-inventory-tracked={row.file?.tracked === true}
                  data-inventory-unreadable={row.file?.undecodable === true}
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
                    <span className="min-w-0 flex-1 truncate">{row.label}</span>
                    {hidden && (
                      <EyeSlashIcon
                        className="size-3 shrink-0 text-muted-foreground"
                        role="img"
                        aria-label={t("Hidden in Changes")}
                      />
                    )}
                    {row.file && (
                      <AgentFileMark mark={activityMarks?.get(row.file.path)} />
                    )}
                  </button>
                  {entry?.unstaged &&
                    entry.staged &&
                    !row.file?.undecodable && (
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
        </ContextMenuTrigger>
        {menuItem && (
          <ContextMenuContent className="min-w-56">
            {visibility && (
              <>
                <HiddenWorkingPathItem
                  item={menuItem}
                  visibility={visibility}
                />
                <ContextMenuSeparator />
              </>
            )}
            {absolutePath && (
              <ContextMenuItem
                onClick={() => void copyText(absolutePath, t("Path copied"))}
              >
                {t("Copy file path")}
              </ContextMenuItem>
            )}
            <ContextMenuItem
              onClick={() => void copyText(menuItem.path, t("Path copied"))}
            >
              {t("Copy relative file path")}
            </ContextMenuItem>
            {absolutePath && (
              <>
                <ContextMenuSeparator />
                <ContextMenuItem
                  onClick={() =>
                    void openLocal(menuItem.path, absolutePath, "reveal")
                  }
                >
                  {t("Show in Explorer")}
                </ContextMenuItem>
                {!menuItem.folder && editor && (
                  <ContextMenuItem
                    onClick={() =>
                      void openLocal(menuItem.path, absolutePath, "editor")
                    }
                  >
                    {t("Open in {editor}").replace("{editor}", editorName)}
                  </ContextMenuItem>
                )}
                {!menuItem.folder && (
                  <ContextMenuItem
                    onClick={() =>
                      void openLocal(menuItem.path, absolutePath, "default")
                    }
                  >
                    {t("Open with default program")}
                  </ContextMenuItem>
                )}
              </>
            )}
            {!menuItem.folder && menuItem.tracked && (onHistory || onBlame) && (
              <>
                <ContextMenuSeparator />
                {onHistory && (
                  <ContextMenuItem onClick={() => onHistory(menuItem.path)}>
                    {t("View file history…")}
                  </ContextMenuItem>
                )}
                {onBlame && (
                  <ContextMenuItem onClick={() => onBlame(menuItem.path)}>
                    {t("Blame…")}
                  </ContextMenuItem>
                )}
              </>
            )}
          </ContextMenuContent>
        )}
      </ContextMenu>
    </div>
  );
}
