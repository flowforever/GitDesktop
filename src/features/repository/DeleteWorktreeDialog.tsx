import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { PathText } from "@/components/path-text";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { useBranches, useDefaultBranch } from "@/lib/git/queries";
import { repoStatusOptions } from "@/lib/git/queries/status";
import type { FileEntry } from "@/lib/git/types";
import type { UserWorktree } from "@/lib/git/worktree";
import { sameCheckout } from "@/lib/git/worktree-default-path";
import { useT } from "@/lib/i18n/runtime";
import { repoNameFromPath } from "@/lib/stores/notifications";
import { useUiStore } from "@/lib/stores/ui";
import {
  registerRemovalListener,
  useIsRemovingWorktree,
  useWorktreeRemovalStore,
} from "@/lib/stores/worktree-removal";
import { toastError } from "@/lib/toast";
import { useLatestRef } from "@/lib/use-latest-ref";
import { cn } from "@/lib/utils";

/** Ignore presentation order, but re-confirm a different set of paths or statuses. */
function statusSnapshot(entries: FileEntry[]) {
  return JSON.stringify(
    entries
      .map((entry) =>
        JSON.stringify([
          entry.path,
          entry.origPath,
          entry.staged,
          entry.unstaged,
          entry.submodule,
        ]),
      )
      .sort(),
  );
}

/**
 * Confirms removing a worktree's folder while keeping its branch. Escalates to a
 * force remove when git refuses a dirty or locked worktree. Shared by the
 * worktree manager and the branch switcher's "Delete worktree…" actions.
 *
 * The removal itself belongs to `worktree-removal`, not this dialog: it can run
 * for minutes, and closing the dialog must not take its spinner (or its failure)
 * with it. While one runs this dialog is a view of it — dismissible, with no
 * cancel to offer.
 */
