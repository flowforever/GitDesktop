import assert from "node:assert/strict";
import { test } from "node:test";
import { classify, decide } from "./classify-preview-dmg.mjs";

const lib = "src-tauri/src/lib.rs";
const older = "a".repeat(40);
const newer = "b".repeat(40);
const merge = "c".repeat(40);
const event = { pull_request: { base: { sha: older }, head: { sha: newer } } };
const insert = (command, source = sample) =>
  source.replace("            preview_update::preview_open_signed_dmg,", `            ${command},\n            preview_update::preview_open_signed_dmg,`);
const sample = "fn run() {\n        .invoke_handler(tauri::generate_handler![\n            preview_update::preview_open_signed_dmg,\n        ])\n}\n";
const fallback = () => { throw new Error("not available"); };

test("always runs for changes affecting updater, packaging, or scope policy", () => {
  for (const path of [
    "src/features/updates/Updater.tsx", "src/App.tsx", "src-tauri/src/preview_update.rs",
    "src-tauri/src/preview_update/macos.rs", "src-tauri/tauri.macos.conf.json",
    "src-tauri/capabilities/default.json", "src-tauri/Cargo.lock", "src-tauri/build.rs",
    ".github/scripts/check-preview-macos-dmg.sh", ".github/scripts/classify-preview-dmg.mjs",
    ".github/actions/pin-linuxdeploy/action.yml", ".github/workflows/fork-stable-release.yml",
    "vite.config.ts", "pnpm-lock.yaml",
  ]) assert.equal(classify([path], fallback)[0], true, path);
});

test("frontend-only updater regression test does not run the native fixture", () => {
  assert.equal(classify(["src/test/app-update-removal.test.tsx", "src/features/settings/AboutSection.tsx"], fallback)[0], false);
});

test("only audited plain repo-scan and agent registrations are ignored", () => {
  for (const command of [
    "git::repo_scan::local_checkout_directory_keys",
    "agent_progress::agent_progress_set_auto_tracking",
    "agent_progress::agent_progress_recent_repositories",
  ]) {
    assert.equal(classify([lib, "src/features/settings/AboutSection.tsx"], () => [sample, insert(command)])[0], false);
  }
});

test("shared app settings, updater registration, or unknown commands still run", () => {
  const cases = [
    insert("agent_progress::not_audited"),
    sample.replace("preview_open_signed_dmg", "different_command"),
    sample.replace("fn run()", "fn changed()"),
    insert("#[cfg(any())]\n            agent_progress::agent_progress_set_auto_tracking"),
    "unknown layout",
  ];
  for (const change of cases) assert.equal(classify([lib], () => [sample, change])[0], true, change);
  assert.equal(classify([lib], fallback)[0], true);
});

test("uses the exact merge result and fails closed on a missing or mismatched diff", () => {
  const git = (cmd, ...args) => {
    if (cmd === "rev-list") return `${merge} ${older} ${newer}\n`;
    assert.deepEqual(args, ["--no-ext-diff", "--no-renames", "--name-only", "-z", older, merge, "--"]);
    return "src/test/app-update-removal.test.tsx\0";
  };
  assert.equal(decide("pull_request", event, git)[0], false);
  assert.equal(decide("pull_request", event, () => merge)[0], true);
  assert.equal(decide("pull_request", event, fallback)[0], true);
  assert.equal(decide("pull_request", {}, git)[0], true);
  assert.equal(decide("workflow_dispatch", event, git)[0], true);
  assert.equal(classify([], fallback)[0], true);
});
