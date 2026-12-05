# Settings, keyboard and navigation

![General settings and the settings sidebar](../assets/screenshots/core-settings-general.webp)

| Module | Where to change it |
| --- | --- |
| Behavior and visible features | **General**: for example, hide AI or open copied GitLab MR links |
| Theme and presentation | **Appearance** |
| Models and extensions | **AI**, **Slash Commands**, **MCP Servers**, **Automations** |
| Git and tools | **Accounts**, **Git**, **Syntax**, **External editor**, **Terminal** |
| Notifications, version and diagnostics | **Notifications**, **About**; use About for a manual update check |

![In-app keyboard shortcut overlay](../assets/screenshots/core-shortcuts.webp)

## Interface language

In **Settings → Appearance → Interface language**, select **System**, **English**, or **简体中文**. The interface updates once the preference saves; no restart is needed. System selects Simplified Chinese where supported and otherwise uses English. Untranslated app strings stay in English, and the app does not translate native system dialogs, code, branch names, comments, or tool output.

## Keyboard shortcuts

![Keyboard settings for viewing and editing bindings](../assets/screenshots/core-settings-keyboard.webp)

See **Settings → Keyboard** for current bindings. Defaults vary by platform and can be remapped. **⌘W** on macOS and **Ctrl+W** on Windows/Linux close the active Review tab by default. The command palette can find an available action and show its current binding.

**About** shows your version and tooling status. A missing CLI login affects its forge features, but the GitEverything stable updater does not require a `gh` login. See [troubleshooting](troubleshooting.md).
