// Per-bucket speech seconds per speaker, for the stacked area view.
export function bucketize(segments, totalSec, bucketSec = 30) {
  const n = Math.max(1, Math.ceil(totalSec / bucketSec));
  const buckets = [];
  for (let i = 0; i < n; i++) {
    buckets.push({ start: i * bucketSec, speakers: {} });
  }
  for (const s of segments) {
    const first = Math.max(0, Math.floor(s.start / bucketSec));
    const last = Math.min(n - 1, Math.floor((s.end - 1e-9) / bucketSec));
    for (let i = first; i <= last; i++) {
      const a = Math.max(s.start, i * bucketSec);
      const b = Math.min(s.end, (i + 1) * bucketSec);
      if (b <= a) continue;
      const sp = buckets[i].speakers;
      sp[s.speaker] = (sp[s.speaker] || 0) + (b - a);
    }
  }
  return buckets;
}

// Windowed mode: buckets fully inside the frozen prefix keep their rows;
// fresh buckets only contribute at or after the freeze point.
export function mergeTimeline(prefixBuckets, freshBuckets, freezeSec) {
  const kept = prefixBuckets.filter((b) => b.start < freezeSec);
  const appended = freshBuckets.filter((b) => b.start >= freezeSec);
  return [...kept, ...appended];
}
