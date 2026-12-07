# 安装、登录与升级

![首次打开仓库：打开、克隆或创建本地仓库](../assets/screenshots/core-repositories.webp)

## 下载并打开

从 [GitEverything 正式版](https://github.com/flowforever/GitDesktop/releases/latest) 的 Assets 下载和系统匹配的文件。不要把带 `.sig` 的文件当作安装包。

| 系统 | 文件与操作 |
| --- | --- |
| macOS（Apple 芯片和 Intel） | 下载通用 `.dmg`，打开并把应用拖到 Applications。 |
| Windows x64 | 下载 `.exe`，运行安装向导。 |
| Linux x86_64 | 下载 `.AppImage`，赋予执行权限后运行。 |

从 GitHub 确认下载的是 fork 的官方发行文件。macOS 安装包使用临时签名、没有 Apple 公证；Windows 未做 Authenticode 签名。系统可能提示无法验证开发者。按组织的设备策略处理，不要全局关闭系统安全检查。更新器的签名校验和操作系统安装包的信任提示是两回事。

在 macOS 上，按住标题栏空白处即可移动主窗口，即使没有打开仓库或审查标签页。

## 打开仓库和连接代码托管平台

1. 确认系统能运行 `git --version`。
2. 打开 **Repositories**，选择已有本地仓库或克隆。只是查看/提交本地改动，不必登录远端平台。
3. **GitLab** 使用系统的 `glab`。执行 `glab auth login`，自建实例选择实际的 GitLab 主机；执行 `glab auth status` 验证。
4. **GitHub** 使用 `gh`：执行 `gh auth login`。GitHub Enterprise 可用 `gh auth login --hostname <host>`，主机应与仓库远端一致。
5. **Bitbucket Cloud** 在 **Settings → Accounts** 添加对应凭据。不同平台可用的筛选、审查和 CI 操作不完全相同。

不要把令牌、密钥或受限仓库的代码粘贴到公开 issue 或手册截图里。

![About 中的版本和 Check for updates](../assets/screenshots/core-settings-about.webp)

## 升级正式版

正式版启动时会检查更新。运行期间，从上次成功检查开始算满四小时就该再查。电脑休眠时不检查，也不会为了检查唤醒电脑；如果已到检查时间，电脑恢复或切回 GitEverything 后会补查。检查失败不会重置四小时计时。发现新版时，标题栏显示可用更新；也可以在 **Settings → About** 手动检查。

确认下载后，应用会验证更新签名，再交给系统安装。在 macOS，下载和验证完成后会打开 DMG 并退出当前实例；把新版拖入 Applications 覆盖旧版，然后从 Applications 重新打开。在 **Settings → About** 核对版本。预览版与正式版的更新渠道不同，不能只靠版本数字判断能否直接升级。
