// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommitBox } from "@/features/commit/CommitBox";
import { useUiStore } from "@/lib/stores/ui";

const scenario = vi.hoisted(() => ({
  amend: false,
  doCommit: vi.fn(),
  openCommitDialog: vi.fn(),
}));
vi.mock("@/features/commit/useCommitSubmit", async () => {
  const { useState } = await import("react");
  return {
    useCommitSubmit: () => {
      const [title, setCommitTitle] = useState("");
      const [body, setCommitBody] = useState("");
      return {
        title,
        body,
        coAuthors: [],
        setCommitTitle,
        setCommitBody,
        amending: scenario.amend,
        stagedCount: 2,
        canCommit: true,
        commitLabel: "Commit (2) to main",
        doCommit: scenario.doCommit,
      };
    },
  };
});
vi.mock("@/features/commit/CoAuthorPicker", () => ({
  CoAuthorPicker: () => <span>Co-authors</span>,
}));
vi.mock("@/lib/hotkeys/hotkeys", () => ({
  useEffectiveBindings: () => new Map(),
}));
vi.mock("@/lib/hotkeys/useGenerateChord", () => ({
  useGenerateChordHint: () => "",
}));

afterEach(() => {
  cleanup();
  scenario.amend = false;
  vi.clearAllMocks();
  useUiStore.setState(useUiStore.getInitialState(), true);
});

describe("Commit form disclosure", () => {
  it("starts compact and never commits just by expanding", async () => {
    const user = userEvent.setup();
    render(<CommitBox repoPath="/demo/repo" />);
    const disclosure = screen.getByRole("button", {
      name: /^Commit 2 staged files/i,
    });
    expect(disclosure).toHaveAttribute("aria-expanded", "false");
    expect(disclosure).toHaveTextContent("2 staged files");
    expect(screen.queryByPlaceholderText("Commit title")).toBeNull();
    await user.click(disclosure);
    expect(disclosure).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByPlaceholderText("Commit title")).toBeVisible();
    expect(scenario.doCommit).not.toHaveBeenCalled();
  });

  it("keeps the draft when collapsed and starts closed in a different worktree", async () => {
    const user = userEvent.setup();
    const view = render(<CommitBox repoPath="/demo/a" />);
    const disclosure = () =>
      screen.getByRole("button", { name: /^Commit 2 staged files/i });
    await user.click(disclosure());
    await user.type(
      screen.getByPlaceholderText("Commit title"),
      "A real draft",
    );
    await user.click(disclosure());
    expect(disclosure()).toHaveTextContent("Commit draft");
    await user.click(disclosure());
    expect(screen.getByPlaceholderText("Commit title")).toHaveValue(
      "A real draft",
    );
    view.rerender(<CommitBox repoPath="/demo/b" />);
    expect(disclosure()).toHaveAttribute("aria-expanded", "false");
  });

  it("can open the full commit dialog without expanding the inline form", async () => {
    const user = userEvent.setup();
    useUiStore.setState({ openCommitDialog: scenario.openCommitDialog });
    render(<CommitBox repoPath="/demo/repo" />);
    await user.click(
      screen.getByRole("button", { name: "Open commit dialog" }),
    );
    expect(scenario.openCommitDialog).toHaveBeenCalledOnce();
    expect(scenario.doCommit).not.toHaveBeenCalled();
    expect(screen.queryByPlaceholderText("Commit title")).toBeNull();
  });
});
