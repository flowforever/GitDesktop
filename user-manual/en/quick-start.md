# Install, sign in and update

![Open, clone, or create a repository](../assets/screenshots/core-repositories.webp)

Download your platform's package under **Assets** on the [official GitEverything release](https://github.com/flowforever/GitDesktop/releases/latest). Files ending in `.sig` are updater signatures, not installers.

| Platform | Installer |
| --- | --- |
| Mac (Apple Silicon or Intel) | Open the universal DMG and drag the app to Applications. |
| Windows x64 | Run the EXE installer. |
| Linux x86_64 | Make the AppImage executable and launch it. |

The Mac app is ad hoc signed and not Apple-notarized. Windows installers are not Authenticode-signed. Follow your device's security policy rather than disabling system checks. Updater signature verification is separate from operating-system trust.

On macOS, drag the blank space in the title bar to move the main window, even when no repository or review tabs are open.

## Open a repo and connect a forge

1. Verify system Git with `git --version`, then open or clone a checkout from **Repositories**.
2. For GitLab, run `glab auth login` against the correct instance. Check `glab auth status`.
3. For GitHub, run `gh auth login`. For GitHub Enterprise, use `gh auth login --hostname <host>` matching the remote.
4. For Bitbucket Cloud, configure your account under **Settings → Accounts**. Some features require a repository link or specific host permissions.

![Version and Check for updates in About](../assets/screenshots/core-settings-about.webp)

## Update the stable app

The stable app checks at launch. While it runs, the next check is due four hours after the last successful one. If the computer sleeps, the app catches up after it wakes or when you return to GitEverything, but it never wakes the computer just to check. A failed check does not reset the four-hour window. Look for **Update available** in the title bar, or use **Settings → About → Check for updates**.

The updater verifies the signed download. On macOS, it opens the DMG and quits the current instance. Drag the new app to Applications and reopen it from there. Verify the version in **About**. Preview and stable use different update channels.
