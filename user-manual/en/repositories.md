# Repositories and discovery

![Repository list and All worktrees sorted by commit time](../assets/screenshots/core-repositories.webp)

**Repositories** is the entry point for local repositories and does not close open review pages. Open a directory, clone a remote, or create a repo from the top of the list. Search by name, owner, or path. The two lists use the full available width in a wide window and stack in a narrow window. Removing an entry from the recent list does not delete it from disk.

**Recent activity** shows registered repositories with tracked AI file edits in the last four hours, newest first. **AI editing** means an edit is still active. This section uses local agent integration events, not open times or commit times, and is hidden when AI features are hidden.

Use **Pin repository** in a row's menu to keep that local checkout in **Pinned**; use **Unpin repository** to remove the shortcut. A pinned checkout with recent activity appears only once, in **Recent activity**, until its activity expires. Other rows group by owner and sort by repository name, then local path, ignoring case.

The compact toolbar's **User guide** item opens the matching English or Chinese online manual.

## Open a checkout in another window

Right-click an open repository or worktree tab and choose **Open in New Window**. The detached window keeps the repository workbench, including **Changes**, **Merge Requests**, and **Worktrees**. The **Repositories** hub and separate GitLab Review tabs stay in the main window. Opening the same checkout again focuses its existing window. If the action opens **Changes**, that existing window switches to **Changes**. Use **Move to Main Window** or close the detached window to bring its repository tab back. Finish any pending repository action before moving it.

## All worktrees

The sidebar lists linked worktrees in your added local repositories, with no 20-row cap. Main checkouts are excluded from the list and its count; open them from the repository list on the left. It fills the available height and scrolls independently in a wide window. Rows are sorted by their HEAD commit’s committer time, newest first, with unavailable times last. Staged files or agent activity do not affect the order. Open a row to open that exact checkout. Internal agent-session worktrees stay hidden.

Select **Refresh worktrees** beside the heading to check for local changes to the worktree list without losing the current view.

For long lists, scroll to the bottom or select **Show more worktrees** to reveal the next batch. The sort order stays the same.

## Default checkout for code review

When the same remote has more than one local clone, open the row menu and choose **Use as default Review clone**. The **Review default** badge marks the clone used when opening a new review from **My Works** or from a GitLab MR link on the clipboard. If you haven't chosen one, the first matching clone in recent-open order is used. Choose **Reset Review clone to automatic** to clear your choice. Existing review tabs keep their checkout. Opening a review from inside a particular repository instead uses that repository.

## Switching, aliases and submodules

Check the path in **Repositories**, especially when several checkouts have the same name. The toolbar inside a project no longer has a project switcher. An alias changes the app display, not the folder or remote. You can open a submodule as a separate repository. Before committing or pushing, confirm whether you are in the parent or the submodule.

## Find repositories in a folder
![Auto Scan results for an example folder](../assets/screenshots/repository-auto-scan.webp)

Click **Auto Scan** at the top of **Repositories** and pick a local folder. GitEverything searches that folder and its subfolders for main worktrees with their own `.git` directory. Results show each new checkout’s name and path. Linked worktrees, Git metadata pointers, bare repositories, and already registered checkouts are omitted. Separate clones still appear as separate rows. Choose **Add all** to register all results, or select specific rows and choose **Add selected**. To see linked checkouts, open the repository’s **Worktrees** page. Adding does not open any repository tabs. If a checkout cannot be added, it remains selected for retry. When the list is almost full, choose a smaller batch so existing repositories are not removed.

Scanning is local and read-only. It skips symbolic links and Git's internal storage. If paths cannot be read or the scan reaches a limit, results are marked as incomplete. Choose a smaller folder to continue.

## Explore

![Explore forges and selected repository details](../assets/screenshots/core-explore.webp)

Open **Repositories → Explore repositories** and choose a connected forge. Search GitHub repositories, public GitLab projects, or your own Bitbucket workspaces. Select a result to preview its README or use Clone, Fork, or Star as the forge allows. This is separate from searching your local list.

### Open from the keyboard

**Cmd+F / Ctrl+F** focuses the repository filter. Use **↑ / ↓** to highlight a row and **Enter** to open it, or **Shift+Enter** to open its main workspace. The list shows this distinction once a row is highlighted.

