import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { Markdown } from "@/components/markdown/markdown";
import {
  ReviewJiraProvider,
  ReviewJiraText,
} from "@/features/issues/ReviewJiraLinks";
import { JiraConnectionsSection } from "@/features/settings/JiraConnectionsSection";
import { normalizeJiraConnection } from "@/lib/jira/connection";
import { jiraPlainTextSegments } from "@/lib/jira/review-links";
import { type JiraCatalog, resolveJiraLink } from "@/lib/jira/store";

const api = vi.hoisted(() => ({
  read: vi.fn(),
  connect: vi.fn(),
  catalog: vi.fn(),
  update: vi.fn(),
  link: vi.fn(),
  browser: vi.fn(),
}));
vi.mock("@/lib/jira/api", async (load) => ({
  ...(await load<typeof import("@/lib/jira/api")>()),
  jiraIssueView: api.read,
  jiraSetAccount: api.connect,
}));
vi.mock("@/lib/jira/store", async (load) => ({
  ...(await load<typeof import("@/lib/jira/store")>()),
  getJiraCatalog: api.catalog,
  updateJiraCatalog: api.update,
  getJiraLink: api.link,
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: api.browser }));

const site = "https://jira.example.test/jira";
const connection = { site, kind: "data-center" as const, name: "Engineering" };
const link = { siteHost: site, projectKey: "WEB", projectName: "Web Platform" };

beforeEach(() => {
  vi.clearAllMocks();
  api.catalog.mockResolvedValue({ connections: [], defaultSite: null });
  api.connect.mockResolvedValue({ displayName: "Example user" });
  api.read.mockResolvedValue({
    key: "OPS-20",
    summary: "Verify staging",
    statusName: "In progress",
    descriptionMd: "Ready for review.",
  });
  api.link.mockResolvedValue(link);
  api.browser.mockResolvedValue(undefined);
});

it("keeps the exact HTTPS context path and rejects unsafe credential destinations", () => {
  expect(
    normalizeJiraConnection(
      "data-center",
      "https://JIRA.example.test:8443/jira/",
    ),
  ).toBe("https://jira.example.test:8443/jira");
  for (const invalid of [
    "http://jira.example.test/jira",
    "https://jira.example.test/../jira",
    "https://jira.example.test/%2e%2e/jira",
    "https://@jira.example.test/jira",
    "https://guest@jira.example.test",
    "https://jira.example.test/jira?x=1",
    "https://jira.example.test/jira#secret",
    "https://acme.atlassian.net/",
  ])
    expect(() => normalizeJiraConnection("data-center", invalid)).toThrow();
  expect(normalizeJiraConnection("cloud", "https://ACME.atlassian.net/")).toBe(
    "acme.atlassian.net",
  );
});

it("does not retarget an old project to a new default or revive a disabled binding", () => {
  const catalog: JiraCatalog = {
    connections: [connection],
    defaultSite: "other.atlassian.net",
  };
  expect(
    resolveJiraLink({ ...link, connectionMode: "default" }, catalog),
  ).toBeNull();
  expect(resolveJiraLink(link, catalog)).toEqual(link);
  expect(
    resolveJiraLink({ ...link, connectionMode: "disabled" }, catalog),
  ).toBeNull();
});

it("validates a PAT without persisting it in the Jira connection catalog", async () => {
  const user = userEvent.setup();
  let catalog: JiraCatalog = { connections: [], defaultSite: null };
  api.catalog.mockImplementation(async () => catalog);
  api.update.mockImplementation(
    async (update: (value: JiraCatalog) => JiraCatalog) => {
      catalog = update(catalog);
    },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <JiraConnectionsSection />
    </QueryClientProvider>,
  );
  await user.click(screen.getByRole("button", { name: "Add Jira connection" }));
  await user.selectOptions(
    screen.getByLabelText("Instance type"),
    "data-center",
  );
  await user.type(screen.getByLabelText("Display name"), "Engineering");
  await user.type(screen.getByLabelText("Jira site"), `${site}/`);
  await user.type(
    screen.getByLabelText("Personal access token"),
    "fixture-pat",
  );
  await user.click(screen.getByRole("button", { name: "Test and save" }));
  await screen.findByText("Jira connection saved.");
  expect(api.connect).toHaveBeenCalledWith(site, "", "fixture-pat");
  expect(catalog).toEqual({ connections: [connection], defaultSite: null });
  await user.click(screen.getByRole("button", { name: "Set as default" }));
  await waitFor(() => expect(catalog.defaultSite).toBe(site));
  expect(JSON.stringify(catalog)).not.toContain("fixture-pat");
});

it("opens a ticket from Review on its repo's Jira site without rewriting explicit links or code", async () => {
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReviewJiraProvider repoPath="/repo" requestIdentity="mr:1">
        <ReviewJiraText text="Fix WEB-42" />
        <Markdown>
          {
            "See OPS-20 and `WEB-3`. [WEB-4](https://example.test/link)\n\n```\nWEB-5\n```"
          }
        </Markdown>
      </ReviewJiraProvider>
    </QueryClientProvider>,
  );
  const jira = await screen.findByRole("link", { name: "OPS-20" });
  expect(jira).toHaveAttribute("href", `${site}/browse/OPS-20`);
  expect(screen.getByRole("link", { name: "WEB-42" })).toHaveAttribute(
    "href",
    `${site}/browse/WEB-42`,
  );
  expect(screen.queryByRole("link", { name: "WEB-3" })).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "WEB-5" })).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "WEB-4" })).toHaveAttribute(
    "href",
    "https://example.test/link",
  );
  expect(api.read).not.toHaveBeenCalled();
  await user.click(jira);
  expect(
    await screen.findByText("OPS-20 · Verify staging"),
  ).toBeInTheDocument();
  expect(api.read).toHaveBeenCalledWith(site, "OPS-20");
  await user.click(screen.getByRole("button", { name: "Open in Jira" }));
  expect(api.browser).toHaveBeenCalledWith(`${site}/browse/OPS-20`);
});

it("preserves plaintext URLs, bracket links and code in title or commit text", () => {
  const text =
    "web-1 `WEB-2` https://foo.test/WEB-3 [WEB-4](https://foo.test) and misc-5 OPS-6";
  const segments = jiraPlainTextSegments(text, "WEB");
  expect(segments.map((p) => p.text).join("")).toBe(text);
  expect(segments.flatMap((p) => (p.key ? [p.key] : []))).toEqual([
    "WEB-1",
    "OPS-6",
  ]);
});
