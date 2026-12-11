// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadReleaseHistory } from "@/features/updates/release-history";

const nativeFetch = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true }));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: nativeFetch }));

function hangUntilAborted() {
  const hangingFetch = vi.fn(
    (_: string, { signal }: { signal: AbortSignal }) =>
      new Promise<Response>((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
      }),
  );
  vi.stubGlobal("fetch", hangingFetch);
  return hangingFetch;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  nativeFetch.mockReset();
});

describe("release history time budget", () => {
  it("falls back before the popup deadline when the primary request hangs", async () => {
    vi.useFakeTimers();
    const primaryFetch = hangUntilAborted();
    const tag =
      "https://github.com/flowforever/GitDesktop/releases/tag/fork-v0.15.67";
    nativeFetch.mockResolvedValue(
      new Response(
        `<feed xmlns="http://www.w3.org/2005/Atom"><entry><link rel="alternate" href="${tag}"/><content>Recent notes</content></entry></feed>`,
      ),
    );
    const popup = new AbortController();
    const result = loadReleaseHistory("0.15.66", "0.15.67", popup.signal);
    await vi.advanceTimersByTimeAsync(5_999);
    expect(nativeFetch).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toEqual({
      notes: [{ version: "0.15.67", body: "Recent notes" }],
      recentOnly: true,
    });
    expect(primaryFetch.mock.calls[0]?.[1].signal.aborted).toBe(true);
    expect(popup.signal.aborted).toBe(false);
  });

  it("does not start the fallback when the popup closes", async () => {
    vi.useFakeTimers();
    const primaryFetch = hangUntilAborted();
    const popup = new AbortController();
    const result = loadReleaseHistory("0.15.66", "0.15.67", popup.signal);
    popup.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(primaryFetch.mock.calls[0]?.[1].signal.aborted).toBe(true);
    expect(nativeFetch).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