export function DeleteWorktreeDialog({
  repoPath,
  worktree,
  onClose,
  previewChanges = false,
}: {
  repoPath: string;
  worktree: UserWorktree | null;
  onClose: () => void;
  previewChanges?: boolean;
}) {
  const t = useT();
  const startRemoval = useWorktreeRemovalStore((s) => s.startRemoval);
  const removing = useIsRemovingWorktree(repoPath, worktree?.path);
  const safetyStatus = useQuery({
    ...repoStatusOptions(worktree?.path ?? ""),
    enabled: previewChanges && worktree !== null,
    refetchOnMount: "always",
  });
  const activeRepo = useUiStore((state) => state.repoPath);
  const unsafe =
    previewChanges &&
    worktree &&
    (worktree.isMain ||
      worktree.isLocked ||
      (activeRepo !== null && sameCheckout(activeRepo, worktree.path)));
  const entries = safetyStatus.data?.entries ?? [];
  const dirty = entries.length > 0;
  const statusUnknown =
    previewChanges &&
    (safetyStatus.isFetching || !safetyStatus.data || safetyStatus.isError);
  const confirming = useRef(false);
  const mounted = useRef(false);
  const [statusChanged, setStatusChanged] = useState(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // Both reset per target only because every mount site keys this dialog by the
  // target's path (WorktreesDialog, BranchSwitcher); an unkeyed third mount
  // would carry one worktree's force escalation and archive intent to the next.
  // A locked worktree always needs --force; a dirty one reveals it on first try.
  const [forceNeeded, setForceNeeded] = useState(worktree?.isLocked ?? false);
  const [archiveAfter, setArchiveAfter] = useState(false);
  // The intent the running removal actually recorded, so a dialog re-opened
  // over one shows what it will do rather than this mount's fresh `false`.
  const inFlightArchive = useWorktreeRemovalStore((s) =>
    Boolean(worktree && s.byRepo[repoPath]?.[worktree.path]?.archiveWhenDone),
  );
  // Same query the branch switcher resolves its default branch from, so the two
  // can't disagree about which branch Archive is refused for. Unresolved (still
  // loading, or unreadable) leaves the offer up — the store re-checks at
  // completion time, and that guard is the one that has to hold.
  const defaultBranch = useDefaultBranch(repoPath);
  // The branch the archive offer applies to, or null when there is none to
  // offer: a detached worktree has no branch to put away, and the default
  // branch is never archivable.
  const archivableBranch =
    worktree?.branch && worktree.branch !== defaultBranch.data
      ? worktree.branch
      : null;
  // Only a SETTLED true replaces the offer with the explanation: a pending or
  // failed read must not withdraw a checkbox that would work, and the store's
  // completion-time re-check catches a branch archived while this sat open.
  const branches = useBranches(repoPath);
  const alreadyArchived =
    branches.data?.find((b) => b.name === worktree?.branch)?.archived === true;

  // Behind a ref because the store invokes these from its own async stack, long
  // after the render that wrote them: what gets registered is a plain object
  // whose methods read the ref, so nothing bound to a render escapes into the
  // module-level registry.
  const handlersRef = useLatestRef({
    onSuccess: () => onClose(),
    onError: (e: unknown, force: boolean) => {
      if (!worktree) return;
      const msg = String((e as { message?: string })?.message ?? e);
      // git refuses a non-force remove of a dirty/locked worktree; surface
      // the escalation rather than failing silently. The path is stripped
      // first so a folder NAMED e.g. "locked-tools" can't turn every
      // refusal into a force offer.
      const reason = msg.replaceAll(worktree.path, "");
      if (!force && /force|modified|untracked|locked/i.test(reason)) {
        if (previewChanges) {
          setStatusChanged(true);
          void safetyStatus.refetch();
        } else {
          setForceNeeded(true);
        }
      } else {
        toastError(e);
      }
    },
  });

  // Claim this target's outcome for as long as the dialog is mounted; the store
  // falls back to a toast once it isn't, so a failure surfaces exactly once.
  useEffect(() => {
    if (!worktree) return;
    return registerRemovalListener(repoPath, worktree.path, {
      onSuccess: () => handlersRef.current.onSuccess(),
      onError: (e, force) => handlersRef.current.onError(e, force),
    });
  }, [repoPath, worktree]);

  async function doRemove() {
    if (
      !worktree ||
      removing ||
      confirming.current ||
      (previewChanges && (unsafe || statusUnknown))
    )
      return;

    if (previewChanges) {
      confirming.current = true;
      const reviewed = statusSnapshot(entries);
      try {
        const fresh = await safetyStatus.refetch();
        if (!mounted.current || fresh.isError || !fresh.data) return;
        if (statusSnapshot(fresh.data.entries) !== reviewed) {
          setStatusChanged(true);
          return;
        }
      } finally {
        confirming.current = false;
      }
      const current = useUiStore.getState().repoPath;
      if (current !== null && sameCheckout(current, worktree.path)) return;
    }

    const force = previewChanges ? dirty : forceNeeded;
    const refused = startRemoval({
      repoPath,
      path: worktree.path,
      name: worktree.branch || repoNameFromPath(worktree.path),
      branch: worktree.branch || null,
      archiveWhenDone:
        archiveAfter && Boolean(worktree.branch) && !alreadyArchived,
      force,
      requireLinkedUnlocked: previewChanges,
    });
    if (refused) toast.info(refused);
  }

  return (
    <Dialog
      open={worktree !== null}
      onOpenChange={(o) => {
        if (!o && !confirming.current) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete this worktree?</DialogTitle>
          <DialogDescription>
            Removes the worktree folder. Its branch{" "}
            {worktree?.branch ? (
              <>
                <span className="font-mono">{worktree.branch}</span> stays
              </>
            ) : (
              "and commits stay"
            )}{" "}
            — you can check it out again later.
          </DialogDescription>
        </DialogHeader>

        <PathText
          path={worktree?.path ?? ""}
          className="rounded bg-muted px-2 py-1.5 font-mono text-[11px] text-muted-foreground"
        />

        {/* While a removal that recorded an archive intent runs, keep showing
            the checkbox even if the branch is archived from another surface
            meanwhile — the dialog's job is then to show what the running
            removal will do. */}
        {!previewChanges &&
          archivableBranch &&
          (alreadyArchived && (!removing || !inFlightArchive) ? (
            <p className="text-xs text-muted-foreground">
              <span className="font-mono break-all">{archivableBranch}</span> is
              already archived.
            </p>
          ) : (
            <label
              className={cn(
                "flex items-start gap-2 text-xs text-muted-foreground",
                removing ? "cursor-not-allowed opacity-70" : "cursor-pointer",
              )}
            >
              <Checkbox
                checked={removing ? inFlightArchive : archiveAfter}
                disabled={removing}
                onCheckedChange={(checked) => setArchiveAfter(checked === true)}
              />
              <span className="min-w-0">
                Archive{" "}
                <span className="font-mono break-all">{archivableBranch}</span>{" "}
                after the worktree is removed
              </span>
            </label>
          ))}

        {worktree?.isLocked && (
          <p className="text-xs text-warning">
            This worktree is locked
            {worktree.lockReason ? ` (${worktree.lockReason})` : ""}. Removing
            it forces it.
          </p>
        )}
        {previewChanges && (
          <>
            <p className="text-xs text-muted-foreground">
              {t(
                "Removing the folder also deletes ignored files, which are not listed here.",
              )}
            </p>
            {statusChanged && !safetyStatus.isError && (
              <p role="status" className="text-xs text-warning">
                {t(
                  "Worktree status changed. Review the updated list before removing.",
                )}
              </p>
            )}
            {dirty && !safetyStatus.isError && (
              <div className="grid min-w-0 gap-1.5">
                <p className="text-xs font-medium text-warning">
                  {t(
                    "Force-removing permanently discards these uncommitted changes.",
                  )}{" "}
                  ({entries.length})
                </p>
                <ul
                  aria-label={t("Files with uncommitted changes")}
                  className="max-h-[min(34vh,16rem)] overflow-y-auto rounded border p-1.5"
                >
                  {entries.map((entry) => (
                    <li
                      key={entry.path}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-1 border-b px-1 py-1.5 text-xs last:border-b-0"
                    >
                      <span className="min-w-0 flex-1 font-mono break-all">
                        {entry.origPath && entry.origPath !== entry.path
                          ? `${entry.origPath} → ${entry.path}`
                          : entry.path}
                      </span>
                      <span className="flex shrink-0 gap-1 text-muted-foreground">
                        {entry.staged && <span>{t("Staged")}</span>}
                        {entry.unstaged && (
                          <span>
                            {t(
                              entry.unstaged === "untracked"
                                ? "Untracked"
                                : "Unstaged",
                            )}
                          </span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
        {!previewChanges && forceNeeded && !worktree?.isLocked && (
          <p className="text-xs text-warning">
            This worktree has uncommitted changes. Force-removing discards them.
          </p>
        )}
        {previewChanges && unsafe && (
          <p className="text-xs text-warning">
            Switch away or unlock this checkout before removing it. The primary
            worktree cannot be removed.
          </p>
        )}
        {previewChanges && statusUnknown && (
          <div
            className="flex items-center gap-2 text-xs text-muted-foreground"
            role="status"
          >
            {t(
              safetyStatus.isError
                ? "Couldn’t verify the checkout’s status."
                : "Checking for uncommitted changes…",
            )}
            {safetyStatus.isError && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void safetyStatus.refetch()}
              >
                {t("Refresh")}
              </Button>
            )}
          </div>
        )}
        {removing && (
          <p className="text-xs text-muted-foreground">
            Removing a worktree can take a few minutes. You can close this and
            keep working; it stays visible at the top of the repository until it
            finishes.
          </p>
        )}

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              if (!confirming.current) onClose();
            }}
          >
            {/* Never "Cancel" while a removal runs: closing this dialog is all
                it does — the removal itself can't be called off. */}
            {removing ? "Close" : "Cancel"}
          </Button>
          <Button
            variant="destructive"
            disabled={
              removing || Boolean(previewChanges && (unsafe || statusUnknown))
            }
            onClick={() => void doRemove()}
          >
            {removing && <Spinner data-icon="inline-start" />}
            {(previewChanges ? dirty : forceNeeded)
              ? t("Force remove")
              : previewChanges
                ? t("Remove worktree")
                : "Remove"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
