import { describe, expect, it } from "vitest";
import { recoveryLineCounts } from "@/features/pulls/recovery-line-counts";

describe("verified recovery line counts", () => {
  it("only counts changes inside complete hunks, including header-like content", () => {
    const diff = [
      "diff --git a/f b/f",
      "--- a/f",
      "+++ b/f",
      "@@ -1,2 +1,2 @@",
      "--- markdown heading",
      "+++ markdown heading",
      " ",
      "@@ -5,0 +5 @@",
      "+new tail",
      "\\ No newline at end of file",
      "",
    ].join("\n");
    expect(recoveryLineCounts(diff)).toEqual({ additions: 2, deletions: 1 });
  });
  it("keeps counts unknown if a hunk is cut off", () => {
    const incomplete = "@@ -1 +1,2 @@\n-old\n+new\n";
    expect(recoveryLineCounts(incomplete)).toBeNull();
  });
});
