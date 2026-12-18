import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, renderHook, screen, waitFor } from "@testing-library/react";
import { type ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { WorkMrStatus, WorkMyReview } from "@/features/mywork/WorkMrStatuses";
import { useGitLabWorkMrStatuses } from "@/lib/git/queries/gitlab-work";
import type { MyWorkItem } from "@/lib/git/types";
import { installTransport } from "@/lib/transport";

const url = "https://example.test/team/repo/-/merge_requests/17";

it("shows pipeline and approval separately", () => {
  const status = { url, pipelineStatus: "success", approved: false };
  render(
    <>
      <WorkMrStatus kind="pipeline" status={status} />
      <WorkMrStatus kind="approval" status={status} />
    </>,
  );
  expect(screen.getByText("Passed")).toBeVisible();
  expect(screen.getByText("Not approved")).toBeVisible();
});

it("renders distinct, unboxed status icons without extra tab stops", () => {
  render(
    <>
      <WorkMrStatus
        kind="pipeline"
        status={{ url, pipelineStatus: "failed", approved: true }}
      />
      <WorkMrStatus
        kind="approval"
        status={{ url, pipelineStatus: "failed", approved: true }}
      />
    </>,
  );
  const failed = screen.getByTitle("Pipeline: Failed");
  const approved = screen.getByTitle("Approval: Approved");
  expect(failed).toHaveClass("text-destructive");
  expect(approved).toHaveClass("text-muted-foreground");
  expect(approved.querySelector("svg")).toHaveClass("text-success");
  expect(failed.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  expect(failed).not.toHaveAttribute("data-slot");
  expect(approved).not.toHaveAttribute("tabindex");
  expect(failed.querySelector("svg")?.innerHTML).not.toBe(
    approved.querySelector("svg")?.innerHTML,
  );
});

it("does not treat an absent status as failed or unapproved", () => {
  render(
    <>
      <WorkMrStatus
        kind="pipeline"
        status={{ url, pipelineStatus: "constructor", approved: null }}
      />
      <WorkMrStatus kind="approval" />
    </>,
  );
  expect(screen.getByText("Pipeline:")).toBeInTheDocument();
  expect(screen.getByText("Approval:")).toBeInTheDocument();
  expect(screen.getAllByText("Not available")).toHaveLength(2);
  expect(screen.queryByText("Not approved")).not.toBeInTheDocument();
});

it("only fetches batches for visible GitLab merge requests", async () => {
  const invoke = vi.fn(
    async (_command: string, _args?: Record<string, unknown>) => [
      { url, pipelineStatus: "success", approved: true },
    ],
  );
  installTransport({
    invoke: <T,>(command: string, args?: Record<string, unknown>) =>
      invoke(command, args) as Promise<T>,
  });
  const client = new QueryClient();
  const ignoredUrl = "https://example.test/team/repo/-/issues/16";
  const items = [
    { url, provider: "gitlab", isPullRequest: true },
    { url: ignoredUrl, provider: "gitlab", isPullRequest: false },
  ] as MyWorkItem[];
  const { result, rerender } = renderHook(
    ({ visible }: { visible: string[] }) =>
      useGitLabWorkMrStatuses(items, new Set(visible)),
    {
      initialProps: { visible: [ignoredUrl] },
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  expect(invoke).not.toHaveBeenCalled();
  rerender({ visible: [url, ignoredUrl] });
  await waitFor(() => expect(result.current.get(url)?.approved).toBe(true));
  expect(invoke).toHaveBeenCalledExactlyOnceWith("gitlab_work_mr_statuses", {
    urls: [url],
  });
  expect(result.current.has(ignoredUrl)).toBe(false);
});

it("labels my approval and LGTM distinctly and omits an unknown review", () => {
  const view = render(<WorkMyReview />);
  expect(view.container).toBeEmptyDOMElement();
  view.rerender(<WorkMyReview review="lgtm" />);
  expect(screen.getByText("LGTM")).toHaveAttribute(
    "title",
    "You commented LGTM",
  );
  expect(screen.queryByText("Approved by me")).not.toBeInTheDocument();
  view.rerender(<WorkMyReview review="approved" />);
  expect(screen.getByText("Approved by me")).toBeVisible();
  expect(screen.queryByText("LGTM")).not.toBeInTheDocument();
});
