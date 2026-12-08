import { afterEach, describe, expect, it } from "vitest";
import { repoReviewDocument } from "@/features/pulls/repo-review-document";
import { mergeWorktreeFiles } from "@/features/repository/AllWorkingFiles";
import { readRepoWorkbenchPins } from "@/features/repository/RepoWorkbenchTabs";

const repo = "/tmp/workbench";
describe("repository workbench", () => {
  afterEach(() => localStorage.removeItem("gitdesktop:repo-workbench-pins"));

  it("uses a GitLab project namespace and web port for stable Review identity", () => {
    expect(
      repoReviewDocument(
        {
          number: 19,
          url: "https://git.example.test:8443/org/group/demo/-/merge_requests/19",
          title: "Demo",
        },
        repo,
        "demo",
      ),
    ).toMatchObject({
      host: "git.example.test:8443",
      repoFullName: "org/group/demo",
      number: 19,
      repoPath: repo,
    });
    expect(
      repoReviewDocument(
        {
          number: 20,
          url: "https://git.example.test/org/demo/-/merge_requests/19",
          title: "Wrong number",
        },
        repo,
        "demo",
      ),
    ).toBeNull();
  });

  it("keeps staged deletions out of the index and simultaneous diff sides both reachable", () => {
    const mixed = {
      path: "same.ts",
      staged: "modified",
      unstaged: "modified",
    } as const;
    const deletion = {
      path: "gone.ts",
      staged: "deleted",
      unstaged: null,
    } as const;
    expect(
      mergeWorktreeFiles(
        [
          { path: "same.ts", undecodable: false },
          { path: "clean.ts", undecodable: false },
        ],
        [mixed, deletion],
      ),
    ).toEqual([
      { path: "clean.ts", undecodable: false },
      { path: "gone.ts", undecodable: false, entry: deletion },
      { path: "same.ts", undecodable: false, entry: mixed },
    ]);
  });

  it("keeps a lossy spelling disabled even if another listing has that spelling", () => {
    expect(
      mergeWorktreeFiles(
        [
          { path: "odd\uFFFD.txt", undecodable: true },
          { path: "odd\uFFFD.txt", undecodable: false },
        ],
        [],
      ),
    ).toEqual([{ path: "odd\uFFFD.txt", undecodable: true }]);
  });

  it("sanitizes pin order without letting core or unknown tabs appear again", () => {
    expect(readRepoWorkbenchPins()).toEqual(["history", "compare", "actions"]);
    localStorage.setItem(
      "gitdesktop:repo-workbench-pins",
      JSON.stringify(["tags", "changes", "unknown", "tags", "agent"]),
    );
    expect(readRepoWorkbenchPins()).toEqual(["history", "tags", "agent"]);
  });
});
