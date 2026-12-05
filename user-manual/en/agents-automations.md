# AI agents, Automations and MCP

![Choose a provider and model in AI settings](../assets/screenshots/core-settings-ai.webp)

## Set up and start a session

Configure a supported provider or a signed-in CLI in **Settings → AI**. The **Agent** tool can research, plan, or execute work where supported. Give it a goal, a repository, and acceptance checks. Before applying changes, review the checkout and running sessions, then inspect the resulting diff. Use an appropriate worktree when you need isolation.

![MCP servers configuration with import and add controls](../assets/screenshots/core-settings-mcp.webp)

![Automation triggers and drafts](../assets/screenshots/core-settings-automations.webp)

![Add a reusable prompt in Slash Commands](../assets/screenshots/core-settings-slash.webp)

## Slash commands, MCP and Automations

- **Slash commands** reuse a prompt or workflow. In a chat composer, choose the command and verify its arguments and effects.
- **MCP servers** add tools to supported agents. Configure trusted services in **Settings → MCP servers** and check what they can read or do. Keep tokens private.
- **Automations** configure repeatable work; **Automation history** shows previous runs. Test with a safe sample project before allowing broader execution. Automation does not waive required approvals.
- Hide optional AI surfaces in **Settings → General**. For a conversation scoped to an MR, use [MR AI Chat](ai-chat.md) instead of a standalone repo agent.
