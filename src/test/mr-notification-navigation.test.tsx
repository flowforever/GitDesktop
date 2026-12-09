import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ActivityDock } from "@/features/activity/ActivityDock";
import { emitNotification } from "@/lib/notifications/emit";
import { clearAllNotifications } from "@/lib/stores/notifications";
import { registerRepoShellWarmup, useUiStore } from "@/lib/stores/ui";
import { documentId, focusedWorkDocument } from "@/lib/stores/work-documents";
import { installTransport } from "@/lib/transport";

const repoPath = "/repos/demo";
const repoName = "demo";
const origin = {
  host: "git.example.test",
  authority: "git.example.test:8443",
  path: "team/sub/demo",
  provider: "gitlab",
};
const store = () => useUiStore.getState();

beforeEach(() => {
  useUiStore.setState(useUiStore.getInitialState(), true);
  clearAllNotifications();
  registerRepoShellWarmup(() => ({
    settled: Promise.resolve(),
    stillCurrent: () => true,
  }));
  installTransport({
    invoke: async <T,>(command: string, args?: Record<string, unknown>) => {
      if (command === "repo_origin_path")
        return {
          ...origin,
          path: `team/sub/${String(args?.repoPath).split("/").pop()}`,
        } as T;
      if (command === "validate_repo")
        return {
          root: args?.path,
          name: String(args?.path).split("/").pop(),
        } as T;
      throw new Error(`Unexpected command ${command}`);
    },
  });
});

describe("opening GitLab reviews from repository actions", () => {
  it("opens a notification in a Review tab, closes the menu and reuses the tab", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    emitNotification({
      source: "prActivity",
      row: {
        kind: "pr-opened",
        tone: "info",
        title: "New merge request !42",
        subtitle: "Example change",
        repoPath,
        repoName,
        target: { type: "pr", kind: "remote", ref: "42" },
      },
    });
    render(
      <QueryClientProvider client={client}>
        <ActivityDock />
      </QueryClientProvider>,
    );
    const clickNotification = async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /activity & notifications/i }),
      );
      fireEvent.click(
        await screen.findByRole("button", { name: /^new merge request !42/i }),
      );
    };
    await screen.findByRole("button", {
      name: /activity & notifications.*1 unread/i,
    });
    await clickNotification();
    const id = documentId({
      host: origin.authority,
      repoFullName: origin.path,
      number: 42,
    });
    await waitFor(() => expect(focusedWorkDocument(store())).toBe(id));
    await waitFor(() => expect(store().activityOpen).toBe(false));
    expect(store().workDocuments.documents[0]?.title).toBe("Example change");
    expect(
      screen.getByRole("button", { name: /activity & notifications/i }),
    ).not.toHaveAccessibleName(/unread/i);

    act(() => store().openMyWork());
    await clickNotification();
    await waitFor(() => expect(focusedWorkDocument(store())).toBe(id));
    expect(store().workDocuments.documents).toHaveLength(1);
    act(() => store().openMyWork());
    await act(() => store().activateWorkDocument(id));
    await waitFor(() => expect(focusedWorkDocument(store())).toBe(id));
  });

  it("keeps the notification's destination and cannot confuse equal numbers in different projects", async () => {
    const onApplied = vi.fn();
    await store().openRepoReview({
      kind: "remote",
      repoPath,
      repoName,
      ref: "8",
      section: "files",
      reviewId: "note-123",
      onApplied,
    });
    await waitFor(() => expect(store().pendingPrSection).toBe("files"));
    expect(store().pendingReviewId).toBe("note-123");
    expect(onApplied).toHaveBeenCalledTimes(1);
    await store().openRepoReview({
      kind: "remote",
      repoPath: "/repos/other",
      repoName: "other",
      ref: "8",
      section: null,
    });
    await waitFor(() =>
      expect(
        store().workDocuments.documents.map((doc) => doc.repoFullName),
      ).toEqual(["team/sub/demo", "team/sub/other"]),
    );
  });

  it("leaves local drafts and non-GitLab pull requests on their own navigation", async () => {
    installTransport({
      invoke: async <T,>() => ({ ...origin, provider: "github" }) as T,
    });
    await store().openRepoReview({
      kind: "remote",
      repoPath,
      repoName,
      ref: "8",
      section: null,
    });
    await waitFor(() =>
      expect(store().selectedPr).toEqual({ kind: "remote", id: "8" }),
    );
    await store().openRepoReview({
      kind: "local",
      repoPath,
      repoName,
      ref: "draft",
      section: null,
    });
    expect(store().selectedPr).toEqual({ kind: "local", id: "draft" });
    expect(store().workDocuments.documents).toHaveLength(0);
  });

  it("does not land an older notification after the user navigates away", async () => {
    let resolve!: (value: typeof origin) => void;
    const pending = new Promise<typeof origin>((done) => {
      resolve = done;
    });
    installTransport({ invoke: async <T,>() => (await pending) as T });
    const navigation = store().openRepoReview({
      kind: "remote",
      repoPath,
      repoName,
      ref: "8",
      section: null,
    });
    store().openRepositories();
    resolve(origin);
    await navigation;
    expect(store().view).toBe("welcome");
    expect(store().workDocuments.documents).toHaveLength(0);
  });
});
