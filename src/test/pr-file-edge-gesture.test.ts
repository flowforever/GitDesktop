import { expect, it } from "vitest";
import {
  advanceFileEdgeGesture,
  emptyFileEdgeGesture,
  fileEdgePullOffset,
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

it.each([1, -1])("pages with uneven small pixel deltas (%s)", (direction) => {
  const result = replay(
    [5, 8, 6, 9, 7, 8, 6, 9, 6, 8, 7, 8, 9, 6, 5, 4, 3].map((delta, tick) => [
      tick * 16,
      delta * direction,
      true,
    ]),
  );
  expect(result[0].switchFile).toBe(false);
  expect(result.filter((event) => event.switchFile)).toHaveLength(1);
});

it("accepts a renewed small push after inertial decay without an idle gap", () => {
  const result = replay([
    [0, 36, false],
    [16, 31, true],
    [32, 26, true],
    [48, 20, true],
    [64, 12, true],
    [80, 5, true],
    [96, 9, true],
    [112, 8, true],
    [128, 9, true],
    [144, 8, true],
    [160, 10, true],
    [176, 9, true],
    [192, 8, true],
    [208, 9, true],
    [224, 8, true],
    [240, 9, true],
    [256, 8, true],
    [272, 9, true],
    [288, 8, true],
    [304, 9, true],
  ]);
  expect(
    result.slice(0, 6).some((event) => event.cue || event.switchFile),
  ).toBe(false);
  expect(result.slice(6).filter((event) => event.switchFile)).toHaveLength(1);
});

it.each([1, -1])(
  "accepts a gradual renewed push before the old tail goes idle (%s)",
  (direction) => {
    const tail = [30, 21, 13, 7, 4];
    const nextPush = [5, 6, 7, 8, ...Array<number>(18).fill(8)];
    const result = replay(
      [...tail, ...nextPush].map((delta, tick) => [
        tick * 16,
        direction * delta,
        tick > 0,
      ]),
    );
    expect(result.slice(0, tail.length).some((event) => event.cue)).toBe(false);
    expect(result.filter((event) => event.switchFile)).toHaveLength(1);
  },
);

it("keeps the cue readable through small fluctuations without paging early", () => {
  const result = replay(
    [5, 8, 6, 9, 7, 8, 6, 9, 6, 8, 7, 8, 9, 6].map((delta, tick) => [
      tick * 16,
      delta,
      true,
    ]),
  );
  expect(result.slice(1, 12).every((event) => event.cue)).toBe(true);
  expect(result.slice(0, 12).some((event) => event.switchFile)).toBe(false);
  expect(result[12].switchFile).toBe(true);
});

it.each([1, -1])(
  "ignores a long noisy coast after reaching either edge (%s)",
  (direction) => {
    const result = replay([
      [0, direction * 22, false],
      ...Array.from({ length: 30 }, (_, i): [number, number, boolean] => [
        (i + 1) * 16,
        direction * [12, 11, 12, 10, 11][i % 5],
        true,
      ]),
    ]);
    expect(result.some((event) => event.cue || event.switchFile)).toBe(false);
  },
);

it.each([1, -1])(
  "keeps the pull stable through small sign noise and decay (%s)",
  (direction) => {
    const result = replay(
      [20, 21, -0.5, 19, 16, 13, 11, 16, 11, 2, 10].map((delta, tick) => [
        tick * 16,
        delta * direction,
        true,
      ]),
    );
    expect(result.slice(1).every((event) => event.cue)).toBe(true);
    expect(result[2].next.distance).toBe(result[1].next.distance);
    expect(result[8].next.distance).toBe(result[6].next.distance);
    expect(result.some((event) => event.switchFile)).toBe(false);
  },
);

it("counts 80 fresh pixels after the user pauses and pushes again", () => {
  const result = replay([
    [0, 290, false],
    [24, 11, true],
    ...Array.from({ length: 16 }, (_, i): [number, number, boolean] => [
      160 + i * 16,
      5,
      true,
    ]),
  ]);
  expect(result.slice(0, -1).every((event) => !event.switchFile)).toBe(true);
  expect(result.at(-1)?.switchFile).toBe(true);
});
it("pulls down at the top, lifts the bottom, and caps movement at 20 pixels", () => {
  expect(fileEdgePullOffset(-1, 0)).toBe(0);
  expect(fileEdgePullOffset(1, 24)).toBeLessThan(0);
  expect(fileEdgePullOffset(1, 24)).toBeGreaterThan(-20);
  expect(fileEdgePullOffset(1, 80)).toBe(-20);
  expect(fileEdgePullOffset(-1, 80)).toBe(20);
  expect(fileEdgePullOffset(-1, 150)).toBe(20);
});
