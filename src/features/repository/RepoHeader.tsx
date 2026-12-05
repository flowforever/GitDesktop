import { GearIcon, QuestionIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { BranchCiBadge } from "@/features/actions/BranchCiBadge";
import { BranchJiraBadge } from "@/features/actions/BranchJiraBadge";
import { ActivityDock } from "@/features/activity/ActivityDock";
import { useT } from "@/lib/i18n/runtime";
import { repoNameFromPath } from "@/lib/stores/notifications";
import { useUiStore } from "@/lib/stores/ui";
import { BranchSwitcher } from "./BranchSwitcher";
import { RepoSwitcher } from "./RepoSwitcher";
import { RepositoryMenu } from "./RepositoryMenu";
import { RepoWorktreeMenu } from "./RepoWorktreeMenu";
import { SyncControls } from "./SyncControls";
import { useOpenWorktree } from "./useOpenRepoByPath";

export function RepoHeader({ repoPath }: { repoPath: string }) {
  const t = useT();
  const openWorktree = useOpenWorktree();
  const openSettings = useUiStore((s) => s.openSettings);
  const openHelp = useUiStore((s) => s.openHelp);

  return (
    // The named container drives the compact layout of the branch, badges and
    // repo switcher below 56rem of header content.
    <header className="@container/repo-header flex items-center gap-2 border-b px-3 py-2">
      <RepoSwitcher />
      <Separator orientation="vertical" className="my-1" />
      <RepoWorktreeMenu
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
      <BranchSwitcher repoPath={repoPath} />
      <BranchCiBadge repoPath={repoPath} />
      <BranchJiraBadge repoPath={repoPath} />
      <div className="flex-1" />
      <SyncControls repoPath={repoPath} />
      <RepositoryMenu repoPath={repoPath} />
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
