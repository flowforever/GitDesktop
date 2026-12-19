# Review Page

In the Review toolbar, **Open locally** separates **Main Worktree** and **MR Worktree**, shows each local path, and offers **Open in GitEverything** and **Open in VS Code** in both sections. Hover a truncated path to see it in full. If the MR Worktree has not been created yet, select an app and confirm the destination before creating and opening it.

Press **Cmd+R / Ctrl+R** to refresh the open MR. The current review stays on screen while fresh data loads.

When you return to an open Review tab, the current section, selected file, and draft stay in place. A small spinner after the section tabs indicates background work. With GitLab, same-revision updates can appear in place. A changed comparison, such as a new commit or target branch, waits until the verified diff is ready; choose **Load new changes** to switch. If a refresh fails, use **Retry refresh** without leaving the page.

![The Changes diff and docked chat](../assets/screenshots/core-review-files-chat.webp)

![Conversation timeline, context, and LGTM in Review Page](../assets/screenshots/core-conversation.webp)

![An inline discussion expanded inside the Changes diff](../assets/screenshots/review-discussion-01543.webp)

![The active file header puts navigation and the view switch after the line counts](../assets/screenshots/review-inline-file-header.webp)

![Merge, split Checkout and Conversation actions](../assets/screenshots/review-action-buttons.webp)

![Provider/model pickers and AI review actions](../assets/screenshots/review-ai-pickers.webp)

Review actions use the same rounded controls as the repository toolbar. **Checkout** and its menu are joined but remain two separate keyboard targets. The **Review** tab's provider and model pickers share the same style; you can type a custom model without picking a predefined entry.

The grouped tabs are always at the top of the Review Page. **Changes** (previously **Files**) shows the changed-file count when the full list is known.

- **Conversation**: read the description and metadata, then the discussion timeline below it. Assignees, reviewers, and labels are always visible. Assignee and reviewer names appear without outlines; select the field label to edit when permitted. Request actions share the top row with the repository and request number; scroll the buttons sideways in a narrow pane. Pipeline Status has its own row above Stack. Labels use the same rounded, color-coded style as My Works. If a merge is blocked, the reason appears directly below the branch names, even when the pipeline has passed. The header warns about conflicts without showing a clean confirmation. Click the Stack summary anywhere to show or hide its members. Use the copy icon beside either branch to copy its full name. Hide non-discussion events if needed. Inline threads include a diff excerpt when the referenced revision can be verified. For supported file types, excerpts and suggested changes use syntax colors while keeping their `+`/`−` markers. To highlight a Markdown code block in a comment, specify its language after the opening backticks.
  In a GitLab MR, **Reviewed by me** beside the request number marks your own
  approval or recent LGTM comment. **Approval requirements** shows the GitLab
  status for the whole MR separately.
- **Commits**: inspect changes commit by commit. **Changes**: use the file list and diff, switch changed/all files, and open relevant file context without checking out a different branch. Added and deleted text files open in **Unified** (inline); selecting **Split** in **Diff options** for one of these files does not change your saved layout.
- **LGTM** adds a line to a nonempty comment draft, or posts a comment directly if the draft is empty. It is not GitLab **Approve**.

In Conversation, open **Labels** and type in **Search labels** to filter by name. Scroll the results to reach more labels. Filtering preserves your selections; changes apply when you close the picker.

In **Changes**, use the **Flat** and **Tree** icons to switch between full paths and folders. The **All files** icon changes the file scope independently. Changing the layout keeps the selected file and diff. Right-click a file and choose **Copy file path** to copy its path relative to the repository. The file list uses the same icon for each file type in both scopes. Folders use a neutral outline. Hover or focus a row to see its full path. Unchanged files open a read-only source preview and have no added/deleted line totals.

![File types and aligned change counts in the Review file list](../assets/screenshots/review-file-type-icons.webp)

Keep multiple MRs open. To compare them side by side, use **Open in New Window** from a review tab's context menu; reopening the same MR should focus the existing view. An Activity notification for a detached MR focuses that window and opens the requested Review section or conversation instead of creating another tab. The selected Review tab grows to show more of its title and scrolls into view. The available rail width caps how far it can grow. Keep unsent comments and check the MR, pipelines, and project permissions before posting, approving, or merging.

