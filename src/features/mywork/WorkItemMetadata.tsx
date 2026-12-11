import { UserIcon } from "@phosphor-icons/react";
import { RepositoryLabel } from "@/components/repository-label";
import type { MyWorkItem } from "@/lib/git/types";
import { cn } from "@/lib/utils";

type ItemMetadata = Pick<MyWorkItem, "authorLogin" | "labels" | "labelColors">;

export function WorkItemAuthor({ login }: { login?: string | null }) {
  if (!login) return null;
  return (
    <span
      className="inline-flex min-w-0 max-w-full items-center gap-1 text-[11px] text-muted-foreground"
      title={`Author: ${login}`}
    >
      <UserIcon className="size-3 shrink-0" aria-hidden />
      <span className="sr-only">Author: </span>
      <span className="truncate">@{login}</span>
    </span>
  );
}

export function WorkItemLabels({
  item,
  className,
}: {
  item: Pick<MyWorkItem, "labels" | "labelColors">;
  className?: string;
}) {
  const labels = [...new Set(item.labels ?? [])];
  if (labels.length === 0) return null;
  return (
    <span
      className={cn(
        "inline-flex min-w-0 flex-wrap items-center gap-1",
        className,
      )}
      title={labels.join(", ")}
    >
      {labels.map((label) => (
        <RepositoryLabel
          key={label}
          name={label}
          color={item.labelColors?.[label]}
        />
      ))}
    </span>
  );
}

/** List responses carry these fields; rows never fetch their own metadata. */
export function WorkItemMetadata({ item }: { item: ItemMetadata }) {
  if (!item.authorLogin && !item.labels?.length) return null;
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
      <WorkItemAuthor login={item.authorLogin} />
      <WorkItemLabels item={item} />
    </span>
  );
}
