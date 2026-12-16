// Fork-only stable release tooling. Preview and upstream channels are separate.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync, globSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { assertReleaseRepository, legacyRepository, releaseRepository } from "./flowforever-release-repository.mjs";

export const repository = releaseRepository();
export const identifier = "io.github.flowforever.gitdesktop";
export const productName = "GitEverything";

// NSIS keys its installed-app lookup and uninstall registry by product name.
// Keep the original Windows package name until an in-place migration is tested.
const windowsInstallName = "GitDesktop Flowforever";
export const manifestName = "fork-stable.json";
// Keep the legacy asset URLs in the manifest: released macOS versions verify them verbatim.
const downloadRoot = `https://github.com/${legacyRepository}/releases/download`;
export const endpoint = `https://github.com/${legacyRepository}/releases/latest/download/${manifestName}`;
const versionPattern = /^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})$/;
const slots = {
  linux: {
    runner: "Linux", glob: "src-tauri/target/release/bundle/appimage/*.AppImage",
    installer: "GitDesktop-Flowforever-linux-x86_64.AppImage",
    platforms: ["linux-x86_64", "linux-x86_64-appimage"],
  },
  windows: {
    runner: "Windows", glob: "src-tauri/target/release/bundle/nsis/*.exe",
    installer: "GitDesktop-Flowforever-windows-x86_64.exe",
    platforms: ["windows-x86_64", "windows-x86_64-nsis"],
  },
  macos: {
    runner: "macOS", glob: "src-tauri/target/universal-apple-darwin/release/bundle/dmg/*.dmg",
    installer: "GitDesktop-Flowforever-macos-universal.dmg",
    platforms: ["darwin-aarch64", "darwin-aarch64-app", "darwin-x86_64", "darwin-x86_64-app"],
  },
};
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const write = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
const sha = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
const tagFor = (version) => `fork-v${version}`;
const nameFor = (slot) => `fork-stable-${process.env.GITHUB_RUN_ATTEMPT}-${slot}`;
const assets = Object.values(slots).flatMap(({ installer }) => [installer, `${installer}.sig`]);

export function compareVersions(a, b) {
  assert.match(a, versionPattern);
  assert.match(b, versionPattern);
  const aa = a.split(".").map(Number);
  const bb = b.split(".").map(Number);
  return aa[0] - bb[0] || aa[1] - bb[1] || aa[2] - bb[2];
}

export function nextRelease(version, existing) {
  assert.ok(compareVersions(version, "0.15.0") >= 0, "Expected fork stable 0.15.0 or newer");
  for (const tag of existing) {
    assert.notEqual(tag, tagFor(version), "Release or tag already exists");
    if (tag.startsWith("fork-v") && versionPattern.test(tag.slice(6))) {
      assert.ok(compareVersions(version, tag.slice(6)) > 0, "Fork stable version must increase");
    }
  }
}

function checkedPubkey(pubkey) {
  assert.ok(pubkey, "Configure GITDESKTOP_FORK_STABLE_UPDATER_PUBKEY");
  assert.equal(pubkey, Buffer.from(pubkey, "base64").toString("base64"));
  assert.match(Buffer.from(pubkey, "base64").toString("utf8"), /^untrusted comment: minisign public key/);
  const upstream = read(new URL("../../src-tauri/tauri.conf.json", import.meta.url)).plugins.updater.pubkey;
  assert.notEqual(pubkey, upstream, "Do not use upstream signing identity");
  return pubkey;
}

export function configFor(version, pubkey, slotName) {
  nextRelease(version, []);
  assert.ok(Object.hasOwn(slots, slotName), "Unknown stable release platform");
  const macOS = slotName === "macos";
  const upstream = read(new URL("../../src-tauri/tauri.conf.json", import.meta.url));
  const windows = macOS
    ? read(new URL("../../src-tauri/tauri.macos.conf.json", import.meta.url)).app.windows
    : upstream.app.windows;
  return {
    productName: slotName === "windows" ? windowsInstallName : productName,
    mainBinaryName: "gitdesktop-flowforever",
    identifier,
    version,
    app: { windows: windows.map((window) => ({ ...window, title: productName })) },
    bundle: {
      createUpdaterArtifacts: !macOS,
      resources: { "../LICENSE": "LICENSE", "../NOTICE": "NOTICE" },
      ...(macOS ? { macOS: { bundleVersion: version, signingIdentity: "-" } } : {}),
    },
    plugins: {
      updater: { endpoints: [endpoint], pubkey: checkedPubkey(pubkey), requireSignedVersion: true },
    },
  };
}

