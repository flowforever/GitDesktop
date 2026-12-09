# 仓库设置与托管平台

![仓库顶部工具菜单中的仓库设置入口](../assets/screenshots/tools-settings.webp)

在仓库顶部的 **工具（Tools）** 中搜索 **仓库设置…**，即可管理当前仓库。能看到哪些设置取决于远端平台、项目类型以及登录账号：

| 平台 | 常用入口 | 先确认 |
| --- | --- | --- |
| GitHub | PR、Issues、Projects、Discussions、Actions、Releases 和受支持的仓库设置 | `gh` 当前登录的主机和用户 |
| GitLab | My Works、MR、Issues、Pipelines、Releases 和项目设置 | `glab` 登录的实例与项目角色 |
| Bitbucket Cloud | PR、Pipelines；按需要关联 Jira Cloud | Settings → Accounts 的 Bitbucket 账号以及项目链接 |
| 本地仓库 | Changes、History、Branches、Compare、Worktrees；本地 PR、Issue 等离线流程 | 当前路径和分支；联网功能需对应远端 |

本地仓库优先检查 **origin** 配置。对已经公开的仓库做改名、转移、删除或权限变更前，确认目标是 fork 还是 upstream。应用不会替代服务端权限。
