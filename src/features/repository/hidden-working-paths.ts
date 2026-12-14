import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { useRepoIdentity } from "@/lib/git/queries/core";
import { repoIdentityStrict } from "@/lib/git/repo-identity";
import { toastError } from "@/lib/toast";

const STORE_PREFIX = "gd-working-hidden-paths:";
const STORE_CHANGE = "gd-working-hidden-paths-change";
const EMPTY = "[]";

export type HiddenWorkingPath = { path: string; folder: boolean };
export type WorkingPathVisibility = ReturnType<typeof useWorkingPathVisibility>;

function keyOf(path: string, folder: boolean) {
  const relative = path.replace(/\/+$/, "");
  return folder ? `${relative}/` : relative;
}

/** Folder rules use literal path-segment boundaries, not glob or substring matching. */
export function hiddenWorkingRule(
  rules: ReadonlySet<string>,
  path: string,
  folder = false,
): HiddenWorkingPath | undefined {
  if (!rules.size) return undefined;
  const relative = path.replace(/\/+$/, "");
  if (rules.has(keyOf(relative, folder))) return { path: relative, folder };
  for (
    let end = relative.lastIndexOf("/");
    end >= 0;
    end = relative.lastIndexOf("/", end - 1)
  ) {
    if (end === 0) break;
    const parent = relative.slice(0, end);
    if (rules.has(keyOf(parent, true))) return { path: parent, folder: true };
  }
  return undefined;
}

export function withoutHiddenWorkingPaths<T extends { path: string }>(
  entries: readonly T[],
  ruleFor: (path: string, folder?: boolean) => HiddenWorkingPath | undefined,
) {
  return entries.filter(
    (entry) => !ruleFor(entry.path, entry.path.endsWith("/")),
  );
}

function load(key: string | null) {
  if (!key) return EMPTY;
  try {
    return localStorage.getItem(key) ?? EMPTY;
  } catch {
    return EMPTY;
  }
}

function parse(raw: string): Set<string> {
  try {
    const value: unknown = JSON.parse(raw);
    return new Set(
      Array.isArray(value)
        ? value.filter(
            (x): x is string => typeof x === "string" && x.length > 0,
          )
        : [],
    );
  } catch {
    return new Set();
  }
}

function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (!event.key || event.key.startsWith(STORE_PREFIX)) listener();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(STORE_CHANGE, listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(STORE_CHANGE, listener);
  };
}

export function useWorkingPathVisibility(repoPath: string, active: boolean) {
  const identity = useRepoIdentity(active ? repoPath : null).data;
  const key =
    identity && identity !== repoPath ? STORE_PREFIX + identity : null;
  const [revealKey, setRevealKey] = useState<string | null>(null);
  const showHidden = key !== null && revealKey === key;
  const raw = useSyncExternalStore(
    subscribe,
    () => load(key),
    () => EMPTY,
  );
  const rules = useMemo(() => parse(raw), [raw]);
  const ruleFor = useCallback(
    (path: string, folder = false) => hiddenWorkingRule(rules, path, folder),
    [rules],
  );
  const obscured = useCallback(
    (path: string) => !showHidden && !!ruleFor(path, path.endsWith("/")),
    [showHidden, ruleFor],
  );

  function change(item: HiddenWorkingPath) {
    if (!key || !item.path) return;
    const restore = ruleFor(item.path, item.folder);
    void (async () => {
      // Never write a worktree-local fallback while the common identity is unresolved.
      if ((await repoIdentityStrict(repoPath)) !== identity) return;
      const next = parse(load(key));
      const rule = restore ?? item;
      const serialized = keyOf(rule.path, rule.folder);
      if (restore) next.delete(serialized);
      else next.add(serialized);
      localStorage.setItem(key, JSON.stringify([...next]));
      window.dispatchEvent(new Event(STORE_CHANGE));
    })().catch(toastError);
  }

  return {
    ready: key !== null,
    showHidden,
    ruleFor,
    obscured,
    change,
    toggleShowHidden: () => setRevealKey(showHidden ? null : key),
  };
}
