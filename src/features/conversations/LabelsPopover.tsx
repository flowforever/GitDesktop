import { Popover } from "@base-ui/react/popover";
import { TagIcon } from "@phosphor-icons/react";
import { useRef, useState } from "react";
import { DisabledReasonButton } from "@/components/disabled-reason-button";
import { MetaValueCell } from "@/components/meta-field-cells";
import { usePanelPortalContainer } from "@/components/panel-portal";
import { RepositoryLabel } from "@/components/repository-label";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import {
  useEditPrLabels,
  usePendingLabelEdit,
  useRepoLabels,
} from "@/lib/git/queries";
import type { RemoteLens, RepoLabel } from "@/lib/git/types";
import { useT } from "@/lib/i18n/runtime";
import { useRovingRows } from "@/lib/list-keyboard-nav";
import {
  pendingWriteReason,
  SAVING_LAST_CHANGE_REASON,
} from "@/lib/offline-writes";
import { cn } from "@/lib/utils";
import { emptyPickerCopy } from "./remote-section-state";
import { LabelChip } from "./Thread";

/** The repo-labels picker's empty-list words, shared with the create dialogs'
 *  own label pickers so the three can't drift. */
export const LABELS_PICKER_COPY = {
  noun: "labels",
  loadFailed: "Couldn't load labels.",
  empty: "This repository has no labels.",
  loading: "Loading labels…",
};

/**
 * Labels editor + chips, shared by the issue, PR and discussion views (labels
 * are a Labelable, so the same `labelableId`-keyed mutation works for all).
 * Edits are drafted while the popover is open and committed as one batched
 * mutation on close — instant checkboxes, one network call.
 */
