/* Lets a quadruped walk along timed poses [x, y, z, yaw, seconds], yaw unwrapped. */
import { planSteps } from "./robot.js";
import { gaitLength } from "./steps.js";
import { clamp } from "./ui.js";

export function walkAlong(quad, P, ground = (x, y, z) => z) {
  const n = P.length, gait = [0];
  for (let i = 1; i < n; i++) {
    const a = P[i - 1], b = P[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    gait.push(gait[i - 1] + gaitLength(Math.hypot(d, b[2] - a[2]), d > 1e-3 ? Math.atan2(b[1] - a[1], b[0] - a[0]) - a[3] : 0, b[3] - a[3], quad.size.length));
  }
  const mix = (i, u) => {
    const a = P[i], b = P[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy), m = (k) => a[k] + (b[k] - a[k]) * u;
    return { x: m(0), y: m(1), z: m(2), yaw: m(3), slope: d > 0.03 ? clamp((b[2] - a[2]) / d, -0.8, 0.8) * Math.cos(Math.atan2(dy, dx) - a[3]) : 0 };
  };
  const find = (of, v) => { let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (of(m) <= v) lo = m; else hi = m; } const w = of(hi) - of(lo); return [lo, w > 0 ? clamp((v - of(lo)) / w, 0, 1) : 0]; };
  const walk = planSteps(quad, { total: gait[n - 1], frame: (g) => mix(...find((i) => gait[i], g)), ground });
  /* Places the robot at a time; returns the index of the last pose passed. */
  return (time) => { const [i, u] = find((q) => P[q][4], time); walk(gait[i] + (gait[Math.min(n - 1, i + 1)] - gait[i]) * u); return i; };
}
