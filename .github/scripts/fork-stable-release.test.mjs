import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  automaticNotes, automaticReleaseNotes, compareVersions, configFor, endpoint, identifier, manifestFor, nextRelease,
  productName, releasePlan, shipsInApp, stableReleaseNotes,
} from "./fork-stable-release.mjs";

const upstream = JSON.parse(readFileSync(new URL("../../src-tauri/tauri.conf.json", import.meta.url)));
const pubkey = Buffer.from("untrusted comment: minisign public key for a synthetic test\n").toString("base64");
const sig = Buffer.from("untrusted comment: signature from synthetic test\n").toString("base64");
const date = "2026-11-20T00:00:00.000Z";
const signatures = { linux: sig, windows: sig, macos: sig };

test("fork releases are strictly monotonic and ignore upstream and preview tags", () => {
  nextRelease("0.15.0", ["v0.15.0", "preview-1.1.1", "preview-channel"]);
  nextRelease("0.15.10", ["fork-v0.15.9"]);
  assert.ok(compareVersions("1.0.0", "0.99.99") > 0);
  for (const version of ["0.14.99", "0.015.0", "v0.15.0", "0.15.0-rc.1", "0.15.0+1"]) {
    assert.throws(() => nextRelease(version, []));
  }
  assert.throws(() => nextRelease("0.15.0", ["fork-v0.15.0"]), /already exists/);
  assert.throws(() => nextRelease("0.15.0", ["fork-v0.16.0"]), /must increase/);
});

test("fork overlay never uses the upstream identity or signing key", () => {
  const mac = configFor("0.15.0", pubkey, "macos");
  assert.equal(mac.identifier, identifier);
  assert.notEqual(identifier, upstream.identifier);
  assert.equal(mac.version, "0.15.0");
  assert.equal(mac.mainBinaryName, "gitdesktop-flowforever");
  assert.equal(mac.bundle.createUpdaterArtifacts, false);
  assert.equal(mac.bundle.macOS.signingIdentity, "-");
  assert.equal(mac.app.windows[0].titleBarStyle, "Overlay");
  assert.equal(mac.app.windows[0].hiddenTitle, true);
  assert.equal(configFor("0.15.0", pubkey, "windows").app.windows[0].titleBarStyle, undefined);
  assert.deepEqual(mac.plugins.updater, { pubkey, endpoints: [endpoint], requireSignedVersion: true });
  assert.equal(configFor("0.15.0", pubkey, "windows").bundle.createUpdaterArtifacts, true);
  assert.throws(() => configFor("0.15.0", upstream.plugins.updater.pubkey, "macos"), /upstream/);
  assert.throws(() => configFor("0.15.0", "", "macos"));
  assert.throws(() => configFor("0.15.0", "not-a-key", "macos"));
});

test("stable rebrand preserves identities and the Windows NSIS install name", () => {
  assert.equal(productName, "GitEverything");
  for (const slot of ["macos", "linux", "windows"]) {
    const config = configFor("0.15.1", pubkey, slot);
    assert.equal(config.identifier, "io.github.flowforever.gitdesktop");
    assert.equal(config.mainBinaryName, "gitdesktop-flowforever");
    assert.equal(config.productName, slot === "windows" ? "GitDesktop Flowforever" : "GitEverything");
    assert.ok(config.app.windows.every((window) => window.title === "GitEverything"));
    assert.deepEqual(config.plugins.updater, { pubkey, endpoints: [endpoint], requireSignedVersion: true });
  }
  assert.throws(() => configFor("0.15.1", pubkey, "other"), /Unknown stable release platform/);
});

test("stable installer config includes the repository license and notice on every platform", () => {
  const expected = { "../LICENSE": "LICENSE", "../NOTICE": "NOTICE" };
  for (const slot of ["macos", "linux", "windows"]) {
    assert.deepEqual(configFor("0.15.0", pubkey, slot).bundle.resources, expected);
  }
  for (const source of Object.keys(expected)) {
    const file = new URL(source, new URL("../../src-tauri/", import.meta.url));
    assert.ok(readFileSync(file).length > 0);
  }
});

