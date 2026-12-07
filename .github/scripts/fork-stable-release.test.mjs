import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  compareVersions, configFor, endpoint, identifier, manifestFor, nextRelease, productName, stableReleaseNotes,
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
      env: { ...process.env, FORK_STABLE_PUBLISH: publish, FORK_STABLE_ACCEPT_OS_SIGNING: ack },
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
      GITHUB_REPOSITORY: "flowforever/GitDesktop",
      GITHUB_REF: "refs/heads/master",
      GITHUB_EVENT_NAME: "workflow_dispatch",
      GITHUB_SHA: "a".repeat(40),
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

test("publishing preflight refuses missing notes before querying GitHub", () => {
  const script = fileURLToPath(new URL("./fork-stable-release.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [script, "preflight"], {
    encoding: "utf8",
    env: {
      ...process.env,
      GITHUB_REPOSITORY: "flowforever/GitDesktop",
      GITHUB_REF: "refs/heads/master",
      GITHUB_EVENT_NAME: "workflow_dispatch",
      GITHUB_SHA: "a".repeat(40),
      FORK_STABLE_VERSION: "9999.0.0",
      PUBLISH: "true",
    },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Missing release-notes\/9999\.0\.0\.md/);
});
