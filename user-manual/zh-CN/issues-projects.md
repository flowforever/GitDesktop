# Issues、Projects、Discussions 与 Tasks

## Issues

![仓库的 Issues 列表及状态和搜索筛选](../assets/screenshots/tools-issues.webp)

在 **Tools → Issues** 查看、搜索和处理事项。GitHub 和 GitLab 可以使用各自的 Issue；Bitbucket 仓库可配 Jira Cloud。也可以保留本地事项，准备好再发布。创建或修改状态前核对当前仓库与托管平台。优先使用筛选而不是逐条滚动。

## Projects

![Projects 视图与可用控制](../assets/screenshots/tools-projects.webp)

**Projects** 用于 GitHub 项目。先选项目和保存的视图，按需切换看板、表格或路线图。打开卡片查看详情；移动卡片或编辑字段会修改项目记录。看到归档项时，先核对当前视图再恢复或移动。

## Discussions 与 Tasks

![GitHub Discussions 的分类与讨论列表](../assets/screenshots/tools-discussions.webp)

![Tasks 入口与任务列表](../assets/screenshots/tools-tasks.webp)

- **Discussions** 提供 GitHub Discussions 的阅读、发帖和回复入口。打开类别后确认受众，避免把内部资料分享到公开讨论。
- **Tasks** 运行你保存的脚本，不是 Issue 或 Code TODO 列表。先选 **Enable task running**，选择解释器和脚本文件或内联脚本。确认运行目录、脚本路径和参数后再运行。应用不会从克隆的仓库自动加载或执行任务。

## 在仓库复用 Jira 连接

在仓库菜单打开 **Link Jira project**，选择设置中的默认连接、指定连接，或 **在此仓库停用 Jira**。选中项目后保存。如果默认实例换了，需要重新选择项目，不会将旧项目编号静默套用到新站点。明确指定的旧项目链接保留原站点。Jira Data Center 支持查看项目工单和详情，不支持在应用里写入；编辑时使用 **在 Jira 中打开**。
