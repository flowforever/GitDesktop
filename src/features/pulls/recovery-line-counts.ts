export type RecoveryLineCounts = { additions: number; deletions: number };

/** Count only complete hunks; clipped patches must not look like exact totals. */
export function recoveryLineCounts(patch: string): RecoveryLineCounts | null {
  let additions = 0;
  let deletions = 0;
  let before = 0;
  let after = 0;
  let inHunk = false;
  for (const line of patch.replace(/\n$/, "").split("\n")) {
    if (line.startsWith("@@")) {
      if (before !== 0 || after !== 0) return null;
      const hunk = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(line);
      if (!hunk) return null;
      inHunk = true;
      before = Number(hunk[1] ?? 1);
      after = Number(hunk[2] ?? 1);
      continue;
    }
    if (!inHunk) continue;
    if (line.startsWith("\\")) continue;
    switch (line[0]) {
      case "+":
        additions++;
        after--;
        break;
      case "-":
        deletions++;
        before--;
        break;
      case " ":
        before--;
        after--;
        break;
      default:
        return null;
    }
    if (before < 0 || after < 0) return null;
  }
  return inHunk && before === 0 && after === 0
    ? { additions, deletions }
    : null;
}
