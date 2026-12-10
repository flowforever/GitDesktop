import type { CommitDraft } from "@/lib/stores/ui";
import { repositoryDocumentId } from "@/lib/stores/work-documents";

type Drafts = Record<string, CommitDraft>;

function belongsToCheckout(key: string, checkoutId: string): boolean {
  // Branch names cannot contain a colon; POSIX paths and Windows drives can.
  const separator = key.lastIndexOf(":");
  return (
    separator > 0 &&
    separator < key.length - 1 &&
    repositoryDocumentId({ repoPath: key.slice(0, separator) }) === checkoutId
  );
}

/** Only transfer drafts owned by the exact checkout, not by a remote or parent path. */
export function captureCheckoutDrafts(path: string, drafts: Drafts): Drafts {
  const id = repositoryDocumentId({ repoPath: path });
  return Object.fromEntries(
    Object.entries(drafts).filter(([key]) => belongsToCheckout(key, id)),
  );
}

/** Transfer has a single owner. Missing entries represent drafts cleared there. */
export function replaceCheckoutDrafts(
  path: string,
  current: Drafts,
  incoming: Drafts,
): Drafts {
  const id = repositoryDocumentId({ repoPath: path });
  return {
    ...Object.fromEntries(
      Object.entries(current).filter(([key]) => !belongsToCheckout(key, id)),
    ),
    ...Object.fromEntries(
      Object.entries(captureCheckoutDrafts(path, incoming)).map(
        ([key, draft]) => [path + key.slice(key.lastIndexOf(":")), draft],
      ),
    ),
  };
}
