import { useCallback, useSyncExternalStore } from "react";
import { normalizeJiraConnection } from "./connection";

// Store only a random cache generation and lifecycle state, never credentials.
// The storage event propagates a change to other windows of the same app origin.
const prefix = "giteverything.jira.credential-scope:";
const initial = { revision: "", phase: "active" } as const;
type Scope = {
  revision: string;
  phase: "active" | "changing" | "disconnected";
};
const scopes = new Map<string, Scope>();
const listeners = new Set<() => void>();

let storageFailed = false;
const inFlight = new Set<string>();

function normalizedSite(raw: string) {
  for (const kind of ["cloud", "data-center"] as const) {
    try {
      return normalizeJiraConnection(kind, raw);
    } catch {
      // Leave blank or incomplete Settings drafts unscoped.
    }
  }
  return raw;
}

function publish() {
  for (const listener of listeners) listener();
}

function persisted(site: string): Scope | undefined {
  if (storageFailed) return undefined;
  try {
    const raw = localStorage.getItem(prefix + site);
    if (!raw) return undefined;
    const value = JSON.parse(raw) as Partial<Scope>;
    if (
      typeof value.revision === "string" &&
      (value.phase === "active" ||
        value.phase === "changing" ||
        value.phase === "disconnected")
    )
      return { revision: value.revision, phase: value.phase };
  } catch {
    // Storage is optional; the local window still isolates its query cache.
  }
}

export function jiraCredentialScope(site: string): Scope {
  site = normalizedSite(site);
  const previous = scopes.get(site) ?? initial;
  const value = persisted(site);
  if (
    !value ||
    (value.revision === previous.revision && value.phase === previous.phase)
  )
    return previous;
  scopes.set(site, value);
  return value;
}

function setScope(site: string, scope: Scope) {
  site = normalizedSite(site);
  scopes.set(site, scope);
  try {
    localStorage.setItem(prefix + site, JSON.stringify(scope));
  } catch {
    // Do not overwrite a locally held transition with a stale persisted scope.
    storageFailed = true;
  }
  publish();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function useJiraCredentialScope(site: string) {
  const snapshot = useCallback(() => jiraCredentialScope(site), [site]);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

export function useJiraCredentialScopeList(sites: readonly string[]) {
  const snapshot = () =>
    JSON.stringify(sites.map((site) => jiraCredentialScope(site)));
  return JSON.parse(
    useSyncExternalStore(subscribe, snapshot, snapshot),
  ) as Scope[];
}

/** Hold all account-sensitive reads *before* the first credential IPC call. */
export async function changeJiraCredential<T>(
  site: string,
  finish: "active" | "disconnected",
  operation: () => Promise<T>,
): Promise<T> {
  const canonical = normalizedSite(site);
  async function change() {
    if (inFlight.has(canonical))
      throw new Error("This Jira connection is already being updated.");
    inFlight.add(canonical);
    const prior = jiraCredentialScope(canonical);
    const revision = crypto.randomUUID();
    setScope(canonical, { revision, phase: "changing" });
    let phase: "active" | "disconnected" =
      prior.phase === "disconnected" ? prior.phase : "active";
    try {
      const result = await operation();
      phase = finish;
      return result;
    } finally {
      if (jiraCredentialScope(canonical).revision === revision)
        setScope(canonical, { revision: crypto.randomUUID(), phase });
      inFlight.delete(canonical);
    }
  }
  // Shared browser-origin lock serializes credential IPC across webview windows
  // where supported. The held state is synchronous inside the initiating window.
  return navigator.locks
    ? navigator.locks.request(prefix + canonical, change)
    : change();
}

export function jiraScopedKey<T extends readonly unknown[]>(
  key: T,
  scope: Scope,
) {
  // Retain initial keys for callers with no credential transition yet.
  return scope.revision ? [...key, scope.revision] : key;
}

export function jiraKeyMatchesScope(
  key: readonly unknown[],
  baselineLength: number,
  scope: Scope,
) {
  return scope.revision
    ? key.length === baselineLength + 1 && key.at(-1) === scope.revision
    : key.length === baselineLength;
}

/** Fence a remote Jira request against a credential change before or after I/O. */
export async function withJiraCredentialScope<T>(
  site: string,
  scope: Scope,
  read: () => Promise<T>,
) {
  const matches = () =>
    scope.phase === "active" &&
    jiraCredentialScope(site).revision === scope.revision &&
    jiraCredentialScope(site).phase === "active";
  const changed = () =>
    new Error("The Jira connection changed. Open this issue again.");
  if (!matches()) throw changed();
  const value = await read();
  if (!matches()) throw changed();
  return value;
}
