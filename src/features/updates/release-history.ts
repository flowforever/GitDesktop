import { isTauri } from "@tauri-apps/api/core";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { recordDiagnostic } from "@/lib/diagnostics";

const RELEASES =
  "https://api.github.com/repos/flowforever/GitEverything/releases";
export const RELEASES_PAGE =
  "https://github.com/flowforever/GitEverything/releases";
const ATOM_NAMESPACE = "http://www.w3.org/2005/Atom";
const PAGE_SIZE = 50;
const MAX_PAGES = 12;
const PRIMARY_TIMEOUT_MS = 6_000;

class ReleaseApiTimeout extends Error {}
class ReleaseApiRateLimit extends Error {}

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

async function loadBoundedApiHistory(
  low: Version,
  high: Version,
  signal: AbortSignal,
): Promise<ReleaseNote[]> {
  // Reserve the rest of the disclosure's deadline for the fallback.
  if (signal.aborted) throw signal.reason;
  const primary = new AbortController();
  const cancel = () => primary.abort();
  signal.addEventListener("abort", cancel, { once: true });
  const deadline = setTimeout(
    () => primary.abort(new ReleaseApiTimeout()),
    PRIMARY_TIMEOUT_MS,
  );
  try {
    return await loadApiHistory(low, high, primary.signal);
  } catch (error) {
    throw primary.signal.aborted ? primary.signal.reason : error;
  } finally {
    clearTimeout(deadline);
    signal.removeEventListener("abort", cancel);
  }
}

async function loadApiHistory(
  low: Version,
  high: Version,
  signal: AbortSignal,
): Promise<ReleaseNote[]> {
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
    if (
      result.status === 429 ||
      (result.status === 403 &&
        result.headers.get("x-ratelimit-remaining") === "0")
    ) {
      throw new ReleaseApiRateLimit();
    }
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

function atomHtmlToText(html: string): string {
  // Template contents are inert and never inserted into the document.
  const template = document.createElement("template");
  template.innerHTML = html;
  const chunks: string[] = [];
  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      chunks.push(node.textContent ?? "");
      return;
    }
    const name = node.nodeName.toLowerCase();
    if (
      ["script", "style", "template", "iframe", "object", "svg"].includes(name)
    )
      return;
    if (name === "br") chunks.push("\n");
    if (name === "li") chunks.push("\n• ");
    node.childNodes.forEach(visit);
    if (/^(?:h[1-6]|p|div|pre|li)$/.test(name)) chunks.push("\n");
  };
  visit(template.content);
  return chunks
    .join("")
    .replace(/\n[ \t]*\n+/g, "\n")
    .trim();
}

async function loadRecentHistory(
  low: Version,
  high: Version,
  signal: AbortSignal,
): Promise<ReleaseNote[]> {
  // The public release feed uses GitHub's website, not its rate-limited REST API.
  // Use Tauri HTTP on desktop because github.com does not grant browser CORS.
  const send = isTauri() ? tauriFetch : fetch;
  const response = await send(`${RELEASES_PAGE}.atom`, {
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal,
    maxRedirections: 0,
  });
  if (!response.ok) throw new Error("Release feed was unavailable.");
  const xml = await response.text();
  if (xml.includes("<!DOCTYPE")) throw new Error("Invalid release feed.");
  const feed = new DOMParser().parseFromString(xml, "application/xml");
  if (
    feed.documentElement.namespaceURI !== ATOM_NAMESPACE ||
    feed.documentElement.localName !== "feed"
  )
    throw new Error("Invalid release feed.");
  const notes = new Map<string, ReleaseNote & { semver: Version }>();
  for (const entry of feed.getElementsByTagNameNS(ATOM_NAMESPACE, "entry")) {
    const url = Array.from(entry.getElementsByTagNameNS(ATOM_NAMESPACE, "link"))
      .find((link) => link.getAttribute("rel") === "alternate")
      ?.getAttribute("href");
    const prefix = `${RELEASES_PAGE}/tag/fork-v`;
    if (!url?.startsWith(prefix)) continue;
    const version = url.slice(prefix.length);
    const semver = parseVersion(version);
    if (
      !semver ||
      compare(semver, low) <= 0 ||
      compare(semver, high) > 0 ||
      notes.has(version)
    )
      continue;
    const content = entry.getElementsByTagNameNS(ATOM_NAMESPACE, "content")[0];
    const body = content?.textContent ?? "";
    notes.set(version, {
      version,
      semver,
      body:
        content?.getAttribute("type") === "html"
          ? atomHtmlToText(body)
          : body.trim(),
    });
  }
  if (!notes.size) throw new Error("No matching recent releases.");
  return [...notes.values()]
    .sort((a, b) => compare(b.semver, a.semver))
    .map(({ version, body }) => ({ version, body }));
}

export async function loadReleaseHistory(
  installed: string,
  candidate: string,
  signal: AbortSignal,
): Promise<{ notes: ReleaseNote[]; recentOnly: boolean }> {
  const low = parseVersion(installed);
  const high = parseVersion(candidate);
  if (!low || !high || compare(high, low) <= 0)
    return { notes: [], recentOnly: false };
  try {
    const notes = await loadBoundedApiHistory(low, high, signal);
    if (!signal.aborted) recordDiagnostic("release_notes_api_loaded");
    return { notes, recentOnly: false };
  } catch (error) {
    if (signal.aborted) throw error;
    if (error instanceof ReleaseApiRateLimit) {
      recordDiagnostic("release_notes_api_rate_limited");
    } else if (error instanceof ReleaseApiTimeout) {
      recordDiagnostic("release_notes_api_timeout");
    } else {
      recordDiagnostic("release_notes_api_failed");
    }
    try {
      const notes = await loadRecentHistory(low, high, signal);
      if (!signal.aborted) recordDiagnostic("release_notes_feed_loaded");
      return { notes, recentOnly: true };
    } catch (fallbackError) {
      if (!signal.aborted || signal.reason?.name === "TimeoutError") {
        recordDiagnostic("release_notes_feed_failed");
      }
      throw fallbackError;
    }
  }
}
