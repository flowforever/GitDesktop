import { describe, expect, it } from "vitest";
import {
  captureCheckoutDrafts,
  replaceCheckoutDrafts,
} from "@/features/repo-windows/checkout-drafts";
import type { CommitDraft } from "@/lib/stores/ui";

function draft(title: string): CommitDraft {
  return {
    title,
    body: "",
    coAuthors: [],
    aiGenerated: false,
    amendingHash: null,
    amendingBranch: null,
  };
}

describe("checkout window draft handoff", () => {
  it("includes every branch of just the selected checkout", () => {
    const drafts = {
      "/git/proj:v2:main": draft("main"),
      "/git/proj:v2:fix/typo": draft("typo"),
      "/git/Proj:v2:main": draft("different POSIX checkout"),
      "/git/proj:v2/linked:main": draft("linked worktree"),
      "/git/another-clone:main": draft("independent clone"),
    };
    expect(captureCheckoutDrafts("/git/proj:v2", drafts)).toEqual({
      "/git/proj:v2:main": drafts["/git/proj:v2:main"],
      "/git/proj:v2:fix/typo": drafts["/git/proj:v2:fix/typo"],
    });
  });

  it("matches drive and UNC checkout spellings without merging siblings", () => {
    const drive = "c:/work/project:main";
    const unc = "//server/share/project:main";
    const drafts = {
      [drive]: draft("drive"),
      [unc]: draft("unc"),
      "c:/work/project-old:main": draft("sibling"),
    };
    expect(captureCheckoutDrafts("C:\\Work\\Project\\", drafts)).toEqual({
      [drive]: drafts[drive],
    });
    expect(captureCheckoutDrafts("\\\\Server\\Share\\Project", drafts)).toEqual(
      {
        [unc]: drafts[unc],
      },
    );
  });

  it("re-keys imported drafts to the checkout spelling the destination uses", () => {
    const incoming = draft("drive");
    expect(
      replaceCheckoutDrafts(
        "C:/Work/Project",
        {},
        {
          "c:/work/project:main": incoming,
        },
      ),
    ).toEqual({ "C:/Work/Project:main": incoming });
  });

  it("propagates cleared items without erasing another checkout’s drafts", () => {
    const other = draft("unrelated");
    const edited = draft("edited");
    expect(
      replaceCheckoutDrafts(
        "/git/project",
        {
          "/git/project:main": draft("deleted"),
          "/git/project:feature": draft("old"),
          "/git/other:main": other,
        },
        {
          "/git/project:feature": edited,
          "/git/other:main": draft("must not apply"),
        },
      ),
    ).toEqual({ "/git/project:feature": edited, "/git/other:main": other });
  });
});
