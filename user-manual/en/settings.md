# Settings, keyboard and navigation

Open **Settings** from the gear, the command palette, or **⌘,** on macOS / **Ctrl+,** on Windows and Linux. All entry points share one Settings tab, including links that go directly to a section. When you switch work tabs, Settings stays open and remembers its section. Close it from the tab or with **⌘W / Ctrl+W** while it is active. If you tab to the close button of an inactive Settings tab and press Enter, focus returns to the selected work tab. Switching away or closing still prompts if there are unsaved changes. The section rail sits directly beneath the app tab bar. The breadcrumb names the selected section without a repeated page heading.

The fixed sidebar groups all sections under **Application**, **Git & tools**, **AI & automation**, and **Help**. If AI features are hidden, the AI group is hidden too. Appearance changes (theme, language, and zoom) apply immediately; staged changes such as keyboard bindings show a bottom **Save changes** / **Discard** bar.

![General settings and the settings sidebar](../assets/screenshots/core-settings-general.webp)

| Module | Where to change it |
| --- | --- |
| Behavior and visible features | **General**: for example, hide AI or open copied GitLab MR links |
| Theme and presentation | **Appearance** |
| Models and extensions | **AI**, **Slash Commands**, **MCP Servers**, **Automations** |
| Git and tools | **Accounts**, **Git**, **Syntax**, **External editor**, **Terminal** |
| Notifications, version and diagnostics | **Notifications**, **About**; About checks for updates when opened |

![In-app keyboard shortcut overlay](../assets/screenshots/shortcuts-readable.webp)

## Interface language

In **Settings → Appearance → Interface language**, select **System**, **English**, or **简体中文**. The interface updates once the preference saves; no restart is needed. System selects Simplified Chinese where supported and otherwise uses English. Untranslated app strings stay in English, and the app does not translate native system dialogs, code, branch names, comments, or tool output.

Choose one of **30 themes**: ten light themes with different accent colors, ten white-workspace variants with tinted navigation, and ten dark themes. Teal, Indigo, Amber, Rose, and Ink Gray are available in all three groups. The first group uses identical white and neutral surfaces. The **Classic White · White workspace** variant uses a soft red tint for navigation and retains GitEverything’s original red accent. **Follow system** uses **Classic White** or **Classic Black** until you pick another light or dark theme. Your choices persist across restarts. Status colors and the meaning of diff additions and deletions are unchanged.

![Appearance settings with immediate-apply controls](../assets/screenshots/core-settings-appearance.webp)

## Keyboard shortcuts

The shortcuts reference uses a dimmed backdrop and keeps shortcut keys visually distinct from action names.

![Keyboard settings for viewing and editing bindings](../assets/screenshots/core-settings-keyboard.webp)

See **Settings → Keyboard** for current bindings. Defaults vary by platform and can be remapped. **⌘W** on macOS and **Ctrl+W** on Windows/Linux close the active repository, Review, or Settings tab by default. The command palette can find an available action and show its current binding.

**About** shows your version and tooling status. GitEverything checks for updates immediately when you open this page, reusing any check already running. **Check for updates** remains available to retry.

![About with the automatic update interval and installed version](../assets/screenshots/core-settings-about.webp)

In the stable app, use **Automatic update check frequency** on this page to choose 1, 2, 4, 8, or 24 hours. The default is 4 hours. Changes are saved immediately and only affect background checks while the app is running; opening About still checks immediately.

In the stable update dialog, expand **View release notes** to read the releases after your installed version, through the offered update, newest first. The notes load on demand. When the full history is unavailable, the app can show recent releases instead. Use **Open GitHub Releases** for the complete list. Notes do not affect the signed download.

A missing CLI login affects its forge features, but the GitEverything stable updater does not require a `gh` login. See [troubleshooting](troubleshooting.md).

### Diagnostic logs

In **Settings → About → Diagnostic logs**, choose **Last 2 hours**, **Last 24 hours**, or a **Custom range** in local time. Select **Generate log report** and review the plain text, then copy it or save a `.txt` file. You can attach the file to a GitHub issue yourself. GitEverything never uploads or attaches it automatically.

The desktop app retains up to 30 days of selected startup, update, and UI-error events, subject to a storage limit. The report includes timestamps in UTC, app version, platform, and event codes, without raw error messages, credentials, paths, or code and chat content.

## Work tab navigation

Click the keyboard icon in the title bar, or press **Cmd+/ / Ctrl+/**, to see current shortcuts. Hover a tab or its close button to see its assigned key. Use **Cmd+Shift+[ / ]** on Mac or **Ctrl+Shift+[ / ]** on Windows/Linux to switch work tabs. With focus on a tab, use **← / →**. The app scrolls the selected tab into view. **Cmd+Shift+M / Ctrl+Shift+M** opens **My Works**; **Cmd+T / Ctrl+T** opens **Repositories**. Repository-level **Cmd/Ctrl+number** shortcuts are unchanged.

## Local agent integrations

![Connected agents and the enabled automatic tracking switch in Agent integrations](../assets/screenshots/settings-agent-01543.webp)

In **Settings → Agent integrations**, choose **Connect** for Codex or Claude Code. Review the configuration path and the proposed hooks before confirming. Existing hooks are kept. In Codex, review and trust the installed hook in **Settings → Hooks** (desktop) or `/hooks` (CLI). You can specify a custom Codex Home if the agent uses one. The connection shows the last event only after an opted-in local repository receives real activity. Choose a tracking mode below before running an edit; **Disconnect** removes only the GitEverything hook entries. Automatic setup requires the agent and GitEverything on the same machine. Codex setup is available on macOS, Windows, and Linux. Claude Code setup is available on macOS and Linux.

Under **Tracked repositories**, turn on **Automatically track added repositories** to see edits in your GitEverything repositories and their linked worktrees, including repositories added later. Removing a repository excludes it unless another checkout from that same Git worktree group is still listed. The switch is off by default; turning it off restores your previous manual selections. An edit event never adds a repository.

## Jira connections

Under **Settings → Jira connections**, select **Add Jira connection** and choose Jira Cloud (site, email and API token) or Jira Data Center (HTTPS base URL such as `https://jira.example.com/jira` and a personal access token). **Test and save** verifies the account and encrypts Jira credentials locally. They remain available after restart. If you previously saved your token in Keychain, open **Edit**, enter the existing token once (and your account email for Jira Cloud), and select **Test and save**. GitEverything does not read or remove old Keychain entries. The encrypted record and its key are stored separately from your settings. Someone with access to both the encrypted record and its separate local key could still read it. Projects are loaded through the API and cached on this device. GitEverything refreshes them every six hours while running and catches up after reopening or waking. **Set as default** breaks ties when more than one connected instance has the same project key. **Disconnect Jira** deletes the saved credential and clears the current account’s issue views. **Remove from list** leaves explicit repository links and their stored credentials intact. Data Center requires direct network or VPN access and trusted TLS; redirects are not followed.
