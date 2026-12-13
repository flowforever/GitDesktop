// DOM WheelEvent does not expose the macOS momentum phase. Require sustained
// input after reaching the edge, tolerating small changes in trackpad deltas.
export const FILE_EDGE_IDLE_MS = 88;
const MIN_CUE_MS = 170;
const SWITCH_DISTANCE = 80;
const MAX_PULL = 20;
const MIN_TICKS = 3;
export const FILE_EDGE_MIN_PIXEL_STEP = 2;
export type FileScrollDirection = -1 | 1;

export type FileEdgeGesture = {
  direction?: FileScrollDirection;
  at: number;
  cueSince?: number;
  distance: number;
  ticks: number;
  lastStep: number;
  decliningTicks: number;
  insideFile: boolean;
  momentum: boolean;
  momentumFloor?: number;
  risingTicks?: number;
  switched: boolean;
};

export const emptyFileEdgeGesture: FileEdgeGesture = {
  at: -Infinity,
  distance: 0,
  ticks: 0,
  lastStep: 0,
  decliningTicks: 0,
  insideFile: false,
  momentum: false,
  switched: false,
};

export function fileEdgePullOffset(
  direction: FileScrollDirection,
  distance: number,
) {
  const progress = Math.max(0, Math.min(1, distance / SWITCH_DISTANCE));
  return -direction * MAX_PULL * (1 - (1 - progress) ** 1.45);
}

export function animateFileEdgeArrival(
  viewer: HTMLElement | null,
  direction: FileScrollDirection,
): (() => void) | undefined {
  if (
    !viewer?.animate ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  // Replace the departing sheet's rebound with a fresh entrance. Applying
  // this to the common viewer keeps the new toolbar aligned with its code.
  viewer.setAttribute("data-edge-entering", "");
  const arrival = viewer.animate(
    [{ translate: `0 ${direction * MAX_PULL}px` }, { translate: "none" }],
    { duration: 165, easing: "cubic-bezier(0.22, 0.7, 0.25, 1)" },
  );
  const clear = () => viewer.removeAttribute("data-edge-entering");
  arrival.onfinish = clear;
  return () => {
    arrival.onfinish = null;
    arrival.cancel();
    clear();
  };
}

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
  // Trackpad axis/sign noise must not reset an active preview or extend it.
  if (!discrete && step < FILE_EDGE_MIN_PIXEL_STEP) {
    return {
      next: idle ? emptyFileEdgeGesture : previous,
      cue: !idle && previous.cueSince !== undefined,
      switchFile: false,
    };
  }
  const prior = idle ? emptyFileEdgeGesture : previous;
  const same = prior.direction === direction;
  const reset = {
    ...emptyFileEdgeGesture,
    direction,
    at: now,
    lastStep: step,
    switched: prior.switched,
    insideFile: !atEdge && !discrete,
    momentum: same && !discrete && prior.momentum,
  };
  if (!atEdge || reset.switched || step < 1)
    return { next: reset, cue: false, switchFile: false };
  // The gesture that brought the code to the boundary can still be coasting,
  // even if its deltas are flat or slightly noisy. Do not count it as a push.
  if (!discrete && prior.insideFile)
    return {
      next: { ...reset, momentum: true, momentumFloor: step },
      cue: false,
      switchFile: false,
    };
  // A reverse tick ends the current cue before it can arm a new one.
  if (prior.direction !== undefined && !same)
    return { next: reset, cue: false, switchFile: false };
  // A single smaller packet is normal during a deliberate two-finger push.
  // Treat consecutive decreases as inertia, not every fluctuation. Once in
  // the tail, require a clear renewed push or a gap before counting again.
  const smaller = !discrete && same && step < prior.lastStep - 0.5;
  const decliningTicks = smaller ? prior.decliningTicks + 1 : 0;
  const floor = Math.min(step, prior.momentumFloor ?? prior.lastStep);
  const risingTicks =
    reset.momentum && step > prior.lastStep + 0.5
      ? (prior.risingTicks ?? 0) + 1
      : 0;
  // WebKit may deliver the new push without a silence or a large single
  // jump in delta. Recognize a sustained rise from the coast's low point
  // without turning isolated fluctuations into a new gesture.
  const renewed =
    step >= prior.lastStep + Math.max(3, prior.lastStep * 0.4) ||
    (risingTicks >= 2 && step >= floor + Math.max(3, floor * 0.4));
  if (
    (reset.momentum && (!renewed || prior.cueSince !== undefined)) ||
    decliningTicks >= 3
  ) {
    // Freeze a visible pull for the remainder of the tail. Hiding and rearming
    // it on each delta spike makes the toolbar shake under the pointer.
    return {
      next: {
        ...reset,
        cueSince: prior.cueSince,
        distance: prior.distance,
        momentum: true,
        momentumFloor: floor,
        risingTicks,
        decliningTicks,
      },
      cue: prior.cueSince !== undefined,
      switchFile: false,
    };
  }
  const continuing = same && !prior.momentum && prior.ticks > 0;
  const ticks = continuing ? prior.ticks + 1 : 1;
  // One smaller packet is common on a trackpad. Keep an established cue
  // steady until the push decays, reverses, or goes idle.
  const cueSince =
    (continuing ? prior.cueSince : undefined) ??
    (!smaller && ticks >= 2 ? now : undefined);
  const next = {
    ...reset,
    momentum: false,
    decliningTicks,
    cueSince,
    distance: step + (continuing ? prior.distance : 0),
    ticks,
  };
  const switchFile =
    !smaller &&
    next.ticks >= MIN_TICKS &&
    cueSince !== undefined &&
    now - cueSince >= MIN_CUE_MS &&
    next.distance >= SWITCH_DISTANCE;
  next.switched = switchFile;
  return { next, cue: !switchFile && cueSince !== undefined, switchFile };
}
