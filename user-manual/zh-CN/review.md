# Review Page 与 AI Chat

![Files 差异视图与右侧聊天栏](../assets/screenshots/core-review-files-chat.webp)

![Review Page 的 Conversation 时间线、上下文和 LGTM](../assets/screenshots/core-conversation.webp)

## 浏览和评审 MR

- **Conversation**：查看作者、分支、评审者、指派人、标签与讨论。MR 信息与讨论一起滚动，可折叠。讨论时间线可隐藏非讨论事件；对于能验证到对应版本的行内讨论，会显示相关 diff 上下文。
- **Commits**：按提交核对改动。**Files**：把空间留给文件树和 diff；用文件列表的开关切换改动文件与全部文件。
- **LGTM**：输入框已有正文时，在最后追加一行；为空时直接发出一条 LGTM 评论。它不等同于 GitLab 的 **Approve**。审批或合并前仍需按项目要求核对 CI 和权限。

主窗口可保留多个 MR 标签。需要对照时，可以用 MR 标签的 **Open in New Window** 把它移到独立窗口；再次打开同一 MR 会聚焦已有视图。

要配置评审 prompt、粘贴附件或从原 checkout 继续会话，见 [MR AI Chat](ai-chat.md)。
