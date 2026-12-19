import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { createPortal } from "react-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  MR_WINDOW_DRAG_TYPE,
  useCloseActiveWorkTabShortcut,
  useWorkTabNavigation,
  VerticalWorkTitleBar,
  WorkDocumentBar,
  type WorkQueueFlyoutHost,
} from "@/features/mywork/WorkDocumentBar";
import { workTabColor } from "@/features/mywork/work-tab-color";
import { useWorkTabLayout } from "@/features/mywork/work-tab-layout";
import { repoOriginPath, validateRepo } from "@/lib/git/api/repo";
import { hasLiveHandler } from "@/lib/hotkeys/handler-registry";
import { dispatchAction, useHotkeysListener } from "@/lib/hotkeys/hotkeys";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import {
  documentId,
  focusedRepositoryDocument,
  focusedWorkDocument,
  repositoryDocumentId,
} from "@/lib/stores/work-documents";

const dragMainWindow = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@tauri-apps/api/window", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/window")>()),
  getCurrentWindow: () => ({ startDragging: dragMainWindow }),
}));

vi.mock("@/lib/git/api/repo", async (original) => ({
  ...(await original<typeof import("@/lib/git/api/repo")>()),
  validateRepo: vi.fn(),
  repoOriginPath: vi.fn(),
}));

const store = () => useUiStore.getState();
const FIRST = {
  host: "git.test",
  repoFullName: "team/repo",
  number: 7,
  title: "First merge request",
  repoPath: "/repos/repo",
  repoName: "repo",
};
const SECOND = { ...FIRST, number: 8, title: "Second merge request" };

function openDocuments() {
  for (const document of [FIRST, SECOND]) {
    store().openPr({
      kind: "remote",
      ref: String(document.number),
      repoPath: document.repoPath,
      repoName: document.repoName,
      section: "conversation",
      document,
    });
  }
}

beforeEach(() => {
  useUiStore.setState(useUiStore.getInitialState(), true);
  vi.mocked(validateRepo).mockResolvedValue({
    root: FIRST.repoPath,
    name: FIRST.repoName,
  });
  vi.mocked(repoOriginPath).mockResolvedValue({
    provider: "gitlab",
    host: FIRST.host,
    authority: FIRST.host,
    path: FIRST.repoFullName,
  });
});

const tab = (name: string | RegExp) => screen.getByRole("tab", { name });

function WorkTabsHost({
  visible = true,
  enabled = true,
}: {
  visible?: boolean;
  enabled?: boolean;
}) {
  useWorkTabNavigation(enabled);
  return visible ? <WorkDocumentBar /> : null;
}

