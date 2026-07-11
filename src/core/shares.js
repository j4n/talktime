// segments: [{start, end, speaker}] (seconds). totalSec: wall clock speech-
// window length (paused time already excluded upstream).
//
// Canonical share semantics:
// - per-speaker time = union of that speaker's segments, with same-speaker
//   gaps shorter than gapMerge merged in (pyannote-style min_duration_off).
// - overlap counts for every speaker involved (no splitting).
// - silence = wall clock minus union of all (merged) speech, floored at 0.
export function computeShares(segments, totalSec, opts = {}) {
  const gapMerge = opts.gapMerge ?? 0.8;

  const bySpeaker = new Map();
  for (const s of segments) {
    if (!bySpeaker.has(s.speaker)) bySpeaker.set(s.speaker, []);
    bySpeaker.get(s.speaker).push([s.start, s.end]);
  }

  const perSpeaker = {};
  const allMerged = [];
  for (const [speaker, ivs] of bySpeaker) {
    const merged = mergeIntervals(ivs, gapMerge);
    perSpeaker[speaker] = merged.reduce((sum, [a, b]) => sum + (b - a), 0);
    allMerged.push(...merged);
  }

  const speechSec = mergeIntervals(allMerged, 0).reduce(
    (sum, [a, b]) => sum + (b - a),
    0,
  );
  const silenceSec = Math.max(0, totalSec - speechSec);
  return { perSpeaker, speechSec, silenceSec };
}

function mergeIntervals(intervals, maxGap) {
  if (intervals.length === 0) return [];
  const sorted = intervals.slice().sort((a, b) => a[0] - b[0]);
  const out = [sorted[0].slice()];
  for (let i = 1; i < sorted.length; i++) {
    const [start, end] = sorted[i];
    const last = out[out.length - 1];
    if (start - last[1] < maxGap || start <= last[1]) {
      last[1] = Math.max(last[1], end);
    } else {
      out.push([start, end]);
    }
  }
  return out;
}
