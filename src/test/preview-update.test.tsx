// @vitest-environment jsdom
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkDocumentBar } from "@/features/mywork/WorkDocumentBar";
import {
  CheckForUpdates,
  PreviewUpdateNotice,
} from "@/features/updates/PreviewUpdateNotice";

const {
  check,
  getIdentifier,
  invoke,
  isTauri,
  platform,
  showInfo,
  focusChanged,
  httpFetch,
  openUrl,
} = vi.hoisted(() => ({
  check: vi.fn(),
  getIdentifier: vi.fn(),
  isTauri: vi.fn(),
  invoke: vi.fn(),
  platform: { isMac: false },
  showInfo: vi.fn(),
  focusChanged: vi.fn(),
  httpFetch: vi.fn(),
  openUrl: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: httpFetch }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl }));
vi.mock("@tauri-apps/api/app", () => ({ getIdentifier }));
vi.mock("@tauri-apps/api/core", () => ({ invoke, isTauri }));
vi.mock("@tauri-apps/api/window", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/window")>()),
  getCurrentWindow: () => ({ onFocusChanged: focusChanged }),
}));
vi.mock("@/lib/hotkeys/binding", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hotkeys/binding")>()),
  get isMac() {
    return platform.isMac;
  },
}));
vi.mock("@tauri-apps/plugin-updater", () => ({ check }));
vi.mock("@/lib/diagnostics", () => ({ recordDiagnostic: vi.fn() }));
vi.mock("sonner", () => ({ toast: { info: showInfo } }));

function AboutUpdateHarness({ about }: { about: boolean }) {
  return (
    <PreviewUpdateNotice>
      {about ? (
        <section aria-label="About">
          <CheckForUpdates />
        </section>
      ) : (
        <nav aria-label="Work tabs">My Work</nav>
      )}
    </PreviewUpdateNotice>
  );
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.removeItem("giteverything.updater.stable.lastSuccessAt");
  window.localStorage.removeItem(
    "giteverything.updater.stable.checkIntervalHours",
  );
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  platform.isMac = false;
  getIdentifier.mockResolvedValue("com.thebguy.gitdesktop.preview");
});

getIdentifier.mockResolvedValue("com.thebguy.gitdesktop.preview");

