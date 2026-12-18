# My Works 与 Merge Requests

按 **⌘R / Ctrl+R** 刷新 My Works，保留当前队列和筛选条件。原有 F5 操作不变。

![My Works 的分类、Author、Label 和分组 MR](../assets/screenshots/core-my-works.webp)

进入仓库的 Merge Requests 标签页后，可直接使用顶部的搜索和筛选。

## 先选入口

**My Works** 的 GitLab MR 列表显示**流水线**和**审批要求**。状态以图标和短文字呈现，窗口较窄时显示在 MR 标题下方。短横线表示 GitLab 没有提供该状态，或该 MR 没有流水线，不表示失败或未满足。

如果当前 GitLab 账号已审批，或近期留下的评论中有单独一行 LGTM，MR 编号旁显示
**我已审查**。**审批要求**单独显示整个 MR 的正式审批要求是否满足；
评论不会改变这一状态。

- **My Works**：跨 GitLab 项目看自己的 MR、团队标签、提到我的内容、待办和 Issue。用 **Watch MR** 添加配置过的 GitLab 主机上的 MR 链接。My Works 可以用 **Author**、**Label** 筛选已加载的列表；没找到很早的 MR 时，可以从链接直接打开。
- 在搜索框前用 **打开／已合并／已关闭** 切换 MR 状态。**已关闭**只显示未合并就关闭的 MR，包括个人队列里符合条件的关注项；不影响 Issue 或待办队列。
- **Repo → Merge Requests**：只看当前项目。用状态、搜索框、作者和标签先缩小列表。当前选中的 **打开／已合并／已关闭** 按钮会高亮并显示勾选标记。搜索框可以用标题、编号、作者或标签；根据仓库还可能有本地草稿、归档、分叉或上游范围。

Repo 中的 **Mine** 是分配给我或请求我评审，不等于「我发起的」。GitHub 特有的团队评审、评审分组与 Fork/Upstream 范围只在该平台或仓库支持时显示。不要用一个项目的筛选按钮推断另一个平台的设置有问题。

仓库有本地拉取请求时才显示 **Local** 分组。没有本地记录时，远端列表直接显示，平台名称不再是折叠按钮。仍可通过 **New → Local pull request…** 新建本地草稿。

## 从列表进评审

从 Repo 列表、**通知**、关联 Issue 或分支打开 GitLab MR，都会进入独立的 **Review Page**；已打开时聚焦原标签，不重复创建。仓库的 **Merge Requests** 保留列表，不再嵌入 GitLab MR 详情。若缺少该 MR 对应的本地仓库，应用会引导选择或克隆。GitHub、Bitbucket 和本地 PR 仍使用各自的仓库内详情流程。

如果复制了来自已配置 GitLab 主机的 MR 链接，启动或切回应用时可自动打开，但**不会加入 Watch MR**。可在 **Settings → General** 关闭剪贴板自动打开。系统拒绝剪贴板访问时，可以从列表手动打开；只有需要持续关注时才用 **Watch MR**。

下一步：[Review Page 与 AI Chat](review.md)

### My Works 键盘操作

**⌘/Ctrl+F** 聚焦搜索，**↑ / ↓** 选中一条记录，**Enter** 打开。**F5** 刷新当前队列。默认沿用 **Fetch** 的键位，可在键盘设置中单独设置 **Refresh My Works**。切换队列、Watch MR、打开 **Author** 和 **Label** 筛选器都可通过命令面板，也可自行绑定。

