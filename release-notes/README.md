# GitEverything stable release notes

An independent timer checks `master` every four hours in Asia/Shanghai
(00:11, 04:11, 08:11, 12:11, 16:11 and 20:11) and dispatches GitHub Actions.
The workflow has no GitHub cron trigger. Merge eligible,
tested PRs without waiting for a release; a merge does not start a build.
An unreleased packaged application change must have a user-facing
`changelog.d/` fragment in the same merge to be included. The workflow selects the next patch version from the latest public
stable release. Docs, screenshots, tests, CI and internal refactors without a
user-facing fragment do not start a new release. Several changes merged while a
release is running ship together in a later version. The time slots start
checks, not publication; GitHub Actions still tests, signs and publishes.

The automatic release body uses only the applicable fragments since the last
stable tag. A curated file never overrides automatic release notes. Manual
publication requires a real app change and a curated file named `<version>.md`.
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

- The timer dispatches the default branch with `automatic=true` and a unique
  Beijing-time `release_slot` such as `2026-12-11T12:11+08:00`. It leaves the
  manual version and publish options at their defaults. Owner authorization,
  one run per slot and normal release protections apply.

- A scheduled check with no releasable app changes skips source testing,
  packaging and publication. It does not create a tag or consume a version.
- Automatic and manual runs must pass frontend checks on the selected
  source and the signed three-platform build/validation before publishing.
  No Apple ID or OS signing change is involved; existing environment gates apply.
- If a run fails, fix the cause and rerun the whole workflow, or merge the
  correction on `master`; the next timed check checks eligible changes.
  Review any failed draft before retrying. The workflow never overwrites a tag
  or release.
- Maintainers can pause automatic runs by setting the repository variable
  `GITDESKTOP_STABLE_AUTORELEASE_DISABLED` to `true`. Manual dispatch and all
  existing signing protections are unaffected.
