/* Steering a robot by hand through a small scene: a stick gives a direction, the body turns
 * towards it and walks, and it never enters a place or heading that does not fit. */
import { D_YAW, N_YAW, FULL, ROBOT } from "./se2grid.js";

const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a)), clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* The closest place and heading that fits: a pose between two cells can miss both by a hair. */
export function anchor(G, p) {
  const l = G.layer(p.yaw); if (G.fits(G.cellAt(p.x, p.y), l)) return p; let best = null;
  for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) for (let k = -3; k <= 3; k++) {
    const c = G.cellAt(p.x + i * G.res, p.y + j * G.res); if (!G.fits(c, l + k + N_YAW)) continue;
    const [x, y] = G.centre(c), yaw = k ? p.yaw + turn((l + k) * D_YAW - p.yaw) : p.yaw, d = Math.hypot(x - p.x, y - p.y) + 0.3 * Math.abs(yaw - p.yaw); if (!best || d < best.d) best = { x, y, yaw, d };
  }
  return best || p;
}

/* G: the grid; high(x, y): floor height. pose: { x, y, z, yaw, slope }. */
export function createDriver(G, high, { speed = 1.15, spin = 1.7 } = {}) {
  const pose = { x: 0, y: 0, z: 0, yaw: 0, slope: 0 };
  const ok = (x, y, yaw) => G.fits(G.cellAt(x, y), G.layer(yaw));
  const free = (x, y, yaw, d) => { for (let i = 0; i <= 5; i++) if (!ok(x + Math.cos(yaw) * d * i / 5, y + Math.sin(yaw) * d * i / 5, yaw)) return false; return true; };
  function floor(k) {
    const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw), at = (d) => high(pose.x + c * d, pose.y + s * d), f = (at(0.2) + at(0.4)) / 2, b = (at(-0.2) + at(-0.4)) / 2;
    pose.z += ((f + b + at(0)) / 3 - pose.z) * k; pose.slope += (clamp((f - b) / 0.6, -0.8, 0.8) - pose.slope) * k;
  }
  return {
    pose, ok,
    reset(p) { Object.assign(pose, p, { slope: 0 }); pose.z = high(p.x, p.y); floor(1); },
    put(x, y, yaw, dt) { pose.x = x; pose.y = y; pose.yaw = yaw; floor(Math.min(1, dt * 9)); },
    /* (wx, wy): wanted direction in the scene, length 0 to 1. */
    step(dt, wx, wy) {
      const m = Math.min(1, Math.hypot(wx, wy));
      if (!ok(pose.x, pose.y, pose.yaw)) {  // taken over between two cells: step onto the nearest one first
        const a = anchor(G, pose), d = Math.hypot(a.x - pose.x, a.y - pose.y), k = Math.min(1, 0.6 * dt / Math.max(d, 0.02)); pose.x += (a.x - pose.x) * k; pose.y += (a.y - pose.y) * k; pose.yaw += (a.yaw - pose.yaw) * k;
        floor(Math.min(1, dt * 9)); return pose;
      }
      if (m > 0.08) {
        const to = Math.atan2(wy, wx), full = G.mask[G.cellAt(pose.x, pose.y)] === FULL; let head = to, back = false;
        if (Math.abs(turn(to - pose.yaw)) > 1.9 && !full) { back = true; head = to + Math.PI; }                       // no room to turn round: walk backwards
        // help at a doorway: when the way ahead is shut, turn to a heading that is open there, or shift sideways to the opening
        const dir = back ? -1 : 1, n = turn(head - pose.yaw), near = Math.abs(n) < 0.5; let side = 0;
        if (near && !free(pose.x, pose.y, head, 0.3 * dir)) {
          let k = 0; for (const q of [1, -1, 2, -2, 3, -3]) if (free(pose.x, pose.y, head + q * D_YAW, 0.35 * dir)) { k = q; break; }
          if (k) head += k * D_YAW;
          else for (let o = 0.05; o < 0.65 && !side; o += 0.05) for (const q of [1, -1]) if (free(pose.x - Math.sin(head) * o * q, pose.y + Math.cos(head) * o * q, head, 0.4 * dir)) { side = q; break; }
        }
        const err = turn(head - pose.yaw), dyaw = clamp(err * 6, -spin, spin) * dt, turns = ok(pose.x, pose.y, pose.yaw + dyaw);
        if (turns) pose.yaw += dyaw;
        else for (const q of [1, -1]) {  // no room to turn here: first roll on a little, forwards or back
          const x = pose.x + Math.cos(pose.yaw) * q * speed * 0.5 * m * dt, y = pose.y + Math.sin(pose.yaw) * q * speed * 0.5 * m * dt;
          if (free(pose.x, pose.y, pose.yaw, 0.12 * q) && (q === 1 || !this.last)) { pose.x = x; pose.y = y; this.last = q === 1; floor(Math.min(1, dt * 9)); return pose; }
        }
        const v = speed * m * (back ? -0.7 : 1) * (side ? 0.35 : 1) * Math.max(0, Math.cos(err)) ** 1.5 * dt, c = Math.cos(pose.yaw), s = Math.sin(pose.yaw), go = side * 0.4 * m * dt;
        if (side && ok(pose.x - s * go, pose.y + c * go, pose.yaw)) { pose.x -= s * go; pose.y += c * go; }
        const x = pose.x + c * v, y = pose.y + s * v;
        if (ok(x, y, pose.yaw)) { pose.x = x; pose.y = y; } else if (ok(x, pose.y, pose.yaw)) pose.x = x; else if (ok(pose.x, y, pose.yaw)) pose.y = y;
      }
      floor(Math.min(1, dt * 9)); return pose;
    },
  };
}

