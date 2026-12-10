import { describe, expect, it } from "vitest";
import { trayNewMergeRequests } from "@/features/agent-progress/tray-new-merge-requests";
import type { MyWorkItem } from "@/lib/git/types/forge-repos";

const now = Date.parse("2026-12-10T08:00:00Z");
const hour = 60 * 60 * 1000;
function mr(
  number: number,
  age: number,
  extra: Partial<MyWorkItem> = {},
): MyWorkItem {
  return {
    provider: "gitlab",
    number,
    title: `MR ${number}`,
    isPullRequest: true,
    isDraft: false,
    repoFullName: "team/repo",
    repoOwner: "team",
    repoName: "repo",
    host: "git.example.test",
    url: `https://git.example.test/team/repo/-/merge_requests/${number}`,
    createdAt: new Date(now - age * hour).toISOString(),
    updatedAt: new Date(now).toISOString(),
    ...extra,
  };
}

describe("new merge requests in the tray", () => {
  it("uses creation time, not update time, and requires a real in-window MR", () => {
    const { mine } = trayNewMergeRequests(
      [
        mr(1, 25),
        mr(2, 24),
        mr(3, 23),
        mr(4, 1),
        mr(5, -1),
        mr(6, 1, { createdAt: null }),
        mr(7, 1, { isPullRequest: false }),
      ],
      [],
      now,
    );
    expect(mine.map((r) => r.number)).toEqual([4, 3]);
  });

  it("deduplicates across the two groups without merging distinct hosts", () => {
    const result = trayNewMergeRequests(
      [mr(1, 1)],
      [mr(1, 1), mr(1, 1, { host: "other.example.test" }), mr(2, 2)],
      now,
    );
    expect(result.mine.map((r) => r.number)).toEqual([1]);
    expect(result.team.map((r) => r.number)).toEqual([1, 2]);
  });
  it("selects a shared 3-day or 7-day window and retains the real author", () => {
    const mine = [mr(1, 40, { authorLogin: "maya" }), mr(2, 72), mr(3, 100)];
    const team = [mr(4, 25, { authorLogin: "alex" }), mr(5, 150), mr(6, 168)];
    const short = trayNewMergeRequests(mine, team, now, 3);
    expect(short.mine.map((r) => [r.number, r.author])).toEqual([[1, "maya"]]);
    expect(short.team.map((r) => [r.number, r.author])).toEqual([[4, "alex"]]);
    const week = trayNewMergeRequests(mine, team, now, 7);
    expect(week.mine.map((r) => r.number)).toEqual([1, 2, 3]);
    expect(week.team.map((r) => r.number)).toEqual([4, 5]);
  });
});