describe("Settings work tab", () => {
  it("opens once, keeps its entry on another work tab, and closes without changing the current view when inactive", async () => {
    const user = userEvent.setup();
    render(<WorkTabsHost />);

    act(() => store().openSettings());
    expect(tab("Settings")).toHaveAttribute("aria-selected", "true");
    expect(tab("Settings")).toHaveAttribute(
      "aria-controls",
      "work-settings-panel",
    );
    act(() => store().openSettings("notifications"));
    expect(screen.getAllByRole("tab", { name: "Settings" })).toHaveLength(1);
    expect(store().settingsTarget).toBe("notifications");

    await user.click(tab("Repositories"));
    expect(tab("Settings")).toHaveAttribute("aria-selected", "false");
    act(() => {
      dispatchAction("work-next-document");
    });
    expect(tab("Settings")).toHaveAttribute("aria-selected", "true");
    act(() => store().openMcpBrowse());
    expect(store().settingsTarget).toBe("mcp-servers");
    expect(store().mcpBrowseOpen).toBe(true);
    await user.click(tab("Repositories"));
    await user.click(
      screen.getByRole("button", { name: "Close Settings tab" }),
    );
    expect(screen.queryByRole("tab", { name: "Settings" })).toBeNull();
    expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
  });

  it("restores keyboard focus when the inactive Settings close button is removed", async () => {
    const user = userEvent.setup();
    render(<WorkTabsHost />);
    act(() => store().openSettings());
    await user.click(tab("Repositories"));

    await user.tab();
    expect(
      screen.getByRole("button", { name: "Close Settings tab" }),
    ).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(screen.queryByRole("tab", { name: "Settings" })).toBeNull();
    expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
    expect(tab("Repositories")).toHaveFocus();
  });

  it("appears as a focusable icon in the compact rail", async () => {
    const user = userEvent.setup();
    store().openSettings("accounts");
    render(<WorkDocumentBar vertical collapsed />);
    const settings = tab("Settings");
    expect(settings).toHaveAttribute("tabindex", "0");
    expect(settings).toHaveAttribute("aria-selected", "true");
    await user.click(tab("My works"));
    expect(settings).toHaveAttribute("tabindex", "0");
    await user.click(settings);
    expect(settings).toHaveAttribute("aria-selected", "true");
  });

  it("uses the normal leave guard for the close shortcut and returns to the active review", () => {
    openDocuments();
    store().openSettings();
    render(<ShortcutSettingsHost />);
    let resume: (() => void) | undefined;
    store().setSettingsLeaveGuard((next) => {
      resume = next;
    });

    act(() => {
      dispatchAction("work-close-review");
    });
    expect(tab("Settings")).toHaveAttribute("aria-selected", "true");
    expect(resume).toBeTypeOf("function");
    act(() => {
      store().setSettingsLeaveGuard(null);
      resume?.();
    });
    expect(screen.queryByRole("tab", { name: "Settings" })).toBeNull();
    expect(tab(/Second merge request/)).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});

function ShortcutSettingsHost() {
  const active = useUiStore((s) => (s.view === "settings" ? "settings" : null));
  useCloseActiveWorkTabShortcut(active);
  return <WorkDocumentBar />;
}

describe("fixed work tabs", () => {
  it("keeps My works and Repositories available without any MR documents", async () => {
    const user = userEvent.setup();
    render(<WorkDocumentBar />);

    expect(screen.getAllByRole("tab").map((item) => item.textContent)).toEqual([
      "My works",
      "Repositories",
    ]);
    expect(tab("My works")).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("button", { name: /^Close / })).toBeNull();

    await user.click(tab("Repositories"));

    expect(store().view).toBe("welcome");
    expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
    expect(tab("Repositories")).toHaveAttribute("tabindex", "0");
    expect(tab("My works")).toHaveAttribute("tabindex", "-1");

    await user.click(tab("My works"));

    expect(store().view).toBe("mywork");
    expect(tab("My works")).toHaveAttribute("aria-selected", "true");
  });

  it("leaves MR tabs open when switching between the chooser and My works", async () => {
    const user = userEvent.setup();
    store().setWorkCategory("team");
    openDocuments();
    render(<WorkDocumentBar />);
    expect(tab(/Second merge request/)).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await user.click(tab("Repositories"));

    expect(store().view).toBe("welcome");
    expect(store().workDocuments.activeId).toBeNull();
    expect(
      store().workDocuments.documents.map((document) => document.number),
    ).toEqual([7, 8]);
    expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
    expect(tab(/First merge request/)).toBeVisible();
    expect(tab(/Second merge request/)).toBeVisible();

    await user.click(tab(/First merge request/));
    await waitFor(() =>
      expect(tab(/First merge request/)).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
    expect(store().repoPath).toBe("/repos/repo");
    expect(store().selectedPr).toEqual({ kind: "remote", id: "7" });

    await user.click(tab("My works"));

    expect(store().workCategory).toBe("team");
    expect(store().workDocuments.documents).toHaveLength(2);
    expect(tab("My works")).toHaveAttribute("aria-selected", "true");
  });

  it.each([
    { repoTab: "changes" as const },
    { selectedPr: { kind: "remote" as const, id: "99" } },
    { selectedPr: { kind: "local" as const, id: "8" } },
    { repoPath: "/repos/another" },
  ])(
    "selects Repositories when the visible repository is not the active document: %j",
    (patch) => {
      openDocuments();
      useUiStore.setState(patch);
      render(<WorkDocumentBar />);

      expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
      expect(tab(/Second merge request/)).toHaveAttribute(
        "aria-selected",
        "false",
      );
      expect(screen.getAllByRole("tab", { selected: true })).toHaveLength(1);
    },
  );

  it("moves between the fixed tabs with arrows, Home and End", async () => {
    const user = userEvent.setup();
    render(<WorkDocumentBar />);
    tab("My works").focus();

    await user.keyboard("{ArrowRight}");
    expect(tab("Repositories")).toHaveFocus();
    expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{Home}");
    expect(tab("My works")).toHaveFocus();
    await user.keyboard("{ArrowLeft}");
    expect(tab("Repositories")).toHaveFocus();
    await user.keyboard("{Home}{End}");
    expect(tab("Repositories")).toHaveFocus();

    const chord = new KeyboardEvent("keydown", {
      key: "ArrowLeft",
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    tab("Repositories").dispatchEvent(chord);
    expect(chord.defaultPrevented).toBe(false);
    expect(store().view).toBe("welcome");
  });

  it("cycles the fixed tabs and MR documents in their displayed order", async () => {
    const user = userEvent.setup();
    openDocuments();
    store().openMyWork();
    render(<WorkDocumentBar />);
    tab("My works").focus();

    await user.keyboard("{ArrowRight}{ArrowRight}");
    await waitFor(() =>
      expect(tab(/First merge request/)).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
    expect(tab(/First merge request/)).toHaveFocus();

    await user.keyboard("{ArrowRight}");
    await waitFor(() =>
      expect(tab(/Second merge request/)).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
    await user.keyboard("{ArrowRight}");
    expect(tab("My works")).toHaveAttribute("aria-selected", "true");

    await user.keyboard("{End}");
    await waitFor(() =>
      expect(tab(/Second merge request/)).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
    await user.keyboard("{Home}");
    expect(tab("My works")).toHaveAttribute("aria-selected", "true");
  });

  it("includes both fixed tabs in the next and previous work-tab commands", () => {
    render(<WorkTabsHost />);

    act(() => {
      expect(dispatchAction("work-next-document")).toBe(true);
    });
    expect(store().view).toBe("welcome");
    expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");

    act(() => {
      expect(dispatchAction("work-previous-document")).toBe(true);
    });
    expect(store().view).toBe("mywork");
  });

  it("keeps disabled work-tab commands registered while the tab bar is concealed", () => {
    const host = render(<WorkTabsHost />);

    host.rerender(<WorkTabsHost visible={false} enabled={false} />);

    expect(screen.queryByRole("tablist")).toBeNull();
    expect(hasLiveHandler("work-next-document")).toBe(true);
    expect(hasLiveHandler("work-previous-document")).toBe(true);
    act(() => {
      expect(dispatchAction("work-next-document")).toBe(false);
      expect(dispatchAction("work-previous-document")).toBe(false);
    });
    expect(store().view).toBe("mywork");
  });

  it("keeps repository navigation behind the Settings leave guard", async () => {
    const user = userEvent.setup();
    openDocuments();
    store().openSettings();
    let resume: (() => void) | undefined;
    store().setSettingsLeaveGuard((next) => {
      resume = next;
    });
    render(<WorkDocumentBar />);

    await user.click(tab("Repositories"));

    expect(store().view).toBe("settings");
    expect(store().workDocuments.documents).toHaveLength(2);
    act(() => {
      store().setSettingsLeaveGuard(null);
      resume?.();
    });
    expect(store().view).toBe("welcome");
    expect(store().workDocuments.activeId).toBeNull();
    expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
  });

  it("does not let navigation keys on a close button activate a fixed tab", () => {
    openDocuments();
    render(<WorkDocumentBar />);
    const close = screen.getByRole("button", { name: "Close team/repo !8" });

    fireEvent.keyDown(close, { key: "Home" });

    expect(tab(/Second merge request/)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(store().workDocuments.documents).toHaveLength(2);
  });

  it.each([
    {
      patch: { repoTab: "changes" as const },
      tab: "changes",
      selected: { kind: "remote", id: "8" },
    },
    {
      patch: { selectedPr: { kind: "remote" as const, id: "7" } },
      tab: "pulls",
      selected: { kind: "remote", id: "7" },
    },
  ])(
    "closes a background MR without leaving the repository view: $tab",
    async ({ patch, tab: expectedTab, selected }) => {
      const user = userEvent.setup();
      openDocuments();
      useUiStore.setState(patch);
      render(<WorkDocumentBar />);

      await user.click(
        screen.getByRole("button", { name: "Close team/repo !8" }),
      );
      await waitFor(() =>
        expect(store().workDocuments.documents).toHaveLength(1),
      );

      expect(store().view).toBe("repo");
      expect(store().repoTab).toBe(expectedTab);
      expect(store().selectedPr).toEqual(selected);
      expect(store().workDocuments.activeId).toBeNull();
      expect(tab("Repositories")).toHaveAttribute("aria-selected", "true");
    },
  );
});

describe("title-bar review tab controls", () => {
  it("marks only title bar backgrounds for native window dragging", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<WorkDocumentBar />);
    const strip = screen.getByRole("tablist", { name: "Work documents" });
    const rail = strip.querySelector(".work-titlebar-rail");
    expect(strip).not.toHaveAttribute("data-tauri-drag-region");
    expect(rail).not.toHaveAttribute("data-tauri-drag-region");

    rerender(<WorkDocumentBar titleBar />);
    expect(strip).toHaveAttribute("data-tauri-drag-region", "");
    expect(rail).toHaveAttribute("data-tauri-drag-region", "");
    expect(rail?.querySelector(".work-titlebar-empty")).toHaveAttribute(
      "data-tauri-drag-region",
      "",
    );
    const repositories = tab("Repositories");
    expect(repositories).not.toHaveAttribute("data-tauri-drag-region");
    expect(
      screen.getByRole("button", { name: "Keyboard shortcuts" }),
    ).not.toHaveAttribute("data-tauri-drag-region");
    await user.click(repositories);
    expect(repositories).toHaveAttribute("aria-selected", "true");
  });

  it("reserves space for macOS window controls outside the scrolling rail", () => {
    openDocuments();
    render(<WorkDocumentBar titleBar />);
    const strip = screen.getByRole("tablist", { name: "Work documents" });
    const rail = strip.querySelector(".work-titlebar-rail");
    expect(strip).toHaveAttribute("data-titlebar", "true");
    expect(strip.querySelector(".work-titlebar-lights")).toHaveAttribute(
      "data-tauri-drag-region",
    );
    expect(rail).not.toContainElement(tab("My works"));
    expect(rail).not.toContainElement(tab("Repositories"));
    expect(rail).toContainElement(tab(/Second merge request/));
    expect(
      rail?.querySelector("[data-document-kind=mr].is-current"),
    ).toContainElement(tab(/Second merge request/));
  });

  it("lists the open review tabs in the overflow menu", async () => {
    openDocuments();
    const user = userEvent.setup();
    render(<WorkDocumentBar titleBar />);
    await user.click(screen.getByRole("button", { name: "More work tabs" }));
    await user.click(
      await screen.findByRole("menuitem", { name: /First merge request/ }),
    );
    await waitFor(() =>
      expect(tab(/First merge request/)).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
  });

  it("opens the exact repository checkout from its tab context menu", async () => {
    const path = "/demo/ui-worktree";
    store().openRepo({ root: path, name: "UI worktree" });
    const detachRepo = vi.fn();
    const detachMr = vi.fn();
    const user = userEvent.setup();
    render(
      <WorkDocumentBar
        titleBar
        onDetachMr={detachMr}
        onDetachRepo={detachRepo}
      />,
    );
    fireEvent.contextMenu(tab("UI worktree"), { clientX: 140, clientY: 26 });
    await user.click(
      await screen.findByRole("menuitem", { name: "Open in New Window" }),
    );
    expect(detachRepo).toHaveBeenCalledExactlyOnceWith(
      repositoryDocumentId({ repoPath: path }),
    );
    expect(detachMr).not.toHaveBeenCalled();
  });

  it("passes the selected MR identity to Open in New Window", async () => {
    openDocuments();
    const detach = vi.fn();
    const user = userEvent.setup();
    render(<WorkDocumentBar titleBar onDetachMr={detach} />);
    fireEvent.contextMenu(tab(/Second merge request/), {
      clientX: 150,
      clientY: 25,
    });
    await user.click(
      await screen.findByRole("menuitem", { name: "Open in New Window" }),
    );
    expect(detach).toHaveBeenCalledExactlyOnceWith(documentId(SECOND));
  });

  function pointer(target: HTMLElement, type: string, x: number, y: number) {
    const event = new MouseEvent(type, {
      button: 0,
      bubbles: true,
      clientX: x,
      clientY: y,
    });
    Object.defineProperties(event, {
      pointerId: { value: 1 },
      pointerType: { value: "mouse" },
    });
    fireEvent(target, event);
  }

  it("detaches only on a real drag released outside the title bar", () => {
    openDocuments();
    const detach = vi.fn();
    render(<WorkDocumentBar titleBar onDetachMr={detach} />);
    const strip = screen.getByRole("tablist", { name: "Work documents" });
    vi.spyOn(strip, "getBoundingClientRect").mockReturnValue({
      left: 0,
      right: 1100,
      top: 0,
      bottom: 50,
      x: 0,
      y: 0,
      width: 1100,
      height: 50,
      toJSON: () => ({}),
    });
    const control = tab(/Second merge request/);
    pointer(control, "pointerdown", 400, 24);
    pointer(control, "pointerup", 430, 26);
    expect(detach).not.toHaveBeenCalled();

    pointer(control, "pointerdown", 400, 24);
    fireEvent.keyDown(window, { key: "Escape" });
    pointer(control, "pointerup", 420, 86);
    expect(detach).not.toHaveBeenCalled();

    pointer(control, "pointerdown", 400, 24);
    pointer(control, "pointercancel", 410, 60);
    pointer(control, "pointerup", 420, 86);
    expect(detach).not.toHaveBeenCalled();

    pointer(control, "pointerdown", 400, 24);
    pointer(control, "pointerup", 420, 86);
    expect(detach).toHaveBeenCalledExactlyOnceWith(documentId(SECOND));
  });

  it("accepts an MR docking drop over the target tab, but ignores unrelated files", () => {
    openDocuments();
    const dock = vi.fn();
    render(<WorkDocumentBar titleBar onDockMr={dock} />);
    const control = tab(/Second merge request/);
    const dataTransfer = {
      types: [MR_WINDOW_DRAG_TYPE],
      getData: (type: string) =>
        type === MR_WINDOW_DRAG_TYPE ? documentId(FIRST) : "",
    };
    fireEvent.dragOver(control, { dataTransfer });
    expect(screen.getByText("Drop here to dock")).toBeInTheDocument();
    fireEvent.drop(control, { dataTransfer });
    expect(screen.queryByText("Drop here to dock")).not.toBeInTheDocument();
    expect(dock).toHaveBeenCalledExactlyOnceWith(
      documentId(FIRST),
      documentId(SECOND),
    );
    fireEvent.drop(control, { dataTransfer: { types: ["Files"] } });
    expect(dock).toHaveBeenCalledTimes(1);
  });
});

describe("macOS pinned title-bar tabs", () => {
  it.each(["My works", "Repositories"])(
    "moves the window when dragging %s, but preserves clicks and keyboard activation",
    (name) => {
      openDocuments();
      dragMainWindow.mockClear();
      render(<WorkDocumentBar titleBar />);
      const control = tab(name);
      function pointer(type: string, x: number) {
        const event = new MouseEvent(type, {
          bubbles: true,
          button: 0,
          buttons: 1,
          screenX: x,
          screenY: 40,
        });
        Object.defineProperties(event, {
          pointerId: { value: 1 },
          pointerType: { value: "mouse" },
        });
        fireEvent(control, event);
      }
      pointer("pointerdown", 50);
      pointer("pointermove", 53);
      expect(dragMainWindow).not.toHaveBeenCalled();
      pointer("pointermove", 64);
      pointer("pointermove", 80);
      pointer("pointerup", 80);
      fireEvent.click(control, { detail: 1 });
      expect(dragMainWindow).toHaveBeenCalledTimes(1);
      expect(store().view).toBe("repo");
      pointer("pointerdown", 50);
      pointer("pointerup", 50);
      fireEvent.click(control, { detail: 1 });
      expect(store().view).toBe(name === "My works" ? "mywork" : "welcome");
      openDocuments();
      fireEvent.click(control, { detail: 0 });
      expect(store().view).toBe(name === "My works" ? "mywork" : "welcome");
    },
  );
});

it("shows remapped keys in tab and keyboard-control hints without changing accessible names", () => {
  render(
    <WorkDocumentBar
      titleBar
      bindings={
        new Map([
          ["open-my-work", "mod+alt+m"],
          ["show-repositories", null],
          ["show-shortcuts", "mod+alt+k"],
          ["work-next-document", "mod+alt+right"],
        ])
      }
    />,
  );
  expect(tab("My works")).toHaveAttribute(
    "aria-keyshortcuts",
    expect.stringContaining("+Alt+M"),
  );
  expect(tab("Repositories")).not.toHaveAttribute("aria-keyshortcuts");
  expect(
    screen.getByRole("button", { name: "Keyboard shortcuts" }),
  ).toHaveAttribute("title", expect.stringContaining("Switch tabs"));
});

it.each([false, true])(
  "opens a document tooltip without native title (vertical=%s)",
  async (vertical) => {
    const user = userEvent.setup();
    openDocuments();
    render(<WorkDocumentBar vertical={vertical} />);
    const mr = tab(/Second merge request/);
    expect(mr).not.toHaveAttribute("title");
    await act(async () => mr.focus());
    const tip = await screen.findByRole("tooltip");
    expect(tip).toHaveTextContent("Second merge request");
    expect(tip).toHaveTextContent("git.test/team/repo · !8");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
  },
);

it.each([
  [679, "!679"],
  [43508, "43508"],
  [123456, "123456"],
  [12345678, "…5678"],
])(
  "fits MR %s in the compact rail without shortening its accessible name",
  async (number, compact) => {
    store().openPr({
      kind: "remote",
      ref: String(number),
      repoPath: FIRST.repoPath,
      repoName: FIRST.repoName,
      section: "conversation",
      document: { ...FIRST, number },
    });
    render(<WorkDocumentBar vertical collapsed />);
    const mr = await screen.findByRole("tab", {
      name: `!${number} ${FIRST.title}`,
    });
    expect(mr.querySelector(".work-compact-mr-id")).toHaveTextContent(compact);
    await act(async () => mr.focus());
    expect(await screen.findByRole("tooltip")).toHaveTextContent(`!${number}`);
  },
);

it("shows the uppercase repository initial only in the compact rail", async () => {
  store().openRepo({ root: "/demo/storefront", name: "storefront" });
  const { rerender } = render(<WorkDocumentBar vertical collapsed />);
  const repo = await screen.findByRole("tab", { name: /^storefront$/ });
  expect(repo).not.toHaveAttribute("title");
  expect(
    repo.querySelector('span[aria-hidden="true"] svg text'),
  ).toHaveTextContent("S");
  rerender(<WorkDocumentBar vertical />);
  expect(
    tab(/^storefront$/).querySelector('span[aria-hidden="true"]'),
  ).toBeNull();
});

it.each([/^storefront$/, /Second merge request/])(
  "only closes a compact tab matching %s from its context menu",
  async (name) => {
    store().openRepo({ root: "/demo/storefront", name: "storefront" });
    openDocuments();
    const user = userEvent.setup();
    render(<WorkDocumentBar vertical collapsed />);

    vi.mocked(validateRepo).mockImplementation(async (root) => ({
      root,
      name: root === "/demo/storefront" ? "storefront" : FIRST.repoName,
    }));
    const target = tab(name);
    expect(screen.queryByRole("button", { name: /^Close / })).toBeNull();
    await user.hover(target);
    await user.click(target);
    await waitFor(() =>
      expect(tab(name)).toHaveAttribute("aria-selected", "true"),
    );
    expect(screen.queryByRole("button", { name: /^Close / })).toBeNull();

    fireEvent.contextMenu(target, { clientX: 30, clientY: 120 });
    await user.click(
      await screen.findByRole("menuitem", { name: "Close Tab" }),
    );
    expect(screen.queryByRole("tab", { name })).toBeNull();
    expect(tab(/First merge request/)).toBeInTheDocument();
  },
);

it.each(["Meta", "Control"])(
  "closes a selected repository tab with %o",
  async (modifier) => {
    function Host() {
      const mr = useUiStore(focusedWorkDocument);
      const repo = useUiStore(focusedRepositoryDocument);
      useHotkeysListener();
      useCloseActiveWorkTabShortcut(mr ?? repo);
      return <WorkDocumentBar vertical collapsed />;
    }
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity } },
    });
    client.setQueryData(settingsKeys.settings, DEFAULT_SETTINGS);
    store().openRepo({ root: "/demo/storefront", name: "storefront" });
    render(
      <QueryClientProvider client={client}>
        <Host />
      </QueryClientProvider>,
    );
    const repo = tab(/^storefront$/);
    expect(repo).toHaveAttribute("aria-selected", "true");
    repo.focus();
    await userEvent.keyboard(`{${modifier}>}w{/${modifier}}`);
    await waitFor(() =>
      expect(screen.queryByRole("tab", { name: /^storefront$/ })).toBeNull(),
    );
    expect(tab("Repositories")).toBeVisible();
  },
);

it("keeps one remote project color across clones, MR numbers, and layouts", async () => {
  const namespace = "group/subgroup/renderer";
  const color = workTabColor(namespace);
  expect(color).toBeDefined();
  expect(workTabColor("/group/subgroup/renderer.git/")).toBe(color);
  expect(workTabColor("group/another/renderer")).not.toBe(color);
  expect(workTabColor(null)).toBeUndefined();
  vi.mocked(repoOriginPath).mockImplementation(async (path) => ({
    host: FIRST.host,
    authority: FIRST.host,
    provider: "gitlab",
    path: path.endsWith("/no-remote") ? "" : namespace,
  }));
  store().openRepo({ root: "/clones/one", name: "First checkout" });
  store().openRepo({ root: "/elsewhere/two", name: "Second checkout" });
  store().openRepo({ root: "/clones/no-remote", name: "Local only" });
  for (const number of [41, 23000]) {
    store().openPr({
      kind: "remote",
      ref: String(number),
      repoPath: "/clones/one",
      repoName: "renderer",
      section: "conversation",
      document: {
        ...FIRST,
        repoFullName: namespace,
        repoPath: "/clones/one",
        repoName: "renderer",
        number,
        title: `Review ${number}`,
      },
    });
  }
  const { rerender } = render(<WorkDocumentBar />);
  const chip = (name: string | RegExp) =>
    tab(name).closest("[data-work-document]");
  for (const layout of ["horizontal", "vertical", "compact"] as const) {
    rerender(
      <WorkDocumentBar
        vertical={layout !== "horizontal"}
        collapsed={layout === "compact"}
      />,
    );
    await waitFor(() => {
      for (const name of [
        "First checkout",
        "Second checkout",
        /Review 41/,
        /Review 23000/,
      ])
        expect(chip(name)).toHaveAttribute("data-repo-color", color);
    });
    expect(chip("Local only")).not.toHaveAttribute("data-repo-color");
    expect(chip(/Review 23000/)).toHaveClass("is-current");
    expect(chip(/Review 41/)).not.toHaveClass("is-current");
    expect(tab(/Review 23000/)).toHaveAttribute("aria-selected", "true");
  }
});

describe("vertical work tabs", () => {
  it("does not open the compact queue menu from pointer focus or a click", async () => {
    const user = userEvent.setup({ skipHover: true });
    openDocuments();
    render(<WorkDocumentBar vertical collapsed onQueueFlyoutHost={vi.fn()} />);
    const home = tab("My works");
    const matches = vi.spyOn(home, "matches").mockReturnValue(false);
    try {
      fireEvent.focusIn(home);
      expect(home).toHaveAttribute("aria-expanded", "false");
      await user.click(home);
      expect(home).toHaveAttribute("aria-selected", "true");
      expect(home).toHaveAttribute("aria-expanded", "false");
    } finally {
      matches.mockRestore();
    }
  });

  it("keeps a hovered menu usable without letting icon focus pin it", async () => {
    const user = userEvent.setup({ skipHover: true });
    const onQueueFlyoutHost = vi.fn();
    openDocuments();
    render(
      <WorkDocumentBar
        vertical
        collapsed
        onQueueFlyoutHost={onQueueFlyoutHost}
      />,
    );
    const home = tab("My works");
    act(() => home.focus());
    await user.hover(home);
    expect(home).toHaveAttribute("aria-expanded", "true");
    const menu = onQueueFlyoutHost.mock.lastCall?.[0]?.node;
    expect(menu).toBeInstanceOf(HTMLElement);
    await user.hover(menu);
    expect(home).toHaveAttribute("aria-expanded", "true");
    await user.unhover(menu);
    await waitFor(() => expect(home).toHaveAttribute("aria-expanded", "false"));
    expect(home).toHaveFocus();
  });

  it("keeps the portalled queue reachable during a slow diagonal move", () => {
    const select = vi.fn();
    function QueueFixture() {
      const [host, setHost] = useState<WorkQueueFlyoutHost | null>(null);
      return (
        <>
          <WorkDocumentBar vertical collapsed onQueueFlyoutHost={setHost} />
          <div data-testid="adjacent-tab-area" />
          {host &&
            createPortal(
              <button type="button" onClick={select}>
                Bottom queue
              </button>,
              host.node,
            )}
        </>
      );
    }

    vi.useFakeTimers();
    try {
      openDocuments();
      render(<QueueFixture />);
      const home = tab("My works");
      const rail = home.closest(".work-queue-flyout-anchor")!;
      vi.spyOn(rail, "getBoundingClientRect").mockReturnValue(
        new DOMRect(0, 0, 40, 32),
      );
      const mouse = (clientX: number, clientY: number) => ({
        pointerType: "mouse",
        clientX,
        clientY,
      });
      fireEvent.pointerOver(home, mouse(26, 22));
      const item = screen.getByRole("button", { name: "Bottom queue" });
      const panel = item.parentElement!;
      vi.spyOn(panel, "getBoundingClientRect").mockReturnValue(
        new DOMRect(48, 0, 240, 240),
      );
      const gap = screen.getByTestId("adjacent-tab-area");
      fireEvent.pointerOut(home, { ...mouse(37, 70), relatedTarget: gap });
      fireEvent.pointerMove(gap, mouse(37, 70));
      act(() => vi.advanceTimersByTime(220));
      fireEvent.pointerMove(gap, mouse(43, 118));
      act(() => vi.advanceTimersByTime(220));
      expect(home).toHaveAttribute("aria-expanded", "true");
      fireEvent.pointerOver(item, { ...mouse(70, 155), relatedTarget: gap });
      fireEvent.pointerMove(item, mouse(70, 155));
      act(() => vi.advanceTimersByTime(550));
      expect(home).toHaveAttribute("aria-expanded", "true");
      fireEvent.click(item);
      expect(select).toHaveBeenCalledOnce();
      fireEvent.pointerOut(item, { ...mouse(310, 160), relatedTarget: gap });
      fireEvent.pointerMove(gap, mouse(310, 160));
      act(() => vi.advanceTimersByTime(550));
      expect(home).toHaveAttribute("aria-expanded", "false");
    } finally {
      vi.useRealTimers();
    }
  });

  it("still opens the compact queue menu with the keyboard", async () => {
    const user = userEvent.setup();
    openDocuments();
    render(<WorkDocumentBar vertical collapsed onQueueFlyoutHost={vi.fn()} />);
    const home = tab("My works");
    act(() => home.focus());
    await user.keyboard("{ArrowRight}");
    expect(home).toHaveAttribute("aria-expanded", "true");
    await user.keyboard("{Escape}");
    expect(home).toHaveAttribute("aria-expanded", "false");
  });

  it("dismisses the compact queue menu on an active or different MR and outside press", async () => {
    const user = userEvent.setup();
    openDocuments();
    render(
      <>
        <WorkDocumentBar vertical collapsed onQueueFlyoutHost={vi.fn()} />
        <div data-testid="page-background" />
      </>,
    );
    const home = tab("My works");
    const first = tab(/First merge request/);
    const second = tab(/Second merge request/);

    await user.hover(home);
    expect(home).toHaveAttribute("aria-expanded", "true");
    expect(second).toHaveAttribute("aria-selected", "true");
    // A keyboard-generated click can activate a tab without a pointer event.
    fireEvent.click(second);
    expect(home).toHaveAttribute("aria-expanded", "false");
    expect(home).not.toHaveFocus();

    await user.unhover(home);
    await user.hover(home);
    expect(home).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(first);
    await waitFor(() => expect(first).toHaveAttribute("aria-selected", "true"));
    expect(home).toHaveAttribute("aria-expanded", "false");
    expect(home).not.toHaveFocus();

    await user.unhover(home);
    await user.hover(home);
    fireEvent.pointerDown(screen.getByTestId("page-background"));
    expect(home).toHaveAttribute("aria-expanded", "false");

    await user.unhover(home);
    await user.hover(home);
    await act(async () => store().activateWorkDocument(documentId(SECOND)));
    expect(second).toHaveAttribute("aria-selected", "true");
    expect(home).toHaveAttribute("aria-expanded", "false");
  });

  it("separates work and document navigation and moves through tabs with up/down", async () => {
    const user = userEvent.setup();
    openDocuments();
    render(<WorkDocumentBar vertical />);
    expect(screen.getByRole("tablist", { name: "Workspace" })).toHaveAttribute(
      "aria-orientation",
      "vertical",
    );
    expect(screen.getByRole("tablist", { name: "Open tabs" })).toContainElement(
      tab(/Second merge request/),
    );
    tab(/Second merge request/).focus();
    await user.keyboard("{ArrowUp}");
    await waitFor(() =>
      expect(tab(/First merge request/)).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
    await user.keyboard("{ArrowDown}");
    await waitFor(() =>
      expect(tab(/Second merge request/)).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
  });

  it("remembers a keyboard-adjusted width without losing it when collapsed", async () => {
    const user = userEvent.setup();
    localStorage.removeItem("giteverything.work-tab-layout");
    function Harness() {
      const layout = useWorkTabLayout();
      return (
        <>
          {layout.vertical && (
            <VerticalWorkTitleBar
              native={false}
              collapsed={layout.railCollapsed}
              title="GitEverything"
              bindings={new Map()}
              onSwitchLayout={layout.cycleLayout}
              dockDragActive={false}
            />
          )}
          <WorkDocumentBar
            vertical={layout.vertical}
            collapsed={layout.railCollapsed}
            railWidth={layout.railWidth}
            onResizeRail={layout.setRailWidth}
            onSwitchLayout={layout.cycleLayout}
          />
        </>
      );
    }
    const view = render(<Harness />);
    const horizontal = screen.getByRole("button", {
      name: "Use vertical tabs",
    });
    expect(horizontal).toHaveAttribute("data-layout", "horizontal");
    expect(horizontal).toHaveAttribute(
      "title",
      "Horizontal tabs · Use vertical tabs",
    );
    await user.click(horizontal);
    expect(
      screen.getByRole("button", { name: "Use compact vertical tabs" }),
    ).toHaveAttribute("data-layout", "vertical");
    const separator = screen.getByRole("separator", { name: "Resize sidebar" });
    expect(separator).toHaveAttribute("aria-valuenow", "256");
    separator.focus();
    await user.keyboard("{ArrowRight}{End}");
    expect(separator).toHaveAttribute("aria-valuenow", "400");
    await user.click(
      screen.getByRole("button", { name: "Use compact vertical tabs" }),
    );
    expect(screen.queryByRole("separator")).toBeNull();
    view.unmount();
    render(<Harness />);
    expect(screen.queryByRole("separator")).toBeNull();
    expect(screen.queryByRole("button", { name: "Expand sidebar" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Use horizontal tabs" }),
    ).toHaveAttribute("data-layout", "compact");
    await user.click(
      screen.getByRole("button", { name: "Use horizontal tabs" }),
    );
    expect(screen.queryByRole("tablist", { name: "Workspace" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Use vertical tabs" }));
    expect(
      screen.getByRole("separator", { name: "Resize sidebar" }),
    ).toHaveAttribute("aria-valuenow", "400");
    localStorage.removeItem("giteverything.work-tab-layout");
  });

  it("keeps the queue disclosure separate from switching to My Works", async () => {
    const user = userEvent.setup();
    const onToggleQueues = vi.fn();
    const { rerender } = render(
      <WorkDocumentBar
        vertical
        showWorkQueues
        onToggleQueues={onToggleQueues}
      />,
    );
    const queues = document.getElementById("work-sidebar-queue-host");
    if (!queues) throw new Error("missing queue host");
    expect(
      tab("My works").compareDocumentPosition(queues) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      queues.compareDocumentPosition(tab("Repositories")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await user.click(tab("My works"));
    expect(onToggleQueues).not.toHaveBeenCalled();
    await user.click(
      screen.getByRole("button", { name: "Collapse work queues" }),
    );
    expect(onToggleQueues).toHaveBeenCalledOnce();
    rerender(<WorkDocumentBar vertical showWorkQueues queuesCollapsed />);
    expect(
      screen.getByRole("button", { name: "Expand work queues" }),
    ).toHaveAttribute("aria-expanded", "false");
    rerender(<WorkDocumentBar vertical showWorkQueues collapsed />);
    expect(screen.queryByRole("button", { name: /work queues/i })).toBeNull();
    expect(tab("Repositories")).toBeVisible();
  });
});

it("keeps a read-only source tab distinct from the origin MR and checkout tab", async () => {
  openDocuments();
  const original = focusedWorkDocument(store());
  expect(original).toBe(documentId(SECOND));
  const document = {
    repoPath: FIRST.repoPath,
    repoName: FIRST.repoName,
    sourceSnapshot: {
      commit: "a".repeat(40),
      path: "packages/sdk/src/index.ts",
      line: 27,
      column: 10,
      label: "Pinned by lockfile",
    },
  };
  const sourceId = repositoryDocumentId(document);
  expect(sourceId).not.toBe(
    repositoryDocumentId({ repoPath: document.repoPath }),
  );
  store().openRepositorySource(document);
  expect(focusedWorkDocument(store())).toBe(original);
  expect(store().workDocuments.activeId).toBe(original);
  expect(store().repositorySourceFocus?.id).toBe(sourceId);
  await store().activateWorkDocument(documentId(SECOND));
  expect(focusedWorkDocument(store())).toBe(original);
  expect(store().repositorySourceFocus?.epoch).not.toBe(
    store().interactionEpoch,
  );
  await store().activateWorkDocument(sourceId);
  expect(store().repositorySourceFocus?.epoch).toBe(store().interactionEpoch);
  store().closeWorkDocument(sourceId);
  expect(
    store().workDocuments.repositories?.some(
      (entry) => repositoryDocumentId(entry) === sourceId,
    ),
  ).toBe(false);
  expect(focusedWorkDocument(store())).toBe(original);
});
