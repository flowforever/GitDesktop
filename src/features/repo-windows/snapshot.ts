import { useUiStore } from "@/lib/stores/ui";
import {
  type RepositoryDocument,
  rememberRepositoryDocument,
  repositoryDocumentId,
} from "@/lib/stores/work-documents";
import {
  captureCheckoutDrafts,
  replaceCheckoutDrafts,
} from "./checkout-drafts";

export interface RepoWindowSnapshot {
  document: RepositoryDocument;
  drafts: ReturnType<typeof captureCheckoutDrafts>;
}

export function captureRepoWindow(id: string): RepoWindowSnapshot | null {
  const state = useUiStore.getState();
  const document = rememberRepositoryDocument(state).repositories?.find(
    (tab) => repositoryDocumentId(tab) === id,
  );
  if (!document) return null;
  return {
    document,
    drafts: captureCheckoutDrafts(document.repoPath, state.commitDrafts),
  };
}

/** The destination checkout must already be validated by the caller. */
export function landRepoWindow(
  snapshot: RepoWindowSnapshot,
  info: Parameters<ReturnType<typeof useUiStore.getState>["openRepo"]>[0],
  landing: Pick<
    NonNullable<
      Parameters<ReturnType<typeof useUiStore.getState>["openRepo"]>[1]
    >,
    "stillValid" | "onApplied"
  > = {},
) {
  useUiStore.getState().openRepo(info, {
    ...landing,
    returningRepository: snapshot.document,
    beforeSelect: () => {
      useUiStore.setState((state) => ({
        commitDrafts: replaceCheckoutDrafts(
          info.root,
          state.commitDrafts,
          snapshot.drafts,
        ),
      }));
    },
  });
}

function reloadKey(label: string) {
  return `giteverything-repo-window:${label}`;
}

export function writeRepoReloadSnapshot(
  label: string,
  snapshot: RepoWindowSnapshot,
) {
  try {
    sessionStorage.setItem(reloadKey(label), JSON.stringify(snapshot));
  } catch {
    // The checked native handoff remains the fallback if storage is unavailable.
  }
}

export function readRepoReloadSnapshot(
  label: string,
  id: string,
): RepoWindowSnapshot | null {
  try {
    const raw = sessionStorage.getItem(reloadKey(label));
    if (!raw) return null;
    const saved = JSON.parse(raw) as RepoWindowSnapshot;
    if (
      typeof saved.document?.repoPath !== "string" ||
      repositoryDocumentId(saved.document) !== id ||
      !saved.drafts ||
      typeof saved.drafts !== "object" ||
      Array.isArray(saved.drafts)
    )
      return null;
    return saved;
  } catch {
    return null;
  }
}
