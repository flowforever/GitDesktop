# AI Agents、Automations 与 MCP

![AI 设置中选择 provider 和模型](../assets/screenshots/core-settings-ai.webp)

## 配置和启动

在 **Settings → AI** 配置可用的模型服务或已登录的 CLI。**Agent** 工具可以研究、规划或在受支持的环境中执行；准备任务时写清目标、当前项目与验收方式。在点击应用改动前，先核对 agent 使用的 checkout、是否有运行中的会话，以及改动列表。工作需要隔离时使用合适的 worktree。

![MCP servers 配置中的导入与添加入口](../assets/screenshots/core-settings-mcp.webp)

![Automations 的触发条件和草稿](../assets/screenshots/core-settings-automations.webp)

![Slash Commands 中添加可复用命令](../assets/screenshots/core-settings-slash.webp)

## Slash Commands、MCP 与 Automations

- **Slash commands** 用来复用提示词或工作流。在聊天输入区域选择命令，先核对它的参数和预期动作。
- **MCP servers** 为支持的 agent 增加工具。通过 **Settings → MCP servers** 配置受信任的服务；检查连接可读取什么、可以执行什么，不公开令牌。
- **Automations** 设置可重复的动作，**Automation history** 看历史运行结果。先在安全的测试项目验证，不要把自动执行权限视作审批豁免。
- 隐藏 AI 功能可在 **Settings → General** 操作。仅需要 MR 上下文时，用 [MR AI Chat](ai-chat.md)，不必另开仓库 agent。
