import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render as rtlRender,
  screen,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { SessionConversationView } from "@/features/sessions/SessionConversationView";
import type { SessionTurn } from "@/features/sessions/store";

const { copyText } = vi.hoisted(() => ({ copyText: vi.fn() }));
vi.mock("@/lib/clipboard", () => ({ copyText }));
vi.mock("@/features/sessions/useOpenFile", () => ({
  useOpenFile: () => vi.fn(),
}));

function render(ui: ReactNode) {
  const client = new QueryClient();
  return rtlRender(ui, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}

const turn: SessionTurn = {
  prompt: "Review this change.\nKeep line breaks.",
  followUps: [{ id: "follow", prompt: "Also check tests." }],
  narration: "Use `git status`.\n\nNo problems.",
  status: "done",
  statusText: "",
  segments: [
    { type: "text", text: "Use `git status`." },
    { type: "tool", tool: "run", target: "git diff" },
    { type: "text", text: "No problems." },
  ],
  commitHash: null,
  costUsd: null,
  error: null,
};

describe("MR chat message actions", () => {
  it("copies each sent message and only the AI reply text", () => {
    copyText.mockClear();
    const { container } = render(
      <SessionConversationView
        turns={[turn]}
        baseDir="/repo"
        readOnly
        copyMessages
        footer={null}
      />,
    );
    const scoped = within(container);
    for (const button of scoped.getAllByRole("button", {
      name: "Copy message",
    })) {
      fireEvent.click(button);
    }
    fireEvent.click(scoped.getByRole("button", { name: "Copy response" }));
    expect(copyText.mock.calls.map(([text]) => text)).toEqual([
      turn.prompt,
      turn.followUps?.[0].prompt,
      turn.narration,
    ]);
  });

  it("omits the AI copy action until there is text and leaves copy off elsewhere", () => {
    const { rerender } = render(
      <SessionConversationView
        turns={[{ ...turn, narration: "", segments: [], status: "running" }]}
        baseDir="/repo"
        copyMessages
        footer={null}
      />,
    );
    expect(screen.queryByRole("button", { name: "Copy response" })).toBeNull();
    rerender(
      <SessionConversationView turns={[turn]} baseDir="/repo" footer={null} />,
    );
    expect(screen.queryByRole("button", { name: /^Copy/ })).toBeNull();
  });
});
