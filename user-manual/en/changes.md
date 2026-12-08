# Changes, diffs and commits

![Changes with All files on and a read-only README preview](../assets/screenshots/core-changes.webp)

Under **Tools → Code & history**, open the current checkout in your configured editor or terminal, or select **View history**. With no editor configured, choose **Show in Explorer** instead. These actions are available even when the current worktree has local changes.

1. In **Changes**, pick **Flat / Tree** for layout. **All files** changes the scope, not the layout. Search by path to narrow a large list.
2. Select a file for its diff. Switch between unified and side-by-side views as needed. Stage a file, a hunk, or selected lines where supported, then verify **Staged**.
3. Enter a title and message in the composer and check the destination branch. A commit includes staged changes. AI-generated messages are drafts for you to review.
4. **Discard** changes working files; it does not just unstage them. Confirm the selection and available recovery options first. Save edits you may need.

A file can have both staged and unstaged changes. Select the right side. With **All files** on, select an unchanged file to open a read-only worktree preview. Code and Markdown source have syntax highlighting; PNG, JPEG, GIF, WebP, and SVG display as images. Unknown text formats are still readable; unsupported binary files and oversized files show a message. Changed files still open their diff. To inspect a past commit without switching branches, use [History](history.md).
