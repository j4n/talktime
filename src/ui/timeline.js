// Hand-rolled SVG stacked area chart of speech share over time.
// buckets: [{start, speakers: {id: seconds}}] from core/timeline.js.
// Per bucket the stack is normalized to the bucket duration; overlap can
// push the sum past 100%, in which case the stack is scaled down and the
// remainder up to 100% renders as muted silence on top.
export function stackedAreaSvg({
  buckets,
  speakerIds,
  colors,
  silenceColor,
  bucketSec = 30,
  width = 360,
  height = 160,
}) {
  if (buckets.length === 0) {
    return `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg"></svg>`;
  }
  // a single bucket would collapse every polygon to a zero-area line;
  // duplicate it so short sessions render as flat full-width bands
  if (buckets.length === 1) buckets = [buckets[0], buckets[0]];
  const n = buckets.length;
  const xAt = (i) => (i / (n - 1)) * width;

  // fractions[i] = per-speaker share of bucket i, stack-scaled to <= 1
  const fractions = buckets.map((b) => {
    let sum = 0;
    const f = {};
    // dur is absent in sessions stored before it existed; fall back
    const dur = b.dur ?? bucketSec;
    for (const id of speakerIds) {
      f[id] = (b.speakers[id] || 0) / dur;
      sum += f[id];
    }
    if (sum > 1) {
      for (const id of speakerIds) f[id] /= sum;
    }
    return f;
  });

  const layers = [];
  const lower = new Array(n).fill(0);
  for (const id of speakerIds) {
    const upper = lower.map((lo, i) => lo + fractions[i][id]);
    layers.push({ color: colors[id % colors.length], lo: [...lower], hi: [...upper] });
    for (let i = 0; i < n; i++) lower[i] = upper[i];
  }
  layers.push({ color: silenceColor, lo: [...lower], hi: new Array(n).fill(1) });

  const yAt = (frac) => height - frac * height;
  const paths = layers
    .map((L) => {
      const fwd = L.hi.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`);
      const back = L.lo
        .map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`)
        .reverse();
      return `<polygon points="${fwd.join(" ")} ${back.join(" ")}" fill="${L.color}"/>`;
    })
    .join("");
  return (
    `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" ` +
    `xmlns="http://www.w3.org/2000/svg" role="img">${paths}</svg>`
  );
}