export function manifestFor(version, signatures, date) {
  nextRelease(version, []);
  assert.equal(new Date(date).toISOString(), date);
  assert.deepEqual(Object.keys(signatures).sort(), Object.keys(slots).sort());
  return {
    version, pub_date: date,
    notes: `${productName} stable update. On macOS, install GitEverything.app and remove the old GitDesktop Flowforever.app after verifying the new app. macOS builds are not Apple-notarized.`,
    platforms: Object.fromEntries(Object.entries(slots).flatMap(([name, slot]) => {
      const signature = signatures[name];
      assert.ok(signature);
      assert.equal(signature, Buffer.from(signature, "base64").toString("base64"));
      assert.match(Buffer.from(signature, "base64").toString("utf8"), /^untrusted comment: signature from /);
      return slot.platforms.map((key) => [key, {
        signature, url: `${downloadRoot}/${tagFor(version)}/${slot.installer}`,
      }]);
    })),
  };
}

const shaPattern = /^[0-9a-f]{40}$/;

function event() {
  assertReleaseRepository();
  assert.equal(process.env.GITHUB_REF, "refs/heads/master");
  assert.equal(process.env.GITHUB_EVENT_NAME, "workflow_dispatch");
  const automatic = process.env.FORK_STABLE_AUTOMATIC === "true";
  if (automatic) {
    assert.equal(process.env.GITHUB_ACTOR_ID, "1191872", "Automatic dispatch is owner-only");
    parseSlot(process.env.FORK_STABLE_RELEASE_SLOT);
  }
  return automatic;
}

function parseSlot(slot) {
  assert.match(slot, /^\d{4}-\d{2}-\d{2}T(?:00|04|08|12|16|20):11\+08:00$/);
  const instant = new Date(slot);
  const local = new Date(instant.getTime() + 8 * 60 * 60 * 1000).toISOString();
  assert.equal(local.slice(0, 16), slot.slice(0, 16), "Invalid release slot date");
  return instant.toISOString();
}

function duplicateAutomaticSlot() {
  const slot = process.env.FORK_STABLE_RELEASE_SLOT;
  const since = encodeURIComponent(">=" + parseSlot(slot));
  const title = "Fork stable automatic " + slot;
  const id = Number(process.env.GITHUB_RUN_ID);
  assert.ok(Number.isSafeInteger(id) && id > 0, "Missing workflow run ID");
  const ids = apiLines(
    "actions/workflows/fork-stable-release.yml/runs?event=workflow_dispatch&branch=master&created=" + since + "&per_page=100",
    ".workflow_runs[] | select(.display_title == " + JSON.stringify(title) + ") | .id",
  );
  return ids.some((value) => Number(value) < id);
}

function current() {
  const automatic = event();
  const commit = automatic ? process.env.FORK_STABLE_SOURCE_SHA : process.env.GITHUB_SHA;
  const version = process.env.FORK_STABLE_VERSION;
  assert.match(commit, shaPattern);
  nextRelease(version, []);
  return { commit, version };
}

const git = (args, cwd) => execFileSync("git", args, {
  cwd, encoding: "utf8", maxBuffer: 16 * 1024 * 1024,
});

export function shipsInApp(path) {
  if (/\.(md|mdx|rst|adoc)$/i.test(path) ||
      /(?:^|\/)(?:__tests__|__snapshots__|test|tests|fixtures|docs)(?:\/|$)/i.test(path) ||
      /\.(?:spec|test)\.[^/]+$/i.test(path)) return false;
  return /^(?:src|src-tauri\/(?:src|icons|capabilities|resources|crates)|crates|public|patches)\//.test(path) ||
    /^(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|index\.html|vite\.config\.[cm]?[jt]s|src-tauri\/(?:Cargo\.(?:toml|lock)|build\.rs|tauri(?:\.[^.]+)?\.conf\.json))$/.test(path);
}

const changed = (base, head, cwd) =>
  git(["diff", "--name-only", "--no-renames", "-z", base, head, "--"], cwd).split("\0").filter(Boolean);

const fragmentPattern = /^changelog\.d\/(added|changed|fixed)-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;

