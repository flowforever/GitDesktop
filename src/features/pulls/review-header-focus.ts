export type ReviewHeaderMode = "expanded" | "collapsed" | "pinned";

export function reviewHeaderAfterScroll(
  mode: ReviewHeaderMode,
  scrollTop: number,
): ReviewHeaderMode {
  if (scrollTop <= 8) return "expanded";
  if (mode === "expanded" && scrollTop >= 64) return "collapsed";
  return mode;
}
