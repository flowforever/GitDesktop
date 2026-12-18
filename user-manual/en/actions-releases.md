# Actions, pipelines, releases and tags

## Actions and pipelines

![GitHub Actions workflow and run history](../assets/screenshots/tools-actions.webp)

In **Tags**, the filter and **New** menu share the toolbar above the list.

Open your forge’s CI view from the **Actions** tab, or through **Tools → Actions** if the tab is not pinned. On GitHub Actions, select a workflow, run, job, and step to read logs. GitLab and Bitbucket use their own pipelines. Confirm that the run belongs to the branch or review check you are investigating. The branch CI icon sits beside **Tools**. Hover or focus it to read the status, or select it to open the run. It is separate from **Push**.

Rerun, cancel, dispatch, and parameter controls depend on the forge and your permissions. For a failed run, start with the first failed step, not all the downstream steps that were skipped.

## Releases and tags

![Repository Tags list and controls](../assets/screenshots/tools-tags.webp)

**Releases** contain release notes and assets; **Tags** point into Git history. Before publishing a release, verify the tag, target commit, draft or prerelease state, and assets your forge supports. GitEverything's own installers come from [the product releases](https://github.com/flowforever/GitEverything/releases/latest), not the Releases view of the repo you have opened.