function userChanges(base, commit, cwd) {
  const paths = changed(base, commit, cwd);
  const appPaths = new Set(paths.filter(shipsInApp));
  if (!appPaths.size) return [];
  const fragments = new Set(paths.filter((path) => fragmentPattern.test(path)));
  if (!fragments.size) return [];
  const commits = git(["rev-list", "--first-parent", "--reverse", `${base}..${commit}`], cwd)
    .trim().split("\n").filter(Boolean);
  const selected = new Set();
  for (const sha of commits) {
    const delta = changed(`${sha}^1`, sha, cwd);
    if (delta.some((path) => appPaths.has(path))) {
      for (const path of delta) if (fragments.has(path)) selected.add(path);
    }
  }
  const present = new Set(git(["ls-tree", "-r", "--name-only", "-z", commit, "--", "changelog.d/"], cwd).split("\0"));
  return [...selected].filter((path) => present.has(path));
}

export function releasePlan(baseTag, commit, cwd) {
  assert.ok(baseTag.startsWith("fork-v") && versionPattern.test(baseTag.slice(6)), "Latest release is not fork stable");
  assert.match(commit, shaPattern);
  const base = git(["rev-parse", "--verify", `refs/tags/${baseTag}^{commit}`], cwd).trim();
  git(["merge-base", "--is-ancestor", base, commit], cwd);
  const fragments = userChanges(base, commit, cwd);
  if (!fragments.length) return { release: false, base, commit };
  const [major, minor, patch] = baseTag.slice(6).split(".").map(Number);
  const version = `${major}.${minor}.${patch + 1}`;
  nextRelease(version, [baseTag]);
  return { release: true, base, commit, version, fragments };
}

export function automaticNotes(plan, cwd) {
  const groups = { added: [], changed: [], fixed: [] };
  for (const path of plan.fragments) {
    const category = path.match(fragmentPattern)?.[1];
    assert.ok(category, "Invalid release fragment path");
    const body = git(["show", `${plan.commit}:${path}`], cwd).replace(/\r\n/g, "\n").trim();
    assert.match(body, /^- [^\s][^\n]*(?:\n {2}[^\n]+)*$/, `Invalid release bullet in ${path}`);
    groups[category].push(body);
  }
  return [`# ${productName} ${plan.version}`, ...Object.entries(groups).flatMap(([k, notes]) =>
    notes.length ? [`## ${k[0].toUpperCase()}${k.slice(1)}\n\n${notes.join("\n")}`] : []
  )].join("\n\n");
}

function configure(slotName) {
  const { version, commit } = current();
  const slot = slots[slotName];
  assert.ok(Object.hasOwn(slots, slotName));
  assert.equal(slot.runner, process.env.RUNNER_OS);
  assert.ok(process.env.TAURI_SIGNING_PRIVATE_KEY?.trim(), "Missing protected fork stable signing key");
  const tmp = process.env.RUNNER_TEMP;
  write(join(tmp, "fork-stable-config.json"), configFor(version, process.env.GITDESKTOP_FORK_STABLE_UPDATER_PUBKEY, slotName));
  write(join(tmp, "fork-stable-build.json"), { commit, version, slot: slotName, attempt: Number(process.env.GITHUB_RUN_ATTEMPT) });
}

function regular(path) {
  const stat = lstatSync(path);
  assert.ok(stat.isFile() && stat.size > 0, `Expected nonempty regular file: ${path}`);
}

function collect(slotName) {
  current();
  assert.ok(Object.hasOwn(slots, slotName));
  const slot = slots[slotName];
  const [bundle, ...extra] = globSync(slot.glob);
  assert.ok(bundle && extra.length === 0, "Expected exactly one platform bundle");
  const out = join(process.env.RUNNER_TEMP, "fork-stable-part");
  mkdirSync(out);
  for (const suffix of ["", ".sig"]) {
    regular(bundle + suffix);
    copyFileSync(bundle + suffix, join(out, slot.installer + suffix));
  }
  copyFileSync(join(process.env.RUNNER_TEMP, "fork-stable-build.json"), join(out, "build.json"));
}

function checkNames(path, expected) {
  assert.deepEqual(readdirSync(path).sort(), [...expected].sort(), "Unexpected/missing files");
}

