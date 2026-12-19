import { withAppStoreLock } from "@/lib/app-store-lock";
import { foldIdentityKey, repoIdentity } from "@/lib/git/repo-identity";
import {
  memoizedStoreLoader,
  reloadToleratingEmptyStore,
} from "@/lib/plugin-store";
import { writeWithRollback } from "@/lib/plugin-store-rollback";
import { type JiraConnectionKind, normalizeJiraConnection } from "./connection";

/** A repo's link to a Jira project. Personal app-data — never written into the
 *  repo itself — keyed by the repo's worktree-stable identity so the link is
 *  shared across the main checkout and every worktree. */
export interface JiraLink {
  /** The Atlassian site host, e.g. `mycompany.atlassian.net`. */
  siteHost: string;
  /** The project key, e.g. `PROJ`. */
  projectKey: string;
  /** The project's display name, cached for the section header + picker. */
  projectName: string;
  connectionMode?: "default" | "explicit" | "disabled";
}

// Personal app-data — one link per repo, keyed by repo identity.
const STORE_FILE = "jira-links.json";
const CATALOG_KEY = "__jira_connections_v1__";

export interface JiraConnection {
  site: string;
  kind: JiraConnectionKind;
  accountId?: string;
  revision?: string;
  name: string;
}

export interface JiraCatalog {
  connections: JiraConnection[];
  defaultSite: string | null;
}

function readCatalog(raw: unknown): JiraCatalog {
  const catalog = raw as Partial<JiraCatalog> | undefined;
  const connections: JiraConnection[] = [];
  if (Array.isArray(catalog?.connections)) {
    for (const row of catalog.connections) {
      if (
        !row ||
        (row.kind !== "cloud" && row.kind !== "data-center") ||
        typeof row.site !== "string" ||
        typeof row.name !== "string"
      )
        continue;
      try {
        const site = normalizeJiraConnection(row.kind, row.site);
        if (!connections.some((existing) => existing.site === site))
          connections.push({
            site,
            kind: row.kind,
            name: row.name,
            accountId:
              typeof row.accountId === "string" ? row.accountId : undefined,
            revision:
              typeof row.revision === "string" ? row.revision : undefined,
          });
      } catch {
        // Bad hand-edited rows cannot become credential destinations.
      }
    }
  }
  return {
    connections,
    defaultSite: connections.some((c) => c.site === catalog?.defaultSite)
      ? (catalog?.defaultSite ?? null)
      : null,
  };
}

export async function getJiraCatalog(): Promise<JiraCatalog> {
  return readCatalog(await (await getStore()).get(CATALOG_KEY));
}

export async function updateJiraCatalog(
  update: (previous: JiraCatalog) => JiraCatalog,
): Promise<void> {
  await serialize(() =>
    withAppStoreLock(STORE_FILE, async () => {
      await reloadRaw();
      const store = await getStore();
      return writeWithRollback(store, async () => {
        const previous = await getJiraCatalog();
        const next = readCatalog(update(previous));
        for (const connection of previous.connections) {
          const updated = next.connections.find(
            (c) => c.site === connection.site,
          );
          if (!updated || updated.revision !== connection.revision)
            await store.delete(projectCatalogStorageKey(connection.site));
        }
        await store.set(CATALOG_KEY, next);
        await store.save();
      });
    }),
  );
}

const projectCatalogStorageKey = (site: string) =>
  `__jira_projects_v1__:${site}`;

export async function getJiraProjects(site: string): Promise<unknown> {
  return (await getStore()).get(projectCatalogStorageKey(site));
}

export async function storeJiraProjects(
  connection: JiraConnection,
  catalog: unknown,
): Promise<void> {
  await serialize(() =>
    withAppStoreLock(STORE_FILE, async () => {
      await reloadRaw();
      const latest = (await getJiraCatalog()).connections.find(
        (c) => c.site === connection.site,
      );
      if (!latest || latest.revision !== connection.revision) return;
      const store = await getStore();
      return writeWithRollback(store, async () => {
        await store.set(projectCatalogStorageKey(connection.site), catalog);
        await store.save();
      });
    }),
  );
}

const getStore = memoizedStoreLoader(STORE_FILE);

