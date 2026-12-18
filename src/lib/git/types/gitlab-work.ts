import type { MyWorkItem } from "./forge-repos";

export type GitLabWorkSection = "mine" | "team" | "mentioned" | "issues";
export type MrListStatus = "open" | "merged" | "closed";
export type WorkCategory = GitLabWorkSection | "todos";
export type WorkQueueId = WorkCategory | `custom:${string}`;

export interface WorkCustomFilter {
  id: `custom:${string}`;
  name: string;
  labels: string[];
}

export interface WatchedMergeRequest {
  item: MyWorkItem;
  state: "opened" | "merged" | "closed";
}

export interface WorkTodo {
  id: string;
  host: string;
  title: string;
  action: string;
  targetType: string;
  url: string;
  updatedAt: string;
  item: MyWorkItem | null;
}

export interface WorkTodoPage {
  items: WorkTodo[];
  truncated: boolean;
}

export interface WorkMergeRequestStatus {
  url: string;
  pipelineStatus: string | null;
  approved: boolean | null;
  myReview?: "approved" | "lgtm" | null;
}
