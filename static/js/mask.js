/* Footprint masks: the cells a robot covers at one heading, or while it turns through an interval.
 * Same rule as the C++ code: the rectangle is enlarged by half a cell along both grid axes, a cell counts
 * when that shape reaches into it, and an interval is sampled every quarter of a degree. */
export const L = 0.9, W = 0.5, CELL = 0.1, SIZE = 15, MID = 7;
const HALF = CELL - 1e-9;  // half a cell for the cell itself, half a cell for the enlargement
export const BARE = CELL / 2 - 1e-9;  // without the enlargement: a robot exactly in the middle of its cell

function cover(mask, a, h) {
  const c = Math.cos(a), s = Math.sin(a), ex = (L / 2) * Math.abs(c) + (W / 2) * Math.abs(s), ey = (L / 2) * Math.abs(s) + (W / 2) * Math.abs(c), r = h * (Math.abs(c) + Math.abs(s));
  for (let y = -MID; y <= MID; y++) {
    let lo = 99, hi = -99;
    for (let x = -MID; x <= MID; x++) {
      const X = x * CELL, Y = y * CELL;  // separating axes: cell sides, robot sides
      if (Math.abs(X) > ex + h || Math.abs(Y) > ey + h || Math.abs(X * c + Y * s) > L / 2 + r || Math.abs(-X * s + Y * c) > W / 2 + r) continue;
      lo = Math.min(lo, x); hi = Math.max(hi, x);
    }
    for (let x = lo; x <= hi; x++) mask[(y + MID) * SIZE + x + MID] = 1;
  }
}
/* yaw and width in radians; width 0 = one heading. Returns 15 x 15 zeros and ones, y up. */
export function footprintMask(yaw, width = 0, h = HALF) {
  const m = new Uint8Array(SIZE * SIZE); cover(m, yaw, h);
  if (width) {
    const step = Math.PI / 720, n = Math.floor(width / 2 / step);
    for (let i = 1; i <= n; i++) { cover(m, yaw + i * step, h); cover(m, yaw - i * step, h); }
    cover(m, yaw + width / 2, h); cover(m, yaw - width / 2, h);
  }
  return m;
}
