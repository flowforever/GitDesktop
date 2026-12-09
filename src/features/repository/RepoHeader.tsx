import { GearIcon, QuestionIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { BranchJiraBadge } from "@/features/actions/BranchJiraBadge";
import { ActivityDock } from "@/features/activity/ActivityDock";
import { useUserWorktreesPeek } from "@/lib/git/queries/worktrees";
import { rowAtPath } from "@/lib/git/worktree-default-path";
import { useHotkeyAction } from "@/lib/hotkeys/hotkeys";
import { useT } from "@/lib/i18n/runtime";
import { repoNameFromPath } from "@/lib/stores/notifications";
import { useUiStore } from "@/lib/stores/ui";
import { BranchSwitcher } from "./BranchSwitcher";
import { RepoWorktreeMenu } from "./RepoWorktreeMenu";
import { SyncControls, type SyncTools } from "./SyncControls";
import { useOpenWorktree } from "./useOpenRepoByPath";

export function RepoHeader({
  repoPath,
  tools,
  navigation,
}: {
  repoPath: string;
  tools?: (sync: SyncTools) => ReactNode;
  navigation?: ReactNode;
}) {
  const t = useT();
  const openWorktree = useOpenWorktree();
  const openSettings = useUiStore((s) => s.openSettings);
  const openHelp = useUiStore((s) => s.openHelp);
  // Use the same passive list as the worktree menu. Until Git identifies this
  // checkout as the main workspace, expose no branch-changing entry point.
  const worktrees = useUserWorktreesPeek(repoPath);
  const canSwitchBranch = rowAtPath(worktrees.data, repoPath)?.isMain === true;
  useHotkeyAction("show-repositories", () => {
    useUiStore.getState().openRepositories();
  });

  return (
    // The named container drives the compact layout of the branch and badges.
    <header className="gd-workspace-toolbar @container/repo-header flex min-w-0 shrink-0 items-center gap-2 border-b px-3 py-2">
      <RepoWorktreeMenu
        compactHeaderLabel={navigation != null}
        repoPath={repoPath}
        repoName={repoNameFromPath(repoPath)}
        showLabel
        onSelectPath={(path) => {
          const preserveChanges = useUiStore.getState().repoTab === "changes";
          void openWorktree(path, undefined, {
            tab: preserveChanges ? "changes" : undefined,
          });
        }}
      />
      <BranchSwitcher
        key={repoPath}
        repoPath={repoPath}
        canSwitchBranch={canSwitchBranch}
      />
      <BranchJiraBadge repoPath={repoPath} />
      {navigation ?? <div className="flex-1" />}
      <SyncControls repoPath={repoPath} renderTools={tools} />
      <ActivityDock />
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t("User guide")}
        title={t("User guide (F1)")}
        onClick={openHelp}
      >
        <QuestionIcon />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t("Settings")}
        title={t("Settings")}
        onClick={() => openSettings()}
      >
        <GearIcon />
      </Button>
    </header>
  );
}
