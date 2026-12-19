import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { diffLang } from "@/features/diff/diff-lang";
import { HighlightedLine } from "@/features/diff/HighlightedLine";
import { gitCodeSnapshotFile } from "@/lib/git/api/pr-snapshot";
import { useT } from "@/lib/i18n/runtime";
import type { RepositorySourceSnapshot } from "@/lib/stores/work-documents";

const PAGE = 350;

export function RepositorySourcePanel({
  repoPath,
  snapshot,
  tabId,
}: {
  repoPath: string;
  snapshot: RepositorySourceSnapshot;
  tabId: string;
}) {
  const t = useT();
  const file = useQuery({
    queryKey: [
      "repository-source-file",
      repoPath,
      snapshot.commit,
      snapshot.path,
    ],
    queryFn: () =>
      gitCodeSnapshotFile(repoPath, snapshot.commit, snapshot.path),
    staleTime: Number.POSITIVE_INFINITY,
    networkMode: "always",
    retry: false,
  });
  const lines = useMemo(() => {
    const blob = file.data;
    if (!blob || blob.tooLarge || (blob.base64?.length ?? 0) > 260000)
      return null;
    if (!blob.base64) return blob.size === 0 ? [""] : null;
    try {
      const bytes = Uint8Array.from(atob(blob.base64), (c) => c.charCodeAt(0));
      if (bytes.includes(0)) return null;
      return new TextDecoder("utf-8", { fatal: true })
        .decode(bytes)
        .split(/\r?\n/);
    } catch {
      return null;
    }
  }, [file.data]);
  const [page, setPage] = useState(() =>
    Math.floor((snapshot.line - 1) / PAGE),
  );
  const activeLine = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (lines && Math.floor((snapshot.line - 1) / PAGE) === page)
      activeLine.current?.scrollIntoView?.({ block: "center" });
  }, [lines, page, snapshot.line]);
  const lang = diffLang(snapshot.path);
  return (
    <section
      id="work-source-panel"
      role="tabpanel"
      aria-labelledby={`work-tab-${encodeURIComponent(tabId)}`}
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background"
    >
      <header className="flex min-h-9 flex-wrap items-center gap-x-3 border-b border-border px-3 text-xs">
        <span className="min-w-0 flex-1 truncate font-mono">
          {snapshot.path}:{snapshot.line}
        </span>
        <span className="text-muted-foreground">{snapshot.label}</span>
        <span className="font-mono text-muted-foreground">
          {snapshot.commit.slice(0, 12)}
        </span>
        <span className="rounded border border-border px-1.5 py-0.5 text-muted-foreground">
          {t("Read-only preview")}
        </span>
      </header>
      {lines ? (
        <>
          <div
            aria-label={t("File content")}
            className="min-h-0 flex-1 overflow-auto py-2 font-mono text-xs leading-5"
          >
            {lines.slice(page * PAGE, (page + 1) * PAGE).map((text, index) => {
              const number = page * PAGE + index + 1;
              return (
                <div
                  key={number}
                  ref={number === snapshot.line ? activeLine : undefined}
                  className={`flex min-w-max ${number === snapshot.line ? "bg-accent text-accent-foreground" : ""}`}
                >
                  <span className="w-12 shrink-0 select-none pr-2 text-right text-muted-foreground">
                    {number}
                  </span>
                  <HighlightedLine
                    content={text}
                    language={lang}
                    className="whitespace-pre"
                  />
                </div>
              );
            })}
          </div>
          {lines.length > PAGE && (
            <footer className="flex justify-end gap-3 border-t border-border p-2 text-xs">
              <button
                type="button"
                disabled={!page}
                onClick={() => setPage(page - 1)}
              >
                {t("Previous page")}
              </button>
              <button
                type="button"
                disabled={(page + 1) * PAGE >= lines.length}
                onClick={() => setPage(page + 1)}
              >
                {t("Next page")}
              </button>
            </footer>
          )}
        </>
      ) : (
        <p role="status" className="p-4 text-sm text-muted-foreground">
          {file.isPending
            ? t("Loading…")
            : t("Source file unavailable at this commit.")}
        </p>
      )}
    </section>
  );
}
