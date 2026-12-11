# AGENTS.md — GitDesktop

GitDesktop is an AI-native, keyboard-first Git desktop client (Tauri 2 +
React 19) with an Astro marketing site in `site/`. Codex and other agents that
follow the AGENTS.md convention auto-load this file whatever their role (Claude
sessions load `CLAUDE.md` instead), so it carries repo context and hard
boundaries only.

## Binding context — read before substantive work

`CLAUDE.md` and `.claude/skills/gd-conventions/SKILL.md` are the binding agent
context: the standing brief and the repo playbook of conventions and gotchas.
`CONTRIBUTING.md` holds the human conventions, `PRODUCT.md` the product intent.

## Keep the public user manual in sync

Every user-facing feature addition, behavior or UI change, fix that changes
what users do, and feature removal must update the affected pages in
`user-manual/` in the **same PR**. Reflect verified UI labels and real behavior,
including platform/provider limits. Update the Chinese and English pages together,
and update any affected navigation, examples, and screenshots. For screenshots,
render the current application UI with synthetic or scrubbed data; do not reuse
upstream or concept images as if they depict the current fork.
Run `node user-manual/build.mjs` to validate the manual and its links. Internal
refactors without a user-visible change need no artificial docs diff. This rule
is in addition to README, in-app help, and changelog obligations in CLAUDE.md.

## Automatic merge eligibility

Auto-merge only pull/merge requests opened by the repository owner, opened by
an agent on the owner's behalf at the owner's direction, or explicitly approved
by the repository owner in code review. For any other author, require the owner's
current, non-dismissed approval covering the latest head; a comment, passing CI,
or an unverified account name is not approval. If author or approval cannot be
verified, do not auto-merge. Required checks and branch rules still apply to all
requests; use the verified head SHA when merging.

## Scheduled stable releases

Merge eligible PRs once local self-tests and required GitHub checks pass;
do not wait for an earlier release to finish. This fork checks `master` at
00:11, 04:11, 08:11, 12:11, 16:11 and 20:11 Asia/Shanghai via an independent
timer that dispatches GitHub Actions, not a GitHub cron or merge trigger. The updater DMG fixture keeps its existing
scope-based triggers and runs when the classifier is unsure.
Only real functionality, UI, performance or bug fixes for the packaged app
should ship: include a new `changelog.d/<added|changed|fixed>-<slug>.md` bullet
in the same PR as the shipped code. Do not create a release fragment for
documentation, screenshots, test-only edits, CI, or internal-only refactors.
Those changes alone do not consume a version. A code change without a matching
user-facing fragment is not an automatic release candidate.

Let GitHub Actions (not a local build or a second manual dispatch) test the
selected source commit, build all three installers, and validate updater
signatures before publishing the next patch version. Releases are serialized;
new merges after source selection go into a later version. Do not report a release
until its public tag, assets and version-specific notes are verified. Leave
existing signing environments and protected publishing rules in place.

## Fork stable release notes

Automatic releases use the user-facing fragments belonging to changes between
the last public fork stable tag and the tested release commit. Descriptions in
those fragments must explain what changed for users. Curated notes apply only
to manual publication; they never override automatic release notes.

For manual dispatch (exceptional recovery or a different version bump), commit
`release-notes/<version>.md` to the exact `master` commit first. Start it with
`# GitEverything <version>` and describe only the additions and fixes shipped
since the previous public stable tag. Do not repeat the product description or
copy forward older changes. See [the release notes guide](release-notes/README.md).

## Hard boundaries

`.claude/skills/gd-conventions/SKILL.md` is the canonical playbook, and
`.claude/rules/repo-safety.md` excerpts the first four rules below; read
either in the tree.

- **Never edit `src/components/ui/`** — vendored shadcn/Base UI primitives; fix
  at the feature or call site (that folder's `README.md` inventories the
  sanctioned local deltas).
- **Never run repo-wide `cargo fmt`** in `src-tauri`; `rustfmt --edition 2021
  <file>` on individual new files only, never on a `mod.rs` (rustfmt follows
  its `mod` declarations into every child file).
- **`gd/session/*` branches are filtered from every branch surface** and never
  deleted — the user dogfoods agent sessions on them; deleting one breaks
  Resume.
- **`pnpm lint` is a rewrite, not a check.** It is `biome check --write` over
  `src/` AND `site/`; the check form is `pnpm exec biome check ./src/`. In a
  task worktree even that tree-wide check false-fails on CRLF, so the
  trustworthy gate is the per-file LF-copy `biome ci` form (gd-conventions),
  whose `__cigate__<name>` sibling lives beside the original for the length of
  the check and is deleted after, or whatever the spec's Verification field
  names. A run that must not create files reports tree-wide formatting as
  unverified instead.
- **A skill edited in one tree is edited in both.** The skills you load from
  `.agents/skills/<name>` have a committed twin at `.claude/skills/<name>`, and
  nothing propagates an edit between them — editing only the copy you read
  leaves the other store stale. `scripts/check-skill-mirrors.mjs` is a required
  `guards` step and fails on any difference beyond line endings, the two trees'
  `.claude/`-vs-`.agents/` path references, the `/cmd`-vs-`$cmd` sigil, and
  harness-only frontmatter keys. Skills it deliberately skips are declared in
  that script with their reason, and its header states the one difference the
  path rewrite cannot see.

## Verification commands

- `pnpm build` — typecheck plus frontend bundle. Plain `tsc --noEmit` is a no-op
  in this repo; only `tsc -b` (or `pnpm build`) typechecks.
- `pnpm run checks` — the repo guard scripts CI runs.
- While iterating, SCOPED tests only: Rust
  `cargo test --manifest-path src-tauri/Cargo.toml <module path>::` for each
  edited module plus the modules that call each changed item; frontend
  `pnpm exec vitest related --run <changed src files> <edited test files>`.
- Before reporting done, the FULL suites ONCE through the lock wrapper:
  `pnpm test:rust:full` (Rust changed), `pnpm test:vitest:full` (frontend
  changed, Vitest component tests on jsdom), `pnpm test:all:full` (both).
  Start it in the background: it may wait for another session's run.
- A raw full `cargo test --manifest-path src-tauri/Cargo.toml` (no filter),
  `pnpm test` or `vitest run` outside the wrapper is the violation: two full
  suites overlapping across sessions time out git calls and red tests that
  pass solo. Details: `.claude/skills/gd-conventions/SKILL.md`, "Scoped while
  iterating, full once at the end".
- `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`
- `cd site && pnpm build` — the marketing site.

## When the run was given a task spec

Stay strictly inside its stated file scope: a spec that looks wrong, or a fix
that would need a file the spec did not list, is reported back rather than
improvised around. A Permission-denied on a path outside the workspace is an
environment limit — report it, don't work around it.
