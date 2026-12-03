import { describe, expect, it } from "vitest";
import { reviewHeaderAfterScroll } from "@/features/pulls/review-header-focus";

describe("MR diff focus header", () => {
  it("collapses only deeper in the diff and expands at the top", () => {
    expect(reviewHeaderAfterScroll("expanded", 30)).toBe("expanded");
    expect(reviewHeaderAfterScroll("expanded", 65)).toBe("collapsed");
    expect(reviewHeaderAfterScroll("collapsed", 30)).toBe("collapsed");
    expect(reviewHeaderAfterScroll("collapsed", 0)).toBe("expanded");
  });

  it("keeps an explicitly restored header visible until the reader returns to the top", () => {
    expect(reviewHeaderAfterScroll("pinned", 200)).toBe("pinned");
    expect(reviewHeaderAfterScroll("pinned", 0)).toBe("expanded");
  });
});
