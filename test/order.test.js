import { test, expect } from "bun:test";
import { orderByFirstSpeech, relabel } from "../src/core/order.js";

test("labels are assigned by first speech time", () => {
  const segs = [
    { start: 5, end: 8, speaker: 2 },
    { start: 0, end: 3, speaker: 7 },
    { start: 10, end: 12, speaker: 1 },
  ];
  const map = orderByFirstSpeech(segs);
  expect(map[7]).toBe(0);
  expect(map[2]).toBe(1);
  expect(map[1]).toBe(2);
});

test("relabel applies the mapping to segments", () => {
  const segs = [
    { start: 5, end: 8, speaker: 2 },
    { start: 0, end: 3, speaker: 7 },
  ];
  const out = relabel(segs, orderByFirstSpeech(segs));
  expect(out.find((s) => s.start === 0).speaker).toBe(0);
  expect(out.find((s) => s.start === 5).speaker).toBe(1);
});

test("stable across re-runs with permuted raw labels", () => {
  const runA = [
    { start: 0, end: 3, speaker: 0 },
    { start: 4, end: 6, speaker: 1 },
  ];
  const runB = [
    { start: 0, end: 3.2, speaker: 1 },
    { start: 4, end: 6.5, speaker: 0 },
  ];
  const a = relabel(runA, orderByFirstSpeech(runA));
  const b = relabel(runB, orderByFirstSpeech(runB));
  expect(a[0].speaker).toBe(b[0].speaker);
  expect(a[1].speaker).toBe(b[1].speaker);
});

test("empty input gives empty mapping", () => {
  expect(Object.keys(orderByFirstSpeech([])).length).toBe(0);
});
