/* Footprint masks: the cells a robot covers at one heading, or while it turns through an interval.
 * Same rule as the C++ code: a cell counts when the rectangle touches it, rows are filled, and an
 * interval is sampled finely enough that no corner moves more than one cell between samples. */
export const L = 0.93, W = 0.53, CELL = 0.1, SIZE = 15, MID = 7;
const RAD = Math.hypot(L, W) / 2, HALF = CELL / 2 + 0.005;

function cover(mask, a) {
  const c = Math.cos(a), s = Math.sin(a), ex = (L / 2) * Math.abs(c) + (W / 2) * Math.abs(s), ey = (L / 2) * Math.abs(s) + (W / 2) * Math.abs(c), r = HALF * (Math.abs(c) + Math.abs(s));
  for (let y = -MID; y <= MID; y++) {
    let lo = 99, hi = -99;
    for (let x = -MID; x <= MID; x++) {
      const X = x * CELL, Y = y * CELL;  // separating axes: cell sides, robot sides
      if (Math.abs(X) > ex + HALF || Math.abs(Y) > ey + HALF || Math.abs(X * c + Y * s) > L / 2 + r || Math.abs(-X * s + Y * c) > W / 2 + r) continue;
      lo = Math.min(lo, x); hi = Math.max(hi, x);
    }
    for (let x = lo; x <= hi; x++) mask[(y + MID) * SIZE + x + MID] = 1;
  }
}
/* yaw and width in radians; width 0 = one heading. Returns 15 x 15 zeros and ones, y up. */
export function footprintMask(yaw, width = 0) {
  const m = new Uint8Array(SIZE * SIZE); cover(m, yaw);
  if (width) {
    const step = CELL / RAD, n = Math.floor(width / 2 / step);
    for (let i = 1; i <= n; i++) { cover(m, yaw + i * step); cover(m, yaw - i * step); }
    cover(m, yaw + width / 2); cover(m, yaw - width / 2);
  }
  return m;
}
