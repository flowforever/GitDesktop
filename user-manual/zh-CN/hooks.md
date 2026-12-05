# Git Hooks

![Git hooks 查看和编辑窗口](../assets/screenshots/core-hooks.webp)

Git hooks 是挂在 Git 操作上的本地脚本。从仓库的 **⋮ → Git hooks…** 查看 active、disabled、inactive 状态，可在编辑器里查看脚本、启用或禁用。若设置了 `core.hooksPath`，页面会显示实际目录。先核对当前仓库路径和脚本内容；不要仅因网上的示例这样写，就启动来源不明的脚本。

## 提交被阻止时

区分 hook 退出失败与应用提交按钮禁用。先看失败输出，按项目要求修复后重试。如果团队依赖格式检查、测试或审批，不要为通过一次提交而绕开它们。对比其他 worktree 时，也要确认 Git 实际使用的仓库配置和 hook 路径。
