import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useCloseReviewTabAction } from "@/lib/hotkeys/close-review-tab";
import { dispatchAction, useHotkeysListener } from "@/lib/hotkeys/hotkeys";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";

function Host({
  close,
  modalOpen = false,
}: {
  close: (() => void) | null;
  modalOpen?: boolean;
}) {
  useHotkeysListener();
  useCloseReviewTabAction(close, !modalOpen);
  return <textarea aria-label="Review draft" />;
}

function setup(
  close: (() => void) | null,
  hotkeys: Record<string, string | null> = {},
) {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity } },
  });
  client.setQueryData(settingsKeys.settings, { ...DEFAULT_SETTINGS, hotkeys });
  const app = (onClose: (() => void) | null, modalOpen?: boolean) => (
    <QueryClientProvider client={client}>
      <Host close={onClose} modalOpen={modalOpen} />
    </QueryClientProvider>
  );
  const view = render(app(close));
  return {
    draft: view.getByLabelText("Review draft"),
    update: (onClose: (() => void) | null, modalOpen?: boolean) =>
      view.rerender(app(onClose, modalOpen)),
  };
}

function press(target: EventTarget, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", {
    key: "w",
    code: "KeyW",
    bubbles: true,
    cancelable: true,
    ...init,
  });
  act(() => void target.dispatchEvent(event));
  return event;
}

describe("Close Review tab shortcut", () => {
  it.each([{ metaKey: true }, { ctrlKey: true }])(
    "closes the selected Review with %o, even from its draft editor",
    (modifier) => {
      const close = vi.fn();
      const { draft } = setup(close);
      draft.focus();
      expect(press(draft, modifier).defaultPrevented).toBe(true);
      expect(close).toHaveBeenCalledTimes(1);
    },
  );

  it("consumes the chord without closing My Works or Repositories", () => {
    setup(null);
    expect(press(window, { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(dispatchAction("work-close-review")).toBe(false);
  });

  it("never closes a second Review on key repeat or while a dialog is open", () => {
    const close = vi.fn();
    const { update } = setup(close);
    press(window, { ctrlKey: true });
    const closeNext = vi.fn();
    update(closeNext);
    expect(
      press(window, { ctrlKey: true, repeat: true }).defaultPrevented,
    ).toBe(true);
    expect(closeNext).not.toHaveBeenCalled();
    update(closeNext, true);
    expect(press(window, { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(closeNext).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("honors the configured replacement instead of the default chord", () => {
    const close = vi.fn();
    setup(close, { "work-close-review": "mod+shift+w" });
    expect(press(window, { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(close).not.toHaveBeenCalled();
    expect(
      press(window, { ctrlKey: true, shiftKey: true }).defaultPrevented,
    ).toBe(true);
    expect(close).toHaveBeenCalledTimes(1);
  });
});
