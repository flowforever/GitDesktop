# Issues, Projects, Discussions and Tasks

## Issues

![Repository Issues list with state and search filters](../assets/screenshots/tools-issues.webp)

Use **Tools → Issues** to find and manage work items. GitHub and GitLab have native issues; Bitbucket repositories can link to Jira Cloud. Local issues can be kept privately until you decide to publish them. Confirm the host and repo before creating or changing an item. Use filters to narrow the list.

## Projects

![Projects view and its available controls](../assets/screenshots/tools-projects.webp)

**Projects** works with GitHub Projects. Select a project and saved view before using the board, table, or roadmap. Open a card for details. Moving cards and editing fields update the project. Check which view is showing archived items before restoring or moving them.

## Discussions and Tasks

![GitHub Discussions categories and discussion list](../assets/screenshots/tools-discussions.webp)

![Tasks tool and available task entries](../assets/screenshots/tools-tasks.webp)

- **Discussions** opens GitHub Discussions for reading, posting, and replying. Check the category and its audience before posting.
- **Tasks** runs saved scripts; it is not a remote issue or Code TODO list. Use **Enable task running**, select the interpreter and a script file or inline script, and verify the checkout, resolved file, and arguments at the run prompt. Cloning a repository does not add or run tasks automatically.

## Reuse a Jira connection in a repository

Open **Link Jira project** from the repository menu. Choose the Settings default, a named connection, or **Disable Jira for this repository**. Choose a project and save. Changing the default never silently maps an old project key to a different instance: reselect the project if the default site changed. Explicit legacy links keep their original site. Jira Data Center supports browsing the selected project and opening issue details, not writes; use **Open in Jira** for editing.
