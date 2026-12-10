import { invoke } from "@/lib/tauri/invoke";

type NativeCheckoutKeys = (string | null)[];

function spelling(path: string): string {
  // A backslash is a legal filename byte in an absolute POSIX path.
  const windows = /^(?:[a-z]:[/\\]|\\\\)/i.test(path);
  const normalized = windows ? path.replace(/\\/g, "/") : path;
  return normalized.replace(/\/+$/, "") || "/";
}

/** Resolve existing directories by filesystem identity, not git common-dir or
 * remote. If a path cannot be inspected, compare its spelling without folding
 * case: never discard another checkout on a guess. */
export async function resolveCheckoutPaths(
  paths: readonly string[],
): Promise<Map<string, string>> {
  const unique = [...new Set(paths)];
  const keys = new Map(unique.map((p) => [p, checkoutPathSpelling(p)]));
  if (!unique.length) return keys;
  const native = await invoke<NativeCheckoutKeys>(
    "local_checkout_directory_keys",
    { paths: unique },
  ).catch(() => null);
  if (native?.length === unique.length) {
    for (const [index, key] of native.entries()) {
      if (key) keys.set(unique[index], `directory:${key}`);
    }
  }
  return keys;
}

export function checkoutPathSpelling(path: string): string {
  return `path:${spelling(path)}`;
}
