// subscribeSettingsWritten publishes only a snapshot whose forced save landed:
// a write that fails after staging publishes nothing, and neither does a later
// writer that saves nothing (the chain clears the staged snapshot per entry).
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type AppSettings,
  addRecentRepo,
  loadSettings,
  MAX_RECENT_REPOS,
  registerScannedRepos,
  saveSettingsMerged,
  setBitbucketTokenExpiresAt,
  setDefaultReviewCheckout,
  subscribeSettingsWritten,
} from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { reviewOriginKey } from "@/lib/settings/review-checkouts";

// One in-memory settings.json behind the settings chain's seams: the lock and
// the rollback just run, and the next forced save can be made to fail.
const disk = vi.hoisted(() => ({
  settings: undefined as unknown,
  failNextSave: false,
}));
vi.mock("@/lib/plugin-store", () => {
  const store = {
    get: async () => structuredClone(disk.settings),
    set: async (_key: string, value: unknown) => {
      disk.settings = structuredClone(value);
    },
    save: async () => {
      if (!disk.failNextSave) return;
      disk.failNextSave = false;
      throw new Error("disk full");
    },
  };
  return {
    memoizedStoreLoader: () => async () => store,
    reloadToleratingEmptyStore: async () => undefined,
  };
});
vi.mock("@/lib/tauri/invoke", () => ({
  invoke: async (_cmd: string, { paths }: { paths: string[] }) =>
    paths.map((path) => {
      if (path === "C:/work/checkout" || path === "c:\\work\\checkout")
        return "windows:checkout";
      if (path === "/insensitive/Project" || path === "/insensitive/project")
        return "macos:checkout";
      return null;
    }),
}));
vi.mock("@/lib/app-store-lock", () => ({
  withAppStoreLock: (_file: string, fn: () => Promise<unknown>) => fn(),
}));
vi.mock("@/lib/plugin-store-rollback", () => ({
  writeWithRollback: (_store: unknown, fn: () => Promise<unknown>) => fn(),
}));

const base = (): AppSettings => ({
  ...structuredClone(DEFAULT_SETTINGS),
  bitbucketTokenExpiresAt: null,
});

beforeEach(() => {
  disk.settings = base();
  disk.failNextSave = false;
});

describe("subscribeSettingsWritten", () => {
  it("publishes the snapshot a write landed", async () => {
    const heard: AppSettings[] = [];
    const stop = subscribeSettingsWritten((s) => heard.push(s));
    try {
      await saveSettingsMerged({ ...base(), editHistoryOrder: "oldest-first" });
    } finally {
      stop();
    }
    expect(heard.map((s) => s.editHistoryOrder)).toEqual(["oldest-first"]);
  });

  it("publishes nothing for a failed save or a later writer that saves nothing", async () => {
    const heard: AppSettings[] = [];
    const stop = subscribeSettingsWritten((s) => heard.push(s));
    try {
      disk.failNextSave = true;
      await expect(
        saveSettingsMerged({ ...base(), editHistoryOrder: "oldest-first" }),
      ).rejects.toThrow("disk full");
      // Unchanged expiry: this writer's no-op arm saves nothing.
      await setBitbucketTokenExpiresAt(null);
    } finally {
      stop();
    }
    expect(heard).toEqual([]);
  });
});

describe("saveSettingsMerged", () => {
  it("keeps the stored diffHideWhitespace over a snapshot's copy", async () => {
    const committed = await saveSettingsMerged({
      ...base(),
      diffHideWhitespace: true,
      editHistoryOrder: "oldest-first",
    });
    const stored = disk.settings as AppSettings;
    expect(stored.diffHideWhitespace).toBe(false);
    expect(stored.editHistoryOrder).toBe("oldest-first");
    expect(committed.diffHideWhitespace).toBe(false);
  });

  it("keeps watched merge requests saved after a bulk settings snapshot was taken", async () => {
    const watched = "https://git.example.test/group/repo/-/merge_requests/7";
    disk.settings = { ...base(), myWorkWatchedMergeRequests: [watched] };

    const committed = await saveSettingsMerged({
      ...base(),
      myWorkWatchedMergeRequests: [],
      editHistoryOrder: "oldest-first",
    });

    expect((disk.settings as AppSettings).myWorkWatchedMergeRequests).toEqual([
      watched,
    ]);
    expect(committed.myWorkWatchedMergeRequests).toEqual([watched]);
    expect(committed.editHistoryOrder).toBe("oldest-first");
  });
});

