// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  rememberDetachedReview,
  useDetachedReviews,
} from "@/features/review-windows/bridge";
import {
  listenForDetachedNavigation,
  navigateDetachedOwner,
  REVIEW_NAVIGATION_TIMEOUT,
} from "@/features/review-windows/navigation-handoff";
import { applyDetachedReviewDestination } from "@/features/review-windows/useReviewWindows";
import { useUiStore } from "@/lib/stores/ui";
import { documentId, type MrDocument } from "@/lib/stores/work-documents";

const bus = vi.hoisted(() => {
  type Listener = (event: { payload: unknown }) => void;
  type Target = { label: string };
  const listeners = new Map<string, Set<Listener>>();
  const key = (target: Target, event: string) => `${target.label}:${event}`;
  const invoke = vi.fn(
    async (_command: string, _args: unknown) => undefined as void,
  );
  return {
    listeners,
    invoke,
    listen: vi.fn(
      async (event: string, cb: Listener, options: { target: Target }) => {
        const id = key(options.target, event);
        const handlers = listeners.get(id) ?? new Set();
        handlers.add(cb);
        listeners.set(id, handlers);
        return () => handlers.delete(cb);
      },
    ),
    emitTo: vi.fn(async (target: Target, event: string, payload: unknown) => {
      for (const cb of listeners.get(key(target, event)) ?? []) cb({ payload });
    }),
  };
});
vi.mock("@tauri-apps/api/event", () => ({
  listen: bus.listen,
  emitTo: bus.emitTo,
}));
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/core")>()),
  isTauri: () => true,
  invoke: bus.invoke,
}));

const originalUi = useUiStore.getState();
const owner = "mr-review-5";
const doc: MrDocument = {
  host: "gitlab.example.test",
  repoFullName: "group/shop",
  number: 42,
  title: "MR",
  repoPath: "/demo/shop",
  repoName: "shop",
  section: "files",
  selectedPath: "src/cart.ts",
};
const docKey = documentId(doc).toLowerCase();
const route = { section: "conversation", reviewId: "review-17" } as const;

beforeEach(() => {
  bus.listeners.clear();
  bus.invoke.mockClear();
  bus.emitTo.mockClear();
  bus.listen.mockClear();
  useDetachedReviews.setState({ labels: {}, dragActive: false });
  useUiStore.setState(originalUi);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("existing detached MR notification route", () => {
  it("focuses the registered owner and waits for its exact applied receipt", async () => {
    rememberDetachedReview(docKey, owner);
    useUiStore.setState({
      view: "mywork",
      repoPath: doc.repoPath,
      workDocuments: { activeId: null, documents: [] },
    });
    const applied = vi.fn();
    const land = vi.fn(() => true);
    await listenForDetachedNavigation(owner, docKey, land);
    let show!: () => void;
    bus.invoke.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          show = resolve;
        }),
    );
    useUiStore.getState().openPr({
      kind: "remote",
      repoPath: doc.repoPath,
      repoName: doc.repoName,
      ref: "42",
      document: doc,
      ...route,
      onApplied: applied,
    });
    await vi.waitFor(() =>
      expect(bus.invoke).toHaveBeenCalledWith("review_window_show", {
        label: owner,
      }),
    );
    expect(land).not.toHaveBeenCalled();
    expect(applied).not.toHaveBeenCalled();
    show();
    await vi.waitFor(() => expect(applied).toHaveBeenCalledTimes(1));
    expect(land).toHaveBeenCalledExactlyOnceWith(route);
    expect(useUiStore.getState().workDocuments.documents).toEqual([]);
    expect(useUiStore.getState().view).toBe("mywork");
    await vi.waitFor(() =>
      expect(
        bus.listeners.get("main:review-window-navigation-applied")?.size,
      ).toBe(0),
    );
  });

  it("ignores a misaddressed receipt and expires without marking read", async () => {
    vi.useFakeTimers();
    const done = navigateDetachedOwner(owner, docKey, route, () => true);
    await vi.advanceTimersByTimeAsync(1);
    const request = bus.emitTo.mock.calls.at(-1)?.[2] as Record<
      string,
      unknown
    >;
    await bus.emitTo({ label: "main" }, "review-window-navigation-applied", {
      ...request,
      ownerLabel: "mr-review-99",
    });
    await bus.emitTo({ label: "main" }, "review-window-navigation-applied", {
      ...request,
      reviewId: "different-review",
    });
    await vi.advanceTimersByTimeAsync(REVIEW_NAVIGATION_TIMEOUT);
    expect(await done).toBe(false);
    expect(
      bus.listeners.get("main:review-window-navigation-applied")?.size,
    ).toBe(0);
  });

  it("does not send a route when native focus failed or the action was retired", async () => {
    bus.invoke.mockRejectedValueOnce(new Error("window closing"));
    expect(await navigateDetachedOwner(owner, docKey, route, () => true)).toBe(
      false,
    );
    expect(bus.emitTo).not.toHaveBeenCalled();
    let current = true;
    bus.invoke.mockImplementationOnce(async () => {
      current = false;
    });
    expect(
      await navigateDetachedOwner(owner, docKey, route, () => current),
    ).toBe(false);
    expect(bus.emitTo).not.toHaveBeenCalled();
  });

  it("applies both hints atomically to the focused detached Review without replacing its document", () => {
    const current = { documents: [doc], activeId: documentId(doc) };
    useUiStore.setState({
      view: "repo",
      repoTab: "pulls",
      repoPath: doc.repoPath,
      selectedPr: { kind: "remote", id: "42" },
      pendingPrSection: "files",
      pendingReviewId: null,
      workDocuments: current,
    });
    const listener = vi.fn();
    const off = useUiStore.subscribe(listener);
    try {
      expect(applyDetachedReviewDestination("another MR", route)).toBe(false);
      expect(listener).not.toHaveBeenCalled();
      expect(applyDetachedReviewDestination(documentId(doc), route)).toBe(true);
      expect(listener).toHaveBeenCalledTimes(1);
      const next = useUiStore.getState();
      expect(next.pendingPrSection).toBe("conversation");
      expect(next.pendingReviewId).toBe("review-17");
      expect(next.workDocuments).toBe(current);
      expect(next.workDocuments.documents[0].selectedPath).toBe("src/cart.ts");
    } finally {
      off();
    }
  });

  it("ignores an obsolete receipt even if the owner applied a route", async () => {
    let current = true;
    const land = vi.fn(() => {
      current = false;
      return true;
    });
    await listenForDetachedNavigation(owner, docKey, land);
    expect(
      await navigateDetachedOwner(owner, docKey, route, () => current),
    ).toBe(false);
    expect(land).toHaveBeenCalledExactlyOnceWith(route);
  });

  it("refuses a wrong document or expired request without acknowledging it", async () => {
    const land = vi.fn(() => true);
    await listenForDetachedNavigation(owner, docKey, land);
    const request = {
      ...route,
      ownerLabel: owner,
      documentKey: docKey,
      validUntil: Date.now() + 1000,
      requestId: "request",
    };
    await bus.emitTo({ label: owner }, "review-window-navigate", {
      ...request,
      documentKey: "somebody else",
    });
    await bus.emitTo({ label: owner }, "review-window-navigate", {
      ...request,
      validUntil: Date.now() - 1,
    });
    expect(bus.emitTo.mock.calls.map((call) => call[1])).not.toContain(
      "review-window-navigation-applied",
    );
    expect(land).not.toHaveBeenCalled();
  });
});