Click a GitLab MR link in Conversation or elsewhere in the app to open its Review tab. In a Review, same-project references such as `!42` work too. GitEverything focuses an existing tab or window and uses the project's default Review clone for a new tab. If no checkout is connected, the app prompts you to connect one instead of opening your browser. To open the current MR in your browser, click **MR Link** in the Review toolbar. Use the copy icon next to it to share the MR URL. In **Conversation** or an expanded inline discussion in **Changes**, open a posted comment’s **⋯** menu and select **Copy link** to share that exact comment.

Use [MR AI Chat](ai-chat.md) for review prompts, attachments and saved conversation history.

In a TypeScript, JavaScript, TSX or JSX file, **Cmd-click** (macOS), **Ctrl-click** (Windows or Linux), or use **Go to definition** from the code context menu. Same-repository definitions open to their line in Peek. A definition in another repository opens in a separate read-only Repo tab at the exact file and commit. Neither path changes your checkout. **Back to review** restores the original diff. The selected side supplies the revision; old-side jumps require a verified GitLab comparison. Files or dependencies missing from that revision cannot be resolved.

Right-click a TS/JS symbol and choose **Find References**. Results appear in Peek, grouped into changed and unchanged files. Analysis runs on demand using the selected MR side; the old side requires a verified GitLab comparison. References can cross workspace packages when their tracked source and configuration resolve. A partial results notice means some files or dependencies could not be analyzed. For a dependency locked to a full Git commit in an npm package-lock, GitEverything can look for the matching remote among Repositories already added on this device. It reads only the pinned commit; an unverified registry version, ambiguous origin or missing commit is not substituted with a clone’s working copy. There is no separate setup page.

For an npm registry dependency that has no verified Git source, **Choose source revision** offers repositories already added on this device. After you choose the source repository, **Use matching version tag** checks the selected snapshot’s exact npm version against local tags and the package manifest. If no unique match can be opened, select **Branch**, **Tag**, or **Commit** yourself. The read-only tab stays pinned to the resolved commit. Tag matches and manual selections help you read definitions; they do not count as verified references.

Open **Quick Open** from the Changes file toolbar or press **Cmd+Option+O** (macOS) / **Ctrl+Alt+O** (Windows or Linux). Choose changed files or the full MR head snapshot; type a path or file name and optionally append `:line`. In a TS, JS, TSX, or JSX preview, use `@` to find symbols in the current file, or Cmd/Ctrl-click another symbol to follow its definition in the same revision. Use the Peek history arrows to navigate and **Back to review** to return without losing your place or draft.

Inline discussions appear under the matching code line in **Diff** and **Full file** when the comparison is available. A collapsed discussion adds no row; click the participant avatars by the line number to reopen it. Hover or focus the control to identify the participants. Expanded comments and replies use the provider’s avatar when available. Switching Diff / Full file retains expansion and draft replies. Each file remembers its own view while you scroll through the same MR revision. Only the active file header shows the full set of review controls: **Previous / Next Change** and **Diff / Full file** on the same line, after the line counts. The syntax language picker and **Diff options** are at the far right. Older, outdated anchors remain in **Conversation** instead of being moved to a different line.

If a file exceeds the Full file comparison limit, Review shows one read-only source version at a time when available. Use **Before source** or **After source** to switch versions, or **Back to Diff** to return to the changes. The source preview is not a line-by-line comparison.

If a changed GitLab file’s diff was not loaded with the merge request, open the file to automatically compare the MR’s verified base and head versions. This can happen with generated files or when the merge request’s combined patch hits its size limit. The file list fills in verified line counts as each patch becomes available; a dash means the counts aren’t known yet. The recovered Diff can still show changes when Full file can only show one source version at a time. Only the selected file is loaded; the app does not change your checkout. If the comparison cannot be loaded or safely displayed, use **MR Link** to check the file in GitLab.

## Review keyboard controls

Focus the code area (click it or use Tab), then press **Space** for the next change or **Shift+Space** for the previous change. After the last or first change, the first extra press shows the neighboring file; release and press again in the same direction to open it. The shortcut does not wrap around or take over text inputs and buttons.

