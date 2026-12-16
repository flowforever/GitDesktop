import { afterEach, describe, expect, it, vi } from "vitest";
import {
  hasReleaseHistoryRange,
  loadReleaseHistory,
} from "@/features/updates/release-history";

function note(version: string, other = {}) {
  return {
    tag_name: `fork-v${version}`,
    draft: false,
    prerelease: false,
    body: `Release ${version}`,
    ...other,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("stable release history", () => {
  it("applies exact version bounds across pages regardless of publication order", async () => {
    const first = Array.from({ length: 49 }, () => note("0.15.4"));
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json([...first, note("0.15.10")]))
      .mockResolvedValueOnce(
        Response.json([
          note("0.15.9"),
          note("0.15.11", { draft: true }),
          note("0.15.11", { prerelease: true }),
          note("0.15.11"),
          note("0.15.10", { body: "duplicate" }),
          note("0.15.12"),
          note("0.15.10", { tag_name: "v0.15.8" }),
        ]),
      );
    vi.stubGlobal("fetch", fetch);
    const signal = new AbortController().signal;
    await expect(
      loadReleaseHistory("0.15.8", "0.15.11", signal),
    ).resolves.toEqual({
      recentOnly: false,
      notes: [
        { version: "0.15.11", body: "Release 0.15.11" },
        { version: "0.15.10", body: "Release 0.15.10" },
        { version: "0.15.9", body: "Release 0.15.9" },
      ],
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    const primarySignal = fetch.mock.calls[0]?.[1].signal;
    expect(primarySignal).toBeInstanceOf(AbortSignal);
    expect(primarySignal).not.toBe(signal);
    expect(fetch).toHaveBeenLastCalledWith(
      "https://api.github.com/repos/flowforever/GitEverything/releases?per_page=50&page=2",
      expect.objectContaining({
        signal: primarySignal,
        credentials: "omit",
        redirect: "error",
      }),
    );
  });

  it("rejects an invalid or non-increasing range before sending a request", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(hasReleaseHistoryRange("0.15.7", "0.15.7")).toBe(false);
    expect(hasReleaseHistoryRange("0.15.7", "0.15.6")).toBe(false);
    await expect(
      loadReleaseHistory("0.15.7", "0.15.8-rc.1", new AbortController().signal),
    ).resolves.toEqual({ notes: [], recentOnly: false });
    expect(fetch).not.toHaveBeenCalled();
  });
});