describe("default Review checkout persistence", () => {
  it("keeps only one explicit clone per origin and preserves it across reopening", async () => {
    const origin = reviewOriginKey("git.example.test", "first/sub/repo");
    const other = reviewOriginKey("git.example.test", "second/sub/repo");
    if (!origin || !other) throw new Error("missing fixture identity");
    const record = (path: string, reviewOrigin: string) => ({
      path,
      name: "repo",
      lastOpenedAt: "",
      reviewOrigin,
      reviewDefaultFor: reviewOrigin,
    });
    disk.settings = {
      ...base(),
      recentRepos: [
        record("/old", origin),
        record("/new", origin),
        record("/other", other),
      ],
    };
    await setDefaultReviewCheckout("/new", origin, true);
    await addRecentRepo({ path: "/new", name: "repo" });
    const read = async () =>
      (await loadSettings()).recentRepos.map((r) => [
        r.path,
        r.reviewDefaultFor,
      ]);
    expect(await read()).toEqual([
      ["/new", origin],
      ["/old", undefined],
      ["/other", other],
    ]);
    await setDefaultReviewCheckout("/new", origin, false);
    expect(await read()).toEqual([
      ["/new", undefined],
      ["/old", undefined],
      ["/other", other],
    ]);
  });
});

describe("registerScannedRepos", () => {
  it("appends new paths without refreshing matching entries or dropping local clones", async () => {
    const existing = {
      path: "C:/work/checkout",
      name: "workspace",
      alias: "Keep this",
      lastOpenedAt: "2026-12-01",
    };
    disk.settings = { ...base(), recentRepos: [existing] };
    const next = await registerScannedRepos([
      { path: "c:\\work\\checkout", name: "duplicate" },
      { path: "/another/checkout", name: "checkout" },
    ]);
    expect(next.recentRepos).toEqual([
      existing,
      { path: "/another/checkout", name: "checkout", lastOpenedAt: "" },
    ]);
  });

  it("keeps case-distinct and linked directories on registration and reopen", async () => {
    const existing = {
      path: "/scan/Project",
      name: "Project",
      alias: "Keep",
      lastOpenedAt: "2026-12-01",
    };
    const aliases = { path: "/insensitive/Project", name: "Project" };
    disk.settings = {
      ...base(),
      recentRepos: [existing, { ...aliases, lastOpenedAt: "" }],
    };
    const project = { path: "/scan/project", name: "project" };
    const linked = { path: "/scan/project-linked", name: "project-linked" };
    const next = await registerScannedRepos([
      project,
      linked,
      { path: "/insensitive/project", name: "project" },
    ]);
    expect(next.recentRepos.map((repo) => repo.path)).toEqual([
      existing.path,
      aliases.path,
      project.path,
      linked.path,
    ]);
    await addRecentRepo(project);
    expect((await loadSettings()).recentRepos).toEqual([
      expect.objectContaining(project),
      existing,
      expect.objectContaining(aliases),
      expect.objectContaining(linked),
    ]);
    await addRecentRepo({ path: "/insensitive/project", name: "project" });
    expect((await loadSettings()).recentRepos.map(({ path }) => path)).toEqual([
      "/insensitive/project",
      project.path,
      existing.path,
      linked.path,
    ]);
  });

  it("rejects a batch that would exceed the limit without evicting an existing row", async () => {
    const recentRepos = Array.from({ length: MAX_RECENT_REPOS }, (_, i) => ({
      path: "/repo/" + i,
      name: "repo " + i,
      lastOpenedAt: "2026-12-01",
    }));
    disk.settings = { ...base(), recentRepos };
    await expect(
      registerScannedRepos([{ path: "/new", name: "new" }]),
    ).rejects.toThrow("not have enough room");
    expect((await loadSettings()).recentRepos).toEqual(recentRepos);
  });
});
