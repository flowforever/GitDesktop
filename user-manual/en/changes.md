# Changes, diffs and commits

![Changes with a code diff and the collapsed Commit footer](../assets/screenshots/core-changes.webp)

![Editor, terminal and history shortcuts in the Tools menu](../assets/screenshots/changes-tools-01543.webp)

Under **Tools → Code & history**, open the current checkout in your configured editor or terminal, or select **View history**. With no editor configured, choose **Show in Explorer** instead. These actions are available even when the current worktree has local changes.

1. In **Changes**, pick **Flat / Tree** for layout. **All files** changes the scope, not the layout. Search by path to narrow a large list.
2. Select a file for its diff. New and deleted text files open in **Unified** (inline). Choose **Split** in **Diff options** for that file without changing your saved layout for modified files. Stage a file, a hunk, or selected lines where supported, then verify **Staged**.
3. Expand **Commit** at the bottom of Changes to enter a title and message, then check the destination branch. The form starts collapsed and shows the staged-file count; collapsing it does not clear your draft. The adjacent button still opens the full commit dialog. A commit includes staged changes. AI-generated messages are drafts for you to review.
4. **Discard** changes working files; it does not just unstage them. Confirm the selection and available recovery options first. Save edits you may need.

Focus the code area (click it or use Tab), then press **Space** for the next change or **Shift+Space** for the previous change. After the last or first change, the first extra press shows the neighboring file; release and press again in the same direction to open it. The shortcut does not wrap around or take over text inputs and buttons.

For supported text diffs, click **Full file** to reveal all unchanged lines around the changes in one step. Click it again to return to the compact diff. Staged compares HEAD with the index; unstaged compares the index with the current worktree. The control is unavailable when the full text cannot be safely rendered; it does not stage or discard anything.

Right-click a TS/JS code symbol in the diff and choose **Find References**. The right pane labels the source as **HEAD**, **Index**, or **Working copy**, depending on which side you clicked. Choose a reference to read it in Peek without leaving Changes. The analysis is read-only and can report partial results.

Use **Go to definition** in the same menu for Peek or a pinned, read-only Repo tab when crossing repositories. The [Review guide](review.md) explains how to choose the source and version.

In Split mode, text selection and copying stay in the column where you start, in both Diff and Full file.

A file can have both staged and unstaged changes. Select the right side. With **All files** on, select an unchanged file to open a read-only worktree preview. Use **Source / Preview** to switch between highlighted Markdown source and the rendered document. Code has syntax highlighting; PNG, JPEG, GIF, WebP, and SVG display as images. Unknown text formats are still readable; unsupported binary files and oversized files show a message. Changed files still open their diff. To inspect a past commit without switching branches, use [History](history.md).

**Fit file height** uses the same setting as MR Changes. Turn it on for continuous scrolling past sticky file headers. Turn it off to scroll within one file and keep the file toolbar above the scrollbar. Continue at the top or bottom to pull toward the neighboring file. If trackpad momentum carries you to the edge, pause and swipe again in the same direction. If a short file has no scrollbar, swipe over the code area or the blank space below it, not over the toolbar. Stop or reverse before switching to spring back without leaving the file. The viewer remembers **Diff** / **Full file** separately for the staged and unstaged copies while you browse. Conflict editors and submodule panes keep their own controls.

The diff opens with a marker on the first change. Use the change arrows or Space / Shift+Space from the code area to move the marker, or click a code row to mark just that row. A stripe beside the icon spans a multi-line change.


For an unchanged text file opened from **All files**, use the preview’s **Find in file** button or **Cmd/Ctrl+F**. Enter moves to the next match and Shift+Enter moves to the previous one. In Markdown, search looks at the selected **Source** or **Preview** view.
Markdown **Preview** renders common Mermaid `flowchart` and `graph` fences (nodes, arrows, directions, and branch labels). Unsupported syntax stays visible as source. Switch to **Source** to read the original Markdown.


## Hide files from the list

Right-click a file or folder in **Working changes** and choose **Hide file in Changes** or **Hide folder in Changes**. The toolbar icons switch **Flat / Tree**, **All files**, and **Show hidden files**. Turn on **Show hidden files**, then right-click an eye-marked item to unhide it. A folder rule includes all descendants; the same rules apply to the main checkout and its linked worktrees, not other clones.

Hiding does not edit files, change the index, or add a Git ignore rule. **Stage all** skips hidden files even when they are shown; you can still stage a revealed file individually. **Unstage all** uses the listed staged files. A commit still includes already-staged files, including hidden ones. **Discard all** and **Stash all** still apply to the entire checkout and require confirmation.

## Local agent activity

In [Agent integrations](settings.md), connect Codex or Claude Code, then select a repository or turn on **Automatically track added repositories**. Changes labels files the connected agent is editing. An edit may appear in the activity strip before it reaches Git. **Agent reported · Git change** means a matching hook event and a Git change are both present; it does not prove who authored the entire diff. Overlapping or uncertain events are not attributed to a single agent. File actions are still based on actual Git status.

Expand **Recent activity** to open a file with a confirmed Git diff. **Follow latest** is on by default. It opens and briefly highlights each newly confirmed file, one at a time, with about 2.5 seconds between files. Added and deleted lines in the displayed Git diff briefly brighten; unchanged lines stay still. This highlights the displayed diff, not proof of which lines an individual Agent call authored. Reduced-motion settings disable the line animation. Clicking a file, scrolling or pressing a key stops the current sequence without turning off **Follow latest**. The next new batch follows automatically. Use the switch to turn it off.

![Follow latest highlighting an opened file after a sample Codex edit](../assets/screenshots/changes-follow-latest.webp)

[Watch the two-file demo](../assets/demos/follow-latest.gif).

In a changed SVG file, choose **Text** for the source diff or **Image** for the rendered comparison. Image mode does not show line-staging controls.

In **All files**, right-click an unchanged file for its copy-path, open, reveal, and visibility actions. Tracked files can also open history and blame. Unchanged files don't offer staging or discard actions.
