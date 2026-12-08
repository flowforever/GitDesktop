import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ReviewThreadCard } from "@/features/pulls/ReviewThreads";
import type { ReviewThreadOut } from "@/lib/git/types";

const thread: ReviewThreadOut = {
  id: "thread-1",
  reviewId: "",
  path: "src/example.tsx",
  line: 4,
  startLine: 0,
  side: "new",
  isResolved: false,
  isOutdated: false,
  diffHunk: [
    "@@ -4 +4 @@",
    '-const label = "old";',
    '+const label = "<b>new</b>";',
  ].join("\n"),
  comments: [],
};

function show(overrides: Partial<ReviewThreadOut> = {}) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ReviewThreadCard
        expanded
        onToggleExpand={vi.fn()}
        provider="gitlab"
        thread={{ ...thread, ...overrides }}
        timeline
      />
    </QueryClientProvider>,
  ).container;
}

describe("Conversation code highlighting", () => {
  it("colors anchored TSX excerpts without losing markers or escaping", () => {
    const view = show();
    const tokens = view.querySelectorAll(".gd-code .hljs-keyword");
    expect(Array.from(tokens, (token) => token.textContent)).toEqual([
      "const",
      "const",
    ]);
    expect(view).toHaveTextContent('-const label = "old";');
    expect(view).toHaveTextContent('+const label = "<b>new</b>";');
    expect(view.querySelector(".gd-code b")).toBeNull();
  });

  it("leaves unknown file types as readable plain text", () => {
    const view = show({ path: "example.unknownformat" });
    expect(view.querySelector(".gd-code")).toBeNull();
    expect(view).toHaveTextContent('+const label = "<b>new</b>";');
  });

  it("colors suggested changes and language-tagged Markdown fences", () => {
    const view = show({
      comments: [
        {
          author: "reviewer",
          authorAvatarUrl: "",
          state: "",
          body: [
            "```ts",
            "const context = 1;",
            "```",
            "",
            "```suggestion",
            'const label = "replacement";',
            "```",
          ].join("\n"),
          date: "2026-12-08T00:00:00Z",
          id: "comment-1",
          url: "",
          viewerDidAuthor: false,
          isMinimized: false,
          minimizedReason: "",
          reviewId: "",
        },
      ],
    });
    expect(
      view.querySelector(".markdown-body .hljs-keyword"),
    ).toHaveTextContent("const");
    const strings = view.querySelectorAll(".gd-code .hljs-string");
    expect(Array.from(strings, (token) => token.textContent)).toContain(
      '"replacement"',
    );
  });
});
