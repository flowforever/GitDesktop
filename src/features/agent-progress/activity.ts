import { type QueryClient, useQuery } from "@tanstack/react-query";
import { sameCheckout } from "@/lib/git/worktree-default-path";
import { queryClient } from "@/lib/query-client";
import { loadSettings } from "@/lib/settings/api";
import { settingsKeys, useAiEnabled } from "@/lib/settings/queries";
import { invoke } from "@/lib/tauri/invoke";

export type AgentProvider = "codex" | "claude";
export type AgentConnection = {
  provider: AgentProvider;
  configPath: string;
  installed: boolean;
  supported?: boolean;
  lastEventAt: number | null;
};
export type AgentProgressSettings = {
  scopeRoots: string[];
  autoTrackRegistered?: boolean;
  providers: AgentConnection[];
};
export type AgentProgressConfig = AgentConnection & { changes: string[] };
export type AgentFileEvent = {
  provider: AgentProvider;
  sessionId: string;
  toolUseId: string;
  worktreePath: string;
  paths: string[];
  status: "pending" | "reported" | "uncertain" | "ended";
  timestamp: number;
};
type WorktreeEvents = { scopeEnabled: boolean; events: AgentFileEvent[] };

export const agentProgressSettingsKey = ["agent-progress", "settings"] as const;
export function useAgentProgressSettings(
  enabled = true,
  client?: QueryClient,
  live = false,
) {
  return useQuery(
    {
      queryKey: agentProgressSettingsKey,
      queryFn: () => invoke<AgentProgressSettings>("agent_progress_settings"),
      enabled,
      networkMode: "always",
      staleTime: 10_000,
      retry: false,
      refetchInterval: (query) =>
        live &&
        query.state.data?.providers.some((provider) => provider.installed)
          ? 4000
          : false,
    },
    client,
  );
}

export function useWorktreeActivity(repoPath: string, visible: boolean) {
  const aiVisible = useAiEnabled();
  const settings = useAgentProgressSettings(aiVisible && visible);
  const auto = settings.data?.autoTrackRegistered === true;
  const enabled =
    aiVisible && visible && (auto || Boolean(settings.data?.scopeRoots.length));
  const query = useQuery({
    queryKey: ["agent-progress", "events", repoPath],
    queryFn: () => invoke<WorktreeEvents>("agent_progress_read", { repoPath }),
    enabled,
    networkMode: "always",
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.scopeEnabled === false ? (auto ? 4000 : false) : 1500,
  });
  return enabled && !query.isError && query.data?.scopeEnabled
    ? query.data.events
    : EMPTY_EVENTS;
}

export function useActiveAgentEdits(visible = true) {
  // WorkDocumentBar already uses the shared desktop client explicitly (it also
  // runs outside an ambient provider in standalone tab and updater tests).
  const uiSettings = useQuery(
    {
      queryKey: settingsKeys.settings,
      queryFn: loadSettings,
      staleTime: Number.POSITIVE_INFINITY,
      networkMode: "always",
      enabled: visible,
    },
    queryClient,
  );
  const aiVisible =
    visible && Boolean(uiSettings.data && !uiSettings.data.hideAi);
  const settings = useAgentProgressSettings(aiVisible, queryClient);
  const enabled =
    aiVisible &&
    (settings.data?.autoTrackRegistered === true ||
      Boolean(settings.data?.scopeRoots.length));
  const query = useQuery(
    {
      queryKey: ["agent-progress", "active"],
      queryFn: () => invoke<AgentFileEvent[]>("agent_progress_active"),
      enabled,
      networkMode: "always",
      retry: false,
      refetchInterval: 1500,
    },
    queryClient,
  );
  return enabled && !query.isError
    ? (query.data ?? EMPTY_EVENTS)
    : EMPTY_EVENTS;
}

export function recentAgentFiles(
  events: readonly AgentFileEvent[],
  changed: ReadonlySet<string>,
  limit = 12,
) {
  const marks = fileActivityMarks(events, changed);
  const byFile = new Map<string, { path: string; timestamp: number }>();
  for (const event of events) {
    if (event.status === "ended") continue;
    for (const path of event.paths) {
      const prior = byFile.get(path);
      if (!prior || prior.timestamp < event.timestamp)
        byFile.set(path, { path, timestamp: event.timestamp });
    }
  }
  return Array.from(byFile.values())
    .sort((a, b) => b.timestamp - a.timestamp || a.path.localeCompare(b.path))
    .slice(0, limit)
    .map((file) => ({
      ...file,
      mark: marks.get(file.path) ?? ("awaiting" as const),
      hasDiff: changed.has(file.path),
    }));
}

export function followableFiles(
  events: readonly AgentFileEvent[],
  changed: ReadonlySet<string>,
  afterMs: number,
  confirmedAtMs: number,
): { path: string; timestamp: number }[] {
  return recentAgentFiles(events, changed, 256)
    .filter(
      (file) =>
        file.hasDiff &&
        file.mark === "reported" &&
        file.timestamp > afterMs &&
        file.timestamp <= confirmedAtMs,
    )
    .sort((a, b) => a.timestamp - b.timestamp || a.path.localeCompare(b.path));
}

export const EMPTY_EVENTS: AgentFileEvent[] = [];

export function providerName(provider: AgentProvider) {
  return provider === "codex" ? "Codex" : "Claude Code";
}

type TimedCheckout = { path: string; lastActivityMs: number | null };

export function latestWorktreeActivityMs(
  tree: TimedCheckout,
  events: readonly AgentFileEvent[],
): number | null {
  let latest = tree.lastActivityMs;
  for (const event of events) {
    if (
      sameCheckout(event.worktreePath, tree.path) &&
      (latest === null || event.timestamp > latest)
    ) {
      latest = event.timestamp;
    }
  }
  return latest;
}

export function recentWorktreesFirst<T extends TimedCheckout>(
  worktrees: readonly T[],
  events: readonly AgentFileEvent[],
): T[] {
  return worktrees
    .map((tree) => ({
      tree,
      latestMs:
        latestWorktreeActivityMs(tree, events) ?? Number.NEGATIVE_INFINITY,
    }))
    .sort(
      (a, b) =>
        b.latestMs - a.latestMs || a.tree.path.localeCompare(b.tree.path),
    )
    .map(({ tree }) => tree);
}

export type FileActivityMark = "editing" | "reported" | "uncertain";
export function fileActivityMarks(
  events: readonly AgentFileEvent[],
  changed: ReadonlySet<string>,
): Map<string, FileActivityMark> {
  const byFile = new Map<string, AgentFileEvent[]>();
  for (const event of events) {
    if (event.status === "ended") continue;
    for (const path of event.paths) {
      const matches = byFile.get(path) ?? [];
      matches.push(event);
      byFile.set(path, matches);
    }
  }

  const marks = new Map<string, FileActivityMark>();
  for (const [path, matches] of byFile) {
    const actors = new Set(
      matches.map((event) => `${event.provider}:${event.sessionId}`),
    );
    const latest = matches.reduce((a, b) =>
      a.timestamp > b.timestamp ? a : b,
    );
    if (matches.some((event) => event.status === "pending"))
      marks.set(path, "editing");
    else if (actors.size > 1) marks.set(path, "uncertain");
    else if (changed.has(path))
      marks.set(path, latest.status === "reported" ? "reported" : "uncertain");
  }
  return marks;
}
