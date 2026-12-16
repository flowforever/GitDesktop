import {
  CaretDownIcon,
  CaretRightIcon,
  FolderIcon,
} from "@phosphor-icons/react";
import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { DetailRail } from "@/components/detail-rail";
import { DiffStatSlot } from "@/components/diff-stat";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { FileRowActions } from "@/features/history/FileRowActions";
import type { BinaryKind } from "@/lib/git/types";
import { hasChordModifier } from "@/lib/hotkeys/binding";
import { useT } from "@/lib/i18n/runtime";
import { listKeyboardNav } from "@/lib/list-keyboard-nav";
import {
  flattenPathTree,
  type PathTreeFolderRow,
  type PathTreeRow,
  pathBasename,
} from "@/lib/path-tree";
import { cn } from "@/lib/utils";
import { ReviewFileIcon } from "./ReviewFileIcon";

export type PrTreeFile =
  | {
      path: string;
      additions: number;
      deletions: number;
      binaryKind?: BinaryKind | null;
      statsUnknown?: boolean;
      sourceOnly?: false;
    }
  | { path: string; sourceOnly: true; undecodable?: boolean; entryId?: string };
type PrFile = PrTreeFile;
type FileTreeRow = PathTreeRow<PrFile>;
export type PrFileListLayout = "flat" | "tree";
type FolderState = {
  allFiles: boolean;
  defaultCollapsed: boolean;
  expanded: ReadonlyMap<string, boolean>;
};

function folderExpanded(state: FolderState, path: string): boolean {
  return state.expanded.get(path) ?? !state.defaultCollapsed;
}

function visibleTreeRows(
  rows: FileTreeRow[],
  folders: FolderState,
): FileTreeRow[] {
  const visible: FileTreeRow[] = [];
  let closedDepth = Number.POSITIVE_INFINITY;
  for (const row of rows) {
    if (row.depth > closedDepth) continue;
    closedDepth = Number.POSITIVE_INFINITY;
    visible.push(row);
    if (row.kind === "folder" && !folderExpanded(folders, row.path))
      closedDepth = row.depth;
  }
  return visible;
}

function rowKey(row: FileTreeRow): string {
  if (row.kind === "folder") return `folder:${row.path}`;
  return row.item.sourceOnly && row.item.undecodable
    ? `unreadable:${row.item.entryId ?? row.item.path}`
    : `file:${row.item.path}`;
}

