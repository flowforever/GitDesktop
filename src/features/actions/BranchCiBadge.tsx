import { useId, useState } from "react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { forgeFeatureReady, useForgeStatus } from "@/lib/git/queries";
import { latestRunMode, useLatestRun } from "@/lib/github/actions";
import { useT } from "@/lib/i18n/runtime";
import { useUiStore } from "@/lib/stores/ui";
import { isPipelineProvider, StatusIcon, statusLabel } from "./status";
import {
  useBranchOnRemote,
  useRunNotifyBranch,
  useRunNotifyEnabled,
} from "./useRunNotifications";

/**
 * Glanceable CI status for the current branch's latest run, beside the repository navigation.
 * Renders no badge until gh is ready and a run exists; clicking jumps to the
 * Actions tab with that run selected. While this branch's answer loads, a repo
 * whose last check found runs keeps an empty icon-wide slot, so the badge's
 * arrival doesn't squeeze the branch name. While run notifications are on it
 * renders from the notifier's poll and polls nothing itself.
 */
export function BranchCiBadge({ repoPath }: { repoPath: string }) {
  const t = useT();
  const tooltipId = useId();
  const [tooltipOpen, setTooltipOpen] = useState(false);
  const gh = useForgeStatus(repoPath);
  // Renders for any provider with CI read implemented — GitHub Actions or GitLab
  // pipelines; useLatestRun routes through the provider-neutral forge_ci_run_list.
  const ciReady = forgeFeatureReady(gh.data, "ci");
  const branch = useRunNotifyBranch(repoPath);
  // The remote list is only worth reading while CI is ready or still resolving:
  // the reserve below gates on the same two arms.
  const onRemote = useBranchOnRemote(repoPath, branch, ciReady || gh.isPending);
  const notifyEnabled = useRunNotifyEnabled(repoPath);
  const mode = latestRunMode(notifyEnabled);
  const latest = useLatestRun(repoPath, ciReady && onRemote, branch, mode);
  const setRepoTab = useUiStore((s) => s.setRepoTab);
  const selectRun = useUiStore((s) => s.selectRun);
  const markLinkHop = useUiStore((s) => s.markLinkHop);

  // Under a placeholder the data is another branch's run: it only decides
  // whether to reserve, never what renders. Runs are listed by branch name, so
  // the slot is held only for a branch that exists on a remote (an upstream, or
  // a same-named branch in the cached remote list), while the fetch will still
  // run (forge ready or resolving); it holds while the read is parked offline.
  if (latest.isPlaceholderData) {
    const reserve =
      latest.data != null &&
      branch !== null &&
      onRemote &&
      (ciReady || gh.isPending);
    return reserve ? <span aria-hidden className="w-6.5 shrink-0" /> : null;
  }
  const run = latest.data;
  if (!run) return null;

  const kind = isPipelineProvider(gh.data?.provider)
    ? t("Pipeline")
    : t("CI run");
  const label = `${kind}: ${t(statusLabel(run.status, run.conclusion))}`;

  return (
    <Tooltip onOpenChange={setTooltipOpen}>
      <TooltipTrigger
        type="button"
        className="grid size-7 shrink-0 place-items-center rounded-md border text-muted-foreground outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/50"
        aria-label={label}
        aria-describedby={tooltipOpen ? tooltipId : undefined}
        onClick={() => {
          markLinkHop();
          selectRun(run.id);
          setRepoTab("actions");
        }}
      >
        <span aria-hidden>
          <StatusIcon
            status={run.status}
            conclusion={run.conclusion}
            className="size-3.5"
          />
        </span>
      </TooltipTrigger>
      <TooltipContent
        id={tooltipId}
        role="tooltip"
        side="bottom"
        className="rounded-md"
      >
        {label} · {t("View in Actions")}
      </TooltipContent>
    </Tooltip>
  );
}
