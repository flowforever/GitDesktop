# Review Page

![The Files diff and docked chat](../assets/screenshots/core-review-files-chat.webp)

![Conversation timeline, context, and LGTM in Review Page](../assets/screenshots/core-conversation.webp)

- **Conversation**: read the description and metadata, then the discussion timeline below it. Collapse metadata to make room. Hide non-discussion events if needed. Inline threads include a diff excerpt when the referenced revision can be verified.
- **Commits**: inspect changes commit by commit. **Files**: use the file list and diff, switch changed/all files, and open relevant file context without checking out a different branch.
- **LGTM** adds a line to a nonempty comment draft, or posts a comment directly if the draft is empty. It is not GitLab **Approve**.

Keep multiple MRs open. To compare them side by side, use **Open in New Window** from a review tab's context menu; reopening the same MR should focus the existing view. Keep unsent comments and check the MR, pipelines, and project permissions before posting, approving, or merging.

Use [MR AI Chat](ai-chat.md) for review prompts, attachments and saved conversation history.