test("manifest binds every platform to an immutable fork-version tag", () => {
  const manifest = manifestFor("0.15.0", signatures, date);
  assert.equal(Object.keys(manifest.platforms).length, 8);
  assert.ok(manifest.platforms["darwin-aarch64"].url.endsWith("/GitDesktop-Flowforever-macos-universal.dmg"));
  assert.equal(manifest.platforms["darwin-aarch64"].url, manifest.platforms["darwin-x86_64-app"].url);
  for (const value of Object.values(manifest.platforms)) {
    assert.match(value.url, /^https:\/\/github\.com\/flowforever\/GitDesktop\/releases\/download\/fork-v0\.15\.0\//);
    assert.equal(value.signature, sig);
  }
  assert.throws(() => manifestFor("0.15.0", { linux: sig, windows: sig }, date));
  assert.throws(() => manifestFor("0.15.0", { ...signatures, linux: "garbage" }, date));
});

test("publish CLI rejects any run without explicit publication and OS disclosure", () => {
  const script = fileURLToPath(new URL("./fork-stable-release.mjs", import.meta.url));
  for (const [publish, ack] of [["false", "true"], ["true", "false"]]) {
    const result = spawnSync(process.execPath, [script, "publish", "/not-used"], {
      encoding: "utf8",
      env: { ...process.env, FORK_STABLE_AUTOMATIC: "false", FORK_STABLE_PUBLISH: publish, FORK_STABLE_ACCEPT_OS_SIGNING: ack },
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /AssertionError/);
    assert.doesNotMatch(result.stderr, /ENOENT/);
  }
});

test("installer config fails closed before building when the protected key is missing", () => {
  const script = fileURLToPath(new URL("./fork-stable-release.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [script, "config", "macos"], {
    encoding: "utf8",
    env: {
      ...process.env,
      GITHUB_REPOSITORY: "flowforever/GitDesktop", GITHUB_REPOSITORY_ID: "1460836179",
      GITHUB_REF: "refs/heads/master",
      GITHUB_EVENT_NAME: "workflow_dispatch",
      GITHUB_SHA: "a".repeat(40),
      FORK_STABLE_AUTOMATIC: "false",
      FORK_STABLE_VERSION: "0.15.0",
      RUNNER_OS: "macOS",
      TAURI_SIGNING_PRIVATE_KEY: "",
    },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Missing protected fork stable signing key/);
});

test("stable release notes must be specific to the version", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "fork-release-notes-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "0.15.18.md");
  assert.throws(() => stableReleaseNotes("0.15.18", dir), /Missing release-notes\/0\.15\.18\.md/);
  for (const notes of ["", "# GitEverything 0.15.17\n- Old change", "# GitEverything 0.15.18\n\n## Changes", "# GitEverything 0.15.18\n- " + "x".repeat(12_000)]) {
    writeFileSync(path, notes);
    assert.throws(() => stableReleaseNotes("0.15.18", dir), /change bullet/);
  }
  writeFileSync(path, "# GitEverything 0.15.18\r\n\r\n- Open merge request links in a dedicated Review tab.\r\n");
  const notes = stableReleaseNotes("0.15.18", dir);
  assert.ok(notes.startsWith("# GitEverything 0.15.18\n\n- Open merge request links in a dedicated Review tab."));
  assert.match(notes, /not Apple-notarized/);
  assert.match(notes, /not Authenticode-signed/);
  assert.throws(() => stableReleaseNotes("0.15.19", dir), /Missing release-notes\/0\.15\.19\.md/);
});

test("manual publishing plan refuses missing notes before querying GitHub", (t) => {
  const { cwd, base } = fixture(t);
  const script = fileURLToPath(new URL("./fork-stable-release.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [script, "plan"], {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GITHUB_REPOSITORY: "flowforever/GitDesktop", GITHUB_REPOSITORY_ID: "1460836179",
      GITHUB_REF: "refs/heads/master",
      GITHUB_EVENT_NAME: "workflow_dispatch",
      GITHUB_SHA: base,
      FORK_STABLE_AUTOMATIC: "false",
      FORK_STABLE_ACCEPT_OS_SIGNING: "true",
      FORK_STABLE_VERSION: "9999.0.0",
      PUBLISH: "true",
    },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Missing release-notes\/9999\.0\.0\.md/);
});

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "stable-release-plan-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, {
    cwd, env: { ...process.env, GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.invalid",
      GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.invalid" }, encoding: "utf8",
  }).trim();
  git("init", "-q");
  const commit = (title, files) => {
    for (const [name, body] of Object.entries(files)) {
      const path = join(cwd, name);
      if (body === null) rmSync(path);
      else {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, body);
      }
    }
    git("add", "-A");
    git("commit", "-qm", title);
    return git("rev-parse", "HEAD");
  };
  const tag = "fork-v0.15.20";
  const base = commit("Known stable release", { "src/feature.ts": "old" });
  git("tag", tag);
  return { cwd, git, commit, tag, base };
}

