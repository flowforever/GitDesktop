# MR AI Chat

![The Codex-style MR chat composer showing installed skills](../assets/screenshots/mr-chat-codex-composer.png)

In a GitLab **Review Page**, select **Review** to open that MR's AI Chat. Customize the review prompt, ask about the MR or selected code, and follow recognized file references back to the review. Collapse the right-hand chat to free the whole column.

Use **/** at the start of the composer to choose commands for the selected harness (including your saved slash commands). In Codex, **$** offers installed skills. Use **@** to insert a path from the current checkout’s tracked files; AI exclusions apply and no file content is attached. Use the arrow keys to browse, **Enter** or **Tab** to insert, or **Escape** to dismiss. Press **Enter** again to send, or **Shift+Enter** for a new line. A draft with a command or skill stays in the composer until discovery completes. If the lookup fails, choose **Retry lookup**, then send when ready; the draft is not sent as plain text on failure.

Use the copy icon beside a sent message or an AI reply to copy just its text. Copying a reply does not include tool activity or status labels.

## Sending follow-ups and attaching files

The Codex composer has one action slot: **Stop** for an empty draft during a run, **Send** once there is a draft. To stop without losing a draft, open **Chat actions → Stop response**. You can keep writing a draft while a response is streaming. In Codex **Auto** or **Read-only**, use **Send** as soon as the active turn accepts follow-ups. The follow-up is sent into the running turn, not queued locally; if Codex rejects it, your draft stays in the box. **Queue** still sends after the current turn for other harnesses and Codex **Full Access**. In supported Codex sessions, paste an image or add a file with the picker. Review attachments and confirm that you may send them to the selected AI service.

A Codex App Server with incompatible settings may still use the legacy transport; a draft is never queued automatically in that case. GitEverything can disable unselected MCP servers for its private connection when the installed Codex supports those overrides. Your Codex configuration is not edited.

## Codex action approval

Open **Codex action approvals** beside the attachment button. New Codex chats default to **Approve for me** without changing the starting sandbox. Existing chats keep their approval settings. Changes apply to this chat starting with the next reply:

- **Ask for approval** shows supported requests for commands, network access or external files when Codex needs approval. Read the displayed action before choosing **Allow once**, **Allow for this reply** (for a bounded permission grant), or **Deny**. Unsupported requests are denied.
- **Approve for me** uses the installed Codex's automatic reviewer. This is not unrestricted access.
- **Full access** requires explicit confirmation and removes Codex's filesystem and network sandbox for this chat.
- **Checkout only** keeps the existing checkout sandbox and does not request escalation. **Read-only** in the same menu controls whether Codex can write to the checkout.

Manual or automatic approval requires a compatible Codex App Server. If the approval mode cannot be enforced, the chat shows an error rather than silently running under different rules.

## History across worktrees

The picker shows saved conversations for the MR. A conversation from another checkout is read-only here and shows its original path. Reopen the same MR from that checkout to continue an eligible session, or start a new chat in the current checkout. An ended conversation cannot be resumed this way.
