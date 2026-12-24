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

/* Footsteps for a walk that is steered live. The rhythm is the same, but the next foothold is
 * predicted from the present motion. When the body stops, the feet step under the hips and rest.
 *   reset(f)     stand at body pose f = { x, y, z, yaw }
 *   step(dt, f)  -> feet [{ x, y, z, yaw, air }] for the new body pose */
export function freeFeet({ legs, length, lift, ground }) {
  const CYCLE = length * 0.9, DUTY = 0.6, turn = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  let u = 0, rest = 0, last = null, feet = [], v = { x: 0, y: 0, yaw: 0 };
  const under = (leg, f) => { const c = Math.cos(f.yaw), s = Math.sin(f.yaw), x = f.x + leg.x * c - leg.y * s, y = f.y + leg.x * s + leg.y * c; return { x, y, z: ground(x, y, f.z), yaw: f.yaw }; };
  return {
    reset(f) { u = rest = 0; last = { ...f }; v = { x: 0, y: 0, yaw: 0 }; feet = legs.map((leg) => ({ ...under(leg, f), air: 0, from: null })); return feet; },
    step(dt, f) {
      const dx = f.x - last.x, dy = f.y - last.y, dyaw = turn(f.yaw - last.yaw), d = Math.hypot(dx, dy), g = gaitLength(d, d > 1e-6 ? Math.atan2(dy, dx) - last.yaw : 0, dyaw, length);
      last = { ...f };
      let du = Math.min(0.12, g / CYCLE);
      if (g > 1e-5) { rest = 1; const k = Math.min(1, dt * 12), n = g / CYCLE; v.x += (dx / n - v.x) * k; v.y += (dy / n - v.y) * k; v.yaw += (dyaw / n - v.yaw) * k; }
      else { v = { x: 0, y: 0, yaw: 0 }; if (rest > 0 || feet.some((p) => p.from)) { du = dt * 1.6; rest -= du; } }
      u += du;
      feet.forEach((p, i) => {
        const leg = legs[i], r = (u + leg.phase) % 1, q = (r - DUTY) / (1 - DUTY);
        if (q <= 0 && !p.from) return;                                   // on the ground: it does not move
        if (!p.from) p.from = { x: p.x, y: p.y, z: p.z, yaw: p.yaw };
        const done = q <= 0, w = done ? 1 : q, ahead = (1 - w) * (1 - DUTY) + DUTY / 2, a = p.from;
        const b = under(leg, { x: f.x + v.x * ahead, y: f.y + v.y * ahead, z: f.z, yaw: f.yaw + v.yaw * ahead }), e = w * w * (3 - 2 * w);
        const h = under(leg, f), far = Math.hypot(b.x - h.x, b.y - h.y), cap = length * 0.28; if (far > cap) { b.x = h.x + (b.x - h.x) * cap / far; b.y = h.y + (b.y - h.y) * cap / far; }
        p.x = a.x + (b.x - a.x) * e; p.y = a.y + (b.y - a.y) * e; p.z = a.z + (b.z - a.z) * e; p.yaw = a.yaw + turn(b.yaw - a.yaw) * e;
        p.air = done ? 0 : Math.sin(w * Math.PI) * (lift * Math.min(1, Math.hypot(b.x - a.x, b.y - a.y) / (length * 0.2) + 0.25) + 0.6 * Math.abs(b.z - a.z));
        if (done) p.from = null;
      });
      return feet;
    },
  };
}
