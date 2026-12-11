/** MR chat approvals are distinct from checkout sandbox modes. */
export type CodexApprovalMode = "ask" | "auto-review";
export const DEFAULT_CODEX_CHAT_APPROVAL =
  "auto-review" satisfies CodexApprovalMode;
export type CodexApprovalChoice =
  | CodexApprovalMode
  | "checkout"
  | "full-access";

export const isCodexApprovalMode = (
  value: unknown,
): value is CodexApprovalMode => value === "ask" || value === "auto-review";
