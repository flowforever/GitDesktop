# Review Page 与 AI Chat

切回已打开的评审标签页时，当前分区、选中的文件和草稿会保留。分区标签右侧的小转圈表示正在后台刷新。GitLab 同一提交版本的信息可局部更新；如果源分支有新提交或比较的目标分支发生变化，等新 Diff 准备好后，点 **载入新变更** 才切换。刷新失败可以点 **重试刷新**，不用离开页面。

![Changes 差异视图与右侧聊天栏](../assets/screenshots/core-review-files-chat.webp)

![Review Page 的 Conversation 时间线、上下文和 LGTM](../assets/screenshots/core-conversation.webp)

![在 Changes 的 diff 中展开行内讨论](../assets/screenshots/review-discussion-01543.webp)

![当前文件标题右侧依次是增删行数、改动导航和视图切换](../assets/screenshots/review-inline-file-header.webp)

![合并、检出组合按钮与讨论操作](../assets/screenshots/review-action-buttons.webp)

![提供方、模型选择器与 AI 评审操作](../assets/screenshots/review-ai-pickers.webp)

在 **Changes（更改）** 的文件列表中，同类文件在两种范围下使用同一图标，文件夹统一使用中性描边。悬停或用键盘聚焦文件行可查看完整路径。未改动的文件打开只读预览，不显示增删行数。

![评审文件列表的类型图标与对齐的增删行数](../assets/screenshots/review-file-type-icons.webp)

如果 GitLab 改动文件的差异未随合并请求加载（例如折叠的生成文件），可点 **展开文件**，对比 MR 对应的 base 和 head 版本。只按需读取这一个文件，不会切换分支或修改工作区。如果无法读取或安全显示对比，可通过 **MR Link** 到 GitLab 查看。

## 浏览和评审 MR

评审操作使用与仓库工具栏一致的圆角控件。**Checkout** 和旁边的下拉菜单外观相连，键盘仍可分别聚焦。**Review** 标签中的提供方和模型选择器也采用相同样式，仍可直接输入自定义模型。

Review Page 顶部的分组标签可直接切换。**Changes（更改）**原名 **Files**；完整文件列表可用时，标签会显示改动文件数。

- **Conversation**：查看作者、分支、评审者、指派人、标签与讨论。MR 信息与讨论一起滚动；指派人、评审者和标签直接显示。指派人和评审者的姓名不带边框；有权限时可点击字段名编辑。MR 操作与项目路径、编号在顶部同一行，窄窗口可横向滚动按钮。标签沿用 My Works 的圆角色块样式。合并受阻时，分支名下方会突出显示原因，即使流水线已通过也会显示。流水线状态在 Stack 上方单独一行；有冲突才显示冲突提示。点击 Stack 标题整行可展开或收起成员。点击任一分支旁的复制图标可复制完整分支名。讨论时间线可隐藏非讨论事件；对于能验证到对应版本的行内讨论，会显示相关 diff 上下文。支持的文件类型会对 diff 片段和建议改动做语法高亮，并保留增删标记。评论中的 Markdown 代码块可在开头的反引号后填上语言名来启用高亮。
- **Commits**：按提交核对改动。**Changes**：把空间留给文件树和 diff；用文件列表的开关切换改动文件与全部文件。新增或删除的文本文件默认用 **Unified**（行内）；在 **Diff options** 为当前文件选 **Split**（并排）不会更改已保存的布局。
- **LGTM**：输入框已有正文时，在最后追加一行；为空时直接发出一条 LGTM 评论。它不等同于 GitLab 的 **Approve**。审批或合并前仍需按项目要求核对 CI 和权限。

主窗口可保留多个 MR 标签。需要对照时，可以用 MR 标签的 **Open in New Window** 把它移到独立窗口；再次打开同一 MR 会聚焦已有视图。在 Activity 点击已独立打开的 MR 通知时，会聚焦该窗口并跳到对应的评审子页或讨论，不会再开标签。选中的 Review 标签会加宽、显示更多标题，并自动滚动到可见位置。窄窗口下，标签宽度最多占满可滚动区域。

