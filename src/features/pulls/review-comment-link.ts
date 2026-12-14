import { createContext } from "react";
import type { PrThreadOut } from "@/lib/git/types";

export const GitLabReviewUrl = createContext<string | undefined>(undefined);

export function gitLabReviewCommentLink(
  mrUrl: string | undefined,
  comment: Pick<PrThreadOut, "id" | "postToken">,
): string | undefined {
  if (
    !mrUrl ||
    comment.postToken !== undefined ||
    !/^[1-9][0-9]*$/.test(comment.id)
  )
    return undefined;
  try {
    const link = new URL(mrUrl);
    if (
      (link.protocol !== "https:" && link.protocol !== "http:") ||
      link.username ||
      link.password ||
      !/\/-\/merge_requests\/[1-9][0-9]*\/?$/.test(link.pathname)
    )
      return undefined;
    link.search = "";
    link.hash = `note_${comment.id}`;
    return link.href;
  } catch {
    return undefined;
  }
}