/* A planned path as timed poses [x, y, z, yaw, seconds], yaw unwrapped. */
export function timed(G, high, from, to) {
  const plan = G.plan(anchor(G, from), anchor(G, to)), way = plan.ok ? plan.stages[2].pts : [], P = [];
  way.forEach((p, i) => {
    const last = P[i - 1]; let yaw = p.l * D_YAW, t = 0;
    if (last) { const d = turn(yaw - last[3]); yaw = last[3] + d; t = last[4] + G.move(p.x - way[i - 1].x, p.y - way[i - 1].y, way[i - 1].l) + Math.abs(d) / ROBOT.omega; }
    P.push([p.x, p.y, high(p.x, p.y), yaw, t]);
  });
  if (P.length > 1) {  // begin where the robot really stands
    const yaw = P[0][3] + turn(from.yaw - P[0][3]), wait = Math.hypot(P[0][0] - from.x, P[0][1] - from.y) / 0.3 + Math.abs(yaw - P[0][3]) / ROBOT.omega;
    if (wait > 1e-3) { P.forEach((p) => { p[4] += wait; }); P.unshift([from.x, from.y, high(from.x, from.y), yaw, 0]); }
  }
  P.forEach((p, i) => { let s = 0, n = 0; for (let k = -2; k <= 2; k++) { const q = P[i + k]; if (q) { s += high(q[0], q[1]); n++; } } p[2] = s / n; });
  return P;
}

/* The hand on the stick while nobody else touches it: goes where the map is still empty.
 * parts: [{ seen }], sees(x, y, part): is it in view from there. */
export function createTour(G, high, driver, parts, sees, pace = 2) {
  let P = null, t = 0, k = 0, want = null, dir = [0, 0];
  function next() {
    const p = driver.pose; let best = null; P = null;
    for (const part of parts) {
      if (part.seen) continue;
      for (let c = 0; c < G.mask.length; c += 3) { if (G.mask[c] !== FULL) continue; const [x, y] = G.centre(c); if (!sees(x, y, part)) continue; const d = Math.hypot(x - p.x, y - p.y); if (!best || d < best.d) best = { d, x, y, part }; }
    }
    if (!best) return false;
    want = best.part; P = timed(G, high, p, { x: best.x, y: best.y, yaw: Math.atan2(best.y - p.y, best.x - p.x) }); t = k = 0;
    if (P.length < 2) { P = null; want.seen = true; }                    // cannot be reached: leave it
    return true;
  }
  return {
    clear() { P = null; want = null; dir = [0, 0]; },
    /* Moves the robot on; returns the direction of the stick, or null when everything is mapped. */
    step(dt) {
      if (!P || want.seen) { if (!next()) return null; if (!P) return [0, 0]; }
      t += dt * pace; while (k < P.length - 2 && P[k + 1][4] <= t) k++;
      const a = P[k], b = P[k + 1], u = clamp((t - a[4]) / (b[4] - a[4] || 1), 0, 1);
      driver.put(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[3] + (b[3] - a[3]) * u, dt);
      const q = P[Math.min(P.length - 1, k + 4)], dx = q[0] - driver.pose.x, dy = q[1] - driver.pose.y, d = Math.hypot(dx, dy); if (d > 0.05) dir = [dx / d, dy / d];
      if (k === P.length - 2 && u >= 1) { want.seen = true; P = null; }
      return dir;
    },
  };
}
