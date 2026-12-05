# Settings、键盘与导航

![General 设置及设置侧栏入口](../assets/screenshots/core-settings-general.webp)

| 模块 | 在哪里调整 |
| --- | --- |
| 默认行为与可见功能 | **General**：如隐藏 AI、复制 GitLab MR 链接后的打开行为 |
| 主题与视图 | **Appearance**：按实际界面设置主题或外观 |
| 模型与扩展 | **AI**、**Slash Commands**、**MCP Servers**、**Automations** |
| Git 与工具链 | **Accounts**、**Git**、**Syntax**、**External editor**、**Terminal** |
| 通知、版本与诊断 | **Notifications**、**About**；这里也能手动检查更新 |

![应用内快捷键速查面板](../assets/screenshots/core-shortcuts.webp)

## 界面语言

在 **Settings → Appearance → Interface language** 选择 **跟随系统 / English / 简体中文**。保存成功后立即更新界面，无需重启。跟随系统模式会为简体中文系统使用中文，其他未支持的系统语言回退到英文。菜单中未翻译的部分、原生系统对话框、代码、分支名、评论和工具输出不会被自动翻译。

## 快捷键

![Keyboard 页面：查看和修改绑定](../assets/screenshots/core-settings-keyboard.webp)

在 **Settings → Keyboard** 看当前绑定；默认键在不同平台可能不同，也允许重绑定。macOS 用 **⌘W**、Windows/Linux 用 **Ctrl+W** 关闭当前 Review Tab。打开命令面板搜索可用操作时，优先看应用展示的绑定。

**About** 显示应用版本和工具链安装/登录状态。CLI 未登录会影响对应远端操作，但 GitEverything 正式版检查更新不依赖 `gh` 登录。见[常见问题](troubleshooting.md)。