// Serialize every read-modify-write on this store (and the reload) through one
// in-process queue — mirrors the local-issue/PR stores. Without it two
// overlapping mutations each reload the SAME disk snapshot before either saves,
// and the later write drops the earlier one's change. Each mutation force-saves
// (autosave is off for this store) so each reload sees a current one, and takes
// the cross-instance store lock around its reload→save against other processes.
let opChain: Promise<unknown> = Promise.resolve();
function serialize<T>(op: () => Promise<T>): Promise<T> {
  const run = opChain.then(op, op);
  // Keep the queue alive whether `op` fulfilled or rejected; callers still get `run`.
  opChain = run.catch(() => undefined);
  return run;
}

async function reloadRaw(): Promise<void> {
  await reloadToleratingEmptyStore(await getStore());
}

/** Type-guard an untrusted stored value into a JiraLink; `null` when malformed
 *  (so a hand-edited or partially-corrupt entry can never crash a read). */
function asLink(v: unknown): JiraLink | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (
    typeof o.siteHost !== "string" ||
    typeof o.projectKey !== "string" ||
    typeof o.projectName !== "string"
  ) {
    return null;
  }
  return {
    siteHost: o.siteHost,
    projectKey: o.projectKey,
    projectName: o.projectName,
    ...(o.connectionMode === "default" ||
    o.connectionMode === "explicit" ||
    o.connectionMode === "disabled"
      ? { connectionMode: o.connectionMode }
      : {}),
  };
}

/** The identity value wins over any legacy checkout-path value when folding a
 *  single-value store (per foldIdentityKey's contract). */
const preferIdentity = (id: JiraLink | undefined, legacy: JiraLink): JiraLink =>
  id ?? legacy;

/** This repo's Jira link (or `null` when unlinked). Read-only path: merges in a
 *  record still under a legacy checkout-path key (folded on the next mutation),
 *  so a worktree-created link shows up right away. */
export async function getJiraLinkPreference(
  repo: string,
): Promise<JiraLink | null> {
  const store = await getStore();
  const id = await repoIdentity(repo);
  const primary = asLink(await store.get(id));
  if (primary) return primary;
  if (id === repo) return null;
  return asLink(await store.get(repo));
}

export function resolveJiraLink(
  preference: JiraLink | null,
  catalog: JiraCatalog,
): JiraLink | null {
  if (!preference || preference.connectionMode === "disabled") return null;
  if (
    preference.connectionMode === "default" &&
    catalog.defaultSite !== preference.siteHost
  )
    return null;
  return preference;
}

export async function getJiraLink(repo: string): Promise<JiraLink | null> {
  const preference = await getJiraLinkPreference(repo);
  if (preference?.connectionMode !== "default")
    return preference?.connectionMode === "disabled" ? null : preference;
  return resolveJiraLink(preference, await getJiraCatalog());
}

/** Identity store key for `repo` (`identity` resolved before the store lock),
 *  folding any legacy checkout-path record onto it once. Call under the lock after
 *  `reloadRaw`. */
async function keyFor(repo: string, identity: string): Promise<string> {
  const store = await getStore();
  return foldIdentityKey<JiraLink>(
    store,
    "jira-links",
    repo,
    identity,
    preferIdentity,
  );
}

/** Link (or re-link) `repo` to a Jira project. */
export async function setJiraLink(
  repo: string,
  link: JiraLink,
): Promise<JiraLink> {
  return serialize(async () => {
    const identity = await repoIdentity(repo);
    return withAppStoreLock(STORE_FILE, async () => {
      await reloadRaw();
      const store = await getStore();
      return writeWithRollback(store, async () => {
        const key = await keyFor(repo, identity);
        await store.set(key, link);
        // Autosave is off for this store: only this save persists, before the next
        // serialized reload.
        await store.save();
        return link;
      });
    });
  });
}

/** Remove `repo`'s Jira link (does NOT clear the local Jira credential — the site
 *  account may serve other repos). */
export async function clearJiraLink(repo: string): Promise<void> {
  return serialize(async () => {
    const identity = await repoIdentity(repo);
    await withAppStoreLock(STORE_FILE, async () => {
      await reloadRaw();
      const store = await getStore();
      return writeWithRollback(store, async () => {
        const key = await keyFor(repo, identity);
        await store.delete(key);
        await store.save();
      });
    });
  });
}
