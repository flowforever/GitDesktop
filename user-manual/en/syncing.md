# Sync, push and conflicts

![The Pull options for rebase or merge](../assets/screenshots/core-sync.webp)

- **Fetch** refreshes remote refs without integrating their changes. Fetch first if you only need to see ahead/behind commits.
- **Pull** integrates the remote changes into your current branch. Follow the repo's merge or rebase convention and check uncommitted changes first.
- **Tools → Sync → Push / Publish branch** sends local commits to the displayed remote and branch. Verify the repository and destination; a fork's origin is not its upstream.

**Checking…** on the push entry means a read-only check before publishing. Only a real push started here shows a spinner on **Tools**. When the branch and its push destination are confirmed up to date, there is no push entry in the menu. If branch names differ, **Push** opens a destination chooser before sending anything. Hover or focus the branch CI icon beside **Tools** for pipeline status.

## Conflicts

Open affected files from the conflict notice. Compare both sides, save your resolution and stage the resolved files. Continue the merge or rebase, or abort it. Avoid force-pushing over changes you have not verified. Resolving local conflicts does not bypass server rules.
