import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { PrChangesNav } from "@/features/pulls/PrChangesNav";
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

it("in continuous mode draws only the active file until a near-viewport card is observed", () => {
  const files = Array.from({ length: 40 }, (_, i) => ({ path: String(i) }));
  function Fixture() {
    const scroll = useRef<HTMLDivElement>(null);
    return (
      <PrContinuousFiles
        rows={files}
        active="0"
        follow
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

it.each([false, true])(
  "keeps the file-header arrows in the current file (fit height: %s)",
  async (follow) => {
    const files = [{ path: "a.ts" }, { path: "b.ts" }, { path: "c.ts" }];
    const onVisible = vi.fn();
    function Fixture() {
      const scroll = useRef<HTMLDivElement>(null);
      return (
        <PrContinuousFiles
          rows={files}
          active="b.ts"
          follow={follow}
          enabled
          jump={null}
          scrollRef={scroll}
          onVisible={onVisible}
          onClosePreview={noOp}
          renderHeaderActions={(row, scrollToChange) => (
            <PrChangesNav
              contentRef={scroll}
              disabled={false}
              path={row.path}
              scrollToChange={scrollToChange}
            />
          )}
          renderFile={() => (
            <table>
              <tbody>
                {[1, 5].map((line) => (
                  <tr
                    key={line}
                    className="diff-line"
                    data-line={line}
                    data-state="diff"
                  >
                    <td data-line-new-num={line} />
                    <td>
                      <span
                        className="diff-line-content-operator"
                        data-operator="+"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        />
      );
    }
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <Fixture />
      </QueryClientProvider>,
    );
    const pane = screen.getByRole("region", {
      name: follow ? "Continuous file changes" : "File changes",
    });
    const card = container.querySelector('[data-review-flow-path="b.ts"]');
    if (!card) throw new Error("Missing active file");
    const coords = [0, 410, 845];
    Object.defineProperties(pane, {
      clientHeight: { value: 400 },
      scrollHeight: { value: 900 },
    });
    pane.scrollTop = 450;
    Array.from(pane.children).forEach((node, index) => {
      vi.spyOn(node, "getBoundingClientRect").mockImplementation(
        () => new DOMRect(0, coords[index] - pane.scrollTop, 500, 400),
      );
    });
    const lines = card.querySelectorAll("tr");
    lines.forEach((row, index) => {
      vi.spyOn(row, "getBoundingClientRect").mockImplementation(
        () =>
          new DOMRect(0, (index === 0 ? 455 : 830) - pane.scrollTop, 500, 18),
      );
    });
    const scrollTo = vi.fn(({ top }: ScrollToOptions) => {
      pane.scrollTop = Math.min(500, top ?? 0);
      fireEvent.scroll(pane);
    });
    Object.defineProperty(pane, "scrollTo", { value: scrollTo });

    const next = screen.getByRole("button", { name: "Next change" });
    const previous = screen.getByRole("button", { name: "Previous change" });
    await waitFor(() =>
      expect(next).not.toHaveAttribute("aria-disabled", "true"),
    );
    fireEvent.click(next);
    // Centering the first change would put the previous file at the top.
    expect(scrollTo).toHaveBeenLastCalledWith({
      top: follow ? 406 : 264,
      behavior: "instant",
    });
    fireEvent.click(next);
    expect(pane.scrollTop).toBe(500);
    expect(next).toHaveAttribute("aria-disabled", "true");
    await act(
      async () =>
        new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );
    // Reaching the scroll limit programmatically doesn't select the short last file.
    expect(onVisible).not.toHaveBeenCalled();

    fireEvent.click(previous);
    expect(scrollTo).toHaveBeenLastCalledWith({
      top: follow ? 406 : 264,
      behavior: "instant",
    });
    expect(previous).toHaveAttribute("aria-disabled", "true");
    fireEvent.wheel(pane);
    pane.scrollTop = 500;
    fireEvent.scroll(pane);
    if (follow)
      await waitFor(() => expect(onVisible).toHaveBeenLastCalledWith("c.ts"));
    else expect(onVisible).not.toHaveBeenCalled();
  },
);

it("only paints the active file and pages after continued wheel input, not on reaching the edge", () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  try {
    const visit = vi.fn();
    function Fixture() {
      const scroll = useRef<HTMLDivElement>(null);
      const [active, setActive] = useState("b.ts");
      return (
        <PrContinuousFiles
          rows={[{ path: "a.ts" }, { path: "b.ts" }, { path: "c.ts" }]}
          active={active}
          follow={false}
          enabled
          jump={null}
          scrollRef={scroll}
          onVisible={(path) => {
            visit(path);
            setActive(path);
          }}
          onClosePreview={noOp}
          renderFile={(row) => <p>Body {row.path}</p>}
        />
      );
    }
    const { unmount } = render(<Fixture />);
    const pane = screen.getByRole("region", { name: "File changes" });
    Object.defineProperties(pane, {
      clientHeight: { value: 400 },
      scrollHeight: { value: 900, configurable: true },
    });
    expect(pane.querySelectorAll("[data-review-flow-path]")).toHaveLength(1);
    const wheel = (deltaY: number, target: Element = pane) =>
      fireEvent.wheel(target, { deltaY });
    const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
    pane.scrollTop = 450;
    wheel(22);
    pane.scrollTop = 500;
    fireEvent.scroll(pane);
    for (const delta of [
      12, 11, 12, 10, 11, 12, 11, 12, 10, 11, 12, 10, 11, 12,
    ]) {
      wheel(delta);
      wait(16);
    }
    expect(screen.queryByText("Next file")).toBeNull();
    expect(visit).not.toHaveBeenCalled();
    wait(88);
    wheel(44);
    expect(screen.queryByText("Next file")).toBeNull();
    wait(40);
    wheel(44);
    expect(screen.getByText("Next file")).toBeVisible();
    const sheet = pane.closest<HTMLElement>(".review-paged-sheet");
    const animate = vi.fn((_frames: Keyframe[]) => ({
      cancel: vi.fn(),
      onfinish: null,
    }));
    if (!sheet) throw new Error("Missing file viewer");
    Object.defineProperty(sheet, "animate", { value: animate });
    expect(sheet).toHaveAttribute("data-edge-pulling");
    expect(sheet).toContainElement(
      screen.getByText("Next file").closest(".review-file-edge-cue"),
    );
    expect(sheet?.querySelector("[data-review-file-header]")).toBeVisible();
    expect(sheet).toHaveStyle("--review-edge-translation: 0 -20px");
    wheel(-0.5);
    fireEvent.wheel(pane, { deltaX: 6, deltaY: 1 });
    expect(sheet).toHaveStyle("--review-edge-translation: 0 -20px");
    expect(screen.getByText("Next file")).toBeVisible();
    wheel(-8);
    expect(sheet).not.toHaveAttribute("data-edge-pulling");
    expect(screen.queryByText("Next file")).toBeNull();
    expect(visit).not.toHaveBeenCalled();
    wait(88);
    wheel(8);
    wait(16);
    wheel(8);
    expect(sheet).toHaveAttribute("data-edge-pulling");
    wait(88);
    expect(sheet).not.toHaveAttribute("data-edge-pulling");
    expect(screen.queryByText("Next file")).toBeNull();
    expect(visit).not.toHaveBeenCalled();
    const gesture = (direction: number, target: Element = pane) => {
      for (const delta of [5, 8, 6, 9, 7, 8, 6, 9, 6, 8, 7, 8, 9, 6]) {
        wheel(direction * delta, target);
        wait(16);
      }
    };
    // An inactive tab can have an inline draft without blocking this file.
    const otherTabDraft = document.createElement("div");
    otherTabDraft.dataset.diffLineWidget = "layout";
    document.body.append(otherTabDraft);
    try {
      gesture(1);
    } finally {
      otherTabDraft.remove();
    }
    expect(visit).toHaveBeenCalledExactlyOnceWith("c.ts");
    expect(screen.getByText("Body c.ts")).toBeVisible();
    expect(animate.mock.calls[0]?.[0]).toEqual([
      { translate: "0 20px" },
      { translate: "none" },
    ]);
    expect(screen.queryByText("Body b.ts")).toBeNull();
    expect(pane.scrollTop).toBe(0);
    wait(88);
    gesture(-1);
    expect(visit.mock.calls).toEqual([["c.ts"], ["b.ts"]]);
    expect(screen.getByText("Body b.ts")).toBeVisible();
    expect(animate.mock.calls[1]?.[0]).toEqual([
      { translate: "0 -20px" },
      { translate: "none" },
    ]);
    expect(pane.scrollTop).toBe(500);

    // Short files have no internal scroll area. Test their empty viewport,
    // noisy input just after landing, and reversing at the end of the list.
    const viewport = pane.parentElement;
    if (!viewport) throw new Error("Missing code viewport");
    Object.defineProperty(pane, "scrollHeight", { value: 400 });
    pane.scrollTop = -4;
    wait(88);
    visit.mockClear();
    gesture(1, viewport);
    expect(visit).toHaveBeenCalledExactlyOnceWith("c.ts");
    expect(pane.scrollTop).toBe(0);
    wheel(-8, viewport);
    expect(visit).toHaveBeenCalledTimes(1);
    wait(88);
    gesture(1, viewport);
    expect(visit).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Next file")).toBeNull();
    gesture(-1, viewport);
    expect(visit.mock.calls).toEqual([["c.ts"], ["b.ts"]]);
    expect(pane.scrollTop).toBe(0);

    Object.defineProperty(pane, "scrollHeight", {
      get: () =>
        pane
          .querySelector("[data-flow-current]")
          ?.getAttribute("data-review-flow-path") === "b.ts"
          ? 400
          : 402,
    });
    wait(88);
    gesture(1, viewport);
    expect(visit).toHaveBeenLastCalledWith("c.ts");
    wait(88);
    gesture(-1);
    expect(visit).toHaveBeenLastCalledWith("b.ts");
    const visitsAfterLanding = visit.mock.calls.length;
    gesture(-1, viewport);
    expect(visit).toHaveBeenCalledTimes(visitsAfterLanding);
    wait(88);
    gesture(-1, viewport);
    expect(visit).toHaveBeenLastCalledWith("a.ts");
    expect(pane.scrollTop).toBe(2);
    unmount();
  } finally {
    vi.useRealTimers();
  }
});
