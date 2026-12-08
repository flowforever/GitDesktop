# Repo 工作台

![从 Tools 打开 Customize Tabs，自定义固定工具](../assets/screenshots/tools-customize.webp)

从 **Repositories** 选中仓库后，顶部固定显示 **Changes、History、Merge Requests、Worktrees**。要换项目，从顶栏的 **Repositories** 或已打开的仓库 Tab 切换。项目页顶栏的 worktree 选择器用于切换检出目录。关联 worktree 只显示当前分支；回到主工作区才可切换分支。

## Changes：平铺、树形与全部文件

- **Flat / Tree** 只决定文件怎样排布。目录深时用 Tree，扫一遍文件名时用 Flat。
- **All files** 决定显示范围，独立于显示方式。关闭时看本次改动；开启时还可以浏览已跟踪和未被忽略的未跟踪文件。
- 选择有改动的文件查看 diff；同一个文件既有暂存改动又有未暂存改动时，要确认选的是哪一侧。开启 All files 后，未修改的 UTF-8 文本可以只读预览，不会因为打开它而暂存。二进制、大文件或无法安全解码的路径不一定可预览。

在提交前检查暂存区，而不是只看工作区。提交只会纳入你准备提交的改动。

## History、Compare 与 Tools

**History** 可以查看提交和对应文件。要对比分支，打开 **Compare**。额外工具放在 **Tools**，可以搜索；**Customize Tabs** 可以固定、取消固定、重排常用工具。快捷键按当前设置显示，工具是否可用取决于远端平台、当前仓库和 AI 设置。

弹窗顶部的 **已固定的标签页** 按工具栏中的顺序排列。用上下箭头调整顺序，或在下方 Tools 分组勾选、取消勾选视图。改动会即时生效并自动保存；点击 **完成** 关闭弹窗。

接下来：[Worktrees](worktrees.md) · [Merge Requests](merge-requests.md)