/** The changed-file rail keeps directory state while its sidebar is collapsed. */
export function PrFilesTree({
  files,
  binaryPaths,
  effectivePath,
  onSelectPath,
  onHoverPath,
  className,
  repoPath,
  blameRev,
  header,
  notice,
  allFiles = false,
  layout = "tree",
  sourceLabel = "Unchanged",
  revealRequest,
  defaultWidth,
}: {
  files: PrFile[];
  binaryPaths?: ReadonlySet<string>;
  effectivePath: string | null;
  onSelectPath: (path: string) => void;
  onHoverPath?: (path: string) => void;
  className?: string;
  repoPath?: string;
  blameRev?: string;
  header?: ReactNode;
  notice?: ReactNode;
  allFiles?: boolean;
  layout?: PrFileListLayout;
  sourceLabel?: string;
  revealRequest?: { path: string; id: number };
  defaultWidth?: number;
}) {
  const [folders, setFolders] = useState<FolderState>(() => ({
    allFiles,
    defaultCollapsed: allFiles,
    expanded: new Map(),
  }));
  const [cursor, setCursor] = useState<{
    selectedPath: string | null;
    key: string;
  } | null>(null);
  const treeRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<string | null>(null);
  const lastRevealId = useRef<number | undefined>(undefined);
  const pendingReveal = useRef<{
    key: string;
    allFiles: boolean;
  } | null>(null);
  if (folders.allFiles !== allFiles) {
    setFolders({ allFiles, defaultCollapsed: true, expanded: new Map() });
    setCursor(null);
  }
  // Compaction stays independent of expansion so each child folder keeps its
  // own expansion choice when its parent opens.
  const allRows = useMemo(
    () => flattenPathTree(files, (file) => file.path, new Set<string>()),
    [files],
  );
  const rows = useMemo(
    () =>
      layout === "tree"
        ? visibleTreeRows(allRows, folders)
        : allRows.flatMap((row) =>
            row.kind === "leaf" ? [{ ...row, depth: 0 }] : [],
          ),
    [allRows, folders, layout],
  );
  const changedFolders = useMemo(() => {
    const paths = new Set<string>();
    if (!allFiles) return paths;
    for (const file of files) {
      if (file.sourceOnly) continue;
      for (
        let separator = file.path.indexOf("/");
        separator !== -1;
        separator = file.path.indexOf("/", separator + 1)
      )
        paths.add(file.path.slice(0, separator));
    }
    return paths;
  }, [allFiles, files]);
  const activeKey =
    cursor?.selectedPath === effectivePath &&
    (layout === "tree" || !cursor.key.startsWith("folder:"))
      ? cursor.key
      : effectivePath !== null
        ? `file:${effectivePath}`
        : null;
  const activeIndex = rows.findIndex((row) => rowKey(row) === activeKey);
  const focusIndex = activeIndex === -1 ? 0 : activeIndex;
  const virtual = rows.length > 200;

  useLayoutEffect(() => {
    if (!revealRequest || Object.is(lastRevealId.current, revealRequest.id))
      return;
    lastRevealId.current = revealRequest.id;
    pendingReveal.current = null;
    pendingFocus.current = null;
    const target = allRows.find(
      (row) =>
        row.kind === "leaf" &&
        row.item.path === revealRequest.path &&
        !(row.item.sourceOnly && row.item.undecodable),
    );
    if (!target) return;
    setFolders((previous) => {
      const expanded = new Map(previous.expanded);
      for (
        let separator = revealRequest.path.indexOf("/");
        separator !== -1;
        separator = revealRequest.path.indexOf("/", separator + 1)
      )
        expanded.set(revealRequest.path.slice(0, separator), true);
      return { ...previous, expanded };
    });
    const key = rowKey(target);
    pendingReveal.current = { key, allFiles };
    setCursor({ selectedPath: effectivePath, key });
  }, [allFiles, allRows, effectivePath, revealRequest]);

  function rememberCursor(row: FileTreeRow) {
    setCursor({ selectedPath: effectivePath, key: rowKey(row) });
  }

  function activate(row: FileTreeRow) {
    pendingReveal.current = null;
    rememberCursor(row);
    if (row.kind === "leaf" && !(row.item.sourceOnly && row.item.undecodable))
      onSelectPath(row.item.path);
  }

  function focusRow(row: FileTreeRow) {
    activate(row);
    pendingFocus.current = rowKey(row);
  }

  function toggleFolder(row: PathTreeFolderRow) {
    pendingReveal.current = null;
    setFolders((previous) => {
      const expanded = new Map(previous.expanded);
      expanded.set(row.path, !folderExpanded(previous, row.path));
      return { ...previous, expanded };
    });
    // A click may leave focus on a hidden child, so every toggle lands focus on
    // its folder after the new visible rows commit.
    const key = rowKey(row);
    setCursor({ selectedPath: effectivePath, key });
    pendingFocus.current = key;
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: cursor commits mount a virtual row before pending focus lands.
  useLayoutEffect(() => {
    const key = pendingFocus.current;
    if (key === null) return;
    pendingFocus.current = null;
    if (!rows.some((row) => rowKey(row) === key)) return;
    const element = treeRef.current?.querySelector<HTMLElement>(
      `[data-file-tree-key="${CSS.escape(key)}"]`,
    );
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [rows, cursor]);

  const revealPending = useCallback(() => {
    const request = pendingReveal.current;
    if (request === null) return;
    if (request.allFiles !== allFiles) {
      pendingReveal.current = null;
      return;
    }
    if (
      cursor?.key !== request.key ||
      !rows.some((row) => rowKey(row) === request.key)
    )
      return;
    const element = treeRef.current?.querySelector<HTMLElement>(
      `[data-file-tree-key="${CSS.escape(request.key)}"]`,
    );
    if (!element) return;
    pendingReveal.current = null;
    element.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [allFiles, rows, cursor]);

  useLayoutEffect(() => {
    if (!virtual) revealPending();
  }, [virtual, revealPending]);

  const onListKeyDown = listKeyboardNav({
    items: rows,
    activeIndex,
    onActivate: focusRow,
    rowKey,
    rowAttr: "data-file-tree-key",
  });

  function onKeyDown(event: KeyboardEvent) {
    if (event.defaultPrevented) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      if (layout === "flat" || hasChordModifier(event)) return;
      const row = rows[focusIndex];
      if (!row) return;
      event.preventDefault();
      if (event.key === "ArrowRight") {
        if (row.kind !== "folder") return;
        if (!folderExpanded(folders, row.path)) toggleFolder(row);
        else {
          const child = rows[focusIndex + 1];
          if (child && child.depth > row.depth) focusRow(child);
        }
      } else if (row.kind === "folder" && folderExpanded(folders, row.path)) {
        toggleFolder(row);
      } else {
        for (let index = focusIndex - 1; index >= 0; index--) {
          if (rows[index].depth < row.depth) {
            focusRow(rows[index]);
            break;
          }
        }
      }
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      if (hasChordModifier(event)) return;
      const row = rows[event.key === "Home" ? 0 : rows.length - 1];
      if (row) {
        event.preventDefault();
        focusRow(row);
      }
      return;
    }
    onListKeyDown(event);
  }

  function renderRow(row: FileTreeRow, index: number, style?: CSSProperties) {
    const unreadable =
      row.kind === "leaf" && row.item.sourceOnly && row.item.undecodable;
    const selected =
      !unreadable && row.kind === "leaf" && row.item.path === effectivePath;
    const expanded = row.kind === "folder" && folderExpanded(folders, row.path);
    const containsChanges =
      row.kind === "folder" && changedFolders.has(row.path);
    const label =
      row.kind === "folder"
        ? row.label
        : layout === "flat"
          ? row.item.path
          : pathBasename(row.item.path);
    const dot = label.lastIndexOf(".");
    const suffix =
      row.kind === "leaf" && dot > 0 && label.length - dot <= 10
        ? label.slice(dot)
        : "";
    const depth = Math.min(row.depth, 4);
    return (
      <Tooltip key={rowKey(row)}>
        <TooltipTrigger
          render={
            <button
              type="button"
              role="treeitem"
              aria-level={row.depth + 1}
              aria-expanded={row.kind === "folder" ? expanded : undefined}
              aria-selected={selected}
              aria-current={selected || undefined}
              aria-disabled={unreadable || undefined}
              aria-label={row.kind === "folder" ? row.label : undefined}
              aria-description={
                containsChanges ? "Contains MR changes" : undefined
              }
              data-file-tree-key={rowKey(row)}
              data-path={
                row.kind === "leaf" && !unreadable ? row.item.path : undefined
              }
              tabIndex={index === focusIndex ? 0 : -1}
              className={cn(
                "relative flex h-7 w-full min-w-0 items-center gap-1.5 whitespace-nowrap px-2 text-left font-sans text-xs outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
                selected
                  ? "rounded-md bg-primary/10 font-semibold text-primary"
                  : "text-foreground hover:bg-muted/60",
              )}
              style={{
                paddingInlineStart: `calc(8px + min(${depth * 10}px, 9cqi))`,
                ...style,
              }}
              onFocus={() => rememberCursor(row)}
              onMouseEnter={
                row.kind === "leaf" && !row.item.sourceOnly && onHoverPath
                  ? () => onHoverPath(row.item.path)
                  : undefined
              }
              onClick={() =>
                row.kind === "folder" ? toggleFolder(row) : activate(row)
              }
            >
              {Array.from({ length: depth }, (_, level) => (
                <span
                  key={`guide-${level}`}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 border-s border-border/60"
                  style={{
                    insetInlineStart: `calc(10px + min(${level * 10}px, ${(level * 9) / depth}cqi))`,
                  }}
                />
              ))}
              {row.kind === "folder" ? (
                <>
                  {expanded ? (
                    <CaretDownIcon
                      aria-hidden="true"
                      className="size-3 shrink-0 text-muted-foreground"
                    />
                  ) : (
                    <CaretRightIcon
                      aria-hidden="true"
                      className="size-3 shrink-0 text-muted-foreground"
                    />
                  )}
                  <FolderIcon
                    aria-hidden="true"
                    className="size-4 shrink-0 text-muted-foreground"
                  />
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {label}
                  </span>
                  {containsChanges && <span className="sr-only">Changes</span>}
                </>
              ) : (
                <>
                  <span
                    aria-hidden="true"
                    className="size-3 shrink-0 @max-[220px]/review-file-tree:hidden"
                  />
                  <ReviewFileIcon path={row.item.path} />
                  <span className="sr-only">
                    {layout === "tree"
                      ? row.item.path.slice(
                          0,
                          row.item.path.lastIndexOf("/") + 1,
                        )
                      : null}
                    <span>{label}</span>
                  </span>
                  <span
                    aria-hidden="true"
                    data-file-tree-name
                    className="flex min-w-0 flex-1"
                  >
                    <span className="min-w-0 truncate">
                      {suffix ? label.slice(0, -suffix.length) : label}
                    </span>
                    {suffix && (
                      <span className="max-w-[45%] shrink-0 truncate">
                        {suffix}
                      </span>
                    )}
                  </span>
                  <PrFileStatus
                    file={row.item}
                    isBinary={binaryPaths?.has(row.item.path) ?? false}
                    sourceLabel={sourceLabel}
                  />
                </>
              )}
            </button>
          }
        />
        <TooltipContent
          role="tooltip"
          side="right"
          align="start"
          className="max-w-sm rounded-md [overflow-wrap:anywhere]"
        >
          {row.kind === "folder" ? row.path : row.item.path}
        </TooltipContent>
      </Tooltip>
    );
  }

  const tree = virtual ? (
    <VirtualPrTreeRows
      rows={rows}
      focusIndex={focusIndex}
      treeRef={treeRef}
      onKeyDown={onKeyDown}
      renderRow={renderRow}
      onLayoutReady={revealPending}
    />
  ) : (
    <div
      ref={treeRef}
      className="@container/review-file-tree w-full min-w-0 py-1"
      onKeyDown={onKeyDown}
    >
      {rows.map((row, index) => renderRow(row, index))}
    </div>
  );
  const content = (
    <FileRowActions
      key={JSON.stringify([repoPath, blameRev, allFiles])}
      repoPath={repoPath}
      blameRev={blameRev}
      copyPath
      className={virtual ? "flex min-h-0 flex-1 flex-col" : undefined}
    >
      {tree}
    </FileRowActions>
  );

  return (
    <DetailRail
      ariaLabel={allFiles ? "All files" : "Changed files"}
      role="tree"
      className={cn("min-w-0", className)}
      defaultWidth={defaultWidth}
      header={header}
      headerClassName="flex-1 pl-0"
    >
      {notice}
      {virtual ? (
        content
      ) : (
        <ScrollArea className="min-h-0 min-w-0 flex-1 overflow-hidden">
          {content}
        </ScrollArea>
      )}
    </DetailRail>
  );
}

function PrFileStatus({
  file,
  isBinary,
  sourceLabel,
}: {
  file: PrTreeFile;
  isBinary: boolean;
  sourceLabel: string;
}) {
  const t = useT();
  return (
    <span
      data-file-tree-status
      className="w-[10.2ch] shrink-0 text-right tabular-nums"
    >
      {file.sourceOnly && (
        <span className="sr-only">
          {file.undecodable ? "Unreadable name" : sourceLabel}
        </span>
      )}
      {!file.sourceOnly && file.statsUnknown && !isBinary ? (
        <span
          aria-label={t("Diff line counts unavailable")}
          className="text-muted-foreground"
        >
          —
        </span>
      ) : (
        <DiffStatSlot
          stat={
            file.sourceOnly
              ? undefined
              : {
                  added: file.additions,
                  deleted: file.deletions,
                  isBinary,
                  binaryKind: file.binaryKind,
                }
          }
          format={reviewFileCount}
          className={cn(
            "w-full min-w-0 text-right",
            !file.sourceOnly && !isBinary && "grid grid-cols-2",
          )}
        />
      )}
    </span>
  );
}

const compactFileCount = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
});

