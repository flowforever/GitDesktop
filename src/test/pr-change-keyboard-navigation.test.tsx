import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useRef, useState } from "react";
import { expect, it, vi } from "vitest";
import { useReportPaneSettled } from "@/features/diff/diff-pane-hold";
import { PrChangesNav } from "@/features/pulls/PrChangesNav";
import { PrContinuousFiles } from "@/features/pulls/PrContinuousFiles";

const files = [
  { path: "first.ts" },
  { path: "preview.ts", temporary: true },
  { path: "last.ts" },
];

function PendingFile() {
  useReportPaneSettled(false);
  return null;
}

function mount(follow: boolean, startsLoading = false) {
  const onFile = vi.fn();
  function Fixture({ loadingLast }: { loadingLast: boolean }) {
    const [active, setActive] = useState(files[0].path);
    const content = useRef<HTMLDivElement>(null);
    return (
      <PrContinuousFiles
        rows={files}
        active={active}
        follow={follow}
        enabled
        jump={null}
        scrollRef={content}
        onVisible={(path) => {
          onFile(path);
          setActive(path);
        }}
        onClosePreview={() => undefined}
        renderHeaderActions={(row, scrollToChange, keyboard) => (
          <PrChangesNav
            key={row.path}
            contentRef={content}
            disabled={false}
            path={row.path}
            scrollToChange={scrollToChange}
            keyboard={keyboard}
          />
        )}
        renderFile={(row) =>
          loadingLast && row.path === "last.ts" ? (
            <PendingFile />
          ) : (
            <>
              <button type="button">File action {row.path}</button>
              <input aria-label={`Comment on ${row.path}`} />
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
            </>
          )
        }
      />
    );
  }
  const client = new QueryClient();
  const children = (loadingLast: boolean) => (
    <QueryClientProvider client={client}>
      <Fixture loadingLast={loadingLast} />
    </QueryClientProvider>
  );
  const { rerender } = render(children(startsLoading));
  const pane = screen.getByRole("region", {
    name: follow ? "Continuous file changes" : "File changes",
  });
  Object.defineProperty(pane, "scrollTo", {
    value: vi.fn(({ top }: ScrollToOptions) => {
      pane.scrollTop = top ?? 0;
    }),
  });
  pane.focus();
  const press = (options: KeyboardEventInit = {}) =>
    fireEvent.keyDown(pane, { key: " ", ...options });
  const previous = () =>
    screen.getByRole("button", { name: "Previous change" });
  const next = () => screen.getByRole("button", { name: "Next change" });
  return {
    onFile,
    pane,
    press,
    previous,
    next,
    finishLoading: () => rerender(children(false)),
  };
}

it.each([false, true])(
  "visits each change, then asks before switching files in either direction (fit: %s)",
  async (follow) => {
    const { onFile, pane, press, previous, next } = mount(follow);
    expect(previous()).toHaveAttribute("aria-disabled", "true");
    expect(press()).toBe(false);
    expect(next()).not.toHaveAttribute("aria-disabled", "true");
    press();
    expect(next()).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    press({ repeat: true });
    expect(screen.getByRole("status")).toBeEmptyDOMElement();

    press();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Press Space again for the next file",
    );
    expect(screen.getByRole("status")).toHaveTextContent("last.ts");
    press({ repeat: true });
    expect(onFile).not.toHaveBeenCalled();
    press();
    expect(onFile).toHaveBeenCalledExactlyOnceWith("last.ts");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    await waitFor(() => {
      expect(previous()).toHaveAttribute("aria-disabled", "true");
      expect(next()).not.toHaveAttribute("aria-disabled", "true");
    });

    press({ shiftKey: true });
    expect(screen.getByRole("status")).toHaveTextContent(
      "Press Shift+Space again for the previous file",
    );
    expect(screen.getByRole("status")).toHaveTextContent("first.ts");
    press({ shiftKey: true });
    expect(onFile.mock.calls).toEqual([["last.ts"], ["first.ts"]]);
    await waitFor(() => {
      expect(previous()).not.toHaveAttribute("aria-disabled", "true");
      expect(next()).toHaveAttribute("aria-disabled", "true");
    });
    expect(pane).toHaveFocus();
    press({ shiftKey: true });
    expect(previous()).toHaveAttribute("aria-disabled", "true");
    press({ shiftKey: true });
    press({ shiftKey: true });
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(onFile).toHaveBeenCalledTimes(2);
  },
);

it("leaves controls alone and disarms the pending switch on another action", () => {
  const { onFile, pane, press } = mount(false);
  for (const control of [
    screen.getByRole("button", { name: "File action first.ts" }),
    screen.getByRole("textbox", { name: "Comment on first.ts" }),
  ]) {
    act(() => control.focus());
    expect(control).toHaveFocus();
    expect(fireEvent.keyDown(control, { key: " " })).toBe(true);
    expect(fireEvent.keyDown(control, { key: " ", shiftKey: true })).toBe(true);
  }
  act(() => pane.focus());
  expect(press({ altKey: true })).toBe(true);
  expect(press({ isComposing: true })).toBe(true);
  for (let i = 0; i < 3; i++) press();
  expect(screen.getByRole("status")).toHaveTextContent("last.ts");
  fireEvent.keyDown(pane, { key: "Escape" });
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
  press();
  expect(onFile).not.toHaveBeenCalled();
  fireEvent.wheel(pane, { deltaY: 20 });
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
  press();
  expect(onFile).not.toHaveBeenCalled();
  press({ shiftKey: true });
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
  expect(onFile).not.toHaveBeenCalled();
});

it("keeps a keyboard arrival queued while its file has no loaded changes", async () => {
  const { onFile, pane, press, previous, next, finishLoading } = mount(
    false,
    true,
  );
  for (let i = 0; i < 4; i++) press();
  expect(onFile).toHaveBeenCalledExactlyOnceWith("last.ts");
  press({ shiftKey: true });
  press({ shiftKey: true });
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
  expect(onFile).toHaveBeenCalledTimes(1);
  const scroll = vi.mocked(pane.scrollTo);
  scroll.mockClear();
  finishLoading();
  await waitFor(() => {
    // The arrows can show these states before the queued landing effect.
    expect(scroll).toHaveBeenCalledWith({
      top: 0,
      behavior: "instant",
    });
    expect(previous()).toHaveAttribute("aria-disabled", "true");
    expect(next()).not.toHaveAttribute("aria-disabled", "true");
  });
  press({ shiftKey: true });
  expect(screen.getByRole("status")).toHaveTextContent("first.ts");
});