function validate(input, out) {
  const meta = current();
  const pubkey = checkedPubkey(process.env.GITDESKTOP_FORK_STABLE_UPDATER_PUBKEY);
  checkNames(input, Object.keys(slots).map(nameFor));
  mkdirSync(out);
  const signatures = {};
  for (const [name, slot] of Object.entries(slots)) {
    const from = join(input, nameFor(name));
    checkNames(from, ["build.json", slot.installer, `${slot.installer}.sig`]);
    assert.deepEqual(read(join(from, "build.json")), {
      ...meta, slot: name, attempt: Number(process.env.GITHUB_RUN_ATTEMPT),
    });
    const installer = join(from, slot.installer);
    for (const path of [installer, installer + ".sig"]) regular(path);
    execFileSync("cargo", ["run", "--locked", "--quiet", "--manifest-path",
      ".github/test-fixtures/preview-signature/Cargo.toml", "--", "verify", installer, installer + ".sig", meta.version], {
      stdio: "inherit",
      env: { ...process.env, GITDESKTOP_PREVIEW_UPDATER_PUBKEY: pubkey },
    });
    signatures[name] = readFileSync(installer + ".sig", "utf8").trim();
    copyFileSync(installer, join(out, slot.installer));
    copyFileSync(installer + ".sig", join(out, slot.installer + ".sig"));
  }
  write(join(out, manifestName), manifestFor(meta.version, signatures, new Date().toISOString()));
  write(join(out, "BUILD.json"), { ...meta, files: Object.fromEntries(
    [...assets, manifestName].map((name) => [name, sha(join(out, name))]),
  ) });
}

const gh = (...args) => execFileSync("gh", args, {
  encoding: "utf8", maxBuffer: 16 * 1024 * 1024, timeout: 300_000,
}).trim();
const apiLines = (path, query) => gh("api", "--paginate", `repos/${repository}/${path}`, "--jq", query).split("\n").filter(Boolean);

function latestStable() {
  const latest = JSON.parse(gh("api", `repos/${repository}/releases/latest`));
  assert.equal(latest.draft, false);
  assert.equal(latest.prerelease, false);
  assert.ok(latest.tag_name?.startsWith("fork-v") && versionPattern.test(latest.tag_name.slice(6)),
    "Need a published fork stable baseline");
  return latest.tag_name;
}

function checkAvailableVersion(version) {
  const refs = apiLines("git/matching-refs/tags/fork-v", '.[] | .ref | sub("^refs/tags/"; "")');
  const releases = apiLines("releases?per_page=100", ".[] | .tag_name");
  nextRelease(version, [...refs, ...releases]);
}

function plan() {
  const automatic = event();
  const commit = git(["rev-parse", "HEAD"]).trim();
  const writeOutput = (data) => writeFileSync(process.env.GITHUB_OUTPUT,
    Object.entries(data).map(([k, v]) => `${k}=${v}\n`).join(""), { flag: "a" });
  if (!automatic) {
    const { commit: manual, version } = current();
    assert.equal(commit, manual);
    if (process.env.PUBLISH === "true") {
      assert.equal(process.env.FORK_STABLE_ACCEPT_OS_SIGNING, "true");
      stableReleaseNotes(version);
      assert.ok(releasePlan(latestStable(), commit).release,
        "No user-facing packaged changes since the last stable release");
    }
    preflight();
    writeOutput({ release: true, commit, version, base_tag: "" });
    return;
  }
  if (duplicateAutomaticSlot()) {
    console.log("Automatic release slot already checked.");
    writeOutput({ release: false });
    return;
  }
  const tag = latestStable();
  const draft = releasePlan(tag, commit);
  assert.equal(gh("api", `repos/${repository}/commits/${tag}`, "--jq", ".sha"), draft.base);
  if (!draft.release) {
    console.log("No user-facing packaged changes with a matching changelog fragment since " + tag);
    writeOutput({ release: false });
    return;
  }
  checkAvailableVersion(draft.version);
  automaticReleaseNotes(draft);
  writeOutput({ release: true, commit, version: draft.version, base_tag: tag });
}

function preflight() {
  const { commit, version } = current();
  if (event()) {
    const base = process.env.FORK_STABLE_BASE_TAG;
    assert.equal(latestStable(), base, "Stable baseline moved after planning");
    const status = gh("api", `repos/${repository}/compare/${commit}...master`, "--jq", ".status");
    assert.ok(["identical", "ahead"].includes(status), "Candidate no longer belongs to master");
  } else {
    assert.equal(gh("api", `repos/${repository}/commits/master`, "--jq", ".sha"), commit,
      "Refuse publishing a build from a stale master");
  }
  checkAvailableVersion(version);
}

const installDisclosure = `## Installation and signing

- macOS: If upgrading from the old app name, install GitEverything.app, verify it runs, then remove GitDesktop Flowforever.app. The installer is ad hoc signed and not Apple-notarized.
- Windows: The installer keeps the previous installer and Start menu name for update compatibility. It is not Authenticode-signed.
- Updater signatures are independent of OS signing.`;

