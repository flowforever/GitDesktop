# History, blame and stash

![Selected commit, metadata, and changed paths in History](../assets/screenshots/core-history.webp)

Select a branch and search commits in **History**. Open a commit to see its author, message, and files; select a file for that commit's diff. In supported file views, open **Blame** to trace a line back to its commit.

## Acting on commits

- **Revert** creates a new inverse commit. It is usually the better fit for shared history.
- **Cherry-pick** applies the selected commit to a target branch. Verify the target and resolve any conflicts.
- **Reset / Rebase** can move or rewrite branch history. Check team conventions and backups before using them on a shared or pushed branch.

Use **Stash** to inspect and reapply saved changes. Confirm the current branch and worktree first. If applying fails or conflicts, inspect your checkout before dropping the original stash.
