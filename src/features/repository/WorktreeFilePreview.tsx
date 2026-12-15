import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  type DiffFindHandle,
  DiffTextSearch,
} from "@/features/diff/DiffTextSearch";
import { diffLang } from "@/features/diff/diff-lang";
import { HighlightedCode } from "@/features/diff/HighlightedCode";
import { MarkdownSourcePreview } from "@/features/diff/MarkdownSourcePreview";
import { isMarkdownPath } from "@/features/diff/markdown-preview";
import type { FileBytes } from "@/lib/git/api";
import { useFileAtRev } from "@/lib/git/queries/workingtree";
import { useT } from "@/lib/i18n/runtime";
import { isAppError } from "@/lib/tauri/invoke";

const RASTER_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
]);
// The native read already limits bytes to 20 MB and checks raster dimensions.
// Keep syntax highlighting bounded independently to protect the webview.
const MAX_HIGHLIGHT_CHARS = 200_000;

function toPreview(data: FileBytes | null | undefined, path: string) {
  if (data?.base64 == null || data.tooLarge) return null;
  if (data.mime !== null && RASTER_MIMES.has(data.mime))
    return {
      kind: "image" as const,
      src: `data:${data.mime};base64,${data.base64}`,
    };
  // For raster images only trust MIME sniffed and dimension-checked by the
  // native read. SVG is the exception: always load it as an inert <img>, not
  // as inline markup, a frame, or a navigable document.
  if (data.mime !== null) return null;
  try {
    const bytes = Uint8Array.from(atob(data.base64), (c) => c.charCodeAt(0));
    if (bytes.includes(0)) return null;
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (/\.svg$/i.test(path) && text.trim()) {
      return {
        kind: "image" as const,
        src: `data:image/svg+xml;base64,${data.base64}`,
        source: text,
      };
    }
    return { kind: "text" as const, text };
  } catch {
    return null;
  }
}

function sourceLanguage(path: string, text: string) {
  if (text.length > MAX_HIGHLIGHT_CHARS) return null;
  const lang = diffLang(path);
  // Whole-file preview uses highlight.js; these identifiers route to
  // Shiki in inline diffs, so use their closest whole-file grammars.
  if (lang === "tsx") return "typescript";
  if (lang === "jsx") return "javascript";
  if (lang === "mdx") return "markdown";
  return lang ?? null;
}

function FileSource({ path, text }: { path: string; text: string }) {
  const t = useT();
  return text.length ? (
    <HighlightedCode
      path={path}
      content={text}
      language={sourceLanguage(path, text)}
      findSource
    />
  ) : (
    <p role="status" className="p-4 text-xs text-muted-foreground">
      {t("This file is empty.")}
    </p>
  );
}

export function WorktreeFilePreview({
  repoPath,
  path,
  embedded = false,
  revision = null,
}: {
  repoPath: string;
  path: string;
  embedded?: boolean;
  revision?: string | null;
}) {
  const t = useT();
  const file = useFileAtRev(repoPath, revision, path, true);
  const { data } = file;
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const preview = useMemo(() => toPreview(data, path), [data, path]);
  const image =
    preview?.kind === "image" && failedImage !== preview.src ? preview : null;
  const source = preview?.kind === "text" ? preview.text : preview?.source;
  const contentRef = useRef<HTMLDivElement>(null);
  const find = useRef<DiffFindHandle>(null);
  const searchable = !image && Boolean(source?.length);
  const firstRead = file.isPending && file.errorUpdateCount === 0;
  const readFailed = file.errorUpdateCount > 0 || file.isError;
  const refused =
    isAppError(file.error) && file.error.kind === "invalidArgument";
  const status = firstRead
    ? "Loading file…"
    : readFailed
      ? "Couldn’t read this file."
      : data?.tooLarge
        ? "This file is too large to preview."
        : data === null
          ? "This file is no longer in this worktree."
          : "Preview unavailable for this file type.";
  return (
    <section
      aria-label={t("Read-only file preview")}
      className={
        embedded
          ? "min-w-0"
          : "flex h-full min-h-0 min-w-0 flex-col overflow-hidden"
      }
    >
      {(!embedded || searchable) && (
        <header
          className={
            embedded
              ? "flex shrink-0 justify-end border-b px-3 py-1"
              : "flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3"
          }
        >
          {!embedded && (
            <div className="min-w-0">
              <p className="break-all font-mono text-sm">{path}</p>
              <p className="text-xs text-muted-foreground">
                {t("Read-only file preview")}
              </p>
            </div>
          )}
          {searchable && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("Find in file")}
              title={t("Find in file")}
              onClick={() => find.current?.show()}
            >
              <MagnifyingGlassIcon aria-hidden />
            </Button>
          )}
        </header>
      )}
      {searchable && (
        <DiffTextSearch
          key={JSON.stringify([repoPath, path])}
          ref={find}
          scope="source"
          contentRef={contentRef}
        />
      )}
      <div
        ref={contentRef}
        className={embedded ? "min-w-0" : "min-h-0 flex-1 overflow-auto"}
      >
        {image ? (
          <div className="flex min-h-0 items-start justify-center p-4">
            <img
              alt={path}
              className="h-auto max-h-[65vh] w-auto max-w-full object-contain"
              onError={() => setFailedImage(image.src)}
              src={image.src}
            />
          </div>
        ) : preview?.kind === "text" && isMarkdownPath(path) ? (
          <MarkdownSourcePreview
            key={JSON.stringify([repoPath, path])}
            path={path}
            text={preview.text}
            repoPath={repoPath}
            rev={revision}
            refreshKey={file.dataUpdatedAt}
          >
            <FileSource path={path} text={preview.text} />
          </MarkdownSourcePreview>
        ) : source !== undefined ? (
          <FileSource path={path} text={source} />
        ) : (
          <div className="flex items-center gap-2 p-4 text-xs text-muted-foreground">
            <p role="status">{t(status)}</p>
            {readFailed && !refused && (
              <Button
                variant="outline"
                size="xs"
                disabled={file.isFetching}
                onClick={() => void file.refetch()}
              >
                {t("Retry")}
              </Button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
