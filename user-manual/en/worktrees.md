# Worktrees: switch and remove

![Current and linked checkouts in Worktrees](../assets/screenshots/core-worktrees.webp)

![Worktrees toolbar and row actions](../assets/screenshots/worktrees-action-buttons.webp)

**Refresh**, **Manage**, **New worktree**, and row actions share the repository’s rounded action-button style.

A Git worktree is an additional checkout directory, with its own working files and index. You can keep local edits in one checkout while working on a branch in another.

1. In **Worktrees**, confirm the target path and branch.
2. Select the desired checkout, or use the worktree picker at the top of the repo. Uncommitted changes stay in the old directory.
3. Confirm the active worktree before editing or committing. Its branch is displayed in the header without a dropdown. To change branches or check out a commit/tag, return to the main workspace.

For a long list, scroll within the **Worktrees** tab. Select **Show more worktrees** at the bottom to show more rows.

## Remove an unused checkout

Use the removal action for the target row in **Worktrees** and confirm the full path. The new entry point only removes a clean linked worktree; it refuses the primary, active, locked, or in-use worktree and can be blocked by untracked files. Switch away first and save changes you need. Removal does not delete the branch and does not force-discard files.
