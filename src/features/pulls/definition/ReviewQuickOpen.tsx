import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { FULL_OID_RE } from "@/lib/git/oid";
import { usePrSnapshotFiles } from "@/lib/git/queries/pr-snapshot";
import type { DefinitionScope } from "./use-review-definition";

export function ReviewQuickOpen({
  scope,
  changedPaths,
  close,
  select,
}: {
  scope: DefinitionScope;
  changedPaths: readonly string[];
  close: () => void;
  select: (path: string, line: number, sha: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(true);
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const resultList = useRef<HTMLDivElement>(null);
  const snapshot = usePrSnapshotFiles(
    scope.repoPath,
    scope.number,
    scope.headSha,
    scope.lens,
    scope.enabled && FULL_OID_RE.test(scope.headSha),
  );
  const suffix = /:(\d+)$/.exec(query.trim());
  const requestedLine = suffix ? Number(suffix[1]) : 1;
  const line = Number.isSafeInteger(requestedLine) ? requestedLine : 1;
  const needle = (
    suffix ? query.trim().slice(0, suffix.index) : query.trim()
  ).toLocaleLowerCase();
  const changed = new Set(changedPaths);
  const matches = (snapshot.data ?? [])
    .filter((file) => !file.undecodable && (all || changed.has(file.path)))
    .map((file) => {
      const path = file.path.toLocaleLowerCase();
      const name = path.split("/").at(-1) ?? path;
      return {
        path: file.path,
        rank:
          !needle || path === needle || name === needle
            ? 0
            : name.startsWith(needle)
              ? 1
              : path.includes(needle)
                ? 2
                : 3,
      };
    })
    .filter((item) => item.rank < 3)
    .sort((a, b) => a.rank - b.rank || a.path.localeCompare(b.path));
  const rows = matches.slice(0, 60);
  const active = Math.min(index, rows.length - 1);
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent
        initialFocus={() => input.current ?? true}
        className="gap-2 sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>Quick Open</DialogTitle>
          <DialogDescription>
            Read a file from this MR snapshot. Add :line to jump to a line.
          </DialogDescription>
        </DialogHeader>
        <Input
          ref={input}
          value={query}
          aria-label="Find a file by path"
          placeholder="File name or path:line"
          onChange={(event) => {
            setQuery(event.target.value);
            setIndex(0);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || !rows.length) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const next = Math.max(
                0,
                Math.min(
                  rows.length - 1,
                  active + (event.key === "ArrowDown" ? 1 : -1),
                ),
              );
              setIndex(next);
              resultList.current?.children[next]?.scrollIntoView?.({
                block: "nearest",
              });
            } else if (event.key === "Enter" && rows[active]) {
              event.preventDefault();
              select(rows[active].path, line, scope.headSha);
            }
          }}
        />
        <div
          role="group"
          aria-label="Quick Open file scope"
          className="flex gap-1"
        >
          <Button
            type="button"
            size="xs"
            variant={all ? "secondary" : "ghost"}
            aria-pressed={all}
            onClick={() => {
              setAll(true);
              setIndex(0);
            }}
          >
            MR snapshot
          </Button>
          <Button
            type="button"
            size="xs"
            variant={!all ? "secondary" : "ghost"}
            aria-pressed={!all}
            onClick={() => {
              setAll(false);
              setIndex(0);
            }}
          >
            Changed files
          </Button>
        </div>
        {snapshot.isError ? (
          <div role="status" className="text-xs">
            Could not load files from this MR snapshot.
            <Button
              variant="ghost"
              size="xs"
              onClick={() => void snapshot.refetch()}
            >
              Retry
            </Button>
          </div>
        ) : snapshot.isPending ? (
          <p role="status" className="text-xs">
            {snapshot.isPaused
              ? "Snapshot unavailable offline."
              : "Loading snapshot files…"}
          </p>
        ) : rows.length === 0 ? (
          <p role="status" className="text-xs">
            No matching files.
          </p>
        ) : (
          <div
            ref={resultList}
            aria-label="Matching files"
            className="max-h-[42vh] overflow-auto"
          >
            {rows.map((row, i) => (
              <button
                key={row.path}
                type="button"
                className={`block w-full truncate rounded px-2 py-1.5 text-left font-mono text-xs hover:bg-accent ${i === active ? "bg-accent" : ""}`}
                title={row.path}
                onClick={() => select(row.path, line, scope.headSha)}
              >
                {row.path}
              </button>
            ))}
          </div>
        )}
        {matches.length > rows.length && (
          <p className="text-xs text-muted-foreground">
            Showing the first 60 matches. Type to narrow results.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
