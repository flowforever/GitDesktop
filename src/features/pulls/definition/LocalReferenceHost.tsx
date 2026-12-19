import { type ReactNode, useRef } from "react";
import { ReviewDefinitionNavigation } from "./ReviewDefinitionNavigation";

/** Remain a sibling of the code host so opening Peek never remounts its diff. */
export function LocalReferenceHost({
  children,
  repoPath,
  path,
  oldPath,
  identity,
  enabled,
  changedPaths,
  oldRevision,
  newRevision,
}: {
  children: ReactNode;
  repoPath: string;
  path: string;
  oldPath?: string;
  identity: string;
  enabled: boolean;
  changedPaths: readonly string[];
  oldRevision?: string;
  newRevision?: string;
}) {
  const content = useRef<HTMLDivElement>(null);
  return (
    <div className="relative flex h-full min-h-0 min-w-0 flex-col">
      <ReviewDefinitionNavigation
        contentRef={content}
        changedPaths={changedPaths}
        scope={{
          repoPath,
          number: 0,
          headSha: identity,
          lens: "origin",
          path,
          enabled,
          comparisonSupported: false,
          local: { old: oldRevision, new: newRevision },
        }}
      />
      <div
        ref={content}
        data-diff-file-path={path}
        data-diff-old-file-path={oldPath}
        className="min-h-0 min-w-0 flex-1"
      >
        {children}
      </div>
    </div>
  );
}
