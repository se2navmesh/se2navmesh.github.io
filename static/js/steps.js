/* Footsteps for a walk that is known in advance.
 *
 * A foot is fixed in the world from touchdown to lift-off, then swings to its
 * next foothold. Feet depend only on the distance g, so a walk can be scrubbed.
 *   legs          [{ x, y, phase }], hip position in the body frame; legs with
 *                 the same phase step together (0 or 0.5)
 *   length, lift  body length and swing height, metres
 *   total         length of the walk, in gait metres
 *   frame(g)      body pose there: { x, y, z, yaw, slope }
 *   ground(x,y,z) floor height at x, y, near height z
 * Returns at(g) -> { body, feet: [{ x, y, z, yaw, air }] } in world coordinates, z on
 * the ground and air above it. */
/* Gait metres for a move of d metres at angle off to the heading, with a turn:
 * sidesteps and turns take extra steps. */
export const gaitLength = (d, off, turn, length) => d * Math.hypot(Math.cos(off), 1.4 * Math.sin(off)) + 0.95 * length * Math.abs(turn);

export function planFeet({ legs, length, lift, total, frame, ground }) {
  const CYCLE = length * 0.9, DUTY = 0.6;
  // phase u over distance g: half-length strides at both ends, and a phase at
  // the end that is a multiple of 1/2, so the walk starts and ends on four feet
  const end = Math.max(1, Math.round((total / CYCLE + 0.5) * 2) / 2), n = Math.ceil(end * 40), dist = [0];
  const pace = (u) => 0.5 + 0.5 * Math.min(1, u, end - u);
  for (let i = 1; i <= n; i++) dist.push(dist[i - 1] + pace(((i - 0.5) / n) * end));
  const unit = total / dist[n];
  const distAt = (u) => { const q = Math.max(0, Math.min(n, (u / end) * n)), i = Math.min(n - 1, Math.floor(q)); return (dist[i] + (dist[i + 1] - dist[i]) * (q - i)) * unit; };
  const phaseAt = (g) => {
    if (!(unit > 0)) return 0;
    const q = Math.max(0, Math.min(dist[n], g / unit)); let lo = 0, hi = n;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (dist[m] <= q) lo = m; else hi = m; }
    return ((lo + (q - dist[lo]) / (dist[hi] - dist[lo])) / n) * end;
  };
  const holds = new Map();
  function hold(i, k) {  // foothold of leg i in its k-th stance: under the hip at mid-stance
    const key = k * legs.length + i; let h = holds.get(key);
    if (!h) {
      const leg = legs[i], a = k - leg.phase, b = a + DUTY, f = frame(distAt(a <= 1e-6 ? 0 : b >= end - 1e-6 ? end : (a + b) / 2));
      const c = Math.cos(f.yaw), s = Math.sin(f.yaw);
      h = { x: f.x + leg.x * c - leg.y * s, y: f.y + leg.x * s + leg.y * c, z: 0, yaw: f.yaw };
      h.z = ground(h.x, h.y, f.z + f.slope * leg.x);
      holds.set(key, h);
    }
    return h;
  }
  return function at(g) {
    const u = phaseAt(g), body = frame(Math.max(0, Math.min(total, g)));
    const feet = legs.map((leg, i) => {
      const ph = u + leg.phase, k = Math.floor(ph + 1e-9), q = (ph - k - DUTY) / (1 - DUTY), a = hold(i, k);
      if (q <= 0) return { x: a.x, y: a.y, z: a.z, yaw: a.yaw, air: 0 };
      const b = hold(i, k + 1), e = q * q * (3 - 2 * q), step = Math.hypot(b.x - a.x, b.y - a.y);
      return { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e, z: a.z + (b.z - a.z) * e,
        yaw: a.yaw + Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)) * e,
        air: Math.sin(q * Math.PI) * (lift * Math.min(1, step / (length * 0.2)) + 0.6 * Math.abs(b.z - a.z)) };
    });
    return { body, feet };
  };
}
