# Settings、键盘与导航

从齿轮、命令面板或快捷键 **⌘,**（macOS）／**Ctrl+,**（Windows 和 Linux）打开 **设置**。各个入口共用同一个设置标签页；有分区链接时会直接定位。切到其他工作标签后，设置标签保留并记住所处分区。可从标签关闭，也可以在它激活时按 **⌘W／Ctrl+W**。用 Tab 聚焦后台设置标签的关闭按钮并按 Enter 后，焦点会返回当前选中的工作标签。有未保存更改时，切走或关闭仍会提示。设置分区栏直接接在应用标签栏下方。面包屑显示当前分区，不再重复展示大标题。

左侧固定导航按「应用」「Git 与工具」「AI 与自动化」「帮助」分组。隐藏 AI 功能后，AI 分组也会隐藏。外观设置（主题、界面语言、缩放）立即生效；快捷键等需要保存的更改会在底部显示「保存更改 / 放弃」操作栏。

![General 设置及设置侧栏入口](../assets/screenshots/core-settings-general.webp)

| 模块 | 在哪里调整 |
| --- | --- |
| 默认行为与可见功能 | **General**：如隐藏 AI、复制 GitLab MR 链接后的打开行为 |
| 主题与视图 | **Appearance**：按实际界面设置主题或外观 |
| 模型与扩展 | **AI**、**Slash Commands**、**MCP Servers**、**Automations** |
| Git 与工具链 | **Accounts**、**Git**、**Syntax**、**External editor**、**Terminal** |
| 通知、版本与诊断 | **Notifications**、**About**；打开 About 会自动检查更新 |

![应用内快捷键速查面板](../assets/screenshots/shortcuts-readable.webp)

## 界面语言

在 **Settings → Appearance → Interface language** 选择 **跟随系统 / English / 简体中文**。保存成功后立即更新界面，无需重启。跟随系统模式会为简体中文系统使用中文，其他未支持的系统语言回退到英文。菜单中未翻译的部分、原生系统对话框、代码、分支名、评论和工具输出不会被自动翻译。

外观提供 **15 套主题**：五套原浅色、五套白底浅色、五套深色。每套白底浅色独立可选，保留原主题的顶栏和侧栏，把主工作区改成白色。首次使用 **跟随系统** 时，默认是 **经典白** 和 **经典黑**。例如先选 **暖纸**、再选 **深海蓝**，切回 **跟随系统** 后，系统浅色时用暖纸，深色时用深海蓝。两类主题分别记忆，重启后也保留。品牌强调色以及 Diff 新增、删除的颜色含义不变。

![Appearance 外观设置，修改立即生效](../assets/screenshots/core-settings-appearance.webp)

## 快捷键

快捷键速查窗口会调暗背景，不再模糊背景；操作名称与键位采用不同的字形，便于扫读。

![Keyboard 页面：查看和修改绑定](../assets/screenshots/core-settings-keyboard.webp)

在 **Settings → Keyboard** 看当前绑定；默认键在不同平台可能不同，也允许重绑定。macOS 用 **⌘W**、Windows/Linux 用 **Ctrl+W** 关闭当前仓库、Review 或设置标签。打开命令面板搜索可用操作时，优先看应用展示的绑定。

**About** 显示应用版本和工具链安装/登录状态。打开此页时，GitEverything 会立即检查更新；如果已有检查在进行，会等待同一次检查的结果。也可以点 **检查更新** 重试。

![About 的自动检查更新间隔和已安装版本](../assets/screenshots/core-settings-about.webp)

正式版可在此页的 **自动检查更新频率** 选择每 1、2、4、8 或 24 小时检查，默认每 4 小时。修改即时保存，只影响应用运行时的后台检查；打开 About 仍会立即检查。

CLI 未登录会影响对应远端操作，但 GitEverything 正式版检查更新不依赖 `gh` 登录。见[常见问题](troubleshooting.md)。

## 顶栏标签页导航

点击顶栏键盘图标，或按 Mac 的 **⌘/**、Windows/Linux 的 **Ctrl+/**，打开快捷键速查。悬停标签或关闭按钮可查看当前键位。用 **⌘/Ctrl+Shift+[ / ]** 切换标签，选中的标签会滚到可见；当焦点在标签上时也可用 **← / →**。**⌘/Ctrl+Shift+M** 打开 **My Works**，**⌘/Ctrl+T** 打开 **Repositories**。仓库内原有的 **⌘/Ctrl+数字** 不变。

## 本地 Agent 集成

![Agent 集成中已连接的工具及启用跟踪的仓库](../assets/screenshots/settings-agent-01543.webp)

在 **Settings → Agent 集成** 为 Codex 或 Claude Code 选择 **连接**。确认前可查看配置文件路径和新增 Hook，已有 Hook 不会被覆盖。Codex 需要在桌面的 **Settings → Hooks** 或 CLI 的 `/hooks` 审核并信任；如果使用自定义 Codex Home，可指定对应目录。在 **跟踪的仓库** 里选择要观察的仓库后再运行一次编辑；只有收到真实事件才显示上次事件。**断开**只移除 GitEverything 添加的条目。自动安装支持 macOS 和 Linux，Agent 和 GitEverything 需在同一台机器上运行。
