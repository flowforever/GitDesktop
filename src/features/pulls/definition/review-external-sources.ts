import {
  gitCodeSnapshotFile,
  gitCodeSnapshotListing,
} from "@/lib/git/api/pr-snapshot";
import { gitRemoteUrl } from "@/lib/git/api/remotes";
import { FULL_OID_RE } from "@/lib/git/oid";
import { DEFINITION_FILE_RE } from "./review-definition-types";

export type PackageSourceOrigin = {
  repoPath: string;
  commit: string;
  path: string;
};

type SourcePin = { name: string; remote: string; commit: string };
const PACKAGE_NAME = /^(?:@[a-z0-9_.-]+\/)?[a-z0-9][a-z0-9_.-]*$/;
const MAX_DEPENDENCIES = 4;
const MAX_COPIES = 12;
const MAX_EXTERNAL_FILES = 40;

export function dependencySourceIdentity(value: string): string | null {
  const raw = value.trim().replace(/^git\+/, "");
  const scp =
    !raw.includes("://") && /^([^@/\s]+)@([^:/\s]+):([^\s]+)$/.exec(raw);
  try {
    const url = new URL(scp ? `ssh://${scp[1]}@${scp[2]}/${scp[3]}` : raw);
    if (
      !["https:", "http:", "ssh:", "git:"].includes(url.protocol) ||
      !url.hostname ||
      url.search ||
      url.hash
    )
      return null;
    const path = url.pathname.replace(/^\/+|\/+$/g, "").replace(/\.git$/, "");
    if (
      path.split("/").length < 2 ||
      !path
        .split("/")
        .every(
          (part) => /^[a-z0-9_.-]+$/i.test(part) && ![".", ".."].includes(part),
        )
    )
      return null;
    return `${url.host.toLowerCase()}/${url.hostname === "github.com" ? path.toLowerCase() : path}`;
  } catch {
    return null;
  }
}

/** A registry version or tag name cannot prove a Git object. Only exact Git
 * pins recorded by npm in the selected snapshot are eligible here. */
export function pinnedGitDependencies(lockfile: string): SourcePin[] {
  try {
    const root = JSON.parse(lockfile);
    if (!root?.packages || typeof root.packages !== "object") return [];
    const names = new Map<string, SourcePin | null>();
    for (const [path, value] of Object.entries(root.packages)) {
      const name = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)$/.exec(
        path,
      )?.[1];
      if (!name || !PACKAGE_NAME.test(name)) continue;
      const resolved = (value as { resolved?: unknown } | null)?.resolved;
      const split =
        typeof resolved === "string"
          ? /^(.*)#([0-9a-f]+)$/i.exec(resolved)
          : null;
      const remote =
        split && FULL_OID_RE.test(split[2])
          ? dependencySourceIdentity(split[1])
          : null;
      const pin =
        remote && split
          ? { name, remote, commit: split[2].toLowerCase() }
          : null;
      if (!names.has(name)) names.set(name, pin);
      else {
        const previous = names.get(name);
        if (
          !previous ||
          !pin ||
          previous.remote !== pin.remote ||
          previous.commit !== pin.commit
        )
          names.set(name, null);
      }
    }
    return [...names.values()].filter(
      (value): value is SourcePin => value !== null,
    );
  } catch {
    return [];
  }
}

export async function readRegisteredGitPackageSources({
  lockfile,
  repoPaths,
  decode,
  current,
  origins,
}: {
  lockfile: string;
  repoPaths: readonly string[];
  decode: (
    data: Awaited<ReturnType<typeof gitCodeSnapshotFile>>,
  ) => string | null;
  current: () => boolean;
  origins?: Map<string, PackageSourceOrigin>;
}) {
  const pins = pinnedGitDependencies(lockfile).slice(0, MAX_DEPENDENCIES);
  const paths = [...new Set(repoPaths)].slice(0, 256);
  const out: Record<string, string> = Object.create(null);
  if (!pins.length) return out;
  const wanted = new Set(pins.map((pin) => pin.remote));
  const copies = new Map<string, string[]>();
  for (let i = 0; i < paths.length && current(); i += 8) {
    const batch = await Promise.allSettled(
      paths
        .slice(i, i + 8)
        .map(
          async (repoPath) =>
            [
              repoPath,
              dependencySourceIdentity(await gitRemoteUrl(repoPath, "origin")),
            ] as const,
        ),
    );
    for (const answer of batch) {
      if (answer.status !== "fulfilled") continue;
      const [repoPath, remote] = answer.value;
      if (!remote || !wanted.has(remote)) continue;
      const ls = copies.get(remote) ?? [];
      if (ls.length < MAX_COPIES) ls.push(repoPath);
      copies.set(remote, ls);
    }
  }
  for (const pin of pins) {
    for (const repoPath of copies.get(pin.remote) ?? []) {
      if (!current()) return out;
      try {
        const tree = await gitCodeSnapshotListing(repoPath, pin.commit);
        if (tree.revision !== pin.commit) continue;
        const manifest = decode(
          await gitCodeSnapshotFile(repoPath, tree.revision, "package.json"),
        );
        if (!manifest || JSON.parse(manifest)?.name !== pin.name) continue;
        const prefix = `node_modules/${pin.name}/`;
        out[prefix + "package.json"] = manifest;
        const candidates = tree.paths
          .filter(
            ({ undecodable, path }) =>
              !undecodable && DEFINITION_FILE_RE.test(path),
          )
          .slice(0, MAX_EXTERNAL_FILES);
        let chars = 0;
        for (let i = 0; i < candidates.length && current(); i += 6) {
          const batch = await Promise.allSettled(
            candidates
              .slice(i, i + 6)
              .map(
                async ({ path }) =>
                  [
                    path,
                    decode(
                      await gitCodeSnapshotFile(repoPath, tree.revision, path),
                    ),
                  ] as const,
              ),
          );
          for (const answer of batch) {
            if (answer.status !== "fulfilled") continue;
            const [path, value] = answer.value;
            if (value && (chars += value.length) <= 350_000) {
              const virtual = prefix + path;
              out[virtual] = value;
              origins?.set(virtual, { repoPath, commit: tree.revision, path });
            }
          }
        }
        break;
      } catch {
        // A missing object in one clone is not proof all copies lack it.
      }
    }
  }
  return out;
}
