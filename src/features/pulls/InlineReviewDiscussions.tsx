import { ChatCircleIcon } from "@phosphor-icons/react";
import {
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { MentionSource } from "@/features/conversations/useMentionCandidates";
import type { PendingThreadWrites } from "@/lib/git/queries";
import type { ForgeProvider, ReviewThreadOut } from "@/lib/git/types";
import {
  ReviewDiscussionAvatars,
  reviewDiscussionParticipants,
} from "./ReviewDiscussionAvatars";
import { ReviewThreadCard, type SuggestionApply } from "./ReviewThreads";

export interface DiffThreadWiring {
  onQuote?: (body: string) => void;
  onReply?: (threadId: string, body: string) => Promise<void>;
  onResolve?: (threadId: string, resolved: boolean) => Promise<void>;
  pendingWrites?: PendingThreadWrites;
  provider?: ForgeProvider;
  apply?: SuggestionApply;
  fileDiffLookup?: (path: string) => string | undefined;
  mentions?: MentionSource;
}

export type InlineDiscussionGroup = {
  id: string;
  side: "old" | "new";
  line: number;
  threads: ReviewThreadOut[];
};

export function groupInlineDiscussions(
  threads: readonly ReviewThreadOut[] | undefined,
  path: string,
  oldPath?: string | null,
) {
  const groups = new Map<string, InlineDiscussionGroup>();
  for (const thread of threads ?? []) {
    if (
      thread.isOutdated ||
      !Number.isSafeInteger(thread.line) ||
      thread.line < 1
    )
      continue;
    if (thread.side !== "old" && thread.side !== "new") continue;
    const side = thread.side;
    if (thread.path !== (side === "old" ? (oldPath ?? path) : path)) continue;
    const id = `${side}:${thread.line}`;
    const group = groups.get(id);
    if (group) group.threads.push(thread);
    else groups.set(id, { id, side, line: thread.line, threads: [thread] });
  }
  return groups;
}

export function useInlineDiscussionExpansion(scope: string) {
  const [stored, setStored] = useState<{
    scope: string;
    values: Record<string, boolean>;
  }>({ scope, values: {} });
  const open = useCallback(
    (thread: ReviewThreadOut) =>
      (stored.scope === scope ? stored.values[thread.id] : undefined) ??
      !thread.isResolved,
    [scope, stored],
  );
  const toggle = useCallback(
    (threads: readonly ReviewThreadOut[]) =>
      setStored((previous) => {
        const values = previous.scope === scope ? previous.values : {};
        const expand = !threads.some(
          (thread) => values[thread.id] ?? !thread.isResolved,
        );
        return {
          scope,
          values: {
            ...values,
            ...Object.fromEntries(threads.map((thread) => [thread.id, expand])),
          },
        };
      }),
    [scope],
  );
  return useMemo(() => ({ open, toggle }), [open, toggle]);
}
export type InlineDiscussionExpansion = ReturnType<
  typeof useInlineDiscussionExpansion
>;

export function InlineReviewThreads({
  threads,
  expansion,
  mentions,
  ...wiring
}: {
  threads: readonly ReviewThreadOut[];
  expansion: InlineDiscussionExpansion;
} & DiffThreadWiring) {
  return (
    <div className="flex flex-col gap-2" data-review-inline-discussion>
      {threads.filter(expansion.open).map((thread) => (
        <ReviewThreadCard
          key={thread.id}
          thread={thread}
          compact
          expanded
          onToggleExpand={() => expansion.toggle([thread])}
          mentions={mentions}
          {...wiring}
        />
      ))}
    </div>
  );
}

// The diff library owns its table and offers no gutter renderer. Use a small
// portal host in its real line-number cell. Never add a row for a collapsed note.
function gutterCell(marker: HTMLElement, group: InlineDiscussionGroup) {
  const { side, line } = group;
  const selector = `[data-line-${side}-num="${line}"], .diff-line-${side}-num [data-line-num="${line}"], [data-side="${side}"].diff-line-num [data-line-num="${line}"]`;
  const matches = marker.querySelectorAll<HTMLElement>(selector);
  for (const match of matches) {
    const lineRow = match.closest("tr.diff-line");
    const cell = match.closest<HTMLElement>("td,th");
    if (
      lineRow &&
      cell &&
      !cell.closest('[inert],[hidden],[aria-hidden="true"]')
    )
      return cell;
  }
  return null;
}

type GutterHost = { id: string; element: HTMLElement };

export function InlineDiscussionGutters({
  path,
  groups,
  expansion,
  enabled,
  children,
}: {
  path: string;
  groups: ReadonlyMap<string, InlineDiscussionGroup>;
  expansion: InlineDiscussionExpansion;
  enabled: boolean;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [hosts, setHosts] = useState<GutterHost[]>([]);
  const entries = useMemo(() => [...groups.values()], [groups]);
  useLayoutEffect(() => {
    const host = root.current;
    if (!host || !enabled || !entries.length) {
      setHosts((previous) => (previous.length ? [] : previous));
      return;
    }
    const mounted = new Map<string, HTMLElement>();
    const cleanup = (element: HTMLElement) => {
      const parent = element.parentElement;
      element.remove();
      if (parent && !parent.querySelector("[data-review-gutter-portal]"))
        parent.removeAttribute("data-review-discussion-cell");
    };
    function sync() {
      if (!host) return;
      const marker = [
        ...host.querySelectorAll<HTMLElement>("[data-diff-file-path]"),
      ].find(
        (candidate) =>
          candidate.dataset.diffFilePath === path &&
          !candidate.closest('[inert],[hidden],[aria-hidden="true"]'),
      );
      const next: GutterHost[] = [];
      for (const group of entries) {
        const cell = marker ? gutterCell(marker, group) : null;
        const previous = mounted.get(group.id);
        if (previous && previous.parentElement !== cell) {
          cleanup(previous);
          mounted.delete(group.id);
        }
        if (!cell) continue;
        let element = mounted.get(group.id);
        if (!element) {
          element = document.createElement("span");
          element.dataset.reviewGutterPortal = "";
          cell.dataset.reviewDiscussionCell = "";
          cell.prepend(element);
          mounted.set(group.id, element);
        }
        next.push({ id: group.id, element });
      }
      setHosts((previous) =>
        previous.length === next.length &&
        previous.every((entry, i) => entry.element === next[i].element)
          ? previous
          : next,
      );
    }
    const observer = new MutationObserver(sync);
    observer.observe(host, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["inert", "hidden", "aria-hidden"],
    });
    sync();
    return () => {
      observer.disconnect();
      for (const element of mounted.values()) cleanup(element);
    };
  }, [enabled, entries, path]);
  return (
    <div ref={root} className="review-inline-gutter-root contents">
      {children}
      {enabled &&
        hosts.map(({ id, element }) => {
          const group = groups.get(id);
          if (!group) return null;
          const participants = reviewDiscussionParticipants(group.threads);
          const authors = participants
            .map(({ author }) => `@${author}`)
            .join(", ");
          const opened = group.threads.some(expansion.open);
          return createPortal(
            <button
              type="button"
              className="review-discussion-gutter-button"
              aria-expanded={opened}
              aria-label={`${opened ? "Collapse" : "Expand"} discussion on ${group.side} line ${group.line}${authors ? `: ${authors}` : ""}`}
              title={authors || "Review discussion"}
              onMouseDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                expansion.toggle(group.threads);
              }}
            >
              {participants.length ? (
                <ReviewDiscussionAvatars participants={participants} />
              ) : (
                <ChatCircleIcon size={14} aria-hidden />
              )}
            </button>,
            element,
            id,
          );
        })}
    </div>
  );
}
