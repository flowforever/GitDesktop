# MR AI Chat

![The Codex-style MR chat composer showing installed skills](../assets/screenshots/mr-chat-codex-composer.png)

In a GitLab **Review Page**, select **Review** to open that MR's AI Chat. Customize the review prompt, ask about the MR or selected code, and follow recognized file references back to the review. Collapse the right-hand chat to free the whole column.

Use **/** at the start of the composer to choose commands for the selected harness (including your saved slash commands). In Codex, **$** offers installed skills. Use **@** to insert a path from the current checkout’s tracked files; AI exclusions apply and no file content is attached. Use the arrow keys to browse, **Enter** or **Tab** to insert, or **Escape** to dismiss. Press **Enter** again to send, or **Shift+Enter** for a new line.

## Sending follow-ups and attaching files

You can keep writing a draft while a response is streaming. In Codex **Auto** or **Read-only**, use **Send** as soon as the active turn accepts follow-ups. The follow-up is sent into the running turn, not queued locally; if Codex rejects it, your draft stays in the box. **Queue** still sends after the current turn for other harnesses and Codex **Full Access**. In supported Codex sessions, paste an image or add a file with the picker. Review attachments and confirm that you may send them to the selected AI service.

## History across worktrees

The picker shows saved conversations for the MR. A conversation from another checkout is read-only here and shows its original path. Reopen the same MR from that checkout to continue an eligible session, or start a new chat in the current checkout. An ended conversation cannot be resumed this way.
