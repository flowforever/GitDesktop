<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="GitEverything icon" width="80" height="80">
</p>

# GitEverything

An open-source AI workbench for GitLab reviews and Git worktrees, with live
activity from Codex and Claude Code.

[Download the latest release](https://github.com/flowforever/GitEverything/releases/latest)
· [English user manual](https://flowforever.github.io/GitEverything/en/)
· [简体中文用户手册](https://flowforever.github.io/GitEverything/)

## What you can do

- **Review GitLab MRs across projects.** Open a review from My Works, a
  notification, or an MR link. See pipeline and approval status in My Works. Scroll through Changes with sticky file headers,
  search across the MR, preview changed images, and share direct links to inline discussions.
  Open Review tabs refresh in place; load a changed GitLab comparison when you're ready.
  Find TS/JS references in the selected diff and open dependencies in a read-only Repo tab pinned to the source commit.
  Open Jira tickets in your browser from review text, or hover for a resizable preview. Configure Cloud or self-hosted Data Center once, without repo setup.
- **Watch an AI coding session from the worktree.** See files Codex or Claude
  Code is editing. Follow latest opens each Git-confirmed file in turn and
  briefly highlights changed lines, so you can watch a multi-file edit without
  clicking through the list.
- **Keep your workbench organized.** Pin frequently used clones, find recent
  agent edits in Repositories, and bulk-add main worktrees with Auto Scan.
  Customize the top-row Tools menu, and use Full file to see context around
  supported local text diffs. Repo Changes and MR Changes share continuous and single-file scrolling, with elastic paging between files.
  Right-click unchanged files in All Files, or browse the exact snapshot from Commit Changes.
  Focus the diff and use Space or Shift+Space to review changes without the mouse. A gutter marker shows where you landed.
- **Keep feedback with the review.** MR AI Chat keeps its conversation with the
  MR. Compatible Codex sessions also accept follow-ups during the active turn.

![GitEverything Changes follows two files after a sample Codex edit](user-manual/assets/demos/follow-latest.gif)

*GitEverything 0.15.62 interface with sample hook events and diff data.*

## Install

Choose a macOS universal DMG, Windows x64 installer, or Linux x86_64 AppImage
from the [release assets](https://github.com/flowforever/GitEverything/releases/latest).
See the [installation guide](https://flowforever.github.io/GitEverything/en/quick-start/)
for setup and platform-specific signing notes. AI features are optional. In the
app, expand **View release notes** before updating to see what changed since
your installed version. To troubleshoot, generate a local text report from
**Settings → About → Diagnostic logs** and share it only if you choose.

## Project

A fork of [GitDesktop](https://github.com/theBGuy/GitDesktop).
[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) ·
[Apache License 2.0](LICENSE) · [Attribution](NOTICE)
