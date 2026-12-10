import { type ReactNode, useLayoutEffect, useRef } from "react";
import { getReviewScroll, saveReviewScroll } from "./bridge";

const selector =
  '[data-slot="scroll-area-viewport"], [data-mr-review-scroller]';

function namedViewports(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>(selector))
    .filter(
      (el) =>
        el.getClientRects().length > 0 &&
        !el.parentElement?.closest("[data-mr-review-flow]"),
    )
    .map(
      (el, index) =>
        [
          el.hasAttribute("data-mr-review-scroller")
            ? "diff"
            : el.closest("[data-mr-discussion-scroll]")
              ? "discussion"
              : `pane-${index}`,
          el,
        ] as const,
    );
}

/** Capture actual scroll panes, not the window/document scroll position. */
export function ReviewScrollScope({
  id,
  children,
}: {
  id: string | null;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || !id) return;
    const saved = getReviewScroll(id);
    const pending = new Set(Object.keys(saved));
    const restore = () => {
      for (const [slot, el] of namedViewports(root)) {
        if (!pending.has(slot)) continue;
        const pos = saved[slot];
        if (
          el.scrollHeight - el.clientHeight + 1 >= pos.top &&
          el.scrollWidth - el.clientWidth + 1 >= pos.left
        ) {
          el.scrollTop = pos.top;
          el.scrollLeft = pos.left;
          pending.delete(slot);
        }
      }
    };
    const onScroll = (event: Event) => {
      for (const [slot, el] of namedViewports(root)) {
        if (event.target === el && !pending.has(slot)) {
          saveReviewScroll(id, slot, {
            top: el.scrollTop,
            left: el.scrollLeft,
          });
        }
      }
    };
    const observer = new MutationObserver(restore);
    const stop = () => {
      pending.clear();
      observer.disconnect();
    };
    observer.observe(root, { subtree: true, childList: true });
    restore();
    const timer = setTimeout(stop, 8000);
    root.addEventListener("scroll", onScroll, true);
    root.addEventListener("pointerdown", stop, true);
    root.addEventListener("wheel", stop, true);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
      root.removeEventListener("scroll", onScroll, true);
      root.removeEventListener("pointerdown", stop, true);
      root.removeEventListener("wheel", stop, true);
    };
  }, [id]);

  return (
    <div ref={ref} className="flex min-h-0 flex-1 flex-col">
      {children}
    </div>
  );
}
