# Changes, diffs and commits

![Changes with All files on and a read-only README preview](../assets/screenshots/core-changes.webp)

![Rounded actions when there are no local changes](../assets/screenshots/changes-action-buttons.webp)

The **Tools** dropdown, commit controls, and clean-state shortcuts use the same rounded button style. In a clean worktree, use the shortcuts to open the repository in your editor or terminal, or view its history.

1. In **Changes**, pick **Flat / Tree** for layout. **All files** changes the scope, not the layout. Search by path to narrow a large list.
2. Select a file for its diff. Switch between unified and side-by-side views as needed. Stage a file, a hunk, or selected lines where supported, then verify **Staged**.
3. Expand **Commit** at the bottom of Changes to enter a title and message, then check the destination branch. The form starts collapsed and shows the staged-file count; collapsing it does not clear your draft. The adjacent button still opens the full commit dialog. A commit includes staged changes. AI-generated messages are drafts for you to review.
4. **Discard** changes working files; it does not just unstage them. Confirm the selection and available recovery options first. Save edits you may need.

A file can have both staged and unstaged changes. Select the right side. With **All files** on, select an unchanged file to open a read-only worktree preview. Code and Markdown source have syntax highlighting; PNG, JPEG, GIF, WebP, and SVG display as images. Unknown text formats are still readable; unsupported binary files and oversized files show a message. Changed files still open their diff. To inspect a past commit without switching branches, use [History](history.md).

## Local agent activity

For repositories opted in under **Settings → Agent integrations**, Changes labels files that Codex or Claude Code is editing. An edit may appear in the activity strip before it reaches Git. **Agent reported · Git change** means a matching hook event and a Git change are both present; it does not prove who authored the entire diff. Overlapping or uncertain events are not attributed to a single agent. File actions are still based on actual Git status.

Expand **Recent activity** to open a file with a confirmed Git diff. **Follow latest** is off by default. When enabled, only a newly confirmed change can switch the selection; using the mouse, scroll wheel or keyboard pauses following.
