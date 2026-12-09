import type { RepoOrigin } from "@/lib/git/types/repo";
import type { MrDocument } from "@/lib/stores/work-documents";

/** An MR number is only meaningful under a proven project on a particular host. */
export function gitLabReviewDocument(
  origin: RepoOrigin | null | undefined,
  target: { repoPath: string; repoName: string; ref: string; title?: string },
): MrDocument | null {
  if (origin?.provider !== "gitlab" || !/^[1-9]\d*$/.test(target.ref))
    return null;
  const host = origin.authority || origin.host;
  const parts = origin.path.split("/");
  const number = Number(target.ref);
  if (
    !host ||
    parts.length < 2 ||
    parts.some((part) => !part || part === "." || part === "..") ||
    !Number.isSafeInteger(number)
  )
    return null;
  return {
    host,
    repoFullName: origin.path,
    number,
    title: target.title || `!${number}`,
    repoPath: target.repoPath,
    repoName: target.repoName,
  };
}
