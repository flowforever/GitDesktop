import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { openUrl } from "@tauri-apps/plugin-opener";
import { act, fireEvent, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Markdown } from "@/components/markdown/markdown";
import {
  type FollowReviewMrLink,
  ReviewMrLinkContext,
} from "@/components/markdown/review-link-context";
import { followReviewMrLink } from "@/features/pulls/review-mr-links";
import { WorkspaceMrLinks } from "@/features/pulls/WorkspaceMrLinks";
import { prDetailsOptions } from "@/lib/git/queries";
import type { MyWorkItem, PrDetails } from "@/lib/git/types";
import type { RecentRepo } from "@/lib/settings/api";
import { useUiStore } from "@/lib/stores/ui";
import { documentId, type MrDocument } from "@/lib/stores/work-documents";
import { installTransport } from "@/lib/transport";

vi.mock("@tauri-apps/plugin-opener", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/plugin-opener")>()),
  openUrl: vi.fn(async () => undefined),
}));

const native = vi.hoisted(() => ({
  label: "",
  emitTo: vi.fn(async () => undefined),
}));
vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  isTauri: () => !!native.label,
}));
vi.mock("@tauri-apps/api/event", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/event")>()),
  emitTo: native.emitTo,
}));
vi.mock("@tauri-apps/api/window", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/window")>()),
  getCurrentWindow: () => ({ label: native.label }),
}));

const store = () => useUiStore.getState();
const source: MrDocument = {
  host: "git.test",
  repoFullName: "team/sub/source",
  number: 7,
  title: "Source review",
  repoPath: "/repos/source",
  repoName: "source",
  url: "https://git.test/team/sub/source/-/merge_requests/7",
};

const neighbor: MrDocument = {
  ...source,
  number: 42,
  title: "Linked review",
  url: "https://git.test/team/sub/source/-/merge_requests/42",
};
const crossUrl = "https://git.test/team/sub/other/-/merge_requests/42";

let transport: ReturnType<
  typeof vi.fn<
    (cmd: string, args?: Record<string, unknown>) => Promise<unknown>
  >
>;
beforeEach(() => {
  vi.clearAllMocks();
  native.label = "";
  useUiStore.setState(useUiStore.getInitialState(), true);
  transport = vi.fn(async (command, args) => {
    if (command === "validate_repo") {
      return { root: args?.path, name: String(args?.path).split("/").pop() };
    }
    if (command === "repo_origin_path") {
      return {
        provider: "gitlab",
        host: "git.test",
        authority: "git.test",
        path: `team/sub/${String(args?.repoPath).split("/").pop()}`,
      };
    }
    if (command === "gitlab_work_watch_mr") {
      expect(args?.url).toBe(crossUrl);
      return {
        item: {
          provider: "gitlab",
          isPullRequest: true,
          host: "git.test",
          repoOwner: "sub",
          repoName: "other",
          repoFullName: "team/sub/other",
          number: 42,
          title: "Other project",
          url: crossUrl,
        } satisfies Partial<MyWorkItem>,
      };
    }
    throw new Error(`Unexpected command ${command}`);
  });
  installTransport({
    invoke: <T,>(cmd: string, args?: Record<string, unknown>) =>
      transport(cmd, args) as Promise<T>,
  });
  store().openPr({
    kind: "remote",
    repoPath: source.repoPath,
    repoName: source.repoName,
    ref: String(source.number),
    section: null,
    document: source,
  });
});

function renderLink(body: string, recents: RecentRepo[] = []) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(
    prDetailsOptions(source.repoPath, neighbor.number, "origin").queryKey,
    {
      number: neighbor.number,
      url: neighbor.url,
      title: neighbor.title,
    } as PrDetails,
  );
  const route: FollowReviewMrLink = (target, mounted) =>
    followReviewMrLink(target, {
      queryClient: client,
      current: source,
      recents,
      mounted,
    });
  const view = render(
    <QueryClientProvider client={client}>
      <ReviewMrLinkContext value={route}>
        <Markdown
          refs={{
            provider: "gitlab",
            repoPath: source.repoPath,
            lens: "origin",
          }}
        >
          {body}
        </Markdown>
      </ReviewMrLinkContext>
    </QueryClientProvider>,
  );
  const link = view.container.querySelector<HTMLAnchorElement>("a");
  if (!link) throw new Error("no review link rendered");
  return {
    click: () => act(async () => fireEvent.click(link)),
    unmount: view.unmount,
  };
}

