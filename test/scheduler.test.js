import { test, expect } from "bun:test";
import { nextInterval, chooseMode } from "../src/engine/scheduler.js";

test("interval is twice the last run duration", () => {
  expect(nextInterval(20)).toBe(40);
});

test("interval clamps to minimum 10s", () => {
  expect(nextInterval(1)).toBe(10);
  expect(nextInterval(0)).toBe(10);
});

test("interval clamps to maximum 120s", () => {
  expect(nextInterval(90)).toBe(120);
});

test("full mode for short audio and fast runs", () => {
  expect(chooseMode(60, 5)).toBe("full");
});

test("window mode when a run exceeds the run limit", () => {
  expect(chooseMode(300, 61)).toBe("window");
});

test("window mode when audio exceeds the audio limit", () => {
  expect(chooseMode(901, 5)).toBe("window");
});

test("limits are configurable", () => {
  expect(chooseMode(50, 5, { runLimit: 4, audioLimit: 900 })).toBe("window");
  expect(chooseMode(50, 5, { runLimit: 60, audioLimit: 40 })).toBe("window");
});
