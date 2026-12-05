# Git hooks

![Inspect and edit scripts in Git hooks](../assets/screenshots/core-hooks.webp)

Git hooks are local scripts attached to Git events. Open **⋮ → Git hooks…** in the repository. Inspect active, disabled, or inactive hooks, edit a script, or enable/disable it. If Git uses `core.hooksPath`, the dialog shows that location. Check the active checkout and read a script before approving it. Do not run an untrusted example just because it appears in a repository.

## When a commit is blocked

Distinguish a failing hook from a disabled commit button. Inspect the hook output, fix the reported issue, and retry. Avoid bypassing team checks. When comparing worktrees, confirm the actual Git configuration and hooks path.