test("product scope excludes tests, documents, docs media and workflow-only edits", () => {
  for (const path of [
    "AGENTS.md", ".github/workflows/fork-stable-release.yml", "user-manual/assets/screenshot.webp",
    "site/public/preview.png", "src/guide.md", "src/test/feature.ts", "src/example.test.tsx",
    "src-tauri/src/fixtures/sample.json", "changelog.d/fixed-label.md",
  ]) assert.equal(shipsInApp(path), false, path);
  for (const path of ["src/App.tsx", "src-tauri/tauri.conf.json", "src-tauri/src/main.rs", "pnpm-lock.yaml",
    "src/features/action/labels.json", "src-tauri/icons/icon.icns"]) {
    assert.equal(shipsInApp(path), true, path);
  }
});

test("docs, tests, workflow, and internal-only edits do not consume a version", (t) => {
  const { cwd, tag, commit } = fixture(t);
  const docs = commit("Docs and test change", {
    "README.md": "New description", "src/sample.test.ts": "new test",
    "user-manual/assets/screen.png": "data", ".github/workflows/release.yml": "on: push",
    "changelog.d/changed-docs.md": "- Explain the same feature.",
  });
  assert.equal(releasePlan(tag, docs, cwd).release, false);
  const refactor = commit("Refactor without a user-facing difference", { "src/feature.ts": "same behavior" });
  assert.equal(releasePlan(tag, refactor, cwd).release, false);
});

test("queue includes earlier pending feature merges and keeps their specific release notes", (t) => {
  const { cwd, tag, git, commit } = fixture(t);
  const one = commit("Add feature (#12)", {
    "src/feature.ts": "new", "changelog.d/added-feature.md": "- Add a feature.\n  It does useful work.\n",
  });
  commit("Improve the manual", { "user-manual/en/index.md": "new instructions" });
  const two = commit("Fix native behavior (#13)", {
    "src-tauri/src/button.rs": "fix", "changelog.d/fixed-button.md": "- Fix the button.",
  });
  const firstPlan = releasePlan(tag, one, cwd);
  const plan = releasePlan(tag, two, cwd);
  assert.equal(plan.version, "0.15.21");
  assert.deepEqual(firstPlan.fragments, ["changelog.d/added-feature.md"]);
  assert.deepEqual(plan.fragments, ["changelog.d/added-feature.md", "changelog.d/fixed-button.md"]);
  assert.equal(automaticNotes(plan, cwd),
    "# GitEverything 0.15.21\n\n## Added\n\n- Add a feature.\n  It does useful work.\n\n## Fixed\n\n- Fix the button.");
  git("tag", "fork-v0.15.21", one);
  const pending = releasePlan("fork-v0.15.21", two, cwd);
  assert.equal(pending.version, "0.15.22");
  assert.deepEqual(pending.fragments, ["changelog.d/fixed-button.md"]);
  git("tag", "fork-v0.15.22", two);
  assert.equal(releasePlan("fork-v0.15.22", two, cwd).release, false);
});

