import { useQuery } from "@tanstack/react-query";
import { useAiEnabled } from "@/lib/settings/queries";
import { invoke } from "@/lib/tauri/invoke";

export type RepositoryActivity = {
  repoPath: string;
  timestamp: number;
  editing: boolean;
};

const FOUR_HOURS = 4 * 60 * 60 * 1000;
const EMPTY: RepositoryActivity[] = [];

export function useRecentRepositoryActivity(visible: boolean) {
  const aiEnabled = useAiEnabled();
  const enabled = visible && aiEnabled;
  const query = useQuery({
    queryKey: ["agent-progress", "recent-repositories"],
    queryFn: () =>
      invoke<RepositoryActivity[]>("agent_progress_recent_repositories"),
    enabled,
    networkMode: "always",
    retry: false,
    refetchInterval: 10_000,
  });
  return enabled && !query.isError ? (query.data ?? EMPTY) : EMPTY;
}

export function repositorySections<
  R extends { path: string; pinned?: boolean },
>(repos: readonly R[], activity: readonly RepositoryActivity[], now: number) {
  const local = new Map(repos.map((repo) => [repo.path, repo]));
  const latest = new Map<string, RepositoryActivity>();
  for (const event of activity) {
    if (
      !local.has(event.repoPath) ||
      !Number.isFinite(event.timestamp) ||
      event.timestamp > now ||
      now - event.timestamp > FOUR_HOURS
    )
      continue;
    const previous = latest.get(event.repoPath);
    if (!previous || previous.timestamp < event.timestamp)
      latest.set(event.repoPath, event);
  }
  const recent = [...latest.values()]
    .sort(
      (a, b) =>
        b.timestamp - a.timestamp || a.repoPath.localeCompare(b.repoPath),
    )
    .flatMap((event) => {
      const repo = local.get(event.repoPath);
      return repo ? [repo] : [];
    });
  const pinned = repos.filter(
    (repo) => repo.pinned === true && !latest.has(repo.path),
  );
  return { recent, pinned, latest };
}
