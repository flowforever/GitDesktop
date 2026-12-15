# Issues、Projects、Discussions 与 Tasks

## Issues

![仓库的 Issues 列表及状态和搜索筛选](../assets/screenshots/tools-issues.webp)

在 **Tools → Issues** 查看、搜索和处理事项。GitHub 和 GitLab 可以使用各自的 Issue；已有 Jira 绑定的 Bitbucket 仓库保留工单列表。也可以保留本地事项，准备好再发布。创建或修改状态前核对当前仓库与托管平台。优先使用筛选而不是逐条滚动。

## Projects

![Projects 视图与可用控制](../assets/screenshots/tools-projects.webp)

**Projects** 用于 GitHub 项目。先选项目和保存的视图，按需切换看板、表格或路线图。打开卡片查看详情；移动卡片或编辑字段会修改项目记录。看到归档项时，先核对当前视图再恢复或移动。

## Discussions 与 Tasks

![GitHub Discussions 的分类与讨论列表](../assets/screenshots/tools-discussions.webp)

![Tasks 入口与任务列表](../assets/screenshots/tools-tasks.webp)

- **Discussions** 提供 GitHub Discussions 的阅读、发帖和回复入口。打开类别后确认受众，避免把内部资料分享到公开讨论。
- **Tasks** 运行你保存的脚本，不是 Issue 或 Code TODO 列表。先选 **Enable task running**，选择解释器和脚本文件或内联脚本。确认运行目录、脚本路径和参数后再运行。应用不会从克隆的仓库自动加载或执行任务。

## 在仓库复用 Jira 连接

只需在 **设置 → Jira 连接** 配置一次。Review 中的工单号通过缓存的项目目录匹配，不需要配置仓库。已经绑定的仓库工单列表保留；没有旧绑定的仓库仍可从 Review 直接打开工单。Jira Data Center 在应用内只读。Jira MCP 工具仍限于仓库已保存的项目，不会从全局目录猜测项目。
