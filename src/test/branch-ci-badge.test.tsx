import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { BranchCiBadge } from "@/features/actions/BranchCiBadge";
import { useUiStore } from "@/lib/stores/ui";

const { fixture } = vi.hoisted(() => ({
  fixture: { status: "in_progress", conclusion: "" },
}));

vi.mock("@/lib/git/queries", () => ({
  useForgeStatus: () => ({ data: { provider: "gitlab" } }),
  forgeFeatureReady: () => true,
}));
vi.mock("@/lib/github/actions", () => ({
  isRunActive: () => true,
  latestRunMode: () => "passive",
  useLatestRun: () => ({
    data: { id: 123, ...fixture },
    isPlaceholderData: false,
  }),
}));
vi.mock("@/features/actions/useRunNotifications", () => ({
  useBranchOnRemote: () => true,
  useRunNotifyBranch: () => "master",
  useRunNotifyEnabled: () => false,
}));

describe("branch CI status tooltip", () => {
  afterEach(() =>
    useUiStore.setState({ repoTab: "changes", selectedRunId: null }),
  );

  it.each([
    ["in_progress", "", "In progress", "keyboard focus"],
    ["completed", "failure", "Failed", "pointer hover"],
  ])(
    "shows %s with %s (%s) on %s",
    async (status, conclusion, label, input) => {
      fixture.status = status;
      fixture.conclusion = conclusion;
      const user = userEvent.setup();
      render(
        <TooltipProvider>
          <BranchCiBadge repoPath="/demo" />
        </TooltipProvider>,
      );
      const badge = screen.getByRole("button", { name: `Pipeline: ${label}` });
      expect(badge).not.toHaveAttribute("title");
      expect(badge).not.toHaveAttribute("aria-describedby");
      if (input === "keyboard focus") {
        await user.tab();
        expect(badge).toHaveFocus();
      } else {
        await user.hover(badge);
      }
      const tip = await screen.findByRole("tooltip");
      const description = `Pipeline: ${label} · View in Actions`;
      expect(tip).toHaveTextContent(description);
      expect(badge).toHaveAttribute("aria-describedby", tip.id);
      expect(badge).toHaveAccessibleDescription(description);
      await user.keyboard("{Escape}");
      expect(badge).not.toHaveAttribute("aria-describedby");
      await user.click(badge);
      expect(useUiStore.getState().repoTab).toBe("actions");
      expect(useUiStore.getState().selectedRunId).toBe(123);
    },
  );
});
