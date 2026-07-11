import { test, expect } from "bun:test";
import { alignLabels } from "../src/core/align.js";

// Global segments use stable ids; window segments use engine-local labels.
// alignLabels maps window labels -> global ids using the overlap region.

test("recovers a permutation over the overlap region", () => {
  const globalSegs = [
    { start: 100, end: 110, speaker: 0 },
    { start: 112, end: 120, speaker: 1 },
  ];
  // window covers [100, 180]; local labels are swapped
  const windowSegs = [
    { start: 100, end: 110, speaker: 1 },
    { start: 112, end: 120, speaker: 0 },
    { start: 130, end: 150, speaker: 1 },
  ];
  const map = alignLabels(globalSegs, windowSegs, 100, 120);
  expect(map[1]).toBe(0);
  expect(map[0]).toBe(1);
});

test("window label unseen in overlap gets a fresh global id", () => {
  const globalSegs = [
    { start: 100, end: 110, speaker: 0 },
    { start: 111, end: 119, speaker: 1 },
  ];
  const windowSegs = [
    { start: 100, end: 110, speaker: 0 },
    { start: 111, end: 119, speaker: 1 },
    { start: 130, end: 140, speaker: 2 },
  ];
  const map = alignLabels(globalSegs, windowSegs, 100, 120);
  expect(map[0]).toBe(0);
  expect(map[1]).toBe(1);
  expect(map[2]).toBe(2); // next free id
});

test("empty overlap maps labels to fresh ids after existing ones", () => {
  const globalSegs = [{ start: 0, end: 50, speaker: 0 }];
  const windowSegs = [
    { start: 100, end: 110, speaker: 0 },
    { start: 112, end: 120, speaker: 1 },
  ];
  const map = alignLabels(globalSegs, windowSegs, 90, 100);
  // no evidence: window labels become new global ids, keeping determinism
  expect(map[0]).toBe(1);
  expect(map[1]).toBe(2);
});

test("partial overlap picks the assignment with maximum agreement", () => {
  const globalSegs = [
    { start: 100, end: 108, speaker: 0 },
    { start: 108, end: 120, speaker: 1 },
  ];
  const windowSegs = [
    { start: 101, end: 107, speaker: 5 }, // mostly matches global 0
    { start: 109, end: 118, speaker: 3 }, // mostly matches global 1
  ];
  const map = alignLabels(globalSegs, windowSegs, 100, 120);
  expect(map[5]).toBe(0);
  expect(map[3]).toBe(1);
});
