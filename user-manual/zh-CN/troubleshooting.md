# 键盘设置与常见问题

## 快捷键

在 **Settings → Keyboard** 查看或修改绑定。默认用 macOS 的 **⌘W** 或 Windows/Linux 的 **Ctrl+W** 关闭正在查看的 MR Review 标签。没有选中 Review 标签时，这不是关闭主窗口的替代方式。应用内 Help 可通过帮助入口打开。

## 找不到 GitLab MR 或 GitHub PR

先检查打开的是 **My Works** 还是仓库内 **Merge Requests**，再确认登录主机、项目访问权限、当前仓库的远端与所选筛选条件。清掉搜索和作者/标签过滤再刷新；若是跨项目或较早的 GitLab MR，直接用 MR 链接打开。GitLab 的 **My Works** 不包含 GitHub PR。

![About 的版本检查与工具状态](../assets/screenshots/core-settings-about.webp)

## 安装以后没有升级提示

在 **Settings → About** 核对已安装版本和更新渠道，再手动检查。如果相同版本已经是最新，不会弹出升级。若有新版但自动更新失败，从 [正式版下载页](https://github.com/flowforever/GitEverything/releases/latest) 手动下载。不要用预览包覆盖正式版来测试正式更新。

## 发现问题时

通过现有渠道向 fork 维护者反馈时，附上应用版本、操作系统、远端平台和最少的复现步骤。截图或日志请先去掉账号、仓库路径、令牌和公司项目资料。