describe("signed preview updates", () => {
  it("checks on launch but waits for a click before downloading and installing", async () => {
    isTauri.mockReturnValue(true);
    const downloadAndInstall = vi.fn().mockResolvedValue(undefined);
    const close = vi.fn().mockResolvedValue(undefined);
    check.mockResolvedValue({ version: "1.0.2", downloadAndInstall, close });
    const { unmount } = render(<PreviewUpdateNotice />);
    const install = await screen.findByRole("button", {
      name: "Download update",
    });
    expect(check).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText("GitDesktop Preview 1.0.2 is available."),
    ).toBeVisible();
    expect(downloadAndInstall).not.toHaveBeenCalled();
    await userEvent.setup().click(install);
    expect(await screen.findByText(/Update installed/)).toBeVisible();
    expect(downloadAndInstall).toHaveBeenCalledTimes(1);
    unmount();
    expect(close).toHaveBeenCalledOnce();
  });

  it("requests the verified macOS handoff and guarded quit only after consent", async () => {
    platform.isMac = true;
    isTauri.mockReturnValue(true);
    invoke.mockResolvedValue(true);
    const downloadAndInstall = vi.fn();
    check.mockResolvedValue({
      version: "1.0.5",
      downloadAndInstall,
      close: vi.fn().mockResolvedValue(undefined),
    });
    render(<PreviewUpdateNotice />);
    const open = await screen.findByRole("button", {
      name: "Download update",
    });
    expect(screen.getByText(/not Apple-notarized/)).toBeVisible();
    expect(invoke).not.toHaveBeenCalled();
    await userEvent.setup().click(open);
    expect(invoke).toHaveBeenCalledWith("preview_open_signed_dmg", {
      expectedVersion: "1.0.5",
    });
    expect(downloadAndInstall).not.toHaveBeenCalled();
    expect(showInfo).toHaveBeenCalledWith(
      "Disk image opened. Quitting GitDesktop Preview…",
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText(/Update installed/)).toBeNull();
  });

  it("reports installation errors and lets the user explicitly retry", async () => {
    isTauri.mockReturnValue(true);
    const downloadAndInstall = vi
      .fn()
      .mockRejectedValue(new Error("bad signature"));
    check.mockResolvedValue({
      version: "1.0.2",
      downloadAndInstall,
      close: vi.fn().mockResolvedValue(undefined),
    });
    const user = userEvent.setup();
    render(<PreviewUpdateNotice />);
    await user.click(
      await screen.findByRole("button", { name: "Download update" }),
    );
    expect(await screen.findByText(/could not be installed/)).toBeVisible();
    expect(downloadAndInstall).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(downloadAndInstall).toHaveBeenCalledTimes(2);
  });

  it("dismisses with Later, suppresses the same version on remount, and allows an explicit recheck", async () => {
    isTauri.mockReturnValue(true);
    const close = vi.fn().mockResolvedValue(undefined);
    const downloadAndInstall = vi.fn();
    check.mockImplementation(async () => ({
      version: "1.0.3",
      downloadAndInstall,
      close,
    }));
    const user = userEvent.setup();
    const dialog = () =>
      screen.queryByRole("dialog", { name: "GitDesktop Preview update" });
    const first = render(<AboutUpdateHarness about />);
    const later = await screen.findByRole("button", { name: "Later" });
    await waitFor(() => expect(later).toHaveFocus());
    await user.click(later);
    await waitFor(() => expect(dialog()).toBeNull());
    first.unmount();
    render(<AboutUpdateHarness about />);
    await waitFor(() => expect(check).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(close).toHaveBeenCalledTimes(2));
    expect(dialog()).toBeNull();
    expect(downloadAndInstall).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Check for updates" }));
    const prompt = await screen.findByRole("dialog");
    expect(check).toHaveBeenCalledTimes(3);
    expect(
      within(prompt).getByText("GitDesktop Preview 1.0.3 is available."),
    ).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(dialog()).toBeNull());
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Check for updates" }),
      ).toHaveFocus(),
    );
    expect(downloadAndInstall).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(3);
  });

  it("coalesces repeated manual checks but reports their result", async () => {
    isTauri.mockReturnValue(true);
    check.mockResolvedValueOnce(null);
    let finish = (_: null): void => undefined;
    check.mockImplementationOnce(
      () =>
        new Promise<null>((resolve) => {
          finish = resolve;
        }),
    );
    const user = userEvent.setup();
    render(<AboutUpdateHarness about />);
    const manual = await screen.findByRole("button", {
      name: "Check for updates",
    });
    await user.dblClick(manual);
    expect(check).toHaveBeenCalledTimes(2);
    expect(
      screen.getByRole("button", { name: "Checking for updates…" }),
    ).toBeDisabled();
    await act(async () => finish(null));
    expect(
      await screen.findByText("No preview update is available."),
    ).toBeVisible();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("leaves the macOS app running on open failure, and dismisses into quit guidance if the guard defers exit", async () => {
    platform.isMac = true;
    isTauri.mockReturnValue(true);
    invoke
      .mockRejectedValueOnce(new Error("open failed"))
      .mockResolvedValueOnce(false);
    check.mockResolvedValue({
      version: "1.0.4",
      downloadAndInstall: vi.fn(),
      close: vi.fn().mockResolvedValue(undefined),
    });
    const user = userEvent.setup();
    render(<AboutUpdateHarness about />);
    await user.click(
      await screen.findByRole("button", { name: "Download update" }),
    );
    expect(
      await screen.findByText(/could not be verified or opened/),
    ).toBeVisible();
    expect(screen.queryByText(/Quitting GitDesktop Preview/)).toBeNull();
    expect(screen.getByRole("dialog")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByText(/Quit GitDesktop Preview before replacing/),
    ).toBeVisible();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it("allows only the separate fork stable app in fork stable mode", async () => {
    isTauri.mockReturnValue(true);
    getIdentifier.mockResolvedValueOnce("com.thebguy.gitdesktop.preview");
    const preview = render(<PreviewUpdateNotice forkStable />);
    await waitFor(() => expect(getIdentifier).toHaveBeenCalledOnce());
    expect(check).not.toHaveBeenCalled();
    preview.unmount();

    getIdentifier.mockResolvedValue("io.github.flowforever.gitdesktop");
    check.mockResolvedValue({
      version: "0.15.1",
      downloadAndInstall: vi.fn(),
      close: vi.fn().mockResolvedValue(undefined),
    });
    render(<StableUpdateHarness />);
    expect(
      await screen.findByRole("button", {
        name: "Update available: 0.15.1",
      }),
    ).toBeVisible();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(check).toHaveBeenCalledOnce();
  });

  it("renders no update row outside About and does not re-check on navigation", async () => {
    isTauri.mockReturnValue(true);
    check.mockResolvedValue(null);
    const { rerender } = render(<AboutUpdateHarness about={false} />);
    await waitFor(() => expect(check).toHaveBeenCalledOnce());
    expect(
      screen.queryByRole("button", { name: /Check.*for updates/ }),
    ).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    rerender(<AboutUpdateHarness about />);
    expect(
      within(screen.getByRole("region", { name: "About" })).getByRole(
        "button",
        {
          name: "Check for updates",
        },
      ),
    ).toBeVisible();
    rerender(<AboutUpdateHarness about={false} />);
    rerender(<AboutUpdateHarness about />);
    expect(check).toHaveBeenCalledOnce();
    expect(getIdentifier).toHaveBeenCalledOnce();
  });

  it("does not query or show a manual check when unsigned builds disable updates", () => {
    isTauri.mockReturnValue(true);
    render(
      <PreviewUpdateNotice enabled={false}>
        <CheckForUpdates />
      </PreviewUpdateNotice>,
    );
    expect(isTauri).not.toHaveBeenCalled();
    expect(getIdentifier).not.toHaveBeenCalled();
    expect(check).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: /Check.*for updates/ }),
    ).toBeNull();
  });

  it("never checks in a browser", () => {
    isTauri.mockReturnValue(false);
    render(<PreviewUpdateNotice />);
    expect(check).not.toHaveBeenCalled();
  });

  it("checks the separately identified staging app", async () => {
    isTauri.mockReturnValue(true);
    getIdentifier.mockResolvedValue("com.thebguy.gitdesktop.preview.staging");
    check.mockResolvedValue(null);
    render(<PreviewUpdateNotice />);
    await waitFor(() => expect(check).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("never checks a stable app even when mounted", async () => {
    isTauri.mockReturnValue(true);
    getIdentifier.mockResolvedValue("com.thebguy.gitdesktop");
    render(<AboutUpdateHarness about />);
    await waitFor(() => expect(getIdentifier).toHaveBeenCalledOnce());
    expect(check).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: "Check for updates" }),
    ).toBeNull();
  });

  it("ignores an unavailable feed without showing an install option", async () => {
    isTauri.mockReturnValue(true);
    check.mockRejectedValue(new Error("offline"));
    render(<PreviewUpdateNotice />);
    await waitFor(() => expect(check).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

function StableUpdateHarness() {
  return (
    <PreviewUpdateNotice forkStable>
      <WorkDocumentBar titleBar />
      <CheckForUpdates />
    </PreviewUpdateNotice>
  );
}

function stableCandidate(version: string) {
  return {
    version,
    close: vi.fn().mockResolvedValue(undefined),
    downloadAndInstall: vi.fn().mockResolvedValue(undefined),
  };
}

describe("GitEverything stable title-bar updates", () => {
  function enableStable() {
    isTauri.mockReturnValue(true);
    getIdentifier.mockResolvedValue("io.github.flowforever.gitdesktop");
    focusChanged.mockResolvedValue(vi.fn());
  }

  it("loads the offered release range only when expanded without blocking download", async () => {
    enableStable();
    const update = { ...stableCandidate("0.15.66"), currentVersion: "0.15.63" };
    check.mockResolvedValue(update);
    httpFetch.mockRejectedValueOnce(new Error("offline"));
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(
        Response.json([
          {
            tag_name: "fork-v0.15.67",
            draft: false,
            prerelease: false,
            body: "After candidate",
          },
          {
            tag_name: "fork-v0.15.64",
            draft: false,
            prerelease: false,
            body: "Earlier change",
          },
          {
            tag_name: "fork-v0.15.66",
            draft: false,
            prerelease: false,
            body: "Latest change",
          },
          {
            tag_name: "fork-v0.15.65",
            draft: false,
            prerelease: true,
            body: "Preview change",
          },
          {
            tag_name: "fork-v0.15.63",
            draft: false,
            prerelease: false,
            body: "Installed change",
          },
        ]),
      );
    vi.stubGlobal("fetch", fetch);
    const user = userEvent.setup();
    render(<StableUpdateHarness />);
    await user.click(
      await screen.findByRole("button", { name: "Check for updates" }),
    );
    const dialog = within(await screen.findByRole("dialog"));
    const disclosure = dialog.getByRole("button", {
      name: "View release notes",
    });
    expect(disclosure).toHaveAttribute("aria-expanded", "false");
    expect(fetch).not.toHaveBeenCalled();
    await user.click(disclosure);
    expect(
      await dialog.findByText("Could not load release notes."),
    ).toBeVisible();
    expect(
      dialog.getByRole("button", { name: "Download update" }),
    ).toBeEnabled();
    await user.click(
      dialog.getByRole("button", { name: "Open GitHub Releases" }),
    );
    expect(openUrl).toHaveBeenCalledWith(
      "https://github.com/flowforever/GitEverything/releases",
    );
    await user.click(
      dialog.getByRole("button", { name: "Retry loading release notes" }),
    );
    await dialog.findByText("Latest change");
    expect(
      dialog
        .getAllByRole("heading", { level: 3 })
        .map((item) => item.textContent),
    ).toEqual(["v0.15.66", "v0.15.64"]);
    expect(
      dialog.queryByText(/After candidate|Preview change|Installed change/),
    ).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(2);
    await user.click(disclosure);
    expect(
      dialog.queryByRole("region", { name: "Release notes by version" }),
    ).toBeNull();
    await user.click(disclosure);
    expect(fetch).toHaveBeenCalledTimes(2);
    await user.click(dialog.getByRole("button", { name: "Download update" }));
    expect(update.downloadAndInstall).toHaveBeenCalledOnce();
  });

  it("loads recent public notes through native HTTP when GitHub rate-limits the update popup", async () => {
    enableStable();
    check.mockResolvedValue({
      ...stableCandidate("0.15.67"),
      currentVersion: "0.15.65",
    });
    const fetch = vi.fn().mockResolvedValue(new Response("", { status: 403 }));
    vi.stubGlobal("fetch", fetch);
    const url = "https://github.com/flowforever/GitEverything/releases";
    const entry = (version: string, encodedBody: string) =>
      `<entry><link rel="alternate" href="${url}/tag/fork-v${version}"/><content type="html">${encodedBody}</content></entry>`;
    httpFetch.mockResolvedValueOnce(
      new Response(
        `<feed xmlns="http://www.w3.org/2005/Atom">
          ${entry("0.15.68", "After candidate")}
          ${entry("0.15.66", "Earlier change")}
          ${entry("0.15.67", "&lt;li&gt;Header arrows stay within a file&lt;/li&gt;&lt;script&gt;Injected text&lt;/script&gt;")}
          ${entry("0.15.67-rc.1", "Preview change")}
          ${entry("0.15.65", "Installed change")}
        </feed>`,
      ),
    );

    const user = userEvent.setup();
    render(<StableUpdateHarness />);
    await user.click(
      await screen.findByRole("button", { name: "Update available: 0.15.67" }),
    );
    expect(httpFetch).not.toHaveBeenCalled();
    await user.click(
      screen.getByRole("button", { name: "View release notes" }),
    );
    expect(
      await screen.findByText(/Header arrows stay within a file/),
    ).toBeVisible();
    expect(screen.getByText("Showing recent releases only.")).toBeVisible();
    expect(
      screen
        .getAllByRole("heading", { level: 3 })
        .map((item) => item.textContent),
    ).toEqual(["v0.15.67", "v0.15.66"]);
    expect(
      screen.queryByText(
        /After candidate|Preview change|Installed change|Injected text/,
      ),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Download update" }),
    ).toBeEnabled();
    expect(httpFetch).toHaveBeenCalledWith(
      `${url}.atom`,
      expect.objectContaining({ credentials: "omit", maxRedirections: 0 }),
    );
  });

  it("offers the same collapsed release notes from the passive title-bar reminder", async () => {
    enableStable();
    check.mockResolvedValue({
      ...stableCandidate("0.15.68"),
      currentVersion: "0.15.67",
    });
    const fetch = vi.fn().mockResolvedValue(Response.json([]));
    vi.stubGlobal("fetch", fetch);
    const user = userEvent.setup();
    render(<StableUpdateHarness />);
    await user.click(
      await screen.findByRole("button", { name: "Update available: 0.15.68" }),
    );
    const disclosure = await screen.findByRole("button", {
      name: "View release notes",
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(disclosure).toHaveAttribute("aria-expanded", "false");
    disclosure.focus();
    await user.keyboard(" ");
    expect(
      await screen.findByText("No release notes found for these versions."),
    ).toBeVisible();
  });

  it("saves the About frequency selection and restores it on the next launch", async () => {
    enableStable();
    check.mockResolvedValue(null);
    const user = userEvent.setup();
    const setting = { name: "Automatic update check frequency" };
    const first = render(<StableUpdateHarness />);
    const trigger = await screen.findByRole("combobox", setting);
    expect(trigger).toHaveTextContent("Every 4 hours");
    await user.click(trigger);
    await user.click(
      await screen.findByRole("option", { name: "Every 2 hours" }),
    );
    expect(trigger).toHaveTextContent("Every 2 hours");
    expect(check).toHaveBeenCalledOnce();
    expect(focusChanged).toHaveBeenCalledOnce();
    expect(
      window.localStorage.getItem(
        "giteverything.updater.stable.checkIntervalHours",
      ),
    ).toBe("2");

    const lastSuccess = Number(
      window.localStorage.getItem("giteverything.updater.stable.lastSuccessAt"),
    );
    const dateNow = vi
      .spyOn(Date, "now")
      .mockReturnValue(lastSuccess + 2 * 60 * 60 * 1000);
    try {
      await act(async () => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(check).toHaveBeenCalledTimes(2);
    } finally {
      dateNow.mockRestore();
    }

    first.unmount();
    render(<StableUpdateHarness />);
    expect(await screen.findByRole("combobox", setting)).toHaveTextContent(
      "Every 2 hours",
    );
  });

  it("uses the saved interval for the background check after wake", async () => {
    enableStable();
    vi.useFakeTimers();
    const start = new Date("2026-12-05T08:00:00Z").getTime();
    const interval = 8 * 60 * 60 * 1000;
    vi.setSystemTime(start);
    window.localStorage.setItem(
      "giteverything.updater.stable.checkIntervalHours",
      "8",
    );
    check.mockResolvedValue(null);
    render(<StableUpdateHarness />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(check).toHaveBeenCalledOnce();

    vi.setSystemTime(start + interval - 1);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(check).toHaveBeenCalledOnce();
    vi.setSystemTime(start + interval);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("online"));
    });
    expect(check).toHaveBeenCalledTimes(2);
  });

  it("falls back to the default for an invalid saved frequency", async () => {
    enableStable();
    check.mockResolvedValue(null);
    window.localStorage.setItem(
      "giteverything.updater.stable.checkIntervalHours",
      "0",
    );
    render(<StableUpdateHarness />);
    expect(
      await screen.findByRole("combobox", {
        name: "Automatic update check frequency",
      }),
    ).toHaveTextContent("Every 4 hours");
  });

  it("reveals a passive reminder at four hours, handles offline checks, and clears its timer", async () => {
    enableStable();
    vi.useFakeTimers();
    const interval = 4 * 60 * 60 * 1000;
    const first = stableCandidate("0.15.10");
    const next = stableCandidate("0.15.11");
    check
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(next)
      .mockResolvedValueOnce(null);
    const { unmount } = render(<StableUpdateHarness />);
    const advance = (ms: number) =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
    const badge = (version: string) =>
      screen.queryByRole("button", {
        name: `Update available: ${version}`,
      });
    await advance(interval - 1);
    expect(check).toHaveBeenCalledOnce();
    expect(badge(first.version)).toBeNull();
    await advance(1);
    expect(check).toHaveBeenCalledTimes(2);
    expect(
      within(screen.getByRole("tablist", { name: "Work documents" })).getByRole(
        "button",
        { name: `Update available: ${first.version}` },
      ),
    ).toBeVisible();
    expect(screen.queryByRole("dialog")).toBeNull();
    await advance(interval);
    expect(check).toHaveBeenCalledTimes(3);
    expect(badge(first.version)).toBeVisible();
    const retryInterval = 5 * 60 * 1000;
    await advance(retryInterval - 1);
    expect(check).toHaveBeenCalledTimes(3);
    await advance(1);
    expect(check).toHaveBeenCalledTimes(4);
    expect(first.close).toHaveBeenCalledOnce();
    expect(badge(first.version)).toBeNull();
    expect(badge(next.version)).toBeVisible();
    expect(screen.queryByRole("dialog")).toBeNull();
    await advance(interval);
    expect(check).toHaveBeenCalledTimes(5);
    expect(next.close).toHaveBeenCalledOnce();
    expect(badge(next.version)).toBeNull();
    unmount();
    await advance(interval);
    expect(check).toHaveBeenCalledTimes(5);
  });

  it("checks once on overdue focus after sleep and resets the interval on success", async () => {
    enableStable();
    vi.useFakeTimers();
    const start = new Date("2026-12-05T08:00:00Z").getTime();
    const interval = 4 * 60 * 60 * 1000;
    const saved = "giteverything.updater.stable.lastSuccessAt";
    vi.setSystemTime(start);
    check.mockResolvedValue(null);
    render(<StableUpdateHarness />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(check).toHaveBeenCalledOnce();
    expect(window.localStorage.getItem(saved)).toBe(String(start));

    // Jump wall time without running timer callbacks, like a suspended process.
    vi.setSystemTime(start + interval - 1);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(check).toHaveBeenCalledOnce();
    const wake = start + interval + 60_000;
    vi.setSystemTime(wake);
    check.mockResolvedValueOnce(stableCandidate("0.15.17"));
    const notifyFocus = focusChanged.mock.calls[0]?.[0];
    await act(async () => {
      notifyFocus({ payload: false });
    });
    expect(check).toHaveBeenCalledOnce();
    await act(async () => {
      notifyFocus({ payload: true });
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("online"));
    });
    expect(check).toHaveBeenCalledTimes(2);
    expect(window.localStorage.getItem(saved)).toBe(String(wake));
    expect(
      screen.getByRole("button", { name: "Update available: 0.15.17" }),
    ).toBeVisible();
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(check).toHaveBeenCalledTimes(2);
  });

  it("recovers on the next clock poll without focus and keeps the saved success on failure", async () => {
    enableStable();
    vi.useFakeTimers();
    const start = new Date("2026-12-05T08:00:00Z").getTime();
    const saved = "giteverything.updater.stable.lastSuccessAt";
    vi.setSystemTime(start);
    window.localStorage.setItem(saved, String(start - 60_000));
    check.mockRejectedValueOnce(new Error("offline")).mockResolvedValue(null);
    const { unmount } = render(<StableUpdateHarness />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(check).toHaveBeenCalledOnce();
    expect(window.localStorage.getItem(saved)).toBe(String(start - 60_000));

    vi.setSystemTime(start + 8 * 60 * 60 * 1000);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(check).toHaveBeenCalledTimes(2);
    expect(window.localStorage.getItem(saved)).toBe(String(Date.now()));

    unmount();
    vi.setSystemTime(Date.now() + 8 * 60 * 60 * 1000);
    await act(async () => {
      focusChanged.mock.calls[0]?.[0]({ payload: true });
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("online"));
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(check).toHaveBeenCalledTimes(2);
  });

  it("keeps the reminder after Later and hands off the signed Mac installer only on Download", async () => {
    enableStable();
    platform.isMac = true;
    invoke.mockResolvedValue(true);
    const update = stableCandidate("0.15.12");
    check.mockResolvedValue(update);
    const user = userEvent.setup();
    render(<StableUpdateHarness />);
    const reminder = await screen.findByRole("button", {
      name: "Update available: 0.15.12",
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(reminder);
    expect(
      await screen.findByRole("heading", { name: "GitEverything 0.15.12" }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Later" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(reminder).toBeVisible();
    expect(invoke).not.toHaveBeenCalled();
    expect(update.close).not.toHaveBeenCalled();
    await user.click(reminder);
    await user.click(
      await screen.findByRole("button", { name: "Download update" }),
    );
    expect(invoke).toHaveBeenCalledExactlyOnceWith("preview_open_signed_dmg", {
      expectedVersion: "0.15.12",
    });
    expect(update.downloadAndInstall).not.toHaveBeenCalled();
    await waitFor(() => expect(reminder).not.toBeInTheDocument());
    expect(update.close).toHaveBeenCalledOnce();
  });

  it("still allows an explicit manual check to open the update dialog", async () => {
    enableStable();
    const update = stableCandidate("0.15.13");
    check.mockResolvedValueOnce(null).mockResolvedValueOnce(update);
    const user = userEvent.setup();
    render(<StableUpdateHarness />);
    await user.click(
      await screen.findByRole("button", { name: "Check for updates" }),
    );
    expect(
      await screen.findByRole("dialog", { name: "GitEverything update" }),
    ).toBeVisible();
    expect(update.downloadAndInstall).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Later" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(
      screen.getByRole("button", { name: "Update available: 0.15.13" }),
    ).toBeVisible();
    expect(check).toHaveBeenCalledTimes(2);
  });
});
