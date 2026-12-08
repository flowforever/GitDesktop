# Sync, push and conflicts

![The Pull options for rebase or merge](../assets/screenshots/core-sync.webp)

- **Fetch** refreshes remote refs without integrating their changes. Fetch first if you only need to see ahead/behind commits.
- **Pull** integrates the remote changes into your current branch. Follow the repo's merge or rebase convention and check uncommitted changes first.
- **Push / Publish branch** sends local commits to the displayed remote and branch. Verify the repository and destination; a fork's origin is not its upstream.

**Checking…** on Push means a read-only check before publishing. A spinner on Push means a push is in progress. When the branch and its push destination are confirmed up to date, the toolbar hides **Push**. Hover or focus the branch CI icon beside **Tools** for pipeline status.

## Conflicts

Open affected files from the conflict notice. Compare both sides, save your resolution and stage the resolved files. Continue the merge or rebase, or abort it. Avoid force-pushing over changes you have not verified. Resolving local conflicts does not bypass server rules.
