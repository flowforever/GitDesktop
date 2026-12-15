import { createContext } from "react";
import { jiraBrowserUrl } from "./connection";

export interface ReviewJiraContext {
  resolveSite: (key: string) => string | undefined;
  preview: (
    key: string,
    anchor: HTMLAnchorElement,
    mode: "pointer" | "focus",
  ) => void;
  leave: (anchor: HTMLAnchorElement, mode: "pointer" | "focus") => void;
  openInBrowser: (url: string) => void;
}
export const ReviewJiraLinks = createContext<ReviewJiraContext | null>(null);
type Segment = { text: string; key?: string };

function jiraTextSegments(
  text: string,
  project: string | ((key: string) => string | undefined),
): Segment[] {
  const parts: Segment[] = [];
  let cursor = 0;
  for (const match of text.matchAll(
    /(?<![A-Za-z0-9])([A-Za-z][A-Za-z0-9_]*)-\d+(?![A-Za-z])(?!\.\d)/g,
  )) {
    const i = match.index;
    const prefix = match[1];
    const key = match[0].toUpperCase();
    if (typeof project === "string") {
      if (!/^[A-Z][A-Z0-9_]*$/i.test(project)) continue;
      if (
        prefix !== prefix.toUpperCase() &&
        prefix.toUpperCase() !== project.toUpperCase()
      )
        continue;
    } else if (!project(key)) continue;
    if (i > cursor) parts.push({ text: text.slice(cursor, i) });
    parts.push({ text: match[0], key });
    cursor = i + match[0].length;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor) });
  return parts;
}

/** Title and commit text are not rendered as Markdown. Preserve explicit links and code. */
export function jiraPlainTextSegments(
  text: string,
  project: string | ((key: string) => string | undefined),
): Segment[] {
  const parts: Segment[] = [];
  const protectedText =
    /\x60{3}[\s\S]*?(?:\x60{3}|$)|\x60[^\x60\n]+\x60|\[[^\]\n]*\]\([^\n)]*\)|https?:\/\/[^\s<>]+/g;
  let cursor = 0;
  for (const match of text.matchAll(protectedText)) {
    parts.push(...jiraTextSegments(text.slice(cursor, match.index), project), {
      text: match[0],
    });
    cursor = match.index + match[0].length;
  }
  parts.push(...jiraTextSegments(text.slice(cursor), project));
  return parts;
}

/** Runs only on already sanitized Markdown. Existing links and code spans are
 * not candidates. Strip any user-supplied marker before inserting new links. */
export function linkifyReviewJiraHtml(
  html: string,
  resolveSite: (key: string) => string | undefined,
): string {
  const template = document.createElement("template");
  template.innerHTML = html;
  const root = template.content;
  for (const element of root.querySelectorAll("[data-review-jira-key]"))
    element.removeAttribute("data-review-jira-key");
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode as Text);
  for (const node of textNodes) {
    if (
      node.parentElement?.closest(
        "a, code, pre, kbd, samp, button, style, script, textarea",
      )
    )
      continue;
    const parts = jiraTextSegments(node.data, resolveSite);
    if (!parts.some((part) => part.key)) continue;
    const replacement = document.createDocumentFragment();
    for (const part of parts) {
      const site = part.key ? resolveSite(part.key) : undefined;
      if (!part.key || !site) {
        replacement.append(document.createTextNode(part.text));
        continue;
      }
      const anchor = document.createElement("a");
      anchor.href = jiraBrowserUrl(site, part.key);
      anchor.dataset.reviewJiraKey = part.key;
      anchor.textContent = part.text;
      replacement.append(anchor);
    }
    node.replaceWith(replacement);
  }
  return template.innerHTML;
}
