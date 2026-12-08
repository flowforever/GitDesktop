// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useActiveAgentEdits } from "@/features/agent-progress/activity";
import { WorkDocumentBar } from "@/features/mywork/WorkDocumentBar";
import { useUiStore } from "@/lib/stores/ui";

vi.mock("@/features/agent-progress/activity", async (original) => ({
  ...(await original<typeof import("@/features/agent-progress/activity")>()),
  useActiveAgentEdits: vi.fn(() => []),
}));

afterEach(() => {
  cleanup();
  useUiStore.setState(useUiStore.getInitialState(), true);
  vi.mocked(useActiveAgentEdits).mockReset();
});

it("counts distinct editing files only on their checkout and keeps compact tabs dot-only", async () => {
  useUiStore
    .getState()
    .openRepo({ root: "/demo/storefront", name: "storefront" });
  useUiStore.getState().openRepo({ root: "/demo/other", name: "other" });
  vi.mocked(useActiveAgentEdits).mockReturnValue([
    {
      provider: "codex",
      sessionId: "s",
      toolUseId: "a",
      worktreePath: "/demo/storefront/",
      paths: ["src/a.ts", "src/b.ts", "src/a.ts"],
      status: "pending",
      timestamp: 1,
    },
    {
      provider: "claude",
      sessionId: "b",
      toolUseId: "b",
      worktreePath: "/demo/storefront",
      paths: ["src/a.ts"],
      status: "pending",
      timestamp: 2,
    },
  ]);
  const view = render(<WorkDocumentBar />);
  const repo = () => screen.getByRole("tab", { name: /^storefront$/ });
  const marker = "[data-agent-tab-activity]";
  expect(repo().querySelector(marker)).toHaveTextContent("2");
  expect(document.querySelectorAll(marker)).toHaveLength(1);

  view.rerender(<WorkDocumentBar vertical collapsed />);
  expect(repo().querySelector(marker)?.textContent).toBe("");
  await act(async () => repo().focus());
  expect(await screen.findByRole("tooltip")).toHaveTextContent(
    "Codex + Claude Code · 2 files being edited",
  );
});