Opening a changed file marks its first change. The icon beside the line number follows the change arrows and Space / Shift+Space; a thin stripe indicates a multi-line change. In Split it marks the target side only. Click a code line to focus just that row. Reduce Motion removes the icon’s vertical movement. Hover the icon for the Space and Shift+Space shortcuts.

In Split, drag to select and copy code from one column at a time in both Diff and Full file. Crossing the divider does not select the other side.


**Option+1/2/3/4** on Mac or **Alt+1/2/3/4** on Windows/Linux selects **Conversation / Commits / Changes / Review**. The Review key is inactive when the tab is unavailable. Hover a section button to see its current binding.

The Review toolbar search icon and **Cmd+F / Ctrl+F** find loaded text in the current section; in Changes they search the visible diff. **Option/Alt+↑ / ↓** moves to the previous/next loaded change in the selected file. **Cmd/Ctrl+Shift+L** toggles the file list. Focus **MR chat** and **Comment box** actions can be found in the command palette and assigned keys. These commands do not submit comments or change review state.

Choose the **Search entire MR** link in the find box to open the existing MR-wide search dialog with the same query. **Back to current page search** returns to the original search scope. **Cmd+Shift+F** on Mac (**Ctrl+Shift+F** on Windows/Linux by default) still opens the MR-wide search directly.

In **Changes**, with **Fit file height** off, the file toolbar stays above the current file’s code scrollbar. In **Diff** or **Full file**, at the top or bottom of the code, keep scrolling in the same direction to keep the adjacent filename visible briefly before moving to it. On a trackpad, if momentum carries you to the edge, pause and swipe again in the same direction. If a short file has no scrollbar, swipe over the code area or the blank space below it, not over the toolbar. Coasting or a slight wobble does not advance the file. The file toolbar and code move together slightly while you push. At the top, continuing upward pulls the toolbar and code down, and the previous file enters from above. At the bottom, continuing downward lifts the viewer and the next file enters from below. Stopping or reversing before the switch makes the viewer spring back and hides the hint, with no progress bar. The next file opens at the top and the previous file opens at the bottom. Turn **Fit file height** on beside **Diff / Full file** for continuous scrolling with spacing and sticky file headings. The arrows beside the line counts move within the current file, including **Full file**. Click a path or use the arrows in the file list to switch files directly. In **All files**, an unchanged file opens a read-only preview you can close from its header. Use **Source / Preview** on Markdown files to switch between source and the rendered document at the MR head. These files do not become part of the MR changes or its global search.

Markdown **Preview** renders common Mermaid `flowchart` and `graph` fences (nodes, arrows, directions, and branch labels). Unsupported syntax stays visible as source. Switch to **Source** to read the original Markdown.

When an unchanged text file from **All files** is active in **Changes**, the Review search icon or **Cmd/Ctrl+F** searches only that file. Markdown search follows **Source** or **Preview**. **Search entire MR** still searches changed files only.

![Search matches inside the current Review section](../assets/screenshots/review-keyboard-search.webp)

In the **Changes** tab of a GitLab MR on origin, supported binary images show directly in Diff. Added or deleted images show only their available side. Choose **Text** or **Image** for SVG. An unavailable or oversized image shows a message instead of an empty viewer.

## Open Jira tickets from a review

Once Jira is connected in **Settings → Jira connections**, keys in the MR title, description, discussion, inline comments, and commits link to Jira without repo configuration. For a key present on more than one site, the matching default wins; without one the key stays plain. Click a ticket key or press Enter on it to open Jira directly in your browser. Hover or move keyboard focus to a key to preview the issue in a larger card that adapts to your window. If Jira provides a parent, choose **Parent ticket** to open it in the same card, then **Back to previous Jira ticket** to return. Long descriptions scroll inside the card; drag its bottom-right corner to resize it, or focus the resize handle and press the arrow keys. The title and **Open in Jira** stay visible. Common Jira formatting, including tables and code, is preserved. Open Jira to view attachments or macros the preview cannot display. Move away or press Esc to dismiss the card. Existing links and code are preserved.

Right-clicking a file in **All files** also works for unchanged files. Use **Copy file path** for a repository-relative path; file history and revision-pinned blame are offered where a repository is available. **Commits → commit details** uses the same rail and can show **All files** when the commit is available locally.
