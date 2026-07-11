// Segment post-processing for interruption stats. Thresholds (seconds) are
// tunable; defaults per the project plan, to be refined against real session
// data in v2.
//
// Rules:
// - aborted attempt: a short fragment (<= fragMax) that overlaps another
//   speaker, ends within abortWindow of that speaker's onset, while the other
//   keeps talking >= continueMin past the give-up point. The fragment's time
//   is credited to the continuing speaker and nobody scores an interruption.
// - backchannel: a segment shorter than backchannelMax fully inside another
//   speaker's turn while that turn continues. Speech stays with its speaker,
//   no interruption is scored.
// - interruption made: a segment that starts inside another speaker's turn
//   and outlasts it (takes the floor).
export function analyze(segments, opts = {}) {
  const abortWindow = opts.abortWindow ?? 2.0;
  const continueMin = opts.continueMin ?? 1.5;
  const backchannelMax = opts.backchannelMax ?? 1.0;
  const fragMax = opts.fragMax ?? 2.0;

  const segs = segments
    .map((s) => ({ ...s }))
    .sort((a, b) => a.start - b.start || a.end - b.end);

  // pass 1: reattribute aborted attempts
  for (const a of segs) {
    if (a.end - a.start > fragMax) continue;
    for (const b of segs) {
      if (b === a || b.speaker === a.speaker) continue;
      const overlaps = a.start < b.end && b.start < a.end;
      if (!overlaps) continue;
      if (a.end <= b.start + abortWindow && b.end >= a.end + continueMin) {
        a.speaker = b.speaker;
        a.reattributed = true;
        break;
      }
    }
  }

  // pass 2: count interruptions on the adjusted segments
  const counts = {};
  for (const x of segs) {
    if (x.reattributed) continue;
    for (const y of segs) {
      if (y === x || y.speaker === x.speaker) continue;
      const startsInside = x.start > y.start && x.start < y.end;
      if (!startsInside) continue;
      const backchannel = x.end <= y.end && x.end - x.start < backchannelMax;
      if (backchannel) continue;
      if (x.end > y.end) counts[x.speaker] = (counts[x.speaker] || 0) + 1;
    }
  }

  return { counts, segments: segs };
}
