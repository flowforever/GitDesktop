# GitEverything repository rename

Keep repository ID `1460836179`; rename the existing repository rather than
creating a second copy. Do not reuse the retired `GitDesktop` name. It must
remain a GitHub redirect for deployed clients and old repository links.

**Keep the legacy updater routes.** Shipped macOS binaries compare the manifest
installer URL against the exact legacy GitHub path and installer name before
verifying the downloaded artifact. Both release scripts therefore separate the
destination for GitHub API writes from the URLs in updater metadata. Keep the
app identifier, installer filenames, code-signing settings, platform keys and
update-signature key unchanged.

Before cutover:

1. Merge the repository-ID-aware workflow changes after required CI passes.
2. Verify no stable or preview release is queued/running and no release draft
   is being promoted. Record the current latest tag, commit, updater manifest
   and release-asset digests. Keep dispatches out of the rename window.
3. Keep Pages on the existing source through cutover. Prepare the new manual
   URLs and Pages deployment; GitHub does not promise redirects for project
   sites, so do not mark the old Pages path as a working alias.

After cutover:

1. Confirm only the slug changed (same repository ID, owner and default branch).
   Follow the old stable feed URL and every unique installer URL it contains.
   Confirm they reach the same bytes/digests, with HTTPS and signatures intact.
   Repeat for the signed preview feed if it is public. If legacy updater routes
   fail, stop publication and restore the old repository name when available.
2. Publish the bilingual manual to the new Pages path and verify English,
   Chinese, quick-start and screenshot assets. Update README, support links,
   in-app User Guide and repository homepage. Existing binaries with old
   GitHub Pages URLs may still require the new link from the repository README.
3. Update scheduled dispatch, issue and PR tracking to the canonical slug while
   preserving repository, actor, scope, schedule and workflow verification.
   Confirm the next eligible release can run and verify that its manifest still
   has the legacy URLs. Do not publish a CI-only change just to test the rename.
