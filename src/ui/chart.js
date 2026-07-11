// Hand-rolled SVG donut: pure props -> svg string. The center stays empty;
// main.js overlays an HTML tap target (pause/resume + elapsed) there.
export function donutSvg({ slices, size = 320, thickness = 36 }) {
  const r = (size - thickness) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const parts = [];
  let acc = 0;
  for (const s of slices) {
    const frac = Math.max(0, s.frac);
    if (frac <= 0.0005) continue;
    if (frac >= 0.9995) {
      parts.push(
        `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" ` +
          `stroke="${s.color}" stroke-width="${thickness}"/>`,
      );
      acc += frac;
      continue;
    }
    const a0 = acc * 2 * Math.PI - Math.PI / 2;
    const a1 = (acc + frac) * 2 * Math.PI - Math.PI / 2;
    const x0 = cx + r * Math.cos(a0);
    const y0 = cy + r * Math.sin(a0);
    const x1 = cx + r * Math.cos(a1);
    const y1 = cy + r * Math.sin(a1);
    const large = frac > 0.5 ? 1 : 0;
    parts.push(
      `<path d="M ${x0.toFixed(2)} ${y0.toFixed(2)} ` +
        `A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}" ` +
        `fill="none" stroke="${s.color}" stroke-width="${thickness}" ` +
        `stroke-linecap="butt"/>`,
    );
    acc += frac;
  }
  return (
    `<svg viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg" ` +
    `role="img">${parts.join("")}</svg>`
  );
}
