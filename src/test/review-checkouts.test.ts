import { describe, expect, it } from "vitest";
import { reviewRepoCandidates } from "@/features/mywork/work-repo-checkout";
import type { RecentRepo } from "@/lib/settings/api";
import {
  reviewDefaults,
  reviewOriginKey,
} from "@/lib/settings/review-checkouts";

const repo = (
  path: string,
  reviewOrigin?: string,
  reviewDefaultFor?: string,
): RecentRepo => ({
  path,
  name: "repo",
  lastOpenedAt: "",
  reviewOrigin,
  reviewDefaultFor,
});

describe("review clone identities", () => {
  it("keeps nested namespaces and ports separate and ignores stale defaults", () => {
    const a = reviewOriginKey("git.example.com", "group-a/sub/repo");
    const b = reviewOriginKey("git.example.com", "group-b/sub/repo");
    const port = reviewOriginKey("git.example.com:8443", "group-a/sub/repo");
    const rows = [
      repo("/a/first", a),
      repo("/a/second", a, a),
      repo("/b/first", b, a),
      repo("/port/first", port),
      repo("/no-origin"),
    ];
    expect([...reviewDefaults(rows, (r) => r.reviewOrigin).values()]).toEqual([
      rows[1],
      rows[2],
      rows[3],
    ]);
    expect(
      reviewRepoCandidates(
        {
          host: "git.example.com",
          provider: "gitlab",
          repoName: "repo",
          repoFullName: "group-a/sub/repo",
          url: "https://git.example.com:8443/group-a/sub/repo/-/merge_requests/1",
        },
        rows,
        rows,
      )[0],
    ).toBe(rows[3]);
  });
});
