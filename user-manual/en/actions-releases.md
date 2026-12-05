# Actions, pipelines, releases and tags

## Actions and pipelines

![GitHub Actions workflow and run history](../assets/screenshots/tools-actions.webp)

Open your forge's CI view through **Tools**. On GitHub Actions, select a workflow, run, job, and step to read logs. GitLab and Bitbucket use their own pipelines. Check that the run matches the branch badge or review check you are investigating.

Rerun, cancel, dispatch, and parameter controls depend on the forge and your permissions. For a failed run, start with the first failed step, not all the downstream steps that were skipped.

## Releases and tags

![Repository Tags list and controls](../assets/screenshots/tools-tags.webp)

**Releases** contain release notes and assets; **Tags** point into Git history. Before publishing a release, verify the tag, target commit, draft or prerelease state, and assets your forge supports. GitEverything's own installers come from [the product releases](https://github.com/flowforever/GitDesktop/releases/latest), not the Releases view of the repo you have opened.
