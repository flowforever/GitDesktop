import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const LIB = "src-tauri/src/lib.rs";
// Only these plain command registrations can be ignored in the shared file.
const unrelatedCommand = /^ {12}(?:git::repo_scan::local_checkout_directory_keys|agent_progress::agent_progress_set_auto_tracking|agent_progress::agent_progress_recent_repositories),$/;
const trigger = /^(?:\.github\/(?:actions\/|scripts\/(?:check-preview-|classify-preview-dmg|fork-stable-release|preview-)|workflows\/(?:preview-updater|push-preview|signed-preview|fork-stable-release)|test-fixtures\/preview-signature\/)|vite\.config\.[^/]+$|src\/(?:App\.tsx$|features\/updates\/)|src-tauri\/(?:capabilities\/|tauri[^/]*\.conf\.json$|Cargo\.(?:toml|lock)$|build\.rs$|src\/preview_update(?:\.rs$|\/))|\.cargo\/|rust-toolchain(?:\.toml)?$|\.node-version$|package\.json$|pnpm-lock\.yaml$)/;

function withoutUnrelatedCommands(source) {
  const start = "        .invoke_handler(tauri::generate_handler![\n";
  const end = "\n        ])";
  const sections = source.split(start);
  if (sections.length !== 2) throw new Error("Unknown command registration layout");
  const endAt = sections[1].indexOf(end);
  if (endAt < 0) throw new Error("Missing command registration end");
  const body = sections[1].slice(0, endAt);
  const entries = body.split("\n");
  if (!entries.includes("            preview_update::preview_open_signed_dmg,")) {
    throw new Error("Missing updater command registration");
  }
  const keep = entries.filter((line, i) =>
    !(unrelatedCommand.test(line) && !entries[i - 1]?.trim().startsWith("#")));
  return sections[0] + start + keep.join("\n") + sections[1].slice(endAt);
}

export function classify(paths, readLib) {
  if (paths.length === 0) return [true, "No verified changes to classify"];
  if (paths.some((path) => trigger.test(path))) {
    return [true, "Updater, packaging, dependencies or check policy changed"];
  }
  if (paths.includes(LIB)) {
    try {
      const [base, merged] = readLib().map(withoutUnrelatedCommands);
      if (base === merged) return [false, "Only audited unrelated command registrations changed in lib.rs"];
    } catch {
      return [true, "Could not verify the shared command registration change"];
    }
    return [true, "Shared native setup changed outside audited command registrations"];
  }
  return [false, "No native updater or packaging inputs changed"];
}

export function decide(eventName, event, git) {
  if (eventName !== "pull_request") return [true, "Manual run or unknown event"];
  try {
    const { base, head } = event.pull_request;
    const sha = /^[0-9a-f]{40}$/;
    if (!sha.test(base.sha) || !sha.test(head.sha)) throw new Error("Unverified PR commits");
    const [commit, parent1, parent2, ...extra] = git("rev-list", "--parents", "-n", "1", "HEAD").trim().split(/\s+/);
    if (!sha.test(commit) || parent1 !== base.sha || parent2 !== head.sha || extra.length) {
      throw new Error("Checkout does not match the PR merge commit");
    }
    const paths = git("diff", "--no-ext-diff", "--no-renames", "--name-only", "-z", parent1, commit, "--");
    return classify(paths.split("\0").filter(Boolean), () => [
      git("show", parent1 + ":" + LIB),
      git("show", commit + ":" + LIB),
    ]);
  } catch {
    return [true, "Could not verify the exact PR merge diff"];
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  const [run, reason] = (() => {
    try {
      return decide(process.env.GITHUB_EVENT_NAME, JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8")), git);
    } catch {
      return [true, "Unable to read the workflow event"];
    }
  })();
  const summary = "**Signed macOS DMG fixture:** " + (run ? "run" : "skip") + ". " + reason + ".\n";
  console.log(summary.trim());
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, "run_dmg=" + run + "\n");
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
}
