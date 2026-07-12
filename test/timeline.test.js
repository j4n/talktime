import { test, expect } from "bun:test";
import { bucketize, mergeTimeline } from "../src/core/timeline.js";

test("segments land in their buckets", () => {
  const segs = [
    { start: 0, end: 10, speaker: 0 },
    { start: 35, end: 40, speaker: 1 },
  ];
  const buckets = bucketize(segs, 60, 30);
  expect(buckets.length).toBe(2);
  expect(buckets[0].start).toBe(0);
  expect(buckets[0].speakers[0]).toBeCloseTo(10);
  expect(buckets[0].speakers[1] || 0).toBe(0);
  expect(buckets[1].start).toBe(30);
  expect(buckets[1].speakers[1]).toBeCloseTo(5);
});

test("segment spanning a bucket boundary is split", () => {
  const segs = [{ start: 25, end: 40, speaker: 0 }];
  const buckets = bucketize(segs, 60, 30);
  expect(buckets[0].speakers[0]).toBeCloseTo(5);
  expect(buckets[1].speakers[0]).toBeCloseTo(10);
});

test("last partial bucket is included", () => {
  const segs = [{ start: 65, end: 70, speaker: 0 }];
  const buckets = bucketize(segs, 70, 30);
  expect(buckets.length).toBe(3);
  expect(buckets[2].start).toBe(60);
  expect(buckets[2].speakers[0]).toBeCloseTo(5);
});

test("buckets carry their real duration", () => {
  const buckets = bucketize([], 70, 30);
  expect(buckets.map((b) => b.dur)).toEqual([30, 30, 10]);
});

test("zero-length session still gets a usable bucket duration", () => {
  const buckets = bucketize([], 0, 30);
  expect(buckets.length).toBe(1);
  expect(buckets[0].dur).toBe(30);
});

test("mergeTimeline keeps frozen prefix buckets intact", () => {
  const prefix = [
    { start: 0, speakers: { 0: 20, 1: 5 } },
    { start: 30, speakers: { 0: 10, 1: 15 } },
  ];
  const fresh = [
    { start: 30, speakers: { 0: 999, 1: 999 } }, // overlaps frozen region: ignored
    { start: 60, speakers: { 0: 8, 1: 2 } },
  ];
  const merged = mergeTimeline(prefix, fresh, 60);
  expect(merged.length).toBe(3);
  expect(merged[0].speakers[0]).toBe(20);
  expect(merged[1].speakers[1]).toBe(15);
  expect(merged[2].speakers[0]).toBe(8);
});
