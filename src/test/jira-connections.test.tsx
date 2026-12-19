import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { Markdown } from "@/components/markdown/markdown";
import {
  ReviewJiraProvider,
  ReviewJiraText,
} from "@/features/issues/ReviewJiraLinks";
import { JiraConnectionsSection } from "@/features/settings/JiraConnectionsSection";
import { normalizeJiraConnection } from "@/lib/jira/connection";
import {
  changeJiraCredential,
  jiraCredentialScope,
} from "@/lib/jira/credential-scope";
import { useJiraIssue, useJiraIssues } from "@/lib/jira/queries";
import { jiraPlainTextSegments } from "@/lib/jira/review-links";
import { type JiraCatalog, resolveJiraLink } from "@/lib/jira/store";

const api = vi.hoisted(() => ({
  read: vi.fn(),
  list: vi.fn(),
  connect: vi.fn(),
  catalog: vi.fn(),
  update: vi.fn(),
  link: vi.fn(),
  browser: vi.fn(),
  projects: vi.fn(),
  stored: new Map<string, unknown>(),
}));
vi.mock("@/lib/jira/api", async (load) => ({
  ...(await load<typeof import("@/lib/jira/api")>()),
  jiraIssueView: api.read,
  jiraIssueList: api.list,
  jiraProjectCatalog: api.projects,
  jiraSetAccount: api.connect,
}));
vi.mock("@/lib/jira/store", async (load) => ({
  ...(await load<typeof import("@/lib/jira/store")>()),
  getJiraCatalog: api.catalog,
  updateJiraCatalog: api.update,
  getJiraLink: api.link,
  getJiraProjects: async (site: string) => api.stored.get(site),
  storeJiraProjects: async (connection: { site: string }, catalog: unknown) => {
    api.stored.set(connection.site, catalog);
  },
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: api.browser }));

const site = "https://jira.example.test/jira";
const connection = { site, kind: "data-center" as const, name: "Engineering" };
const link = { siteHost: site, projectKey: "WEB", projectName: "Web Platform" };