export function stableReleaseNotes(version, dir = new URL("../../release-notes/", import.meta.url)) {
  nextRelease(version, []);
  const name = `${version}.md`;
  const path = dir instanceof URL ? new URL(name, dir) : join(dir, name);
  let notes;
  try {
    notes = readFileSync(path, "utf8").replace(/\r\n/g, "\n").trim();
  } catch (err) {
    if (err.code === "ENOENT") throw new Error(`Missing release-notes/${name}: commit version-specific release notes before publishing`, { cause: err });
    throw err;
  }
  return validatedNotes(version, notes);
}

function validatedNotes(version, notes) {
  const name = `${version}.md`;
  const heading = `# ${productName} ${version}\n`;
  assert.ok(notes.startsWith(heading) && notes.length <= 12_000 &&
    /^- [^\s]/m.test(notes.slice(heading.length)),
  `Expected release-notes/${name} to contain "# ${productName} ${version}" and at least one change bullet (max 12,000 characters)`);
  return `${notes}\n\n${installDisclosure}`;
}

export function automaticReleaseNotes(plan, cwd) {
  return validatedNotes(plan.version, automaticNotes(plan, cwd));
}

function assertRelease(data, tag, commit, digests, draft, notes) {
  assert.equal(data.tag_name, tag);
  assert.equal(data.target_commitish, commit);
  assert.equal(data.prerelease, false);
  assert.equal(data.draft, draft);
  assert.equal(data.body?.replace(/\r\n/g, "\n").trim(), notes, "Unexpected GitHub release notes");
  assert.equal(data.assets.length, Object.keys(digests).length);
  assert.deepEqual(Object.fromEntries(data.assets.map(({ name, digest }) => [name, digest])), digests);
}

function publish(out) {
  assert.equal(process.env.FORK_STABLE_PUBLISH, "true");
  assert.equal(process.env.FORK_STABLE_ACCEPT_OS_SIGNING, "true");
  const { commit, version } = current();
  const automatic = event();
  const plan = automatic ? releasePlan(process.env.FORK_STABLE_BASE_TAG, commit) : null;
  if (automatic) {
    assert.ok(plan.release);
    assert.equal(plan.version, version);
    assert.equal(git(["rev-parse", "HEAD"]).trim(), commit);
  }
  const notes = automatic ? automaticReleaseNotes(plan) : stableReleaseNotes(version);
  const names = [...assets, manifestName, "BUILD.json"];
  checkNames(out, names);
  for (const name of names) regular(join(out, name));
  const meta = read(join(out, "BUILD.json"));
  assert.deepEqual(meta, { commit, version, files: Object.fromEntries(
    [...assets, manifestName].map((name) => [name, sha(join(out, name))]),
  ) });
  const stored = read(join(out, manifestName));
  const signatures = Object.fromEntries(Object.entries(slots).map(([name, { installer }]) =>
    [name, readFileSync(join(out, installer + ".sig"), "utf8").trim()]));
  assert.deepEqual(stored, manifestFor(version, signatures, stored.pub_date));
  const digests = Object.fromEntries(names.map((name) => [name, `sha256:${sha(join(out, name))}`]));
  preflight();
  const tag = tagFor(version);
  gh("release", "create", tag, ...names.map((name) => join(out, name)), "--repo", repository,
    "--target", commit, "--draft", "--latest=false", "--title", `${productName} ${version}`,
    "--notes", notes);
  const draft = apiLines("releases?per_page=100", ".[] | @json")
    .map((line) => JSON.parse(line)).find((release) => release.tag_name === tag);
  assert.ok(draft, "The newly created draft could not be verified");
  assertRelease(draft, tag, commit, digests, true, notes);
  gh("release", "edit", tag, "--repo", repository, "--draft=false", "--latest");
  const published = JSON.parse(gh("api", `repos/${repository}/releases/tags/${tag}`));
  assertRelease(published, tag, commit, digests, false, notes);
  assert.equal(gh("api", `repos/${repository}/commits/${tag}`, "--jq", ".sha"), commit);
  assert.equal(gh("api", `repos/${repository}/releases/latest`, "--jq", ".tag_name"), tag);
  console.log(`Published ${tag} to ${repository}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [mode, a, b] = process.argv.slice(2);
  if (mode === "plan") plan();
  else if (mode === "config") configure(a);
  else if (mode === "collect") collect(a);
  else if (mode === "preflight") {
    if (!event() && process.env.PUBLISH === "true") stableReleaseNotes(current().version);
    preflight();
  }
  else if (mode === "validate") validate(a, b);
  else if (mode === "publish") publish(a);
  else throw new Error("Expected plan, config, collect, preflight, validate, or publish");
}
