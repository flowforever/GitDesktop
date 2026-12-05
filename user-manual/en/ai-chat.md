# MR AI Chat

![MR AI Chat dock with file references in a response](../assets/screenshots/core-review-files-chat.webp)

In a GitLab **Review Page**, select **Review** to open that MR's AI Chat. Customize the review prompt, ask about the MR or selected code, and follow recognized file references back to the review. Collapse the right-hand chat to free the whole column.

## Typing ahead, queuing and attachments

You can keep writing a draft while a response is streaming. Use **Queue** to send a follow-up after the current turn. In supported Codex sessions, paste an image or add a file with the picker. Review attachments and confirm that you may send them to the selected AI service.

## History across worktrees

The picker shows saved conversations for the MR. A conversation from another checkout is read-only here and shows its original path. Reopen the same MR from that checkout to continue an eligible session, or start a new chat in the current checkout. An ended conversation cannot be resumed this way.
