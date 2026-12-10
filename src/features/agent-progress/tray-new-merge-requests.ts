import type { MyWorkItem } from "@/lib/git/types/forge-repos";

const DAY_MS = 24 * 60 * 60 * 1000;
const PER_QUEUE_LIMIT = 5;
export const TRAY_MR_RANGE_DAYS = [1, 3, 7] as const;
export type TrayMrRangeDays = (typeof TRAY_MR_RANGE_DAYS)[number];

export interface TrayMergeRequest {
  url: string;
  title: string;
  project: string;
  author: string | null;
  number: number;
  createdAt: number;
}

/** Prefer My Work when the same GitLab MR occurs in both queues. */
export function trayNewMergeRequests(
  mine: readonly MyWorkItem[],
  team: readonly MyWorkItem[],
  now: number,
  rangeDays: TrayMrRangeDays = 1,
) {
  const used = new Set<string>();
  const collect = (items: readonly MyWorkItem[]) => {
    const rows: TrayMergeRequest[] = [];
    const eligible = items.flatMap((item) => {
      const createdAt = item.createdAt ? Date.parse(item.createdAt) : NaN;
      return item.provider === "gitlab" &&
        item.isPullRequest &&
        createdAt > now - rangeDays * DAY_MS &&
        createdAt <= now &&
        item.host &&
        item.repoFullName &&
        Number.isSafeInteger(item.number) &&
        item.number > 0
        ? [{ item, createdAt }]
        : [];
    });
    eligible.sort((a, b) => b.createdAt - a.createdAt);
    for (const { item, createdAt } of eligible) {
      const key = JSON.stringify([
        item.host.toLowerCase(),
        item.repoFullName.toLowerCase(),
        item.number,
      ]);
      if (used.has(key)) continue;
      rows.push({
        url: item.url,
        title: item.title,
        project: item.repoFullName,
        author: item.authorLogin?.trim() || null,
        number: item.number,
        createdAt,
      });
      used.add(key);
      if (rows.length === PER_QUEUE_LIMIT) break;
    }
    return rows;
  };
  return { mine: collect(mine), team: collect(team) };
}
