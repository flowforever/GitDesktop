// DOM WheelEvent does not expose the macOS momentum phase. Require sustained
// input after reaching the edge and ignore a decelerating pixel-delta tail.
export const FILE_EDGE_IDLE_MS = 88;
const MIN_PUSH_MS = 105;
const MIN_DISTANCE = 115;
const MIN_TICKS = 3;
export type FileScrollDirection = -1 | 1;

export type FileEdgeGesture = {
  direction?: FileScrollDirection;
  at: number;
  since: number;
  distance: number;
  ticks: number;
  lastStep: number;
  switched: boolean;
};

export const emptyFileEdgeGesture: FileEdgeGesture = {
  at: -Infinity,
  since: 0,
  distance: 0,
  ticks: 0,
  lastStep: 0,
  switched: false,
};

export function advanceFileEdgeGesture(
  previous: FileEdgeGesture,
  {
    now,
    delta,
    atEdge,
    discrete,
  }: { now: number; delta: number; atEdge: boolean; discrete: boolean },
): { next: FileEdgeGesture; cue: boolean; switchFile: boolean } {
  const direction: FileScrollDirection = delta > 0 ? 1 : -1;
  const step = Math.abs(delta);
  const idle = now - previous.at >= FILE_EDGE_IDLE_MS;
  const prior = idle ? emptyFileEdgeGesture : previous;
  const same = prior.direction === direction;
  const reset = {
    ...emptyFileEdgeGesture,
    direction,
    at: now,
    since: now,
    lastStep: step,
    switched: prior.switched,
  };
  if (!atEdge || reset.switched || step < 3)
    return { next: reset, cue: false, switchFile: false };
  // A reverse tick ends the current cue before it can arm a new one.
  if (prior.direction !== undefined && !same)
    return { next: reset, cue: false, switchFile: false };
  // A momentum tail can decay by only a few pixels per event. Compare by a
  // small jitter allowance rather than waiting for a large percentage drop.
  const weakening =
    !discrete &&
    same &&
    step < prior.lastStep - Math.max(0.5, prior.lastStep * 0.01);
  if (weakening) return { next: reset, cue: false, switchFile: false };
  const continuing = same && prior.ticks > 0;
  const next = {
    ...reset,
    since: continuing ? prior.since : now,
    distance: Math.min(step, 55) + (continuing ? prior.distance : 0),
    ticks: continuing ? prior.ticks + 1 : 1,
  };
  const switchFile =
    next.ticks >= MIN_TICKS &&
    now - next.since >= MIN_PUSH_MS &&
    next.distance >= MIN_DISTANCE;
  next.switched = switchFile;
  return { next, cue: !switchFile && next.ticks >= 2, switchFile };
}
