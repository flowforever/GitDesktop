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

## 排列工作标签

侧栏收起时，悬停或聚焦仓库标签或评审标签即可显示关闭按钮。macOS 按 **⌘W**、Windows/Linux 按 **Ctrl+W** 可关闭当前仓库或评审标签。

![竖排标签与左栏中的 My Works 队列](../assets/screenshots/vertical-tabs-my-works.webp)

![收起竖排左栏后，标题栏仍显示当前 MR](../assets/screenshots/vertical-tabs-review-compact.webp)

![侧栏保持收起时，在仓库页查看我的工作队列菜单](../assets/screenshots/vertical-tabs-my-works-flyout.webp)

默认使用横排标签。点击标题栏的 **使用竖排标签**，可把 My Works、Repositories 和已打开的标签移到左侧。打开仓库时，标题栏显示仓库名；打开 Review Page 时，显示 MR 编号和标题。悬停或键盘聚焦仓库或 MR 标签，可查看完整标题、仓库路径或 MR 编号与来源。「我的工作」和「仓库」也会显示各自的快捷键。收起侧栏时，项目标签的文件夹图标内显示仓库名首字母，审查标签仍显示 MR 编号。较长的编号会省略感叹号或只显示末尾数字，在浮层里仍能看到完整编号。macOS 上仍可以拖动标题栏空白处来移动窗口。

仓库名和 MR 编号按远端仓库的完整路径使用固定配色，不受本地克隆目录影响。三种布局沿用同一配色，当前标签另外使用同色浅底和描边；没有远端信息的仓库保持中性色。

每次点击同一个布局按钮，依次切换「横排 → 竖排展开 → 竖排收起 → 横排」。工作队列紧跟在「我的工作」下方，「仓库」排在队列之后。GitLab 连接在设置中管理，不在队列侧栏显示。My Works 旁的小箭头只收起或展开工作队列，不会收起整个侧栏。队列隐藏时，可以从列表工具栏的下拉菜单切换。展开的工作队列仅显示在「我的工作」；收起后可以在任何工作区页面打开队列浮层。切换布局不会关闭标签或重置队列和筛选条件。应用会记住布局以及工作队列是否折叠。

布局切换按钮始终在窗口按钮右侧，图标表示当前布局。竖排左栏展开时，拖动右边缘可调整宽度，应用会记住上次设置。左栏收起时，悬停或聚焦 **我的工作** 可显示队列菜单；选中队列后打开「我的工作」，左栏仍保持收起。可用方向键和 Enter 选择。按 Esc、点击菜单外或打开 MR 都会关闭菜单。

「团队合并请求」是默认的标签筛选项，保留已配置的 Team 标签。可在「工作队列」点 **添加筛选项**，填写名称和最多六个 GitLab 标签，每行一个。合并请求命中任一标签即可显示。选中自定义队列后，可以点 **编辑筛选项** 修改名称、标签或删除该项。工作队列收起时，可从「我的工作」工具栏的队列选择器旁添加。

页面缩放只改变内容区域的大小，标题栏和竖排左栏不会跟着缩放。

键盘焦点在竖排标签组时，用上/下方向键或 Home/End 切换组内标签。两种布局都保留全局上一标签／下一标签快捷键和 **Open in New Window**。

## 打开仓库和连接代码托管平台

1. 确认系统能运行 `git --version`。
2. 打开 **Repositories**，选择已有本地仓库或克隆。只是查看/提交本地改动，不必登录远端平台。
3. **GitLab** 使用系统的 `glab`。执行 `glab auth login`，自建实例选择实际的 GitLab 主机；执行 `glab auth status` 验证。
4. **GitHub** 使用 `gh`：执行 `gh auth login`。GitHub Enterprise 可用 `gh auth login --hostname <host>`，主机应与仓库远端一致。
5. **Bitbucket Cloud** 在 **Settings → Accounts** 添加对应凭据。不同平台可用的筛选、审查和 CI 操作不完全相同。

不要把令牌、密钥或受限仓库的代码粘贴到公开 issue 或手册截图里。

![About 中的版本和 Check for updates](../assets/screenshots/core-settings-about.webp)

## 升级正式版

正式版启动时会检查更新。运行期间，从上次成功检查开始计算，达到设定的间隔时再查（默认四小时，可在 **Settings → About** 修改）。电脑休眠时不检查，也不会为了检查唤醒电脑；如果已到检查时间，电脑恢复或切回 GitEverything 后会补查。检查失败不会重置检查间隔的计时。发现新版时，标题栏显示可用更新；也可以在 **Settings → About** 手动检查。

确认下载后，应用会验证更新签名，再交给系统安装。在 macOS，下载和验证完成后会打开 DMG 并退出当前实例；把新版拖入 Applications 覆盖旧版，然后从 Applications 重新打开。在 **Settings → About** 核对版本。预览版与正式版的更新渠道不同，不能只靠版本数字判断能否直接升级。
