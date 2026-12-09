# MR AI Chat

![Codex 风格的 MR AI Chat 输入框与技能补全](../assets/screenshots/mr-chat-codex-composer.png)

在 GitLab **Review Page** 用 **Review** 进入当前 MR 的 AI Chat。可以调整评审 prompt，问当前 MR 或选中的代码；点回复中识别到的文件引用，回到相应文件。右侧聊天区可以收起，不占用一列空白。

在输入框开头键入 **/**，可查找当前 Harness 支持的命令和你保存的斜杠命令。使用 Codex 时，键入 **$** 可选择已安装的技能。键入 **@** 可插入当前工作副本中已由 Git 跟踪的文件路径；列表遵守 AI 排除规则，不会附加文件内容。用方向键选择，按 **Enter** 或 **Tab** 插入，按 **Escape** 关闭。再按 **Enter** 发送，或用 **Shift+Enter** 换行。

## 继续发送与添加附件

生成期间可以继续写草稿。Codex 在 **Auto** 或 **Read-only** 模式下，当前回合就绪后点击 **Send**，消息会直接进入当前回合，不在本地排队；如果 Codex 拒绝发送，输入框保留草稿。其他 harness 和 Codex **Full Access** 仍用 **Queue**，等当前回合结束再发送。支持附件的 Codex 会话可以粘贴图片或用文件选择器添加文件；先检查预览，确认有权向当前 AI 服务提供这些内容。

## 跨 worktree 查历史

会话历史以 MR 为单位。其他 checkout 的会话会显示原始路径，在当前 checkout 里只读。要继续仍可恢复的会话，用显示的原 checkout 重新打开同一 MR；也可以在当前 checkout 新开会话。已结束的会话不能因此恢复。
