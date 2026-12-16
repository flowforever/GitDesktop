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

外观提供 **30 套主题**：十套白底不同强调色、十套白色工作区搭配有色导航栏、十套深色。蓝绿、靛蓝、琥珀、玫瑰和墨灰在三组均可选。第一组的背景、侧栏和边框一致，只改强调色。第二组的 **经典白 · 白色工作区** 使用淡红色导航栏，保留 GitEverything 原有的红色强调色。首次使用 **跟随系统** 时默认是 **经典白** 和 **经典黑**，之后分别记住你选过的浅色和深色主题。状态色及 Diff 的新增、删除配色不变。

![Appearance 外观设置，修改立即生效](../assets/screenshots/core-settings-appearance.webp)

## 快捷键

快捷键速查窗口会调暗背景，不再模糊背景；操作名称与键位采用不同的字形，便于扫读。

![Keyboard 页面：查看和修改绑定](../assets/screenshots/core-settings-keyboard.webp)

在 **Settings → Keyboard** 看当前绑定；默认键在不同平台可能不同，也允许重绑定。macOS 用 **⌘W**、Windows/Linux 用 **Ctrl+W** 关闭当前仓库、Review 或设置标签。打开命令面板搜索可用操作时，优先看应用展示的绑定。

**About** 显示应用版本和工具链安装/登录状态。打开此页时，GitEverything 会立即检查更新；如果已有检查在进行，会等待同一次检查的结果。也可以点 **检查更新** 重试。

![About 的自动检查更新间隔和已安装版本](../assets/screenshots/core-settings-about.webp)

正式版可在此页的 **自动检查更新频率** 选择每 1、2、4、8 或 24 小时检查，默认每 4 小时。修改即时保存，只影响应用运行时的后台检查；打开 About 仍会立即检查。

在正式版升级弹窗中，展开 **查看更新内容**，可按从新到旧查看已安装版本之后、待升级版本及之前的更新说明。说明按需加载。完整记录暂不可用时，应用可显示近期版本；点 **在 GitHub 查看发布记录** 可查看完整列表。说明不影响下载或验签。

CLI 未登录会影响对应远端操作，但 GitEverything 正式版检查更新不依赖 `gh` 登录。见[常见问题](troubleshooting.md)。

### 诊断日志

在 **设置 → 关于 → 诊断日志** 选择 **最近 2 小时**、**最近 24 小时** 或按本地时间选择 **自定义范围**。点 **生成日志报告** 查看纯文本，再复制或另存为 `.txt`。如需反馈，可以自行把文件附到 GitHub Issue；GitEverything 不会自动上传或附加报告。

桌面应用在容量上限内最多保留 30 天的启动、更新和界面错误等诊断事件。报告包含 UTC 时间、应用版本、平台及事件代码，不包含原始报错、凭据、目录路径、代码或聊天内容。

## 顶栏标签页导航

点击顶栏键盘图标，或按 Mac 的 **⌘/**、Windows/Linux 的 **Ctrl+/**，打开快捷键速查。悬停标签或关闭按钮可查看当前键位。用 **⌘/Ctrl+Shift+[ / ]** 切换标签，选中的标签会滚到可见；当焦点在标签上时也可用 **← / →**。**⌘/Ctrl+Shift+M** 打开 **My Works**，**⌘/Ctrl+T** 打开 **Repositories**。仓库内原有的 **⌘/Ctrl+数字** 不变。

## 本地 Agent 集成

![Agent 集成中的已连接工具及开启的自动跟踪开关](../assets/screenshots/settings-agent-01543.webp)

在 **Settings → Agent 集成** 为 Codex 或 Claude Code 选择 **连接**。确认前可查看配置文件路径和新增 Hook，已有 Hook 不会被覆盖。Codex 需要在桌面的 **Settings → Hooks** 或 CLI 的 `/hooks` 审核并信任；如果使用自定义 Codex Home，可指定对应目录。设置下方的跟踪方式后再运行一次编辑；只有收到真实事件才显示上次事件。**断开**只移除 GitEverything 添加的条目。Codex 自动安装支持 macOS、Windows 和 Linux；Claude Code 自动安装支持 macOS 和 Linux。Agent 和 GitEverything 需在同一台机器上运行。

在 **跟踪的仓库** 打开 **自动跟踪已添加的仓库** 后，GitEverything 会显示已添加仓库及其关联 worktree 的编辑活动；之后新加入的仓库也会自动纳入。移除仓库后不再跟踪，除非同一 Git worktree 组的另一个 checkout 仍在列表中。开关默认关闭，关闭后恢复原有手动选择。编辑事件不会自动加入仓库。

## Jira 连接

在 **设置 → Jira 连接** 选择 **添加 Jira 连接**。Jira Cloud 使用站点、邮箱和 API Token；Jira Data Center 使用 HTTPS 基础网址（例如 `https://jira.example.com/jira`）和个人访问令牌。**测试并保存** 会验证账号，并在本地加密保存凭据，重启后无需重新连接。如果之前用的是钥匙串，点 **编辑**，重新输入一次原 Token（Jira Cloud 还需输入账号邮箱），再点 **测试并保存**。GitEverything 不会读取或删除旧钥匙串条目。加密凭据和密钥独立于设置保存。如果他人同时取得加密记录和单独存放的本地密钥，仍可读取凭据。应用通过 API 加载项目并在本地缓存。应用运行时每六小时刷新，重新打开或唤醒后补查。若多个站点有同一项目 Key，优先使用 **设为默认** 的站点。**断开 Jira 连接** 会删除已保存的凭据并清除当前账号的工单视图。**从列表移除** 不会删除明确使用该连接的仓库配置或凭据。自托管实例需要可通过本机网络或 VPN 直达，且 TLS 证书受到信任；应用不会跟随重定向。
