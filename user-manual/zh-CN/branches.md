# 分支、比较与规则

![分支选择器和分支操作](../assets/screenshots/core-branches.webp)

使用顶部的 **Branch** 切换器查看本地和远端分支。要切换到远端分支，检查它对应的远端和本地检出状态。若分支已被其他 worktree 检出，打开那个 worktree，而不是重复检出。

**Compare** 能在不切换工作目录的情况下比较两个分支。先核对 base 与 compare 的方向，再查看提交和文件差异。有需要时通过 **Tools → Customize Tabs** 把 Compare 固定在外层。

![Compare 中按分支比较提交和改动文件](../assets/screenshots/core-compare.webp)

## 分支菜单

分支菜单包含合并、变基、重命名、归档等操作，具体以当前分支状态和权限为准。归档和删除不一样，归档不会删除分支。应用显示的 **Branch rules** 不会绕过远端保护或审批要求。
