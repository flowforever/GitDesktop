// Hash the complete remote namespace, not a checkout location, repo basename,
// MR number or tab index. Keep this palette order stable over time.
const TAB_COLORS = [
  "blue",
  "teal",
  "violet",
  "ochre",
  "rose",
  "indigo",
  "green",
  "plum",
] as const;

export function workTabColor(remotePath: string | null | undefined) {
  const path = remotePath
    ?.trim()
    .replace(/^\/+|\/+$/g, "")
    .replace(/\.git$/i, "")
    .toLowerCase();
  if (!path) return undefined;
  // FNV-1a is deterministic across themes, devices and sessions.
  let hash = 2166136261;
  for (const character of path) {
    hash = Math.imul(hash ^ (character.codePointAt(0) ?? 0), 16777619);
  }
  // Mix the high bits before choosing from a small power-of-two palette.
  hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
  hash ^= hash >>> 15;
  return TAB_COLORS[(hash >>> 0) % TAB_COLORS.length];
}
