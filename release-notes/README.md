# GitEverything stable release notes

Routine stable releases run automatically after a push to `master` introduces a
packaged application change with a user-facing `changelog.d/` fragment in the
same merge. The workflow selects the next patch version from the latest public
stable release. Docs, screenshots, tests, CI and internal refactors without a
user-facing fragment do not start a new release. Several changes merged while a
release is running can ship together in the next version.

The automatic release body uses only the applicable fragments since the last
stable tag, unless a curated file exists for that version. Manual publication requires a real app change too, plus a curated file. Name it `<version>.md`.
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

## Operations

- In Actions, a docs-only push completes the planning job and skips testing,
  packaging and publication. It does not create a tag or consume a version.
- A push with releaseable changes must pass frontend checks on the selected
  source and the signed three-platform build/validation before publishing.
  No Apple ID or OS signing change is involved; existing environment gates apply.
- If a run fails, fix the cause and rerun the whole workflow, or merge the
  correction on `master`; a queued run rechecks the newest eligible changes.
  Review any failed draft before retrying. The workflow never overwrites a tag
  or release.
- Maintainers can pause automatic runs by setting the repository variable
  `GITDESKTOP_STABLE_AUTORELEASE_DISABLED` to `true`. Manual dispatch and all
  existing signing protections are unaffected.
