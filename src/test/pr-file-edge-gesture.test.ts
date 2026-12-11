import { expect, it } from "vitest";
import {
  advanceFileEdgeGesture,
  emptyFileEdgeGesture,
} from "@/features/pulls/pr-file-edge-gesture";

function replay(events: [number, number, boolean][]) {
  let state = emptyFileEdgeGesture;
  return events.map(([now, delta, atEdge]) => {
    const result = advanceFileEdgeGesture(state, {
      now,
      delta,
      atEdge,
      discrete: false,
    });
    state = result.next;
    return result;
  });
}
it("cannot page from reaching the edge or from a decaying touchpad tail", () => {
  const result = replay([
    [0, 60, false],
    [30, 53, true],
    [60, 45, true],
    [90, 35, true],
    [120, 22, true],
    [150, 13, true],
  ]);
  expect(result.some((event) => event.cue || event.switchFile)).toBe(false);
});
it("switches once after sustained outward input, suppressing inertial carry-over", () => {
  const result = replay([
    [0, 44, true],
    [40, 44, true],
    [80, 44, true],
    [120, 44, true],
    [160, 44, true],
    [200, 44, true],
    [240, 44, true],
  ]);
  expect(result[0].cue).toBe(false);
  expect(result[1].cue).toBe(true);
  expect(result.filter((x) => x.switchFile)).toHaveLength(1);
});
it("cancels a cue on reversal or idle gap", () => {
  const result = replay([
    [0, -44, true],
    [40, -44, true],
    [60, 35, true],
    [100, 35, true],
    [220, 35, true],
  ]);
  expect(result[1].cue).toBe(true);
  expect(result[2].cue).toBe(false);
  expect(result[4].cue).toBe(false);
  expect(result.some((x) => x.switchFile)).toBe(false);
});
it("does not cue or page during shallow momentum decay", () => {
  const result = replay([
    [0, 56, false],
    [30, 53, true],
    [60, 50, true],
    [90, 47, true],
    [120, 44, true],
    [150, 41, true],
  ]);
  expect(result.some((event) => event.cue || event.switchFile)).toBe(false);
});
