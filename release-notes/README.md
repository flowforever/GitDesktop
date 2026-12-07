# GitEverything stable release notes

Create one Markdown file named `<version>.md` for each new stable release.
Use the version without `fork-v` in the filename and heading. For example:

```markdown
# GitEverything 0.15.18

## Changes

- Repositories shows the five most recently opened repositories. When you have
  multiple local clones, mark one as the default for Code Review.
- GitLab merge request links open in a dedicated Review tab. Review tabs are
  wider so more of each title is visible.
```

1. Compare the last published fork stable tag with the exact proposed release commit.
2. Summarize the shipped changes from that comparison and the corresponding PRs
   and changelog fragments. Use as few sections as needed: additions, changes,
   fixes, and version-specific upgrade steps or limits.
3. Commit the notes before dispatching the stable release workflow. It checks
   the version and requires at least one Markdown change bullet before a run
   that publishes. It appends the common installation and signing disclosures
   and verifies the note on GitHub both before and after making the release public.

Do not copy the example into a new release, list work not present in the built
commit, or duplicate the common signing disclosure. This does not replace the
existing changelog fragments or user-manual updates.
