# Install, sign in and update

![Open, clone, or create a repository](../assets/screenshots/core-repositories.webp)

Download your platform's package under **Assets** on the [official GitEverything release](https://github.com/flowforever/GitEverything/releases/latest). Files ending in `.sig` are updater signatures, not installers.

After installing, look for the Paper Red GitEverything icon: a red branch and a dark AI spark on a warm ivory tile. The icon is the same in light and dark system appearances.

| Platform | Installer |
| --- | --- |
| Mac (Apple Silicon or Intel) | Open the universal DMG and drag the app to Applications. |
| Windows x64 | Run the EXE installer. |
| Linux x86_64 | Make the AppImage executable and launch it. |

The Mac app is ad hoc signed and not Apple-notarized. Windows installers are not Authenticode-signed. Follow your device's security policy rather than disabling system checks. Updater signature verification is separate from operating-system trust.

On macOS, drag the blank space in the title bar to move the main window, even when no repository or review tabs are open.

## Arrange work tabs

In the collapsed rail, right-click a repository or Review tab and choose **Close Tab**. A normal click only switches tabs. Press **⌘W** on macOS or **Ctrl+W** on Windows/Linux to close the active repository or Review tab.

![Vertical tabs with the My Works queues in the sidebar](../assets/screenshots/vertical-tabs-my-works.webp)

![Collapsed vertical tabs with the current MR in the title bar](../assets/screenshots/vertical-tabs-review-compact.webp)

![My Works queue menu over Repositories while the sidebar remains collapsed](../assets/screenshots/vertical-tabs-my-works-flyout.webp)

The title bar defaults to horizontal tabs. Use **Use vertical tabs** next to the window controls to move My Works, Repositories, and open tabs to the left. A repository page shows the repository name in the title bar; a Review page shows the MR number and title. Hover a repository or MR tab for its full title and path or MR reference. The preview also appears on keyboard focus. My Works and Repositories show their shortcuts. Collapsed repository tabs show the repository’s first letter inside a folder icon; review tabs show a compact MR number. Longer numbers drop the exclamation mark or show their ending digits to fit. The preview always shows the full number. On macOS the empty title bar still moves the window.

Repository names and MR numbers share a fixed accent based on the full remote repository path, not the local clone location. The same accent applies in all three layouts. The active project tab adds a tinted background and border; tabs without a remote identity stay neutral.

Each click of the layout button cycles horizontal → expanded vertical → collapsed vertical → horizontal. Work queues are directly below My Works, before Repositories. Manage GitLab connections in Settings, not in the queue sidebar. The arrow beside My Works collapses or expands **Work queues** without collapsing the entire sidebar. When queues are hidden, switch queues from the dropdown on the list toolbar. Expanded work queues only appear on My Works; the collapsed flyout is available from any workspace page. Switching layout does not close tabs or reset the current queue or filters. The app remembers the layout and both collapse preferences.

The layout button stays next to the window controls in both layouts. Its icon
shows the current layout. Drag the right edge of an expanded vertical
sidebar to resize it. The app remembers the width. With the sidebar collapsed,
hover over **My Works** to reveal its queues. Move straight or diagonally into
the menu to select a queue. Moving away from both dismisses it. Clicking the icon only switches to My Works.
Keyboard focus or Right Arrow opens the menu; use the arrow keys and Enter
to select a queue. Escape, an outside click, or opening an MR closes it.

**Team Merge Requests** is the default label-based custom filter. Its existing labels carry over. In **Work queues**, choose **Add filter**, name it, and enter up to six GitLab labels (one per line). A request matches if it has any of those labels. Select a custom queue and choose **Edit filter** to rename, update, or remove it. When the queues are collapsed, **Add filter** is next to the queue picker in My Works.

Page zoom only scales the page content. It does not change the size of the title bar or the vertical sidebar. Cmd/Ctrl + mouse wheel and trackpad pinch do not zoom the page. Two-finger scrolling and the existing zoom in, zoom out, and reset shortcuts still work.

When a vertical tab group has keyboard focus, use Up/Down or Home/End to switch tabs in that group. App-wide next/previous tab shortcuts and **Open in New Window** work in either layout.

## Open a repo and connect a forge

1. Verify system Git with `git --version`, then open or clone a checkout from **Repositories**.
2. For GitLab, run `glab auth login` against the correct instance. Check `glab auth status`.
3. For GitHub, run `gh auth login`. For GitHub Enterprise, use `gh auth login --hostname <host>` matching the remote.
4. For Bitbucket Cloud, configure your account under **Settings → Accounts**. Some features require a repository link or specific host permissions.

![Version and Check for updates in About](../assets/screenshots/core-settings-about.webp)

## Update the stable app

The stable app checks at launch. While it runs, the next check is due after the selected interval has elapsed since the last successful one (four hours by default; change it in **Settings → About**). If the computer sleeps, the app catches up after it wakes or when you return to GitEverything, but it never wakes the computer just to check. A failed check does not reset that interval. Look for **Update available** in the title bar, or use **Settings → About → Check for updates**.

The updater verifies the signed download. On macOS, it opens the DMG and quits the current instance. Drag the new app to Applications and reopen it from there. Verify the version in **About**. Preview and stable use different update channels.
