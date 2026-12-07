# Worktrees：切换与删除

![Worktrees 列表显示当前和关联检出目录](../assets/screenshots/core-worktrees.webp)

![Worktrees 工具栏与列表行操作](../assets/screenshots/worktrees-action-buttons.webp)

**Refresh**、**Manage**、**New worktree** 和列表行操作使用同一套圆角按钮样式。

Worktree 是同一 Git 仓库的另一个检出目录。它有独立的工作文件和暂存区，可以保留一个目录的未提交改动，同时到另一个目录上看别的分支。

## 切换检出目录

1. 在 Repo 顶部打开 **Worktrees**，找到目标目录，核对路径和分支。
2. 选择目标 worktree；也可用仓库标题区的 worktree 选择器快速切换。
3. 对照顶部当前 worktree，再查看 **Changes**。旧目录的未提交改动不会随切换搬到新目录。关联 worktree 的分支仅供查看；要切换分支或检出提交、标签，请回到主工作区。

列表较长时，在 **Worktrees** 标签页内滚动。点击列表下方的 **Show more worktrees** 可显示更多记录。

## 删除不再需要的 worktree

在 **Worktrees** 列表找到目标记录的移除动作，确认弹窗里的目录。只能通过这个入口移除干净的关联 worktree，主 worktree、当前 worktree、锁定或仍在使用的 worktree 不能删除。未跟踪文件也可能挡住删除。

如按钮不可用，先切到其他 worktree，并在原目录保存你需要的修改后再重新检查。移除关联 worktree 不会删除它指向的分支；这个入口也不会强制丢弃文件。
