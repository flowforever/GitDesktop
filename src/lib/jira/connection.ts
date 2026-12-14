export type JiraConnectionKind = "cloud" | "data-center";

export function normalizeJiraConnection(
  kind: JiraConnectionKind,
  value: string,
): string {
  const input = value.trim();
  if (kind === "cloud") {
    const host = input
      .replace(/^https?:\/\//i, "")
      .replace(/\/+$/, "")
      .toLowerCase();
    if (/^[a-z0-9-]+\.atlassian\.net$/.test(host)) return host;
    throw new Error("Enter a Jira Cloud site such as yourteam.atlassian.net.");
  }
  let url: URL | null = null;
  try {
    url = new URL(input);
  } catch {
    // The HTTPS validation below reports an actionable message.
  }
  if (
    !input.startsWith("https://") ||
    input.slice("https://".length).split("/")[0]?.includes("@") ||
    /[\\%]/.test(input) ||
    input.split("/").some((part) => part === "." || part === "..") ||
    !url ||
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    input.includes("?") ||
    input.includes("#") ||
    !/^\/[a-z0-9/._~-]*$/i.test(url.pathname) ||
    /^[a-z0-9-]+\.atlassian\.net$/i.test(url.host)
  ) {
    throw new Error(
      "Enter the HTTPS base URL for Jira Data Center, including its context path if it has one.",
    );
  }
  return url.href.replace(/\/+$/, "");
}

export function jiraBrowserUrl(site: string, key: string): string {
  const url = site.startsWith("https://") ? site : `https://${site}`;
  return `${url}/browse/${encodeURIComponent(key)}`;
}
