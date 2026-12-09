# Repository settings and forges

![Repository settings available through the Tools menu on the top toolbar](../assets/screenshots/tools-settings.webp)

On the repository’s top toolbar, open **Tools** and search for **Repository settings…** to manage the current repo. The settings you see depend on the remote forge, project type, and signed-in account.

| Forge | Common entry points | Check first |
| --- | --- | --- |
| GitHub | PRs, Issues, Projects, Discussions, Actions, Releases, and supported settings | The host and active user in `gh` |
| GitLab | My Works, MRs, Issues, Pipelines, Releases, and project settings | The instance and project role used by `glab` |
| Bitbucket Cloud | PRs, pipelines, and optional Jira Cloud integration | Bitbucket credentials in Settings → Accounts and the project link |
| Local repository | Changes, History, Branches, Compare, Worktrees, and offline local PR/issue flows | The checkout path and branch; network tools need a matching remote |

Check **origin** first when working locally. Before renaming, transferring, deleting, or changing access, verify whether you are on the fork or the upstream repository. The app does not override server permissions.
