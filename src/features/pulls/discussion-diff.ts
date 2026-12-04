/**
 * A display-only excerpt around a review thread's exact side and line. Never
 * cross a hunk boundary or reuse these lines for suggestion writes.
 */
export function discussionDiffHunk(
  section: string,
  anchor: { line: number; side: string },
): string | null {
  if (anchor.line <= 0 || (anchor.side !== "old" && anchor.side !== "new"))
    return null;

  const lines = section.split("\n");
  let i = 0;
  while (i < lines.length) {
    const header = lines[i++].match(
      /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/,
    );
    if (!header) continue;
    let oldLine = Number(header[1]);
    let oldRemaining = Number(header[2] ?? 1);
    let newLine = Number(header[3]);
    let newRemaining = Number(header[4] ?? 1);
    const rows: { text: string; oldLine: number; newLine: number }[] = [];
    let match = -1;
    while (i < lines.length && (oldRemaining > 0 || newRemaining > 0)) {
      const text = lines[i];
      const marker = text[0];
      if (marker === "\\") {
        i++;
        continue;
      }
      if (marker !== " " && marker !== "+" && marker !== "-") break;
      if (
        (marker !== "+" && oldRemaining === 0) ||
        (marker !== "-" && newRemaining === 0)
      )
        break;
      i++;
      if (
        anchor.side === "old"
          ? marker !== "+" && oldLine === anchor.line
          : marker !== "-" && newLine === anchor.line
      )
        match = rows.length;
      rows.push({ text, oldLine, newLine });
      if (marker !== "+") {
        oldLine++;
        oldRemaining--;
      }
      if (marker !== "-") {
        newLine++;
        newRemaining--;
      }
    }
    if (match === -1 || oldRemaining !== 0 || newRemaining !== 0) continue;
    const excerpt = rows.slice(Math.max(0, match - 3), match + 4);
    const oldCount = excerpt.filter(({ text }) => text[0] !== "+").length;
    const newCount = excerpt.filter(({ text }) => text[0] !== "-").length;
    return [
      `@@ -${excerpt[0].oldLine},${oldCount} +${excerpt[0].newLine},${newCount} @@`,
      ...excerpt.map(({ text }) => text),
    ].join("\n");
  }
  return null;
}
