import { describe, expect, it } from "vitest";
import { repositorySections } from "@/features/repository/repository-activity";

const now = 24 * 60 * 60 * 1000;
const hours = (n: number) => n * 60 * 60 * 1000;
const repos = [
  { path: "/Project", pinned: true },
  { path: "/project", pinned: true },
  { path: "/recent" },
  { path: "/stale" },
];

describe("repository activity sections", () => {
  it("keeps a four-hour window and never substitutes a same-name checkout", () => {
    const result = repositorySections(
      repos,
      [
        { repoPath: "/recent", timestamp: now - hours(4), editing: false },
        { repoPath: "/project", timestamp: now - 120, editing: true },
        { repoPath: "/project", timestamp: now - 300, editing: false },
        { repoPath: "/stale", timestamp: now - hours(4) - 1, editing: true },
        { repoPath: "/unregistered", timestamp: now, editing: true },
        { repoPath: "/Project", timestamp: now + 1, editing: true },
      ],
      now,
    );
    expect(result.recent.map((r) => r.path)).toEqual(["/project", "/recent"]);
    expect(result.pinned.map((r) => r.path)).toEqual(["/Project"]);
    expect(result.latest.get("/project")?.editing).toBe(true);
  });

  it("returns an expired pinned checkout without duplicating a row", () => {
    const result = repositorySections(
      repos,
      [{ repoPath: "/project", timestamp: now - hours(4) - 1, editing: false }],
      now,
    );
    expect(result.recent).toEqual([]);
    expect(result.pinned.map((r) => r.path)).toEqual(["/Project", "/project"]);
  });
});
