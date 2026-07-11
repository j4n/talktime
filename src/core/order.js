// Raw engine labels are arbitrary cluster indices that can flip between
// re-runs. Stable ids are assigned by first-speech time: the first voice
// heard is always Speaker 1 (id 0), and so on.
export function orderByFirstSpeech(segments) {
  const firstSeen = new Map();
  for (const s of segments) {
    const cur = firstSeen.get(s.speaker);
    if (cur === undefined || s.start < cur) firstSeen.set(s.speaker, s.start);
  }
  const map = {};
  [...firstSeen.entries()]
    .sort((a, b) => a[1] - b[1])
    .forEach(([label], i) => {
      map[label] = i;
    });
  return map;
}

export function relabel(segments, map) {
  return segments.map((s) => ({ ...s, speaker: map[s.speaker] }));
}
