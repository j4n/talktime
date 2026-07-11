import { test, expect } from "bun:test";
import { computeShares } from "../src/core/shares.js";

test("non-overlapping segments produce per-speaker seconds and silence", () => {
  const segs = [
    { start: 0, end: 4, speaker: 0 },
    { start: 6, end: 10, speaker: 1 },
  ];
  const r = computeShares(segs, 12);
  expect(r.perSpeaker[0]).toBeCloseTo(4);
  expect(r.perSpeaker[1]).toBeCloseTo(4);
  expect(r.speechSec).toBeCloseTo(8);
  expect(r.silenceSec).toBeCloseTo(4);
});

test("overlap counts for both speakers", () => {
  const segs = [
    { start: 0, end: 10, speaker: 0 },
    { start: 5, end: 15, speaker: 1 },
  ];
  const r = computeShares(segs, 20);
  expect(r.perSpeaker[0]).toBeCloseTo(10);
  expect(r.perSpeaker[1]).toBeCloseTo(10);
  // union of speech is [0,15] so silence is 5 even though sum of shares is 20
  expect(r.silenceSec).toBeCloseTo(5);
});

test("same-speaker gap below threshold is merged into speaker time", () => {
  const segs = [
    { start: 0, end: 2, speaker: 0 },
    { start: 2.5, end: 4, speaker: 0 },
  ];
  const r = computeShares(segs, 5, { gapMerge: 0.8 });
  expect(r.perSpeaker[0]).toBeCloseTo(4);
  expect(r.silenceSec).toBeCloseTo(1);
});

test("same-speaker gap above threshold stays silence", () => {
  const segs = [
    { start: 0, end: 2, speaker: 0 },
    { start: 3, end: 5, speaker: 0 },
  ];
  const r = computeShares(segs, 5, { gapMerge: 0.8 });
  expect(r.perSpeaker[0]).toBeCloseTo(4);
  expect(r.silenceSec).toBeCloseTo(1);
});

test("gap between different speakers is never merged", () => {
  const segs = [
    { start: 0, end: 2, speaker: 0 },
    { start: 2.5, end: 4, speaker: 1 },
  ];
  const r = computeShares(segs, 4, { gapMerge: 0.8 });
  expect(r.perSpeaker[0]).toBeCloseTo(2);
  expect(r.perSpeaker[1]).toBeCloseTo(1.5);
  expect(r.silenceSec).toBeCloseTo(0.5);
});

test("empty segments give all silence", () => {
  const r = computeShares([], 10);
  expect(r.speechSec).toBe(0);
  expect(r.silenceSec).toBe(10);
  expect(Object.keys(r.perSpeaker).length).toBe(0);
});

test("silence never goes negative when speech exceeds wall clock", () => {
  const segs = [{ start: 0, end: 12, speaker: 0 }];
  const r = computeShares(segs, 10);
  expect(r.silenceSec).toBe(0);
});
