# My Works and Merge Requests

Press **Cmd+R / Ctrl+R** to refresh My Works without losing your place. The existing F5 behavior is unchanged.

![My Works categories, Author and Label, and grouped MRs](../assets/screenshots/core-my-works.webp)

The repository tab opens directly to the search and filter toolbar.

**My Works** is the cross-project GitLab inbox. It groups your MRs, team-label matches, mentions, To-dos, and issues. Use **Author** or **Label** on the loaded list. **Watch MR** explicitly adds an MR link from a configured host to your watch list.

The GitLab MR list in **My Works** shows **Pipeline** and **Approval requirements**. Each status uses an icon and short text. In a narrow window both appear under the MR title. A dash means GitLab did not provide that status or the MR has no head pipeline; it does not mean failed or unmet.

**Reviewed by me** appears beside the MR number if your GitLab account
approved the MR or left a recent comment with an LGTM line. The separate
**Approval requirements** column shows whether the MR meets GitLab's formal
requirements. A comment never changes that status.

Before the search box, choose **Open**, **Merged**, or **Closed** to filter an MR queue. **Closed** lists MRs closed without merging, including watched MRs in your personal queue. It does not change the Issues or To-dos queues.

**Repo → Merge Requests** is scoped to the selected project. Filter by state, title/number, author, label, or available remote/local scope. The current **Open**, **Merged**, or **Closed** filter is highlighted and marked with a check. **Mine** here means assigned to you or requesting your review, not authored by you. GitHub-only review filters and genuine-fork controls appear only where supported.

**Local** appears only when the repository has local pull requests. Otherwise, the provider list stays open under a plain label. Use **New → Local pull request…** even when the Local section is hidden.

## Open from a row or a link

A GitLab MR opens in a separate **Review Page** whether you select it from the repository list, **Notifications**, or a related issue or branch. An existing Review tab is focused instead of duplicated. The repository’s **Merge Requests** view stays a list for GitLab MRs. Connect or clone the matching checkout when prompted. GitHub and Bitbucket PRs and local PRs use their respective in-repo details.

Switching back to the app with a copied GitLab MR link can open its review if the host is configured and clipboard access is allowed. This does **not** add it to **Watch MR**. Configure this behavior under **Settings → General**.

### My Works keyboard controls

**Cmd+F / Ctrl+F** focuses search; use **↑ / ↓** to select and **Enter** to open. **F5** refreshes the current queue. By default, My Works uses the **Fetch** binding for this action; set **Refresh My Works** in Keyboard settings to override it. Use the command palette to switch queues, watch an MR, or open the **Author** and **Label** filters.

