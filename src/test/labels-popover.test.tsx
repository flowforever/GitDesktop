import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LabelsPopover } from "@/features/conversations/LabelsPopover";
import type { RepoLabel } from "@/lib/git/types";

const { saveLabelEdit, repoLabels } = vi.hoisted(() => ({
  saveLabelEdit: vi.fn(),
  repoLabels: vi.fn(),
}));
vi.mock("@/lib/git/queries", () => ({
  useRepoLabels: repoLabels,
  useEditPrLabels: () => ({ mutate: saveLabelEdit }),
  usePendingLabelEdit: () => ({ pending: false, paused: false }),
}));

const label = (name: string): RepoLabel => ({
  id: `id:${name}`,
  name,
  color: "a2b3c4",
});
const longLabel = `Long-${"unbroken".repeat(25)}-release`;

beforeEach(() => {
  vi.clearAllMocks();
});

function renderPicker(all: RepoLabel[], applied: RepoLabel[] = []) {
  repoLabels.mockReturnValue({ data: all });
  render(
    <LabelsPopover
      repoPath="/repo"
      enabled
      number={7}
      target="mr"
      labelableId="mr-7"
      labels={applied}
      lens="origin"
      compactChips
      cells
    />,
  );
}

describe("MR Labels picker", () => {
  it("finds a long label at the end of the list without losing checked drafts", async () => {
    const user = userEvent.setup();
    const first = label("Bug");
    const last = label(longLabel);
    renderPicker([
      first,
      ...Array.from({ length: 80 }, (_, i) => label(`Tag ${i}`)),
      last,
    ]);

    await user.click(screen.getByRole("button", { name: "Edit labels" }));
    const popup = await screen.findByRole("dialog", { name: "Labels" });
    const search = within(popup).getByRole("searchbox", {
      name: "Search labels",
    });
    const firstCheckbox = within(popup).getByRole("checkbox", { name: "Bug" });
    await user.click(firstCheckbox);

    await user.type(search, "  RELEASE  ");
    expect(within(popup).queryByRole("checkbox", { name: "Bug" })).toBeNull();
    const lastCheckbox = within(popup).getByRole("checkbox", {
      name: longLabel,
    });
    expect(lastCheckbox.closest(".overflow-y-auto")).not.toBeNull();
    expect(within(popup).getByText(longLabel)).toHaveClass(
      "[overflow-wrap:anywhere]",
    );
    await user.click(lastCheckbox);
    await user.clear(search);
    expect(within(popup).getByRole("checkbox", { name: "Bug" })).toBeChecked();
    expect(
      within(popup).getByRole("checkbox", { name: longLabel }),
    ).toBeChecked();
    expect(saveLabelEdit).not.toHaveBeenCalled();

    await user.keyboard("{Escape}");
    expect(saveLabelEdit).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        addNames: ["Bug", longLabel],
        addIds: [first.id, last.id],
        removeNames: [],
      }),
    );
  });

  it("shows no results and clears the filter on reopening without an edit", async () => {
    const user = userEvent.setup();
    renderPicker([label("Ready")]);
    const trigger = screen.getByRole("button", { name: "Edit labels" });
    await user.click(trigger);
    const search = await screen.findByRole("searchbox", {
      name: "Search labels",
    });
    await waitFor(() => expect(search).toHaveFocus());
    await user.type(search, "nonexistent");
    expect(screen.getByRole("status")).toHaveTextContent(
      "No labels match your search.",
    );
    await user.keyboard("{Escape}");
    expect(saveLabelEdit).not.toHaveBeenCalled();

    await user.click(trigger);
    const reopened = await screen.findByRole("searchbox", {
      name: "Search labels",
    });
    expect(reopened).toHaveValue("");
    await waitFor(() => expect(reopened).toHaveFocus());
    await user.tab();
    const row = screen.getByRole("checkbox", { name: "Ready" });
    expect(row).toHaveFocus();
    await user.keyboard(" ");
    expect(row).toBeChecked();
  });
});
