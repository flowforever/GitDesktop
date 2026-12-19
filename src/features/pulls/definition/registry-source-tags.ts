const PACKAGE_NAME = /^(?:@[a-z0-9_.-]+\/)?[a-z0-9][a-z0-9_.-]*$/;
const VERSION =
  /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

type NpmEntry = {
  name?: unknown;
  version?: unknown;
  resolved?: unknown;
  link?: unknown;
};

/** An exact registry version is only a hint for local tags, never provenance. */
export function lockedRegistryVersion(
  lockfile: string,
  name: string,
): string | null {
  if (!PACKAGE_NAME.test(name)) return null;
  try {
    const { packages } = JSON.parse(lockfile);
    if (!packages || typeof packages !== "object") return null;
    const suffix = `node_modules/${name}`;
    let version: string | null = null;
    for (const [path, entry] of Object.entries(packages)) {
      if (path !== suffix && !path.endsWith(`/${suffix}`)) continue;
      const data = entry as NpmEntry | null;
      if (
        !data ||
        data.link ||
        (data.name != null && data.name !== name) ||
        typeof data.version !== "string" ||
        data.version.length > 128 ||
        !VERSION.test(data.version) ||
        typeof data.resolved !== "string"
      )
        return null;
      const resolved = new URL(data.resolved);
      if (
        !["http:", "https:"].includes(resolved.protocol) ||
        !resolved.pathname.endsWith(".tgz") ||
        resolved.hash ||
        (version && version !== data.version)
      )
        return null;
      version = data.version;
    }
    return version;
  } catch {
    return null;
  }
}

export function registryVersionTagNames(
  name: string,
  version: string,
): string[] {
  if (
    !PACKAGE_NAME.test(name) ||
    version.length > 128 ||
    !VERSION.test(version)
  )
    return [];
  return [`${name}@${version}`, `v${version}`, version];
}
