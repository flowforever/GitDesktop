import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useRef } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
  continuousFileRows,
  PrContinuousFiles,
  usePrFollowFileContent,
} from "@/features/pulls/PrContinuousFiles";

const noOp = () => undefined;

afterEach(() => {
  cleanup();
  localStorage.removeItem("gitdesktop.review.follow-file-content");
});

it("inserts non-changes without mutating the MR file list or duplicating a change", () => {
  const changes = [{ path: "a.ts" }, { path: "z.ts" }];
  const result = continuousFileRows(changes, new Set(["extra.ts", "a.ts"]));
  expect(result).toEqual([
    { path: "a.ts" },
    { path: "extra.ts", temporary: true },
    { path: "z.ts" },
  ]);
  expect(changes).toHaveLength(2);
});

it("draws only the active file until a near-viewport card is observed", () => {
  const files = Array.from({ length: 40 }, (_, i) => ({ path: String(i) }));
  function Fixture() {
    const scroll = useRef<HTMLDivElement>(null);
    return (
      <PrContinuousFiles
        rows={files}
        active="0"
        follow={false}
        enabled
        jump={null}
        scrollRef={scroll}
        onVisible={noOp}
        onClosePreview={noOp}
        renderFile={(row) => <p>Body {row.path}</p>}
      />
    );
  }
  const { container } = render(<Fixture />);
  expect(container.querySelectorAll("[data-review-flow-path]")).toHaveLength(
    40,
  );
  expect(
    container.querySelectorAll('[data-review-flow-body="true"]'),
  ).toHaveLength(1);
  expect(screen.getByText("Body 0")).toBeVisible();
  expect(screen.queryByText("Body 39")).not.toBeInTheDocument();
});

it("defaults to a viewport per file and remembers the content-height choice", () => {
  function Fixture() {
    const [follow, toggle] = usePrFollowFileContent();
    return (
      <button type="button" aria-pressed={follow} onClick={toggle}>
        Height
      </button>
    );
  }
  const { unmount } = render(<Fixture />);
  expect(screen.getByRole("button", { name: "Height" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  act(() => fireEvent.click(screen.getByRole("button", { name: "Height" })));
  unmount();
  render(<Fixture />);
  expect(screen.getByRole("button", { name: "Height" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

it("selects a short final card at the bottom and returns to the sticky threshold when scrolling up", async () => {
  const files = [
    { path: "first.ts" },
    { path: "middle.ts" },
    { path: "last.ts" },
  ];
  const onVisible = vi.fn();
  function Fixture() {
    const scroll = useRef<HTMLDivElement>(null);
    return (
      <PrContinuousFiles
        rows={files}
        active="middle.ts"
        follow
        enabled
        jump={null}
        scrollRef={scroll}
        onVisible={onVisible}
        onClosePreview={noOp}
        renderFile={() => null}
      />
    );
  }
  render(<Fixture />);
  const pane = screen.getByRole("region", { name: "Continuous file changes" });
  let contentHeight = 1400;
  Object.defineProperties(pane, {
    clientHeight: { value: 700 },
    scrollHeight: { get: () => contentHeight },
  });
  const tops = [-500, 120, 580];
  Array.from(pane.children).forEach((card, index) => {
    vi.spyOn(card, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(0, tops[index], 500, 100),
    );
  });
  pane.scrollTop = 699.5;
  fireEvent.scroll(pane);
  await waitFor(() => expect(onVisible).toHaveBeenLastCalledWith("last.ts"));

  pane.scrollTop = 515;
  fireEvent.scroll(pane);
  await waitFor(() => expect(onVisible).toHaveBeenLastCalledWith("first.ts"));

  onVisible.mockClear();
  contentHeight = 700;
  pane.scrollTop = 0;
  const afterScrollFrame = new Promise<void>((resolve) => {
    fireEvent.scroll(pane);
    requestAnimationFrame(() => resolve());
  });
  await act(async () => afterScrollFrame);
  expect(onVisible).not.toHaveBeenCalled();
});
