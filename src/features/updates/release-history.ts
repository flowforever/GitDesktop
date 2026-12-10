const RELEASES = "https://api.github.com/repos/flowforever/GitDesktop/releases";
const PAGE_SIZE = 50;
const MAX_PAGES = 12;

type Version = [number, number, number];
export interface ReleaseNote {
  version: string;
  body: string;
}

function parseVersion(value: string): Version | null {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(value);
  if (!match) return null;
  const parts: Version = [Number(match[1]), Number(match[2]), Number(match[3])];
  return parts.every(Number.isSafeInteger) ? parts : null;
}

function compare(a: Version, b: Version): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

export function hasReleaseHistoryRange(installed: string, candidate: string) {
  const low = parseVersion(installed);
  const high = parseVersion(candidate);
  return low !== null && high !== null && compare(high, low) > 0;
}

export async function loadReleaseHistory(
  installed: string,
  candidate: string,
  signal: AbortSignal,
): Promise<ReleaseNote[]> {
  const low = parseVersion(installed);
  const high = parseVersion(candidate);
  if (!low || !high || compare(high, low) <= 0) return [];
  const notes = new Map<string, ReleaseNote & { semver: Version }>();
  for (let page = 1; page <= MAX_PAGES; page++) {
    const result = await fetch(
      `${RELEASES}?per_page=${PAGE_SIZE}&page=${page}`,
      {
        headers: { Accept: "application/vnd.github+json" },
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        signal,
      },
    );
    if (!result.ok) throw new Error("Release history was unavailable.");
    const rows: unknown = await result.json();
    if (!Array.isArray(rows)) throw new Error("Invalid release history.");
    for (const row of rows) {
      if (
        !row ||
        row.draft !== false ||
        row.prerelease !== false ||
        typeof row.tag_name !== "string" ||
        !row.tag_name.startsWith("fork-v")
      ) {
        continue;
      }
      const version = row.tag_name.slice("fork-v".length);
      const semver = parseVersion(version);
      if (
        semver &&
        compare(semver, low) > 0 &&
        compare(semver, high) <= 0 &&
        !notes.has(version)
      ) {
        notes.set(version, {
          version,
          semver,
          body: typeof row.body === "string" ? row.body.trim() : "",
        });
      }
    }
    // GitHub lists by release creation, not SemVer: do not stop on the first
    // tag below the lower bound or silently show a truncated history.
    if (
      rows.length < PAGE_SIZE ||
      (result.headers.has("link") &&
        !/\brel="next"/.test(result.headers.get("link") ?? ""))
    ) {
      return [...notes.values()]
        .sort((a, b) => compare(b.semver, a.semver))
        .map(({ version, body }) => ({ version, body }));
    }
  }
  throw new Error("Release history pagination limit reached.");
}