test("reverted code and changelog removal do not publish or appear in a later version", (t) => {
  const { cwd, tag, commit } = fixture(t);
  commit("Temporary feature", { "src/feature.ts": "new", "changelog.d/added-feature.md": "- Add feature." });
  const revoked = commit("Revert feature", { "src/feature.ts": "old", "changelog.d/added-feature.md": null });
  assert.equal(releasePlan(tag, revoked, cwd).release, false);
  const other = commit("Fix another issue", { "src/fix.ts": "new", "changelog.d/fixed-issue.md": "- Fix issue." });
  const plan = releasePlan(tag, other, cwd);
  assert.deepEqual(plan.fragments, ["changelog.d/fixed-issue.md"]);
  assert.doesNotMatch(automaticNotes(plan, cwd), /Add feature/);
});

test("release planner fails closed on an invalid stable base or malformed changelog bullet", (t) => {
  const { cwd, tag, git, commit, base } = fixture(t);
  const head = commit("Feature with invalid changelog", {
    "src/a.ts": "feature", "changelog.d/added-a.md": "Missing Markdown bullet.",
  });
  assert.throws(() => releasePlan("preview-channel", head, cwd), /not fork stable/);
  const plan = releasePlan(tag, head, cwd);
  assert.throws(() => automaticNotes(plan, cwd), /Invalid release bullet/);
  git("tag", "fork-v0.15.21", head);
  assert.throws(() => releasePlan("fork-v0.15.21", base, cwd));
});

test("automatic dispatch skips unchanged/docs-only ranges and pins the selected master commit", (t) => {
  if (process.platform === "win32") return t.skip("fixture uses a POSIX gh executable");
  const { cwd, tag, base, commit } = fixture(t);
  const helper = join(cwd, "gh");
  const output = join(cwd, "outputs");
  writeFileSync(helper, `#!/bin/sh
case "$*" in
  *repos/"$GITHUB_REPOSITORY"/*) ;;
  *) exit 92;;
esac
case "$*" in
  *actions/workflows/*) if [ -n "$MOCK_EARLIER_RUN" ]; then echo "$MOCK_EARLIER_RUN"; fi;;
  *releases/latest*) echo '{"draft":false,"prerelease":false,"tag_name":"${tag}"}';;
  *commits/${tag}*) echo '${base}';;
  *git/matching-refs/tags/fork-v*|*releases?per_page=100*) echo '${tag}';;
  *) exit 91;;
esac
`, { mode: 0o700 });
  const env = { ...process.env, PATH: `${cwd}:${process.env.PATH}`,
    GITHUB_REPOSITORY: "flowforever/GitDesktop", GITHUB_REPOSITORY_ID: "1460836179", GITHUB_REF: "refs/heads/master",
    GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_SHA: base, GITHUB_OUTPUT: output,
    GITHUB_ACTOR_ID: "1191872", GITHUB_RUN_ID: "300",
    FORK_STABLE_AUTOMATIC: "true", FORK_STABLE_RELEASE_SLOT: "2026-12-11T12:11+08:00" };
  const entry = fileURLToPath(new URL("./fork-stable-release.mjs", import.meta.url));
  execFileSync(process.execPath, [entry, "plan"], { cwd, env });
  assert.equal(readFileSync(output, "utf8"), "release=false\n");
  rmSync(output);
  commit("Update docs only", { "README.md": "documentation" });
  execFileSync(process.execPath, [entry, "plan"], { cwd, env });
  assert.equal(readFileSync(output, "utf8"), "release=false\n");
  rmSync(output);
  const sha = commit("Add shipped feature", {
    "src/feature.ts": "new", "changelog.d/added-feature.md": "- Add a shipped feature.",
  });
  execFileSync(process.execPath, [entry, "plan"], { cwd, env });
  assert.equal(readFileSync(output, "utf8"), `release=true\ncommit=${sha}\nversion=0.15.21\nbase_tag=${tag}\n`);
  rmSync(output);
  execFileSync(process.execPath, [entry, "plan"], { cwd, env: {
    ...env, GITHUB_REPOSITORY: "flowforever/GitEverything",
  } });
  assert.equal(readFileSync(output, "utf8"), `release=true\ncommit=${sha}\nversion=0.15.21\nbase_tag=${tag}\n`);
  rmSync(output);
  execFileSync(process.execPath, [entry, "plan"], { cwd, env: { ...env, MOCK_EARLIER_RUN: "299" } });
  assert.equal(readFileSync(output, "utf8"), "release=false\n");
  for (const override of [
    { GITHUB_ACTOR_ID: "42" },
    { GITHUB_REPOSITORY_ID: "42" },
    { GITHUB_REPOSITORY: "another-owner/GitEverything" },
    { FORK_STABLE_RELEASE_SLOT: "2026-02-30T12:11+08:00" },
    { FORK_STABLE_RELEASE_SLOT: "2026-12-11T13:11+08:00" },
    { GITHUB_EVENT_NAME: "schedule" },
  ]) {
    const failure = spawnSync(process.execPath, [entry, "plan"], { cwd, env: { ...env, ...override } });
    assert.equal(failure.status, 1);
  }
  const curated = commit("Leave a stale curated draft", {
    "release-notes/0.15.21.md": "# GitEverything 0.15.21\n\n- A change that is not in the build.",
  });
  const notes = automaticReleaseNotes(releasePlan(tag, curated, cwd), cwd);
  assert.match(notes, /Add a shipped feature/);
  assert.doesNotMatch(notes, /A change that is not in the build/);

});