beforeEach(() => {
  vi.clearAllMocks();
  api.catalog.mockResolvedValue({ connections: [], defaultSite: null });
  api.stored.clear();
  api.connect.mockResolvedValue({
    displayName: "Example user",
    accountId: "fixture-user",
  });
  api.projects.mockResolvedValue({
    accountId: "fixture-user",
    projects: [
      ...Array.from({ length: 50 }, (_, n) => ({
        key: `PROJ${n}`,
        name: "Project",
      })),
      { key: "OPS", name: "Ops" },
      { key: "WEB", name: "Web" },
    ],
  });
  api.read.mockResolvedValue({
    key: "OPS-20",
    summary: "Verify staging",
    statusName: "In progress",
    statusCategory: "indeterminate",
    priorityName: "High",
    assignee: { id: "avery", label: "Avery Morgan", avatarUrl: "" },
    descriptionMd: "Ready for review.",
    descriptionHtml: `<h4>Validation</h4><ul><li><strong>Ready</strong> for review</li></ul>
      <table><tbody><tr><th>Stage</th><td>QA</td></tr></tbody></table>
      <pre><code>pnpm test</code></pre><blockquote>Safe quote</blockquote>
      <a href="/jira/browse/OPS-22">Related ticket</a>
      <a href="javascript:void(0)">Unsafe link</a>
      <img src="https://example.test/remote.png" alt="Unexpected"><iframe src="https://example.test"></iframe>`,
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
  expect(catalog).toEqual({
    connections: [
      {
        ...connection,
        accountId: "fixture-user",
        revision: expect.any(String),
      },
    ],
    defaultSite: null,
  });
  await user.click(screen.getByRole("button", { name: "Set as default" }));
  await waitFor(() => expect(catalog.defaultSite).toBe(site));
  expect(JSON.stringify(catalog)).not.toContain("fixture-pat");
});

it("opens a project beyond the first page from Review without a repo link without rewriting explicit links or code", async () => {
  const user = userEvent.setup();
  api.catalog.mockResolvedValue({
    connections: [connection],
    defaultSite: null,
  });
  api.link.mockResolvedValue(null);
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
  expect(api.link).not.toHaveBeenCalled();
  expect(api.stored.get(site)).toMatchObject({ accountId: "fixture-user" });
  expect(api.projects).toHaveBeenCalledTimes(1);
  await user.click(jira);
  expect(api.browser).toHaveBeenCalledExactlyOnceWith(`${site}/browse/OPS-20`);
  expect(api.read).not.toHaveBeenCalled();
  expect(screen.queryByRole("heading", { name: "Verify staging" })).toBeNull();

  await user.unhover(jira);
  await user.hover(jira);
  expect(
    await screen.findByRole("heading", { name: "Verify staging" }),
  ).toBeVisible();
  expect(screen.getByText("Avery Morgan")).toBeVisible();
  expect(screen.getByText("High")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Validation" })).toBeVisible();
  expect(within(screen.getByRole("table")).getByText("QA")).toBeVisible();
  expect(screen.getByText("Ready").tagName).toBe("STRONG");
  expect(screen.getByText("pnpm test").tagName).toBe("CODE");
  expect(screen.getByRole("link", { name: "Related ticket" })).toHaveAttribute(
    "href",
    `${site}/browse/OPS-22`,
  );
  expect(screen.queryByRole("link", { name: "Unsafe link" })).toBeNull();
  expect(screen.queryByRole("img", { name: "Unexpected" })).toBeNull();
  expect(document.querySelector("iframe")).toBeNull();
  const handle = screen.getByRole("button", { name: "Resize Jira preview" });
  const popup = handle.closest<HTMLElement>("[aria-labelledby]");
  if (!popup) throw new Error("Missing Jira preview");
  expect(popup).toHaveClass("w-[40rem]", "h-[min(75dvh,30rem)]");
  expect(popup).toHaveClass(
    "max-w-[min(calc(100dvw-1.5rem),var(--available-width))]",
    "max-h-[min(calc(100dvh-1.5rem),var(--available-height))]",
  );
  vi.spyOn(popup, "getBoundingClientRect").mockReturnValue(
    new DOMRect(100, 100, 640, 480),
  );
  fireEvent.keyDown(handle, { key: "ArrowRight" });
  expect(popup.style.width).toBe("664px");
  fireEvent.keyDown(handle, { key: "ArrowDown" });
  expect(popup.style.height).toBe("504px");
  expect(api.read).toHaveBeenCalledWith(site, "OPS-20");

  const externalLink = screen.getByRole("link", { name: "Open in Jira" });
  await user.hover(externalLink);
  await new Promise((resolve) => setTimeout(resolve, 280));
  expect(externalLink).toBeVisible();
  await user.keyboard("{Escape}");
  expect(externalLink).not.toBeInTheDocument();

  await user.tab({ shift: true });
  const titleLink = screen.getByRole("link", { name: "WEB-42" });
  expect(titleLink).toHaveFocus();
  expect(
    await screen.findByRole("heading", { name: "Verify staging" }),
  ).toBeVisible();
  await user.keyboard("{Enter}");
  expect(api.browser).toHaveBeenLastCalledWith(`${site}/browse/WEB-42`);
  expect(screen.queryByRole("heading", { name: "Verify staging" })).toBeNull();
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

it("keeps an ambiguous key plain without a matching default and refreshes at six hours", async () => {
  const { findJiraProject, projectCatalogIsFresh, PROJECT_REFRESH_MS } =
    await import("@/lib/jira/project-catalog");
  const first = {
    site,
    catalog: {
      accountId: "one",
      fetchedAt: 10,
      projects: [{ key: "WEB", name: "Web" }],
    },
  };
  const second = {
    site: "cloud.atlassian.net",
    catalog: { ...first.catalog, accountId: "two" },
  };
  expect(
    findJiraProject("WEB-9", [first, second], "elsewhere.atlassian.net"),
  ).toBeNull();
  expect(findJiraProject("WEB-9", [first, second], second.site)?.siteHost).toBe(
    second.site,
  );
  expect(findJiraProject("WEB-9", [first], second.site)?.siteHost).toBe(
    first.site,
  );
  expect(projectCatalogIsFresh(10, 10 + PROJECT_REFRESH_MS - 1)).toBe(true);
  expect(projectCatalogIsFresh(10, 10 + PROJECT_REFRESH_MS)).toBe(false);
});

it("retains an expired catalog when refresh fails and never reuses it for another account", async () => {
  const { PROJECT_REFRESH_MS } = await import("@/lib/jira/project-catalog");
  api.stored.set(site, {
    accountId: "old-account",
    revision: "old",
    credentialRevision: jiraCredentialScope(site).revision,
    fetchedAt: Date.now() - PROJECT_REFRESH_MS,
    projects: [{ key: "WEB", name: "Web" }],
  });
  api.projects.mockRejectedValue(new Error("offline"));
  api.catalog.mockResolvedValue({
    connections: [{ ...connection, accountId: "old-account", revision: "old" }],
    defaultSite: null,
  });
  const first = render(
    <QueryClientProvider client={new QueryClient()}>
      <ReviewJiraProvider repoPath="/a" requestIdentity="mr:2">
        <ReviewJiraText text="WEB-10" />
      </ReviewJiraProvider>
    </QueryClientProvider>,
  );
  await screen.findByRole("link", { name: "WEB-10" });
  first.unmount();
  api.catalog.mockResolvedValue({
    connections: [{ ...connection, accountId: "new-account", revision: "new" }],
    defaultSite: null,
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReviewJiraProvider repoPath="/b" requestIdentity="mr:3">
        <ReviewJiraText text="WEB-11" />
      </ReviewJiraProvider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(api.projects).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole("link", { name: "WEB-11" })).toBeNull();
  expect(api.stored.get(site)).toMatchObject({ accountId: "old-account" });
});

it.each([false, true])(
  "navigates to the parent inside the preview and returns (parent failure: %s)",
  async (parentFails) => {
    const user = userEvent.setup();
    api.catalog.mockResolvedValue({
      connections: [connection],
      defaultSite: null,
    });
    let completeParent: () => void = () => undefined;
    const pendingParent = new Promise<void>((resolve) => {
      completeParent = resolve;
    });
    api.read.mockImplementation(async (_site: string, key: string) => {
      if (key === "OPS-20") {
        return {
          key,
          summary: "Empty subtask",
          parent: { key: "OTHER-10", summary: "Parent title" },
          descriptionMd: "",
        };
      }
      await pendingParent;
      if (parentFails) throw new Error("Parent unavailable");
      return {
        key,
        summary: "Parent title",
        descriptionMd: "**Parent details**",
        parent: { key: "OPS-20", summary: "Cycle back to the original" },
      };
    });
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <ReviewJiraProvider repoPath="/repo" requestIdentity="mr:1">
          <ReviewJiraText text="Fix OPS-20" />
        </ReviewJiraProvider>
      </QueryClientProvider>,
    );

    await user.hover(await screen.findByRole("link", { name: "OPS-20" }));
    const parent = await screen.findByRole("button", {
      name: "Parent ticket: OTHER-10",
    });
    expect(screen.getByText("No description provided.")).toBeVisible();
    expect(api.read).not.toHaveBeenCalledWith(site, "OTHER-10");
    await user.click(parent);
    expect(api.read).toHaveBeenCalledWith(site, "OTHER-10");
    expect(screen.queryByRole("heading", { name: "Empty subtask" })).toBeNull();
    expect(screen.getByText("Loading Jira issue…")).toBeVisible();
    expect(screen.getByRole("link", { name: "Open in Jira" })).toHaveAttribute(
      "href",
      `${site}/browse/OTHER-10`,
    );
    completeParent();
    if (parentFails) {
      expect(await screen.findByRole("alert")).toBeVisible();
    } else {
      expect(await screen.findByText("Parent details")).toBeVisible();
      expect(
        screen.queryByRole("button", { name: /Parent ticket:/ }),
      ).toBeNull();
    }
    expect(api.browser).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole("button", { name: "Back to previous Jira ticket" }),
    );
    expect(
      await screen.findByRole("heading", { name: "Empty subtask" }),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "Open in Jira" })).toHaveAttribute(
      "href",
      `${site}/browse/OPS-20`,
    );
  },
);

it("never shows account A's cached or late Jira issue or parent after replacing A with denied B", async () => {
  const scoped = { ...link, siteHost: "https://isolated.example.test/jira" };
  let phase: "A" | "B" = "A";
  let releaseA: (value: unknown) => void = () => undefined;
  const fromA = new Promise((resolve) => {
    releaseA = resolve;
  });
  api.read.mockImplementation(async (_site, key) => {
    if (phase === "B") throw new Error(key === "WEB-42" ? "403" : "404");
    if (key === "WEB-41") return fromA;
    return { summary: "Restricted A detail" };
  });
  api.list.mockImplementation(async () => {
    if (phase === "B") throw new Error("403");
    return [{ key: "WEB-42", summary: "Restricted A list" }];
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(
    () => ({
      issue: useJiraIssue("/repo", scoped, "WEB-42"),
      parent: useJiraIssue("/repo", scoped, "WEB-41"),
      list: useJiraIssues("/repo", scoped, "all"),
    }),
    { wrapper },
  );
  await waitFor(() => {
    expect(result.current.issue.data?.summary).toBe("Restricted A detail");
    expect(result.current.list.data?.[0].summary).toBe("Restricted A list");
    expect(api.read).toHaveBeenCalledWith(scoped.siteHost, "WEB-41");
  });
  let completeB: () => void = () => undefined;
  const saving = new Promise<void>((resolve) => {
    completeB = resolve;
  });
  let changed: Promise<void> = Promise.resolve();
  await act(async () => {
    changed = changeJiraCredential(scoped.siteHost, "active", () => saving);
    phase = "B";
  });
  expect(result.current.issue.data).toBeUndefined();
  expect(result.current.list.data).toBeUndefined();
  await act(async () => {
    completeB();
    await changed;
    releaseA({ summary: "Restricted A parent arrived late" });
  });
  await waitFor(() => {
    expect(result.current.parent.isError).toBe(true);
    expect(result.current.issue.isError).toBe(true);
    expect(result.current.list.isError).toBe(true);
  });
  expect(result.current.issue.data).toBeUndefined();
  expect(result.current.parent.data).toBeUndefined();
  expect(result.current.list.data).toBeUndefined();
});

it("drops cached Jira detail and rejects a late list after disconnect", async () => {
  const scoped = { ...link, siteHost: "https://disconnect.example.test/jira" };
  api.read.mockResolvedValue({ summary: "Restricted before disconnect" });
  let releaseList: (value: unknown) => void = () => undefined;
  api.list.mockReturnValue(
    new Promise((resolve) => {
      releaseList = resolve;
    }),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(
    () => ({
      issue: useJiraIssue("/repo", scoped, "WEB-43"),
      list: useJiraIssues("/repo", scoped, "all"),
    }),
    { wrapper },
  );
  await waitFor(() => {
    expect(result.current.issue.data?.summary).toBe(
      "Restricted before disconnect",
    );
    expect(api.list).toHaveBeenCalledTimes(1);
  });
  await act(async () => {
    await changeJiraCredential(
      scoped.siteHost,
      "disconnected",
      async () => undefined,
    );
    releaseList([{ key: "WEB-43", summary: "Late disconnected list" }]);
  });
  expect(result.current.issue.data).toBeUndefined();
  expect(result.current.list.data).toBeUndefined();
  expect(api.list).toHaveBeenCalledTimes(1);
  expect(api.read).toHaveBeenCalledTimes(1);
});

it("closes the parent preview when the account changes on the same site", async () => {
  const user = userEvent.setup();
  api.catalog.mockResolvedValue({
    connections: [connection],
    defaultSite: null,
  });
  api.read.mockImplementation(async (_host, key) => ({
    key,
    summary: key === "OPS-20" ? "Subtask" : "Original parent",
    descriptionMd: "",
    parent: key === "OPS-20" ? { key: "WEB-42" } : undefined,
  }));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReviewJiraProvider repoPath="/repo" requestIdentity="mr:1">
        <ReviewJiraText text="OPS-20" />
      </ReviewJiraProvider>
    </QueryClientProvider>,
  );
  const anchor = await screen.findByRole("link", { name: "OPS-20" });
  await user.hover(anchor);
  await user.click(
    await screen.findByRole("button", { name: "Parent ticket: WEB-42" }),
  );
  await screen.findByText("Original parent");
  api.read.mockClear();
  api.read.mockResolvedValue({
    key: "OPS-20",
    summary: "New account subtask",
    descriptionMd: "",
  });
  await act(async () => {
    await changeJiraCredential(site, "active", async () => undefined);
  });
  expect(screen.queryByText("Original parent")).not.toBeInTheDocument();
  expect(api.read).not.toHaveBeenCalled();
  await user.hover(await screen.findByRole("link", { name: "OPS-20" }));
  await screen.findByText("New account subtask");
  expect(api.read).toHaveBeenCalledExactlyOnceWith(site, "OPS-20");
});
