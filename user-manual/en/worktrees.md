# Worktrees: switch and remove

![Worktrees showing last updated times and live Codex and Claude Code activity](../assets/screenshots/core-worktrees.webp)

Use the toolbar above the list to search, refresh, manage worktrees, or create one.

A Git worktree is an additional checkout directory, with its own working files and index. You can keep local edits in one checkout while working on a branch in another.

1. In **Worktrees**, confirm the target path and branch.
2. Select the desired checkout, or use the worktree picker at the top of the repo. Uncommitted changes stay in the old directory.
3. Confirm the active worktree before editing or committing. Its branch is displayed in the header without a dropdown. To change branches or check out a commit/tag, return to the main workspace.

The Worktrees table uses the full width of the repository content area.

For a long list, scroll within the **Worktrees** tab. Select **Show more worktrees** at the bottom to show more rows.

## Remove an unused checkout

Choose **Remove** next to a linked worktree. Confirm the checkout path and
review the list of staged, unstaged and untracked files. If the list changes
while you confirm, review the refreshed list and confirm again. Choose
**Force remove** only if you are ready to discard those changes.

Removing the worktree keeps its branch and deletes the whole folder, including
ignored files that Git does not show in the list. Save anything you need first.
The primary, current, locked or busy worktree is still protected. Switch away
from the current worktree or unlock it before removing it.

## See local agent activity

After you connect Codex or Claude Code and opt the repository in under **Settings → Agent integrations**, the **Working status** column shows recent agent activity for each checkout without changing its Git status. Choose **View changes** to see that exact worktree, including edits still waiting for Git to detect them.

Each row shows **Last updated** below the local path, using your local date and time. This is also the newest-first sort key: the latest observed Git or agent activity for that worktree. If neither is known, the row shows **Unavailable**. A soft pulse marks active edits in the list and in Changes. It stops when editing ends and stays static if reduced motion is enabled.

Repository tabs show a static dot and file count while a connected local agent is editing that checkout. The compact sidebar uses only a dot; hover or focus the tab to see the agent and file count.

## Tray worktree activity

On macOS and Windows, the tray icon shows a dot while a connected agent is editing tracked worktrees. Click it to list the active worktrees, newest first. Each row shows the repository, worktree and number of distinct files being edited. Select a row to open that checkout’s **Changes** tab. The menu can also show newly created open GitLab MRs in **My Merge Requests** and **Team Merge Requests**, with each author shown when available. The shared **Merge Requests · 24h** submenu above both groups applies **24h**, **3 days**, or **1 week** to both lists. Click a row to open its Review tab. New MRs alone do not add a dot. Left-click and right-click open the same menu, even if there are no active edits or new MRs. The MR time filter and **Open GitEverything** are always available.
