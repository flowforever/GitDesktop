import type { PrInfo } from "@/lib/git/types";
import type { MrDocument } from "@/lib/stores/work-documents";

/** Identify the remote in the displayed row, not the checkout's origin.
 * An upstream lens can show the same numeric ID for a different repository. */
export function repoReviewDocument(
  pr: Pick<PrInfo, "number" | "url" | "title">,
  repoPath: string,
  repoName: string,
): MrDocument | null {
  try {
    const url = new URL(pr.url);
    if (
      !["https:", "http:"].includes(url.protocol) ||
      url.username ||
      url.password
    )
      return null;
    const route = url.pathname.match(
      /^\/(.+?)\/(?:-\/merge_requests|pull|pull-requests)\/(\d+)\/?$/,
    );
    if (!route || Number(route[2]) !== pr.number) return null;
    const repoFullName = route[1].split("/").map(decodeURIComponent);
    if (
      repoFullName.length < 2 ||
      repoFullName.some((s) => !s || s.includes("/"))
    )
      return null;
    return {
      host: url.host,
      repoFullName: repoFullName.join("/"),
      number: pr.number,
      title: pr.title,
      repoPath,
      repoName,
      url: pr.url,
    };
  } catch {
    return null;
  }
}
