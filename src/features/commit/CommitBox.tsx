import {
  ArrowsOutSimpleIcon,
  CaretDownIcon,
  CaretRightIcon,
  GitCommitIcon,
  InfoIcon,
  SparkleIcon,
  XIcon,
} from "@phosphor-icons/react";
import { AnimatePresence, m } from "motion/react";
import { useId, useState } from "react";
import { DisabledReasonButton } from "@/components/disabled-reason-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { formatBinding } from "@/lib/hotkeys/binding";
import { useEffectiveBindings } from "@/lib/hotkeys/hotkeys";
import { ACTIONS } from "@/lib/hotkeys/registry";
import { useGenerateChordHint } from "@/lib/hotkeys/useGenerateChord";
import { useT } from "@/lib/i18n/runtime";
import { quickTransition } from "@/lib/motion";
import { useUiStore } from "@/lib/stores/ui";
import { cn } from "@/lib/utils";
import { AmendHoldSentence } from "./AmendHoldSentence";
import { CoAuthorPicker } from "./CoAuthorPicker";
import { SummaryCounter, useSummaryBudget } from "./summary-counter";
import { useCommitSubmit } from "./useCommitSubmit";

// The registry entry owns this action's wording; deriving it keeps the trigger's
// accessible name identical to the palette row that opens the same dialog.
const POP_OUT_LABEL =
  ACTIONS.find((a) => a.id === "open-commit-dialog")?.label ??
  "Open commit dialog";

export function CommitBox({ repoPath }: { repoPath: string }) {
  // Per checkout: don't carry one worktree's disclosure into another worktree.
  return <CommitBoxContent key={repoPath} repoPath={repoPath} />;
}