function reviewFileCount(count: number) {
  return count < 10000 ? String(count) : compactFileCount.format(count);
}

/** Large repository trees keep only the viewport and roving tab stop mounted. */
function VirtualPrTreeRows({
  rows,
  focusIndex,
  treeRef,
  onKeyDown,
  renderRow,
  onLayoutReady,
}: {
  rows: FileTreeRow[];
  focusIndex: number;
  treeRef: RefObject<HTMLDivElement | null>;
  onKeyDown: (event: KeyboardEvent) => void;
  renderRow: (
    row: FileTreeRow,
    index: number,
    style?: CSSProperties,
  ) => ReactNode;
  onLayoutReady: () => void;
}) {
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  const getItemKey = useCallback(
    (index: number) => rowKey(rows[index]),
    [rows],
  );
  const rangeExtractor = useCallback(
    (range: Parameters<typeof defaultRangeExtractor>[0]) =>
      [...new Set([...defaultRangeExtractor(range), focusIndex])].sort(
        (a, b) => a - b,
      ),
    [focusIndex],
  );
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollEl,
    getItemKey,
    estimateSize: () => 28,
    rangeExtractor,
    overscan: 8,
  });
  // Attaching a virtualizer writes its initial scroll offset. Reveal only
  // after that write, retrying later commits if its pinned row is not mounted.
  useLayoutEffect(() => {
    if (scrollEl && virtualizer.scrollElement === scrollEl) onLayoutReady();
  });
  return (
    <div
      ref={setScrollEl}
      data-review-file-tree-viewport
      className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto"
    >
      <div
        ref={treeRef}
        className="@container/review-file-tree relative w-full min-w-0"
        style={{ height: virtualizer.getTotalSize() }}
        onKeyDown={onKeyDown}
      >
        {virtualizer.getVirtualItems().map((item) =>
          renderRow(rows[item.index], item.index, {
            position: "absolute",
            top: 0,
            left: 0,
            height: 28,
            transform: `translateY(${item.start}px)`,
          }),
        )}
      </div>
    </div>
  );
}
