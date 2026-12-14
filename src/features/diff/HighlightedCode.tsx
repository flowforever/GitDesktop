import hljs from "highlight.js/lib/common";
import { useMemo } from "react";
import { cn } from "@/lib/utils";
import "./code-highlight.css";
import { diffLang } from "./diff-lang";

/**
 * A read-only, syntax-highlighted view of a whole file's text. Highlights the
 * full content in one pass (so multi-line strings/comments keep their context,
 * unlike per-line highlighting) via highlight.js. Falls back to plain,
 * still-readable text for languages highlight.js doesn't recognize.
 */
export function HighlightedCode({
  path,
  content,
  className,
  htmlFallback = false,
  findSource = false,
  language = diffLang(path),
}: {
  path: string;
  content: string;
  className?: string;
  language?: string | null;
  /** Keep escaped plain text in an HTML island for read-only link decoration. */
  htmlFallback?: boolean;
  findSource?: boolean;
}) {
  const lang = language;
  // Memoized so re-renders don't re-run hljs.highlight over the whole file;
  // keeping the wrapper object stable is also the ≤19.2 backstop (those
  // react-doms re-apply dangerouslySetInnerHTML on wrapper identity; 19.3+
  // compares the __html string first).
  const markup = useMemo(() => {
    if (!lang || !hljs.getLanguage(lang))
      return htmlFallback
        ? {
            __html: (content || " ")
              .replace(/&/g, "&amp;")
              .replace(/</g, "&lt;")
              .replace(/>/g, "&gt;")
              .replace(/"/g, "&quot;"),
          }
        : null;
    const html = hljs.highlight(content, {
      language: lang,
      ignoreIllegals: true,
    }).value;
    return { __html: html };
  }, [lang, content, htmlFallback]);
  const base =
    "p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap wrap-break-word";
  if (markup === null) {
    return (
      <pre
        className={cn(base, className)}
        data-find-source={findSource ? "" : undefined}
      >
        {content || " "}
      </pre>
    );
  }
  return (
    // highlight.js output of a local file's text, themed + scoped to .gd-code.
    <pre
      className={cn("gd-code", base, className)}
      data-find-source={findSource ? "" : undefined}
      dangerouslySetInnerHTML={markup}
    />
  );
}
