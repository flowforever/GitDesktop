import type { RecentRepo } from "./api";

/** Include the web port and entire namespace, not the repo list's display group. */
export function reviewOriginKey(
  authority: string | null | undefined,
  path: string | null | undefined,
): string | undefined {
  return authority && path
    ? JSON.stringify([authority.toLowerCase(), path.toLowerCase()])
    : undefined;
}

/** Recents are in open order. The first checkout is the implicit default. */
export function reviewDefaults(
  repos: readonly RecentRepo[],
  originOf: (repo: RecentRepo) => string | undefined,
): Map<string, RecentRepo> {
  const defaults = new Map<string, RecentRepo>();
  for (const repo of repos) {
    const origin = originOf(repo);
    if (
      origin &&
      (!defaults.has(origin) ||
        (repo.reviewDefaultFor === origin &&
          defaults.get(origin)?.reviewDefaultFor !== origin))
    ) {
      defaults.set(origin, repo);
    }
  }
  return defaults;
}

export function compareGroupedRepos(a: RecentRepo, b: RecentRepo): number {
  const compare = (left: string, right: string) => {
    const x = left.toLowerCase();
    const y = right.toLowerCase();
    return x < y ? -1 : x > y ? 1 : 0;
  };
  return (
    compare(a.repoName ?? a.name, b.repoName ?? b.name) ||
    compare(a.path, b.path)
  );
}
