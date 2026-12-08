import {
  ArrowSquareOutIcon,
  CheckCircleIcon,
  GitCommitIcon,
  GitPullRequestIcon,
} from "@phosphor-icons/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { forgeRepoUrl } from "@/lib/git/api";
import { useUiStore } from "@/lib/stores/ui";
import { toastError } from "@/lib/toast";

/**
 * The clean-working-tree view of the Changes panel: first-commit guidance for an
 * unborn repo, otherwise the "all caught up" actions — open a PR when ahead of
 * the default branch or view on GitHub. Checkout actions that are also useful
 * with pending changes live in the repository Tools menu.
 */
export function ChangesEmptyState({
  repoPath,
  isUnborn,
  ghReady,
  proposeCount,
  currentName,
  defaultName,
}: {
  repoPath: string;
  isUnborn: boolean;
  ghReady: boolean;
  proposeCount: number;
  currentName: string | null;
  defaultName: string | null;
}) {
  const setRepoTab = useUiStore((s) => s.setRepoTab);
  const setCompareBranch = useUiStore((s) => s.setCompareBranch);

  return (
    <Empty className="flex-1">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          {isUnborn ? <GitCommitIcon /> : <CheckCircleIcon />}
        </EmptyMedia>
        <EmptyTitle>
          {isUnborn ? "Make your first commit" : "No local changes"}
        </EmptyTitle>
        <EmptyDescription>
          {isUnborn
            ? "This repository has no commits yet. Edit a file in your project, then stage it and write a message below to commit."
            : "Your working tree is clean."}
        </EmptyDescription>
      </EmptyHeader>
      {!isUnborn && (proposeCount > 0 || ghReady) && (
        <EmptyContent>
          <div className="flex w-full max-w-60 flex-col gap-2">
            {proposeCount > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setCompareBranch(defaultName);
                  setRepoTab("compare");
                }}
                title={`${currentName} is ${proposeCount} commit${
                  proposeCount === 1 ? "" : "s"
                } ahead of ${defaultName}`}
              >
                <GitPullRequestIcon data-icon="inline-start" />
                Open pull request
              </Button>
            )}
            {ghReady && (
              <Button
                variant="outline"
                size="sm"
                className="cursor-pointer"
                onClick={() =>
                  forgeRepoUrl(repoPath)
                    .then((url) => openUrl(url))
                    .catch((error: unknown) => toastError(error))
                }
              >
                <ArrowSquareOutIcon data-icon="inline-start" />
                View on GitHub
              </Button>
            )}
          </div>
        </EmptyContent>
      )}
    </Empty>
  );
}
