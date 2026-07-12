// Adaptive re-run pacing: next interval is twice the cost of the last run so
// analysis never eats more than ~half the CPU, clamped to [10, 60] s.
// With multi-thread live runs (numThreads >= 2) RTF stays well under 1 on
// modern devices, so the ceiling mostly matters as a slow-device safety net.
export function nextInterval(lastRunDurationSec, opts = {}) {
  const min = opts.min ?? 10;
  const max = opts.max ?? 60;
  return Math.min(max, Math.max(min, lastRunDurationSec * 2));
}

// Full re-runs until either the runs get slow or the audio gets long; then
// switch to windowed mode (frozen prefix + re-diarized tail).
export function chooseMode(audioSec, lastRunDurationSec, opts = {}) {
  const runLimit = opts.runLimit ?? 60;
  const audioLimit = opts.audioLimit ?? 900;
  return lastRunDurationSec > runLimit || audioSec > audioLimit
    ? "window"
    : "full";
}
