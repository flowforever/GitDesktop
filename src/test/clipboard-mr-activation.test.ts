import { describe, expect, it, vi } from "vitest";
import { clipboardMrActivation } from "@/features/mywork/clipboard-mr-activation";

const url = "https://git.test/team/repo/-/merge_requests/14";
const nextUrl = "https://git.test/team/repo/-/merge_requests/15";

describe("clipboard MR activation", () => {
  it("checks on startup and refocus without reopening unchanged clipboard text", async () => {
    const read = vi
      .fn<() => Promise<string | null>>()
      .mockResolvedValueOnce(url)
      .mockResolvedValueOnce(url)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(nextUrl)
      .mockResolvedValueOnce(url);
    const open = vi.fn<
      (
        url: string,
        current: () => boolean,
        focused: () => boolean,
      ) => Promise<void>
    >(async () => undefined);
    const app = clipboardMrActivation({ read, open, guard: () => () => true });
    app.focus(false);
    expect(read).not.toHaveBeenCalled();
    app.focus(true);
    app.focus(true);
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    expect(open.mock.calls[0]).toEqual([
      url,
      expect.any(Function),
      expect.any(Function),
    ]);
    for (let count = 2; count <= 5; count++) {
      app.focus(false);
      app.focus(true);
      await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(count));
    }
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(3));
    expect(open.mock.calls.map((call) => call[0])).toEqual([url, nextUrl, url]);
    app.dispose();
    app.focus(true);
    expect(read).toHaveBeenCalledTimes(5);
  });

  it("ignores denied clipboard reads and invalidates slower work on blur", async () => {
    let settle: (value: string | null) => void = () => undefined;
    const oldRead = new Promise<string | null>((resolve) => {
      settle = resolve;
    });
    const read = vi
      .fn<() => Promise<string | null>>()
      .mockRejectedValueOnce(new Error("Clipboard unavailable"))
      .mockReturnValueOnce(oldRead)
      .mockResolvedValueOnce(nextUrl);
    const open = vi.fn<
      (
        url: string,
        current: () => boolean,
        focused: () => boolean,
      ) => Promise<void>
    >(async () => undefined);
    const app = clipboardMrActivation({ read, open, guard: () => () => true });
    app.focus(true);
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    expect(open).not.toHaveBeenCalled();
    app.focus(false);
    app.focus(true);
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    app.focus(false);
    app.focus(true);
    settle(url);
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    expect(open.mock.calls[0]).toEqual([
      nextUrl,
      expect.any(Function),
      expect.any(Function),
    ]);
  });

  it("does not read while a modal is open or navigate over a newer interaction", async () => {
    let allowed = false;
    let interact = 0;
    const read = vi.fn(async () => {
      interact++;
      return url;
    });
    const open = vi.fn<
      (
        url: string,
        current: () => boolean,
        focused: () => boolean,
      ) => Promise<void>
    >(async () => undefined);
    const app = clipboardMrActivation({
      read,
      open,
      guard: () => {
        const epoch = interact;
        return () => allowed && epoch === interact;
      },
    });
    app.focus(true);
    expect(read).not.toHaveBeenCalled();
    allowed = true;
    app.focus(false);
    app.focus(true);
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    expect(open).not.toHaveBeenCalled();
  });
});
