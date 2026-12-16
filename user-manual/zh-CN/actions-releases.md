# Actions、Pipelines、Releases 与 Tags

## Actions 与 Pipelines

![Actions 工作流与运行记录](../assets/screenshots/tools-actions.webp)

在 **Tags** 中，筛选与 **New** 菜单在列表上方同一行。

从 **Actions** 标签打开当前平台的 CI 页面；如果未固定该标签，可使用 **Tools → Actions**。GitHub Actions 可以选工作流、运行记录、Job 和 Step 阅读日志。GitLab 与 Bitbucket 使用各自的 Pipeline。查看日志前先确认运行记录对应的是需要排查的分支或 MR 检查。分支 CI 图标位于 **Tools** 旁，悬停或聚焦可查看状态，点击可打开该运行记录。它与 **Push** 无关。

是否能重跑、取消、手动运行或输入参数取决于平台和账号权限。失败时优先定位首个失败的 Step，不要把后续步骤显示的跳过当成根因。

## Releases 与 Tags

![Tags 列表及相关操作](../assets/screenshots/tools-tags.webp)

**Releases** 是发行说明和安装包等资产；**Tags** 是指向 Git 历史的标记。创建发行前先确认 tag 和目标 commit，在适用的平台检查草稿、预发布、公开状态和文件完整性。GitEverything 自身的正式安装包从[产品发布页](https://github.com/flowforever/GitEverything/releases/latest)下载，不是当前打开项目的 Releases。