export function LabelsPopover({
  repoPath,
  enabled,
  number,
  target,
  labelableId,
  labels,
  lens,
  disabledReason,
  cells = false,
  compactChips = false,
}: {
  repoPath: string;
  enabled: boolean;
  /** The issue/MR number — GitLab keys the write on it (GitHub uses `labelableId`). */
  number: number;
  /** Which surface these labels live on — GitLab's endpoint differs (issues vs MRs). */
  target: "issue" | "mr" | "discussion";
  labelableId: string;
  labels: RepoLabel[];
  /** The origin|upstream lens the parent PR/issue surface resolved. */
  lens: RemoteLens;
  /** Set when this picker can't be edited right now — the viewer lacks the access
   *  its action needs, or the surface is still loading the entity. The trigger
   *  stays visible but disabled and this text explains why. Absent = editable. */
  disabledReason?: string;
  /** Emit the trigger and the chips as two SIBLING elements rather than one
   *  inline row, so a caller's label/value grid can place each in its own
   *  column. Default renders the inline row. */
  cells?: boolean;
  compactChips?: boolean;
}) {
  const t = useT();
  const repoLabels = useRepoLabels(repoPath, enabled, lens);
  const editLabels = useEditPrLabels(repoPath, lens);
  // The cache, not `editLabels`: a remount on this entity would read its own fresh
  // observer as idle while an earlier mount's edit is still saving.
  const labelEdit = usePendingLabelEdit(repoPath, target, number);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const portalContainer = usePanelPortalContainer();
  // Ranked: the caller's reason outranks a write the viewer started.
  const heldReason = (() => {
    switch (true) {
      case disabledReason !== undefined:
        return disabledReason;
      // No second edit may be drafted while one is in flight: nothing patches
      // the labels optimistically, so a draft opened now would seed from the
      // pre-write labels. The hook's `onSettled` returns its invalidation, so
      // this hold lasts until the invalidated reads have refetched.
      case labelEdit.pending:
        return pendingWriteReason(labelEdit.paused, SAVING_LAST_CHANGE_REASON);
      default:
        return undefined;
    }
  })();

  const allRows = repoLabels.data ?? [];
  const normalized = filter.trim().toLowerCase();
  const rows = normalized
    ? allRows.filter((label) => label.name.toLowerCase().includes(normalized))
    : allRows;
  // With a search field, keep Tab native and use the arrows to move within rows.
  const nav = useRovingRows({
    items: rows,
    rowKey: (label) => label.name,
  });

  function toggleDraft(name: string, on: boolean) {
    setDraft((prev) => {
      const next = new Set(prev);
      if (on) next.add(name);
      else next.delete(name);
      return next;
    });
  }

  function handleOpenChange(o: boolean) {
    if (o) {
      setFilter("");
      setDraft(new Set(labels.map((l) => l.name)));
      setOpen(true);
      return;
    }
    setOpen(false);
    const applied = new Set(labels.map((l) => l.name));
    const idByName = new Map(
      (repoLabels.data ?? []).map((l) => [l.name, l.id]),
    );
    const ids = (names: string[]) =>
      names.map((n) => idByName.get(n)).filter((id): id is string => !!id);
    const addNames = [...draft].filter((n) => !applied.has(n));
    const removeNames = [...applied].filter((n) => !draft.has(n));
    // Guard on NAMES, not ids: GitLab labels carry no node id, so an id-based guard
    // would skip every GitLab edit. GitHub keys on the ids derived here; GitLab on
    // the names — the forge command takes whichever pair its provider addresses by.
    if (addNames.length > 0 || removeNames.length > 0) {
      editLabels.mutate({
        // `target` is this popover's surface; it doubles as the reconcile `kind`,
        // which is what picks the wire shape and the caches to invalidate.
        kind: target,
        number,
        labelableId,
        addIds: ids(addNames),
        removeIds: ids(removeNames),
        addNames,
        removeNames,
      });
    }
  }

  // Trigger first, so it never shifts as chips come and go.
  const trigger = (
    <Popover.Root open={open} onOpenChange={handleOpenChange}>
      <Popover.Trigger
        render={
          <DisabledReasonButton
            variant="ghost"
            size="xs"
            aria-label="Edit labels"
            disabled={!!heldReason}
            reason={heldReason}
          />
        }
      >
        {/* size-3 explicitly: the Button's own icon rule skips a sized
            element, and a 16px swap would widen the label column mid-write. */}
        {labelEdit.pending && !labelEdit.paused ? (
          <Spinner className="size-3" data-icon="inline-start" />
        ) : (
          <TagIcon data-icon="inline-start" />
        )}
        Labels
      </Popover.Trigger>
      <Popover.Portal container={portalContainer}>
        <Popover.Positioner
          align="start"
          sideOffset={4}
          className="isolate z-50"
        >
          <Popover.Popup
            initialFocus={searchRef}
            className="flex max-h-[min(24rem,var(--available-height))] w-64 max-w-(--available-width) flex-col overflow-hidden rounded-none bg-popover p-2 text-popover-foreground shadow-md ring-1 ring-foreground/10"
          >
            {/* Title names the popup via aria-labelledby — a bare caption leaves the
                dialog unnamed; render keeps the <p> off Title's default <h2>. */}
            <Popover.Title
              render={<p />}
              className="shrink-0 px-1 pb-1.5 text-xs font-medium"
            >
              Labels
            </Popover.Title>
            <Input
              ref={searchRef}
              type="search"
              value={filter}
              onChange={(event) => {
                setFilter(event.currentTarget.value);
                if (listRef.current) listRef.current.scrollTop = 0;
              }}
              aria-label={t("Search labels")}
              placeholder={t("Search labels")}
              className="my-1 shrink-0"
            />
            <div
              ref={listRef}
              onKeyDown={nav.onRowKeyDown}
              className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain"
            >
              {rows.length === 0 && (
                <p
                  role="status"
                  className="px-1 py-1 text-xs text-muted-foreground"
                >
                  {allRows.length
                    ? t("No labels match your search.")
                    : emptyPickerCopy(repoLabels, LABELS_PICKER_COPY)}
                </p>
              )}
              {rows.map((label) => (
                <label
                  key={label.name}
                  className={cn(
                    "flex cursor-pointer items-start gap-2 px-1 py-1.5 text-xs hover:bg-muted/60",
                    nav.isActive(label) && "bg-muted/60",
                  )}
                >
                  <Checkbox
                    {...nav.rowProps(label)}
                    className="shrink-0"
                    checked={draft.has(label.name)}
                    onCheckedChange={(v) => toggleDraft(label.name, v === true)}
                  />
                  <span
                    aria-hidden
                    className="mt-1 size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: `#${label.color}` }}
                  />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    {label.name}
                  </span>
                </label>
              ))}
            </div>
            <Popover.Description
              render={<p />}
              className="mt-1 shrink-0 border-t px-1 pt-1.5 text-[11px] text-muted-foreground"
            >
              {t(
                "Changes apply when this closes. Use arrow keys in the list; Esc closes.",
              )}
            </Popover.Description>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
  const chips = labels.map((label) =>
    compactChips ? (
      <RepositoryLabel key={label.name} name={label.name} color={label.color} />
    ) : (
      <LabelChip key={label.name} label={label} />
    ),
  );

  if (cells) {
    return (
      <>
        {trigger}
        <MetaValueCell label="Labels" empty={labels.length === 0}>
          {chips}
        </MetaValueCell>
      </>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {trigger}
      {chips}
    </div>
  );
}