test("release workflow is dispatch-only and requires exact-source CI for both modes", () => {
  const workflow = readFileSync(new URL("../workflows/fork-stable-release.yml", import.meta.url), "utf8")
    .replace(/\r\n/g, "\n");
  assert.doesNotMatch(workflow, /^  schedule:/m);
  assert.match(workflow, /automatic:\n        description:/);
  assert.match(workflow, /release_slot:\n        description:/);
  assert.match(workflow, /github\.actor_id == '1191872'/);
  assert.match(workflow, /^  workflow_dispatch:$/m);
  assert.doesNotMatch(workflow, /^  (push|pull_request|pull_request_target):$/m);
  assert.match(workflow, /verify-source:\n    needs: plan\n    if: needs\.plan\.outputs\.release == 'true'/);
  assert.match(workflow, /source_sha: \$\{\{ needs\.plan\.outputs\.commit \}\}/);
  assert.match(workflow, /if: >-\n\s+\$\{\{ !cancelled\(\) && needs\.plan\.result == 'success' && needs\.plan\.outputs\.release == 'true' &&\n\s+needs\.verify-source\.result == 'success' \}\}/);
  assert.doesNotMatch(workflow, /needs\.verify-source\.result == 'skipped'/);
  assert.match(workflow, /inputs\.automatic \|\| \(inputs\.publish && inputs\.accept_os_signing_status\)/);
});

test("the renamed release job still generates the exact legacy updater URLs", () => {
  const module = new URL("./fork-stable-release.mjs", import.meta.url);
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", `
    import { repository, endpoint, manifestFor } from ${JSON.stringify(module.href)};
    console.log(JSON.stringify({ repository, endpoint, feed: manifestFor(
      "0.15.99", ${JSON.stringify(signatures)}, ${JSON.stringify(date)},
    ) }));
  `], { encoding: "utf8", env: { ...process.env, GITHUB_REPOSITORY: "flowforever/GitEverything" } });
  const result = JSON.parse(out);
  assert.equal(result.repository, "flowforever/GitEverything");
  assert.equal(result.endpoint, "https://github.com/flowforever/GitDesktop/releases/latest/download/fork-stable.json");
  for (const { url } of Object.values(result.feed.platforms)) {
    assert.match(url, /^https:\/\/github\.com\/flowforever\/GitDesktop\/releases\/download\/fork-v0\.15\.99\//);
  }
});
