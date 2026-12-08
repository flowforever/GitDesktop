import type {
  WorkCategory,
  WorkCustomFilter,
  WorkQueueId,
} from "@/lib/git/types/gitlab-work";

export const WORK_CATEGORIES = [
  { value: "mine", label: "My Merge Requests" },
  { value: "team", label: "Team Merge Requests" },
  { value: "mentioned", label: "Mentioned Me" },
  { value: "todos", label: "Todos" },
  { value: "issues", label: "Issues" },
] as const satisfies readonly { value: WorkCategory; label: string }[];

export const NO_CUSTOM_WORK_FILTERS: readonly WorkCustomFilter[] = [];

export function workQueueItems(filters: readonly WorkCustomFilter[]) {
  return WORK_CATEGORIES.flatMap<{
    value: WorkQueueId;
    label: string;
    icon: WorkCategory;
    custom?: boolean;
  }>((entry) => [
    { ...entry, icon: entry.value },
    ...(entry.value === "team"
      ? filters.map((filter) => ({
          value: filter.id,
          label: filter.name,
          icon: "team" as const,
          custom: true,
        }))
      : []),
  ]);
}
