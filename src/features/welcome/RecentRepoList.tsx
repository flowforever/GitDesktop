import { useState } from "react";
import {
  RemoveRepoDialog,
  RepoAliasDialog,
} from "@/features/repository/RepoDialogs";
import { RepoList } from "@/features/repository/RepoList";
import type { RecentRepo } from "@/lib/settings/api";
import { useUiStore } from "@/lib/stores/ui";

export function RecentRepoList() {
  const [aliasTarget, setAliasTarget] = useState<RecentRepo | null>(null);
  const [removeTarget, setRemoveTarget] = useState<RecentRepo | null>(null);
  const currentPath = useUiStore((state) => state.repoPath);

  return (
    <section
      aria-labelledby="repositories-local-heading"
      className="repositories-card repositories-library"
    >
      <RepoList
        workbench
        fillHeight
        showWorktrees
        currentPath={currentPath}
        onAliasRepo={setAliasTarget}
        onRemoveRepo={setRemoveTarget}
      />
      <RepoAliasDialog
        key={aliasTarget?.path ?? "none"}
        repo={aliasTarget}
        onClose={() => setAliasTarget(null)}
      />
      <RemoveRepoDialog
        repo={removeTarget}
        onClose={() => setRemoveTarget(null)}
      />
    </section>
  );
}
