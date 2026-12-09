# Repository workbench

![Customize Tabs for pinning tools from the Tools menu](../assets/screenshots/tools-customize.webp)

Open a repo from **Repositories**. The fixed repo bar exposes **Changes**, **History**, **Merge Requests** and **Worktrees**. Use the top-level **Repositories** tab or an open repository tab to change projects. Inside the project header, the worktree picker changes the checkout directory. A linked worktree shows the current branch as a label; the branch picker is available in the main workspace.

## Find and pin tools

The repository toolbar puts **Changes**, **Merge Requests**, **Worktrees**, and pinned tools on the same row as the branch and sync controls. When space is tight, scroll the tab strip horizontally. Open **Tools** beside Fetch and Pull. Branch push and publishing are under **Tools → Sync**. This is the single searchable menu for repository actions and secondary views, including remote actions, local checkout tools, Git configuration and integrations. Use **Customize Tabs** to pin, unpin, or reorder commonly used entries. Availability depends on the selected forge, repository, and AI settings. The app shows your configured shortcut where applicable.

On pages with a split view, use the button at the top of the left panel to collapse it. Use the same button in the narrow left rail to expand it again. Full-width pages have no sidebar button.

In the dialog, **Pinned tools** lists the pinned views and actions. In **Code & history**, you can pin **Open in editor**, **Open in terminal**, and **View history** from the same list as in **Tools**. History starts pinned; toggle it off to open it from Tools instead. Editor and terminal use the current worktree; if no editor is configured, the editor action becomes **Show in Explorer**. Use the up and down buttons to reorder items within the views or actions. Changes apply immediately; **Done** closes the dialog.

For patch and commit workflows, see [Changes](changes.md) and [History](history.md). For comparing instead of switching branches, see [Branches and Compare](branches.md). For checkout management, see [Worktrees](worktrees.md). For reviews, see [Merge Requests](merge-requests.md).
