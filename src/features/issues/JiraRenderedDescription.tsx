import { openUrl } from "@tauri-apps/plugin-opener";
import DOMPurify from "dompurify";
import { useMemo } from "react";
import { toastError } from "@/lib/toast";

// Jira Data Center returns wiki rendering as server-generated HTML. Keep just
// document formatting: no macros that execute, styles, controls or auto-loaded
// resources (especially authenticated Jira attachments).
export function JiraRenderedDescription({
  html,
  issueUrl,
}: {
  html: string;
  issueUrl: string;
}) {
  const clean = useMemo(() => {
    const body = DOMPurify.sanitize(html, {
      RETURN_DOM_FRAGMENT: true,
      ALLOWED_TAGS: [
        "a",
        "b",
        "blockquote",
        "br",
        "caption",
        "code",
        "col",
        "colgroup",
        "dd",
        "del",
        "div",
        "dl",
        "dt",
        "em",
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "hr",
        "i",
        "li",
        "ol",
        "p",
        "pre",
        "s",
        "span",
        "strong",
        "sub",
        "sup",
        "table",
        "tbody",
        "td",
        "tfoot",
        "th",
        "thead",
        "tr",
        "u",
        "ul",
      ],
      ALLOWED_ATTR: ["href", "colspan", "rowspan", "scope", "start"],
      ALLOW_DATA_ATTR: false,
      ALLOW_ARIA_ATTR: false,
    });
    for (const anchor of body.querySelectorAll("a")) {
      const href = anchor.getAttribute("href");
      if (!href) continue;
      try {
        const url = new URL(href, issueUrl);
        if (
          !["https:", "http:"].includes(url.protocol) ||
          url.username ||
          url.password
        )
          anchor.removeAttribute("href");
        else anchor.setAttribute("href", url.href);
      } catch {
        anchor.removeAttribute("href");
      }
    }
    const host = document.createElement("div");
    host.append(body);
    return host.innerHTML;
  }, [html, issueUrl]);

  return (
    // These are already-sanitized HTML fragments; links are claimed so they
    // cannot navigate the application webview on primary or middle click.
    <div
      className="markdown-body break-words leading-relaxed [&_a]:text-primary [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:pl-2 [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_h4]:font-semibold [&_li]:ml-4 [&_ol]:list-decimal [&_p]:my-1.5 [&_pre]:overflow-auto [&_pre]:rounded-md [&_pre]:bg-muted [&_pre]:p-2 [&_table]:my-2 [&_td]:border [&_td]:p-1 [&_th]:border [&_th]:bg-muted [&_th]:p-1 [&_ul]:list-disc"
      dangerouslySetInnerHTML={{ __html: clean }}
      onClick={openExternal}
      onAuxClick={(event) => {
        if (event.button === 1) openExternal(event);
      }}
    />
  );
}

function openExternal(event: React.MouseEvent<HTMLDivElement>) {
  if (!(event.target instanceof Element)) return;
  const link = event.target.closest<HTMLAnchorElement>("a[href]");
  if (!link) return;
  event.preventDefault();
  event.stopPropagation();
  void openUrl(link.href).catch(toastError);
}
