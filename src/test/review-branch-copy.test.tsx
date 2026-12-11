import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { ReviewBranchCopy } from "@/features/pulls/ReviewBranchCopy";
import { copyText } from "@/lib/clipboard";

vi.mock("@/lib/clipboard", () => ({ copyText: vi.fn() }));

it("copies the full source and target branch names independently", async () => {
  const user = userEvent.setup();
  const source =
    "feature/checkout-totals/keep-the-full-name-even-when-truncated";
  render(
    <>
      <ReviewBranchCopy branch={source} kind="source" />
      <ReviewBranchCopy branch="main" kind="target" />
    </>,
  );
  await user.click(
    screen.getByRole("button", { name: "Copy source branch name" }),
  );
  await user.tab();
  await user.keyboard("{Enter}");
  expect(copyText).toHaveBeenNthCalledWith(1, source, "Branch name copied");
  expect(copyText).toHaveBeenNthCalledWith(2, "main", "Branch name copied");
});