在 Conversation 或应用其他页面点击 GitLab MR 链接，会在 Review 标签打开。同项目的 `!42` 引用在 Review 中也可以点击。已打开的 MR 会切回原标签或窗口；打开新的 MR 时优先使用项目的默认 Review clone。未关联本地仓库时，应用内会提示关联，不会自动跳到浏览器。要在浏览器中打开当前 MR，请点击 Review 工具栏里的 **MR Link**。

要配置评审 prompt、粘贴附件或从原 checkout 继续会话，见 [MR AI Chat](ai-chat.md)。

在 TypeScript、JavaScript、TSX 或 JSX 文件中，按住 **⌘**（macOS）或 **Ctrl**（Windows / Linux）点击符号，也可以右键选择 **Go to definition**。定义会在 Review 内按对应版本打开并定位到行，不切换本地分支；点 **Back to review** 返回原来的 diff。旧侧只在 GitLab 对比版本已验证时支持，缺少的依赖不会用当前工作区猜测。

行内讨论会显示在 **Diff** 或 **Full file** 中原本对应的代码行下方。收起后不插入空行，点击行号旁的作者头像可展开；悬停或聚焦可识别参与者。展开后，每条评论和回复优先显示平台头像。切换 Diff / Full file 会保留展开状态和未发出的回复草稿。在同一个 MR 版本中连续滚动时，每个文件会记住自己的 Diff / Full file 状态。只有当前活动文件的标题行显示完整的审查控件。文件名、增删行数、上一处／下一处改动和 **Diff / Full file** 开关都在同一行，语法语言和 **Diff options** 在最右侧。过期的评论仍可在 **Conversation** 查看，不会被挪到其他行。

在 origin 的 GitLab MR **Changes** 中，支持的二进制图片直接在 Diff 中显示；新增或删除时只显示存在的一侧。SVG 可在 **文本** 和 **图片** 间切换。无法读取或过大的图片会显示说明。

## 评审页键盘操作

在任意 Review 子页，都可以点工具栏的 **Search MR changes** 跨文件搜索整个 MR 的改动。默认快捷键为 Mac 的 **⌘⇧F** 或 Windows/Linux 的 **Ctrl+Shift+F**。普通 **Find** 只搜索当前子页或文件。

在 **Changes** 中关闭 **按内容调整高度** 时，文件工具栏固定在代码滚动条上方。**Diff** 和 **Full file** 中，滚到代码顶部或底部后继续同方向滚动，才会显示相邻文件名，提示短暂停留后再切换；如果是触控板惯性带你到达边缘，先停一下，再朝同一方向划动；惯性和细微晃动不会切换文件。继续向外滑动时，文件工具栏与代码区会一起轻移；到顶继续上滚会将视图向下拉，上一个文件从上方进入；到底继续下滚会将视图底边向上推，下一个文件从下方进入。切换前停手或反向会回弹并收起提示，不显示进度条。下一个文件从顶部开始，上一个文件落在底部。打开 **Diff / Full file** 旁的 **按内容调整高度** 后，仍可连续滚动所有文件，文件间留有间距，标题在顶部吸附。增删行数旁的上下箭头只在当前文件内跳转，**Full file** 也是如此；点击左侧路径或文件列表的箭头可直接切换。在 **All files** 点击未改动文件会打开可从标题处关闭的只读预览，不加入 MR 改动或全局搜索。

Mac 上用 **Option+1/2/3/4**，Windows/Linux 上用 **Alt+1/2/3/4** 切换 **Conversation / Commits / Changes / Review**。Review 不可用时不会响应对应键位。悬停各 Tab 可查看当前快捷键。

点击 Review 工具栏的搜索图标，或按 **⌘/Ctrl+F**，默认查找当前区域已加载的文字；在 Changes 中搜索可见的 diff。点搜索框里的 **全局搜索** 链接，带着同一关键词打开原有弹窗，搜索整个 MR 已加载的改动；点 **返回当前页搜索** 可切回。默认 **⌘/Ctrl+Shift+F** 仍可直接打开全局搜索。**Option/Alt+↑ / ↓** 跳到当前文件上一处或下一处已加载的改动，**⌘/Ctrl+Shift+L** 折叠或展开文件列表。聚焦 AI Chat 和评论框可在命令面板找到，也可自行设键；不会提交评论或改变评审状态。

![在当前评审区查看搜索匹配](../assets/screenshots/review-keyboard-search.webp)
