import { test, expect } from "bun:test";
import { analyze } from "../src/core/interruptions.js";

test("successful interruption: starts inside other's turn and takes the floor", () => {
  const segs = [
    { start: 0, end: 10, speaker: 0 },
    { start: 8, end: 15, speaker: 1 },
  ];
  const r = analyze(segs);
  expect(r.counts[1]).toBe(1);
  expect(r.counts[0] || 0).toBe(0);
});

test("backchannel (short, fully inside, other continues) is not an interruption", () => {
  const segs = [
    { start: 0, end: 10, speaker: 0 },
    { start: 4, end: 4.5, speaker: 1 },
  ];
  const r = analyze(segs);
  expect(r.counts[1] || 0).toBe(0);
  // backchannel speech still belongs to speaker 1
  expect(r.segments.find((s) => s.start === 4).speaker).toBe(1);
});

test("aborted attempt is reattributed to the continuing speaker", () => {
  // A tries to start, gives up 1.8s in; B started 0.5s after A and keeps going
  const segs = [
    { start: 0, end: 1.8, speaker: 0 },
    { start: 0.5, end: 10, speaker: 1 },
  ];
  const r = analyze(segs);
  const frag = r.segments.find((s) => s.end === 1.8);
  expect(frag.speaker).toBe(1);
  // an aborted attempt is not an interruption by either side
  expect(r.counts[0] || 0).toBe(0);
  expect(r.counts[1] || 0).toBe(0);
});

test("long fragment is not treated as aborted attempt", () => {
  const segs = [
    { start: 0, end: 5, speaker: 0 },
    { start: 0.5, end: 10, speaker: 1 },
  ];
  const r = analyze(segs);
  expect(r.segments.find((s) => s.end === 5).speaker).toBe(0);
});

test("repeated interruptions of the same speaker each count", () => {
  const segs = [
    { start: 0, end: 5, speaker: 0 },
    { start: 4, end: 7, speaker: 1 },
    { start: 6, end: 12, speaker: 0 },
    { start: 11, end: 15, speaker: 1 },
  ];
  const r = analyze(segs);
  expect(r.counts[1]).toBe(2);
  // speaker 0 restarting after being interrupted starts inside 1's turn too
  expect(r.counts[0]).toBe(1);
});

test("thresholds are tunable", () => {
  const segs = [
    { start: 0, end: 3, speaker: 0 },
    { start: 0.5, end: 10, speaker: 1 },
  ];
  // with a larger fragment window the 3s attempt is reattributed
  const r = analyze(segs, { abortWindow: 3, fragMax: 3.5, continueMin: 1.5, backchannelMax: 1 });
  expect(r.segments.find((s) => s.end === 3).speaker).toBe(1);
});

test("non-overlapping turns produce no interruptions", () => {
  const segs = [
    { start: 0, end: 4, speaker: 0 },
    { start: 5, end: 9, speaker: 1 },
  ];
  const r = analyze(segs);
  expect(Object.values(r.counts).reduce((a, b) => a + b, 0)).toBe(0);
});
