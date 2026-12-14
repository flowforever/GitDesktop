import { DiffModeEnum, DiffView } from "@git-diff-view/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DiffColumns } from "@/components/diff-columns";
import { createDiffFile } from "@/features/diff/DiffSurface";
import { focusDiffChange } from "@/features/diff/row-focus";
import { PrChangesNav } from "@/features/pulls/PrChangesNav";

import { stubCanvas } from "./canvas-stub";

beforeEach(stubCanvas);
afterEach(() => vi.restoreAllMocks());

const raw = `diff --git a/fixture.ts b/fixture.ts
--- a/fixture.ts
+++ b/fixture.ts
@@ -1,6 +1,7 @@
 context
-old
+new
 context
-old 2
+new 2
+extra
 context
 context
`;

function Fixture({
  split = false,
  nav = false,
}: {
  split?: boolean;
  nav?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  return (
    <>
      {nav && <PrChangesNav contentRef={host} disabled={false} standalone />}
      <button type="button">Outside</button>
      <div ref={host} tabIndex={0} data-testid="focus-test-scroll">
        <DiffColumns
          mode={split ? "split" : "unified"}
          focusIdentity="fixture.ts"
        >
          <DiffView
            diffFile={createDiffFile("fixture.ts", raw) ?? undefined}
            diffViewMode={split ? DiffModeEnum.Split : DiffModeEnum.Unified}
            diffViewWrap
          />
        </DiffColumns>
      </div>
    </>
  );
}

const marker = (host: HTMLElement) =>
  host.querySelector<HTMLElement>("[data-gd-focus-kind]");
const range = (host: HTMLElement) => [
  ...host.querySelectorAll("[data-gd-focus-range]"),
];
const sign = (cell: Element | null) =>
  cell?.nextElementSibling
    ?.querySelector("[data-operator]")
    ?.getAttribute("data-operator");
const content = (cell: Element | null) => cell?.nextElementSibling?.textContent;
const rowFor = (host: HTMLElement, text: string) =>
  [...host.querySelectorAll<HTMLElement>("tr.diff-line")].find((row) =>
    row.textContent?.includes(text),
  );

function setup(props?: { split?: boolean; nav?: boolean }) {
  const client = new QueryClient({
    defaultOptions: { queries: { enabled: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <Fixture {...props} />
    </QueryClientProvider>,
  );
  return screen.getByTestId("focus-test-scroll");
}

describe("shared diff row focus", () => {
  it("opens at the first change without moving and keeps a unified multi-row stripe on its own run", async () => {
    const host = setup();
    await waitFor(() => expect(sign(marker(host))).toBe("-"));
    expect(content(marker(host))).toMatch(/old/);
    expect(marker(host)).not.toHaveAttribute("data-gd-focus-motion");
    expect(
      marker(host)?.querySelector("[role=tooltip]")?.textContent,
    ).toContain("SpaceNext changeShift+SpacePrevious change");
    expect(range(host)).toHaveLength(0);
    const second = rowFor(host, "old 2");
    if (!second) throw new Error("second change not rendered");
    focusDiffChange(second, true);
    await waitFor(() => expect(range(host)).toHaveLength(3));
    expect(range(host).map(sign)).toEqual(["-", "+", "+"]);
    expect(content(marker(host))).toMatch(/old 2/);
  });

  it("marks only one split side, and clicking the paired old code moves focus without extending a range", async () => {
    const host = setup({ split: true });
    await waitFor(() => expect(marker(host)).toHaveClass("diff-line-new-num"));
    const pair = rowFor(host, "old 2");
    if (!pair) throw new Error("split row not rendered");
    focusDiffChange(pair, true);
    await waitFor(() => expect(range(host)).toHaveLength(2));
    expect(
      range(host).every((cell) => cell.classList.contains("diff-line-new-num")),
    ).toBe(true);
    const oldCode = pair.querySelector(".diff-line-old-content");
    if (!oldCode) throw new Error("old code not rendered");
    fireEvent.click(oldCode);
    expect(marker(host)).toHaveClass("diff-line-old-num");
    expect(marker(host)).toHaveAttribute("data-gd-focus-kind", "click");
    expect(range(host)).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Outside" }));
    expect(marker(host)).toHaveClass("diff-line-old-num");
  });

  it("starts Space navigation after the already focused first change, and the arrow returns to it", async () => {
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = vi.fn();
    try {
      const host = setup({ nav: true });
      await waitFor(() => expect(content(marker(host))).toMatch(/old/));
      fireEvent.keyDown(host, { key: " " });
      await waitFor(() => expect(content(marker(host))).toMatch(/old 2/));
      fireEvent.click(screen.getByRole("button", { name: "Previous change" }));
      await waitFor(() => expect(content(marker(host))).not.toMatch(/old 2/));
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
    }
  });
});
