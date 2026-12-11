import { QueryObserver, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { RemotePrView } from "@/features/pulls/RemotePrView";
import { TabPanel } from "@/features/repository/TabPanel";
import { appDisplayName } from "@/lib/app-display-name";
import { MrDocumentDraftScope } from "@/lib/pulls/mr-document-drafts";
import { useUiStore } from "@/lib/stores/ui";
import { documentId, type MrDocument } from "@/lib/stores/work-documents";
import { ReviewScrollScope } from "./ReviewScrollScope";

const APP_TITLE = import.meta.env.DEV
  ? `${appDisplayName} (Dev)`
  : appDisplayName;

export function ReviewDocumentPanels({
  focused,
  moving,
}: {
  focused: string | null;
  moving: string | null;
}) {
  const documents = useUiStore((s) => s.workDocuments.documents);
  return documents.map((doc) => {
    const id = documentId(doc);
    return (
      <ReviewDocumentPanel
        key={JSON.stringify([id, doc.repoPath])}
        doc={doc}
        id={id}
        active={focused === id}
        moving={moving === id}
      />
    );
  });
}

function ReviewDocumentPanel({
  active,
  moving,
  id,
  doc,
}: {
  active: boolean;
  moving: boolean;
  id: string;
  doc: MrDocument;
}) {
  const [visited, setVisited] = useState(active);
  if (!visited && active) setVisited(true);
  useRetainReviewReads(doc.repoPath, doc.number, visited || active);
  if (!visited && !active) return null;

  return (
    <TabPanel active={active}>
      <div
        id={active ? "work-mr-panel" : undefined}
        role="tabpanel"
        aria-labelledby={`work-tab-${encodeURIComponent(id)}`}
        inert={moving}
        className="flex min-h-0 min-w-0 flex-1 flex-col"
      >
        <ReviewScrollScope id={id}>
          <MrDocumentDraftScope id={id}>
            <RemotePrView
              repoPath={doc.repoPath}
              number={doc.number}
              windowTitleSuffix={APP_TITLE}
              retainedDocument
            />
          </MrDocumentDraftScope>
        </ReviewScrollScope>
      </div>
    </TabPanel>
  );
}

// A hidden Activity disconnects the active query observers; without this lease
// its core reads would expire while the tab was open. Disabled observers keep
// the successful data only, without polling or starting any request.
function useRetainReviewReads(
  repoPath: string,
  number: number,
  visited: boolean,
) {
  const client = useQueryClient();
  useEffect(() => {
    if (!visited) return;
    const cache = client.getQueryCache();
    const retained = new Map<string, () => void>();
    const retain = (key: readonly unknown[], hash: string) => {
      if (
        key[0] !== "repo" ||
        key[1] !== repoPath ||
        key[2] !== "pr" ||
        key[4] !== number ||
        !(
          key.length === 5 ||
          (key.length === 6 &&
            (key[5] === "diff" ||
              key[5] === "review-threads" ||
              key[5] === "timeline"))
        ) ||
        retained.has(hash)
      )
        return;
      const observer = new QueryObserver(client, {
        queryKey: key,
        enabled: false,
        notifyOnChangeProps: [],
      });
      retained.set(
        hash,
        observer.subscribe(() => undefined),
      );
    };
    for (const query of cache.getAll()) retain(query.queryKey, query.queryHash);
    const unsubscribe = cache.subscribe(({ type, query }) => {
      if (type === "added") retain(query.queryKey, query.queryHash);
      if (type === "removed") {
        retained.get(query.queryHash)?.();
        retained.delete(query.queryHash);
      }
    });
    return () => {
      unsubscribe();
      for (const release of retained.values()) release();
    };
  }, [client, number, repoPath, visited]);
}