function CommitBoxContent({ repoPath }: { repoPath: string }) {
  const t = useT();
  const contentId = useId();
  const [requestedOpen, setRequestedOpen] = useState<boolean | null>(null);
  const {
    title,
    body,
    coAuthors,
    setCommitTitle,
    setCommitBody,
    setCoAuthors,
    stopAmending,
    amending,
    amendingHash,
    amendHold,
    branchName,
    locked,
    stagedCount,
    canCommit,
    commitDisabledReason,
    commitLabel,
    committing,
    aiEnabled,
    aiConfigured,
    generate,
    cancel,
    generating,
    doCommit,
  } = useCommitSubmit(repoPath);
  const openSettings = useUiStore((s) => s.openSettings);
  const openCommitDialog = useUiStore((s) => s.openCommitDialog);
  // Both button hints read the effective bindings rather than the defaults, so
  // a Settings → Keyboard rebind shows up here; null = the user unbound it and
  // there is no shortcut to name.
  const bindings = useEffectiveBindings();
  const commitBinding = bindings.get("commit") ?? null;
  const popOutBinding = bindings.get("open-commit-dialog") ?? null;
  const generateHint = useGenerateChordHint();
  const budget = useSummaryBudget(title.length);

  const expanded = requestedOpen ?? amending;
  const hasDraft = Boolean(title.trim() || body.trim());
  const activityLabel = committing
    ? t("Committing…")
    : generating
      ? t("Generating…")
      : amending
        ? t("Amending")
        : locked
          ? t("Protected branch")
          : hasDraft
            ? t("Commit draft")
            : null;

  return (
    <section aria-label={t("Commit form")} className="shrink-0 border-t">
      <div className="flex items-center gap-1 px-2 py-1">
        <Button
          variant="ghost"
          size="xs"
          type="button"
          aria-label={t("Commit")}
          aria-expanded={expanded}
          aria-describedby={
            activityLabel
              ? `${contentId}-count ${contentId}-status`
              : `${contentId}-count`
          }
          aria-controls={contentId}
          className="min-w-0 flex-1 justify-start gap-1.5"
          onClick={() => setRequestedOpen(!expanded)}
        >
          {expanded ? (
            <CaretDownIcon aria-hidden />
          ) : (
            <CaretRightIcon aria-hidden />
          )}
          <GitCommitIcon aria-hidden />
          <span className="font-medium">{t("Commit")}</span>
          <span
            id={`${contentId}-count`}
            className="ml-auto truncate text-[11px] font-normal text-muted-foreground"
          >
            {stagedCount === 1
              ? t("1 staged file")
              : t("{count} staged files").replace(
                  "{count}",
                  String(stagedCount),
                )}
          </span>
          {activityLabel && (
            <span
              id={`${contentId}-status`}
              className="shrink-0 rounded border px-1 text-[10px] text-muted-foreground"
            >
              {activityLabel}
            </span>
          )}
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          type="button"
          aria-label={POP_OUT_LABEL}
          title={
            popOutBinding
              ? `${POP_OUT_LABEL} (${formatBinding(popOutBinding)})`
              : `${POP_OUT_LABEL} (also in the command palette)`
          }
          onClick={openCommitDialog}
        >
          <ArrowsOutSimpleIcon />
        </Button>
      </div>
      <div id={contentId} hidden={!expanded}>
        {expanded && (
          <div className="space-y-2 px-3 pt-1 pb-3">
            {locked && (
              <div className="bg-muted px-2.5 py-2 text-xs text-muted-foreground">
                <p className="flex items-start gap-2">
                  <InfoIcon className="mt-0.5 size-3.5 shrink-0" />
                  <span className="flex-1">
                    <span className="font-medium">{branchName}</span> requires
                    changes via a pull request — direct commits are blocked by a
                    branch rule.
                  </span>
                </p>
              </div>
            )}
            {amending && (
              <div className="bg-warning/10 px-2.5 py-2 text-xs text-warning">
                <p className="flex items-start gap-2">
                  <InfoIcon className="mt-0.5 size-3.5 shrink-0" />
                  <span className="flex-1">
                    <AmendHoldSentence hold={amendHold} hash={amendingHash} />
                    <button
                      type="button"
                      className="font-medium underline underline-offset-2 hover:no-underline"
                      onClick={stopAmending}
                    >
                      Stop amending
                    </button>{" "}
                    to commit them separately instead.
                  </span>
                </p>
              </div>
            )}
            <div className="relative">
              <Input
                placeholder="Commit title"
                value={title}
                onChange={(e) => setCommitTitle(e.target.value)}
                disabled={generating}
                {...budget.inputProps}
                className={cn("ph-no-capture", budget.gutterClassName)}
                autoComplete="off"
              />
              <SummaryCounter
                length={title.length}
                over={budget.over}
                counterId={budget.counterId}
              />
            </div>
            <Textarea
              placeholder="Description (optional)"
              value={body}
              onChange={(e) => setCommitBody(e.target.value)}
              disabled={generating}
              rows={4}
              // cap the content-based auto-grow so a long generated body can't
              // swallow the changes list; resize-y lets the user drag it back down
              className="ph-no-capture max-h-48 min-h-16 resize-y"
            />
            <CoAuthorPicker
              repoPath={repoPath}
              value={coAuthors}
              onChange={setCoAuthors}
              disabled={generating}
            />
            <div className="flex gap-2">
              {aiEnabled && (
                <AnimatePresence mode="wait" initial={false}>
                  {generating ? (
                    <m.div
                      key="cancel"
                      initial={{ opacity: 0, scale: 0.96 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.96 }}
                      transition={quickTransition}
                    >
                      <Button variant="outline" size="sm" onClick={cancel}>
                        <XIcon data-icon="inline-start" />
                        Cancel
                      </Button>
                    </m.div>
                  ) : (
                    <m.div
                      key="generate"
                      initial={{ opacity: 0, scale: 0.96 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.96 }}
                      transition={quickTransition}
                    >
                      {aiConfigured ? (
                        <DisabledReasonButton
                          variant="outline"
                          size="sm"
                          disabled={stagedCount === 0}
                          reason="Stage changes to generate a commit message"
                          // The chord is only offered while it would do something — a
                          // disabled Generate's shortcut is dead too.
                          title={
                            stagedCount > 0
                              ? `Generate commit message with AI${generateHint}`
                              : "Generate commit message with AI"
                          }
                          onClick={generate}
                        >
                          <SparkleIcon data-icon="inline-start" />
                          Generate
                        </DisabledReasonButton>
                      ) : (
                        // AI is on but no provider is set up yet — turn the dead-end
                        // Generate click into a one-time path to Settings → AI.
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openSettings("ai")}
                          title="Connect an AI provider to generate commit messages"
                        >
                          <SparkleIcon data-icon="inline-start" />
                          Set up AI
                        </Button>
                      )}
                    </m.div>
                  )}
                </AnimatePresence>
              )}
              <DisabledReasonButton
                size="sm"
                wrapperClassName="min-w-0 flex-1"
                className="min-w-0 flex-1"
                disabled={!canCommit || generating}
                reason={commitDisabledReason}
                title={commitBinding ? formatBinding(commitBinding) : undefined}
                onClick={doCommit}
              >
                {committing && <Spinner data-icon="inline-start" />}
                <span className="truncate">{commitLabel}</span>
              </DisabledReasonButton>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
