# History, blame and stash

![Selected commit, metadata, and changed paths in History](../assets/screenshots/core-history.webp)

Repository tabs open directly into their content without a separate descriptive banner. Choose **History** for the commit list.

For a repository tab that shows a list and detail side by side, drag the divider to adjust the list width. You can also focus the divider and use the Left and Right arrow keys. Full-width views do not show a divider.

Select a branch and search commits in **History**. Open a commit to see its author, message, and files; select a file for that commit's diff. In supported file views, open **Blame** to trace a line back to its commit.


Commit and stash diffs use the same gutter marker: the first change is marked by default, click a row to focus it, and use the arrows or Space / Shift+Space from the code area to navigate changes in the file.

Right-click a TS/JS symbol in a commit’s code diff and choose **Find References**. The right pane reads the selected commit or its parent, not the current checkout. Select a result to open it in Peek.

Use **Go to definition** in the same menu for Peek or a pinned, read-only Repo tab when crossing repositories. The [Review guide](review.md) explains how to choose the source and version.

## Acting on commits

- **Revert** creates a new inverse commit. It is usually the better fit for shared history.
- **Cherry-pick** applies the selected commit to a target branch. Verify the target and resolve any conflicts.
- **Reset / Rebase** can move or rewrite branch history. Check team conventions and backups before using them on a shared or pushed branch.

Use **Stash** to inspect and reapply saved changes. Confirm the current branch and worktree first. If applying fails or conflicts, inspect your checkout before dropping the original stash.

Open a commit to use the same **Flat / Tree** controls as MR Changes. **All files** lists the selected commit, not your current checkout. Open an unchanged file for read-only preview, or right-click to copy its repository-relative path or inspect history and blame. Blame is pinned to the selected commit. The All files view requires that the commit be available locally.

Markdown **Preview** renders common Mermaid `flowchart` and `graph` fences (nodes, arrows, directions, and branch labels). Unsupported syntax stays visible as source. Switch to **Source** to read the original Markdown.
