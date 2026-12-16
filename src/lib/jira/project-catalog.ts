import { useQueries } from "@tanstack/react-query";
import { useMemo } from "react";
import { jiraProjectCatalog } from "./api";
import {
  jiraCredentialScope,
  readJiraCredentialScope,
  useJiraCredentialScopeList,
} from "./credential-scope";
import { useJiraCatalog } from "./queries";
import {
  getJiraProjects,
  type JiraConnection,
  type JiraLink,
  storeJiraProjects,
} from "./store";

export const PROJECT_REFRESH_MS = 6 * 60 * 60 * 1000;
const retryDelay = 60_000;

export interface CachedJiraProjects {
  accountId: string;
  revision?: string;
  credentialRevision?: string;
  fetchedAt: number;
  projects: { key: string; name: string }[];
}

function readEntry(
  value: unknown,
  connection: JiraConnection,
  credentialRevision: string,
) {
  const row = value as Partial<CachedJiraProjects> | undefined;
  if (
    !row ||
    typeof row.accountId !== "string" ||
    !row.accountId ||
    typeof row.fetchedAt !== "number" ||
    row.revision !== connection.revision ||
    (row.credentialRevision ?? "") !== credentialRevision ||
    (connection.accountId && row.accountId !== connection.accountId) ||
    !Array.isArray(row.projects)
  )
    return null;
  return {
    accountId: row.accountId,
    revision: row.revision,
    credentialRevision: row.credentialRevision,
    fetchedAt: row.fetchedAt,
    projects: row.projects.filter(
      (p) => p && typeof p.key === "string" && typeof p.name === "string",
    ),
  };
}

export function projectCatalogIsFresh(fetchedAt: number, now: number) {
  return fetchedAt <= now && now - fetchedAt < PROJECT_REFRESH_MS;
}

const active = new Map<string, Promise<CachedJiraProjects>>();

async function loadProjects(
  connection: JiraConnection,
  scope: ReturnType<typeof jiraCredentialScope>,
) {
  const prior = readEntry(
    await getJiraProjects(connection.site),
    connection,
    scope.revision,
  );
  if (prior && projectCatalogIsFresh(prior.fetchedAt, Date.now())) return prior;
  let catalog: Awaited<ReturnType<typeof jiraProjectCatalog>>;
  try {
    catalog = await readJiraCredentialScope(connection.site, scope, () =>
      jiraProjectCatalog(connection.site),
    );
  } catch (error) {
    if (
      prior &&
      jiraCredentialScope(connection.site).revision === scope.revision
    )
      return prior;
    throw error;
  }
  if (
    !catalog.accountId ||
    (connection.accountId && connection.accountId !== catalog.accountId)
  )
    throw new Error(
      "The Jira credential changed; test the connection in Settings.",
    );
  const next: CachedJiraProjects = {
    accountId: catalog.accountId,
    revision: connection.revision,
    credentialRevision: scope.revision,
    fetchedAt: Date.now(),
    projects: catalog.projects.map(({ key, name }) => ({ key, name })),
  };
  await readJiraCredentialScope(connection.site, scope, () =>
    storeJiraProjects(connection, next),
  );
  return next;
}

function refresh(
  connection: JiraConnection,
  scope: ReturnType<typeof jiraCredentialScope>,
) {
  const key = JSON.stringify([
    connection.site,
    connection.revision,
    scope.revision,
  ]);
  let pending = active.get(key);
  if (!pending) {
    pending = loadProjects(connection, scope).finally(() => active.delete(key));
    active.set(key, pending);
  }
  return pending;
}

export function findJiraProject(
  key: string,
  connections: readonly { site: string; catalog?: CachedJiraProjects }[],
  defaultSite: string | null,
): JiraLink | null {
  const projectKey = key.replace(/-\d+$/, "").toUpperCase();
  const matches = connections.flatMap(({ site, catalog }) => {
    const row = catalog?.projects.find(
      (p) => p.key.toUpperCase() === projectKey,
    );
    return row
      ? [{ siteHost: site, projectKey: row.key, projectName: row.name }]
      : [];
  });
  const preferred = matches.find((m) => m.siteHost === defaultSite);
  if (preferred) return preferred;
  return matches.length === 1 && connections.every((c) => c.catalog)
    ? matches[0]
    : null;
}

export function useJiraProjectCatalogs() {
  const catalog = useJiraCatalog().data;
  const connections = catalog?.connections ?? [];
  const scopes = useJiraCredentialScopeList(connections.map((c) => c.site));
  const results = useQueries({
    queries: connections.map((connection, i) => ({
      queryKey: [
        "jira-project-catalog",
        connection.site,
        connection.revision,
        scopes[i].revision,
      ],
      queryFn: () =>
        readJiraCredentialScope(connection.site, scopes[i], () =>
          refresh(connection, scopes[i]),
        ),
      enabled: scopes[i].phase === "active",
      networkMode: "always" as const,
      staleTime: 0,
      retry: false,
      refetchOnWindowFocus: true,
      refetchIntervalInBackground: true,
      refetchInterval: (query: { state: { data?: CachedJiraProjects } }) => {
        const timestamp = query.state.data?.fetchedAt;
        if (
          timestamp !== undefined &&
          projectCatalogIsFresh(timestamp, Date.now())
        )
          return Math.max(1, timestamp + PROJECT_REFRESH_MS - Date.now());
        return retryDelay;
      },
    })),
    combine: (rows) => rows.map((row) => row.data),
  });
  return useMemo(() => {
    const sources = (catalog?.connections ?? []).map((c, i) => ({
      site: c.site,
      catalog: results[i],
    }));
    return (key: string) =>
      findJiraProject(key, sources, catalog?.defaultSite ?? null);
  }, [catalog, results]);
}

export function JiraProjectCatalogRefresh() {
  useJiraProjectCatalogs();
  return null;
}
