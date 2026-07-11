import { test, expect } from "bun:test";
import { downsample } from "../src/audio/downsample.js";

test("48k -> 16k yields one third the samples", () => {
  const input = new Float32Array(48000);
  const out = downsample(input, 48000, 16000);
  expect(out.length).toBe(16000);
});

test("44.1k -> 16k yields rounded ratio length", () => {
  const input = new Float32Array(44100);
  const out = downsample(input, 44100, 16000);
  expect(out.length).toBe(16000);
});

test("equal rates returns same samples", () => {
  const input = Float32Array.from([0.1, -0.2, 0.3]);
  const out = downsample(input, 16000, 16000);
  expect(Array.from(out)).toEqual([0.1 - 0, -0.2 - 0, 0.3 - 0].map((v) => Math.fround(v)));
});

test("sine wave survives resampling with low error", () => {
  const from = 48000;
  const to = 16000;
  const freq = 440;
  const seconds = 0.5;
  const input = new Float32Array(from * seconds);
  for (let i = 0; i < input.length; i++) {
    input[i] = Math.sin((2 * Math.PI * freq * i) / from);
  }
  const out = downsample(input, from, to);
  let err = 0;
  for (let i = 0; i < out.length; i++) {
    const expected = Math.sin((2 * Math.PI * freq * i) / to);
    err += (out[i] - expected) ** 2;
  }
  const rmse = Math.sqrt(err / out.length);
  expect(rmse).toBeLessThan(0.01);
});