describe("GitLab MR links in Code Review", () => {
  it.each([
    ["a short reference", "Related to !42."],
    ["a direct URL", `[Related review](${neighbor.url})`],
    [
      "a root-relative MR link",
      "[Related review](/team/sub/source/-/merge_requests/42)",
    ],
  ])("opens %s in a separate Review tab, then reuses it", async (_, text) => {
    const { click } = renderLink(text);
    await click();
    expect(store().workDocuments.documents).toEqual([source, neighbor]);
    expect(store().workDocuments.activeId).toBe(documentId(neighbor));
    expect(store().workDocuments.repositories ?? []).toHaveLength(0);
    expect(openUrl).not.toHaveBeenCalled();
    await act(async () => store().activateWorkDocument(documentId(source)));
    await click();
    expect(store().workDocuments.documents).toHaveLength(2);
    expect(store().workDocuments.activeId).toBe(documentId(neighbor));
  });

  it("hands a link from a detached review to the main window without editing the detached tabs", async () => {
    const { click } = renderLink("See !42");
    native.label = "mr-review-source";
    await click();
    expect(native.emitTo).toHaveBeenCalledWith(
      { kind: "WebviewWindow", label: "main" },
      "review-link-document",
      neighbor,
    );
    expect(store().workDocuments.documents).toEqual([source]);
  });

  it("opens a different project by its verified clone, not by the MR number alone", async () => {
    const { click } = renderLink(`[Other review](${crossUrl})`, [
      {
        path: "/repos/other",
        name: "other",
        host: "git.test",
        owner: "sub",
        lastOpenedAt: "",
      },
    ]);
    await click();
    expect(store().workDocuments.documents).toMatchObject([
      source,
      { repoPath: "/repos/other", repoFullName: "team/sub/other", number: 42 },
    ]);
    expect(store().workDocuments.repositories ?? []).toHaveLength(0);
    expect(openUrl).not.toHaveBeenCalled();
  });

  it("uses the selected default Review clone across projects", async () => {
    const origin = JSON.stringify(["git.test", "team/sub/other"]);
    const { click } = renderLink(`[Other review](${crossUrl})`, [
      {
        path: "/normal/other",
        name: "other",
        reviewOrigin: origin,
        lastOpenedAt: "",
      },
      {
        path: "/chosen/other",
        name: "other",
        reviewOrigin: origin,
        reviewDefaultFor: origin,
        lastOpenedAt: "",
      },
    ]);
    await click();
    expect(store().repoPath).toBe("/chosen/other");
    expect(store().workDocuments.activeId).toBe(
      documentId({
        host: "git.test",
        repoFullName: "team/sub/other",
        number: 42,
      }),
    );
    expect(transport).not.toHaveBeenCalledWith("validate_repo", {
      path: "/normal/other",
    });
  });

  it("offers to connect the exact project in-app when it has no local clone", async () => {
    const { click } = renderLink(`[Other review](${crossUrl})`);
    await click();
    expect(store().workDocumentConnection?.document).toMatchObject({
      repoFullName: "team/sub/other",
      number: 42,
      repoPath: "",
    });
    expect(openUrl).not.toHaveBeenCalled();
  });

  it("opens a discussion permalink in the target Review tab", async () => {
    const { click } = renderLink(`[Review comment](${neighbor.url}#note_42)`);
    await click();
    expect(store().workDocuments.activeId).toBe(documentId(neighbor));
    expect(store().workDocuments.documents.at(-1)?.section).toBe(
      "conversation",
    );
    expect(openUrl).not.toHaveBeenCalled();
  });

  it("leaves a non-MR link as a browser link", async () => {
    const url = "https://git.test/team/sub/source/-/issues/42";
    const { click } = renderLink(`[Issue](${url})`);
    await click();
    expect(store().workDocuments.documents).toEqual([source]);
    expect(openUrl).toHaveBeenCalledWith(url);
    expect(transport).not.toHaveBeenCalled();
  });

  it.each(["markdown", "plain anchor"])(
    "routes MR links from %s outside Review",
    async (kind) => {
      const client = new QueryClient();
      const view = render(
        <QueryClientProvider client={client}>
          <WorkspaceMrLinks />
          {kind === "markdown" ? (
            <Markdown>{`[Other](${crossUrl})`}</Markdown>
          ) : (
            <a href={crossUrl}>Other</a>
          )}
        </QueryClientProvider>,
      );
      const anchor = view.getByRole("link", { name: "Other" });
      await act(async () => {
        expect(fireEvent.click(anchor)).toBe(false);
      });
      expect(store().workDocumentConnection?.document.repoFullName).toBe(
        "team/sub/other",
      );
      expect(openUrl).not.toHaveBeenCalled();
    },
  );

  it("passes only the canonical MR URL when resolving links from another configured host", async () => {
    const url = "https://work.git.test/team/sub/other/-/merge_requests/42";
    transport.mockImplementationOnce(async (command, args) => {
      expect([command, args]).toEqual(["gitlab_work_watch_mr", { url }]);
      return {
        item: {
          provider: "gitlab",
          isPullRequest: true,
          host: "work.git.test",
          repoFullName: "team/sub/other",
          repoName: "other",
          number: 42,
          title: "Other host",
          repoOwner: "sub",
          url,
        },
      };
    });
    const { click } = renderLink(`[Other](${url}/diffs?ref=branch#diff-123)`);
    await click();
    expect(store().workDocumentConnection?.document).toMatchObject({
      host: "work.git.test",
      url,
      section: "files",
    });
    expect(openUrl).not.toHaveBeenCalled();
  });

  it("does not open a late result after leaving the review", async () => {
    let resolve!: (value: unknown) => void;
    transport.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const { click, unmount } = renderLink(`[Other review](${crossUrl})`);
    await click();
    unmount();
    await act(async () => resolve({}));
    expect(store().workDocuments.documents).toEqual([source]);
    expect(openUrl).not.toHaveBeenCalled();
  });
});
