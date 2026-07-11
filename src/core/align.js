// Windowed mode: the engine re-diarizes only the tail, so its labels are
// window-local. Map them to global ids by maximizing overlap-region agreement
// over all injective assignments (k <= 5, brute force is fine). Window labels
// with no overlap evidence get fresh global ids.
export function alignLabels(globalSegs, windowSegs, overlapStart, overlapEnd) {
  const windowLabels = uniqueLabels(windowSegs);
  const globalLabels = uniqueLabels(globalSegs);

  // agreement[w][g] = seconds of intersection inside the overlap region
  const agreement = new Map();
  for (const w of windowLabels) agreement.set(w, new Map());
  for (const ws of windowSegs) {
    const wa = Math.max(ws.start, overlapStart);
    const wb = Math.min(ws.end, overlapEnd);
    if (wb <= wa) continue;
    for (const gs of globalSegs) {
      if (gs.speaker === undefined) continue;
      const a = Math.max(wa, gs.start);
      const b = Math.min(wb, gs.end);
      if (b <= a) continue;
      const row = agreement.get(ws.speaker);
      row.set(gs.speaker, (row.get(gs.speaker) || 0) + (b - a));
    }
  }

  // brute-force best injective assignment window label -> global label
  let best = { score: -1, assign: new Map() };
  const search = (i, usedGlobals, assign, score) => {
    if (i === windowLabels.length) {
      if (score > best.score) best = { score, assign: new Map(assign) };
      return;
    }
    const w = windowLabels[i];
    search(i + 1, usedGlobals, assign, score); // leave w unassigned
    for (const [g, sec] of agreement.get(w)) {
      if (sec <= 0 || usedGlobals.has(g)) continue;
      usedGlobals.add(g);
      assign.set(w, g);
      search(i + 1, usedGlobals, assign, score + sec);
      assign.delete(w);
      usedGlobals.delete(g);
    }
  };
  search(0, new Set(), new Map(), 0);

  let nextId = globalLabels.length ? Math.max(...globalLabels) + 1 : 0;
  const map = {};
  for (const w of windowLabels) {
    map[w] = best.assign.has(w) ? best.assign.get(w) : nextId++;
  }
  return map;
}

function uniqueLabels(segments) {
  return [...new Set(segments.map((s) => s.speaker))].sort((a, b) => a - b);
}
