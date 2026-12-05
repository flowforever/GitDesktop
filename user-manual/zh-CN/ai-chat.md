# MR AI Chat

![右侧 MR AI Chat，回复中的文件引用可定位到变化](../assets/screenshots/core-review-files-chat.webp)

在 GitLab **Review Page** 用 **Review** 进入当前 MR 的 AI Chat。可以调整评审 prompt，问当前 MR 或选中的代码；点回复中识别到的文件引用，回到相应文件。右侧聊天区可以收起，不占用一列空白。

## 继续输入、排队与附件

生成期间可以继续写草稿。需要处理完当前消息后立即提交跟进时用 **Queue**。支持附件的 Codex 会话可以粘贴图片或用文件选择器添加文件；先检查预览，确认有权向当前 AI 服务提供这些内容。

## 跨 worktree 查历史

会话历史以 MR 为单位。其他 checkout 的会话会显示原始路径，在当前 checkout 里只读。要继续仍可恢复的会话，用显示的原 checkout 重新打开同一 MR；也可以在当前 checkout 新开会话。已结束的会话不能因此恢复。
