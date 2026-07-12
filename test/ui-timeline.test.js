import { test, expect } from "bun:test";
import { stackedAreaSvg } from "../src/ui/timeline.js";

const args = {
  speakerIds: [0, 1],
  colors: ["#e69f00", "#56b4e9"],
  silenceColor: "#3a3f47",
  bucketSec: 30,
  width: 360,
  height: 160,
};

function polygonPointCounts(svg) {
  return [...svg.matchAll(/points="([^"]*)"/g)].map(
    (m) => m[1].trim().split(/\s+/).length,
  );
}

test("single bucket renders full-width bands, not degenerate polygons", () => {
  const svg = stackedAreaSvg({
    ...args,
    buckets: [{ start: 0, speakers: { 0: 10, 1: 5 } }],
  });
  const counts = polygonPointCounts(svg);
  expect(counts.length).toBe(3); // two speakers + silence
  for (const c of counts) {
    expect(c).toBeGreaterThanOrEqual(4); // area needs >= 3 distinct points
  }
  // bands must span the full width
  expect(svg).toContain("0.0,");
  expect(svg).toContain("360.0,");
});

test("empty buckets produce an empty svg", () => {
  const svg = stackedAreaSvg({ ...args, buckets: [] });
  expect(svg).not.toContain("polygon");
});

test("partial bucket normalizes against its own duration, not bucketSec", () => {
  // 4 s session fully spoken: the speaker band must fill the chart
  // (hi = 1 -> y = 0), not read as 4/30 speech
  const svg = stackedAreaSvg({
    ...args,
    buckets: [{ start: 0, dur: 4, speakers: { 0: 4 } }],
  });
  const speakerPoints = /points="([^"]*)"/.exec(svg)[1];
  expect(speakerPoints).toContain(",0.0");
});

test("two buckets still render one polygon per layer", () => {
  const svg = stackedAreaSvg({
    ...args,
    buckets: [
      { start: 0, speakers: { 0: 10 } },
      { start: 30, speakers: { 1: 5 } },
    ],
  });
  expect(polygonPointCounts(svg).length).toBe(3);
});
