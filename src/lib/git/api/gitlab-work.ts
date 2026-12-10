import { invoke } from "@/lib/tauri/invoke";
import type { MyWorkPage } from "../types/forge-repos";
import type {
  GitLabWorkSection,
  MrListStatus,
  WatchedMergeRequest,
  WorkMergeRequestStatus,
  WorkTodoPage,
} from "../types/gitlab-work";

export const gitlabWorkHosts = () => invoke<string[]>("gitlab_work_hosts");
export const gitlabWorkAccounts = () =>
  invoke<{ host: string; login: string | null }[]>("gitlab_work_accounts");
export const gitlabWorkItems = (
  section: GitLabWorkSection,
  labels: string[],
  status: MrListStatus = "open",
  watchedUrls: string[] = [],
) =>
  invoke<MyWorkPage>("gitlab_work_items", {
    section,
    labels,
    status,
    watchedUrls,
  });
export const gitlabClipboardMergeRequestUrl = () =>
  invoke<string | null>("gitlab_work_clipboard_url");
// This command fetches an exact MR; Watch MR persists its result separately.
export const gitlabResolveMergeRequest = (url: string) =>
  invoke<WatchedMergeRequest>("gitlab_work_watch_mr", { url });
export const gitlabWatchMergeRequest = gitlabResolveMergeRequest;
export const gitlabWorkTodos = () => invoke<WorkTodoPage>("gitlab_work_todos");
export const gitlabWorkTodoDone = (host: string, id: string) =>
  invoke<void>("gitlab_work_todo_done", { host, id });

export const gitlabWorkMrStatuses = (urls: string[]) =>
  invoke<WorkMergeRequestStatus[]>("gitlab_work_mr_statuses", { urls });
