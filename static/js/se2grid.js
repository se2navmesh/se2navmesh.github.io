/* A small SE(2) NavMesh in 2D, for the drawing board.
 *
 * Same ideas as the paper, reduced to a flat grid:
 *   - continuous-yaw footprint masks, 40 headings (20 masks, the footprint is
 *     symmetric under a half turn);
 *   - each cell stores the set of headings that fit: all = safe, some = restricted;
 *   - only the tiles touched by an edit are rebuilt;
 *   - planning: A*, string pulling, then heading refinement along the straight path.
 * It is an illustration, not the C++ implementation behind the paper's numbers. */
import { footprintMask, CELL, SIZE, MID } from "./mask.js";
export const ROBOT = { length: 0.9, width: 0.5, vLong: 0.5, vLat: 0.1, omega: 0.5 };
export const N_YAW = 40, N_HALF = 20, D_YAW = (2 * Math.PI) / N_YAW;
export const FULL = (1 << N_HALF) - 1;
const TILE = 16;

export class SE2Grid {
  constructor(w = 96, h = 60, res = 0.1) {
    Object.assign(this, { w, h, res, tile: TILE });
    this.occ = new Uint8Array(w * h);
    this.mask = new Uint32Array(w * h);  // feasible headings, one bit per half-turn layer
    this.disc = new Uint8Array(w * h);   // 1 = the circumscribed disc fits
    this.tw = Math.ceil(w / TILE); this.th = Math.ceil(h / TILE);
    this.buildMasks();
    const n = w * h * N_YAW;
    this.g = new Float32Array(n); this.from = new Int32Array(n); this.stamp = new Uint32Array(n);
    this.closed = new Uint32Array(n); this.round = 0;
  }

  buildMasks() {
    /* Every cell the robot can touch while its center is anywhere in the middle cell and its heading
     * anywhere in the layer: the same masks as in the paper (mask.js), so a free cell is free of contact. */
    const { res } = this, R = Math.hypot(ROBOT.length, ROBOT.width) / 2, k = MID;
    if (Math.abs(res - CELL) > 1e-9) throw new Error("the masks are made for cells of " + CELL + " m");
    this.reach = k; this.masks = [];
    for (let i = 0; i < N_HALF; i++) {
      const m = [], on = footprintMask(i * D_YAW, D_YAW);
      for (let y = -k; y <= k; y++) for (let x = -k; x <= k; x++) if (on[(y + MID) * SIZE + x + MID]) m.push(x, y);
      // far cells first: they collide earliest
      const pairs = []; for (let j = 0; j < m.length; j += 2) pairs.push([m[j], m[j + 1]]);
      pairs.sort((a, b) => (b[0] ** 2 + b[1] ** 2) - (a[0] ** 2 + a[1] ** 2));
      this.masks.push(Int8Array.from(pairs.flat()));
    }
    const d = [];
    for (let y = -k; y <= k; y++) for (let x = -k; x <= k; x++) if (Math.hypot(Math.max(0, Math.abs(x) - 1), Math.max(0, Math.abs(y) - 1)) * res < R - 1e-9) d.push(x, y);
    this.discMask = Int8Array.from(d);
  }

  blocked(x, y) { return x < 0 || y < 0 || x >= this.w || y >= this.h || this.occ[y * this.w + x] === 1; }

  hits(m, x, y) {
    for (let j = 0; j < m.length; j += 2) if (this.blocked(x + m[j], y + m[j + 1])) return true;
    return false;
  }

  rebuildTile(t) {
    const tx = (t % this.tw) * TILE, ty = Math.floor(t / this.tw) * TILE;
    for (let y = ty; y < Math.min(this.h, ty + TILE); y++) for (let x = tx; x < Math.min(this.w, tx + TILE); x++) {
      const c = y * this.w + x;
      let bits = 0;
      if (!this.occ[c]) for (let i = 0; i < N_HALF; i++) if (!this.hits(this.masks[i], x, y)) bits |= 1 << i;
      this.mask[c] = bits;
      this.disc[c] = bits === FULL && !this.hits(this.discMask, x, y) ? 1 : 0;
    }
  }

  rebuildAll() { for (let t = 0; t < this.tw * this.th; t++) this.rebuildTile(t); }

  /* Tiles whose cells can see the changed cell box [x0..x1] x [y0..y1]. */
  tilesFor(x0, y0, x1, y1) {
    const k = this.reach, out = [];
    const a = Math.max(0, Math.floor((x0 - k) / TILE)), b = Math.min(this.tw - 1, Math.floor((x1 + k) / TILE));
    const c = Math.max(0, Math.floor((y0 - k) / TILE)), d = Math.min(this.th - 1, Math.floor((y1 + k) / TILE));
    for (let y = c; y <= d; y++) for (let x = a; x <= b; x++) out.push(y * this.tw + x);
    return out;
  }

  cellAt(x, y) {
    const cx = Math.floor(x / this.res), cy = Math.floor(y / this.res);
    return cx < 0 || cy < 0 || cx >= this.w || cy >= this.h ? -1 : cy * this.w + cx;
  }
  centre(c) { return [(c % this.w + 0.5) * this.res, (Math.floor(c / this.w) + 0.5) * this.res]; }
  layer(yaw) { return ((Math.round(yaw / D_YAW) % N_YAW) + N_YAW) % N_YAW; }
  fits(c, l, classic) { return c >= 0 && (classic ? this.disc[c] === 1 : ((this.mask[c] >> (l % N_HALF)) & 1) === 1); }

  /* The masks are swept over the whole channel, so any heading within half a
   * step of layer l is allowed: face the motion as well as the channel permits. */
  heading(dx, dy, l) {
    const base = l * D_YAW, th = Math.atan2(dy, dx);
    let d = (th - base) % Math.PI;
    if (d > Math.PI / 2) d -= Math.PI; else if (d < -Math.PI / 2) d += Math.PI;
    return base + Math.max(-D_YAW / 2, Math.min(D_YAW / 2, d));
  }

  move(dx, dy, l) {  // seconds to translate by (dx, dy) in channel l
    if (!dx && !dy) return 0;
    const a = this.heading(dx, dy, l), c = Math.cos(a), s = Math.sin(a);
    return Math.abs(dx * c + dy * s) / ROBOT.vLong + Math.abs(-dx * s + dy * c) / ROBOT.vLat;
  }

  /* start, goal: {x, y, yaw}. Returns {ok, reason, stages:[{pts, cost, len}]}. */
  plan(start, goal, classic = false) {
    const cs = this.cellAt(start.x, start.y), cg = this.cellAt(goal.x, goal.y);
    const ls = this.layer(start.yaw), lg = this.layer(goal.yaw);
    if (!this.fits(cs, ls, classic)) return { ok: false, reason: "start" };
    if (!this.fits(cg, lg, classic)) return { ok: false, reason: "goal" };
    const cells = this.astar(cs, ls, cg, lg, classic);
    if (!cells) return { ok: false, reason: "path" };
    const raw = cells.map(([c, l]) => { const p = this.centre(c); return { x: p[0], y: p[1], l }; });
    const pulled = this.pull(raw, classic), refined = this.refine(pulled, ls, lg, classic);
    if (!refined) return { ok: false, reason: "path" };
    const old = this.carryYaw(raw, pulled);
    return { ok: true, stages: [raw, old, refined].map((pts) => ({ pts, ...this.measure(pts) })) };
  }

  measure(pts) {
    let cost = 0, len = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], dx = b.x - a.x, dy = b.y - a.y;
      len += Math.hypot(dx, dy);
      cost += this.move(dx, dy, a.l) + ringDist(a.l, b.l) * D_YAW / ROBOT.omega;
    }
    return { cost, len };
  }

  astar(cs, ls, cg, lg, classic) {
    const { w, h, res, g, from, stamp, closed } = this, round = ++this.round;
    const gx = cg % w, gy = Math.floor(cg / w), rot = D_YAW / ROBOT.omega;
    const N8 = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
    if (!this.step) this.step = N8.map(([dx, dy]) => Array.from({ length: N_YAW }, (_, l) => this.move(dx * res, dy * res, l)));
    const H = (c, l) => Math.hypot(c % w - gx, Math.floor(c / w) - gy) * res / ROBOT.vLong + ringDist(l, lg) * rot;
    const heap = new Heap(), s0 = cs * N_YAW + ls, sg = cg * N_YAW + lg;
    g[s0] = 0; stamp[s0] = round; from[s0] = -1; heap.push(s0, H(cs, ls));
    const relax = (s, cost, prev, c, l) => {
      if (stamp[s] === round && g[s] <= cost + 1e-6) return;
      g[s] = cost; stamp[s] = round; from[s] = prev; heap.push(s, cost + H(c, l));
    };
    while (heap.size) {
      const s = heap.pop();
      if (closed[s] === round) continue;
      closed[s] = round;
      if (s === sg) {
        const out = [];
        for (let k = s; k !== -1; k = from[k]) out.push([Math.floor(k / N_YAW), k % N_YAW]);
        return out.reverse();
      }
      const c = Math.floor(s / N_YAW), l = s % N_YAW, x = c % w, y = Math.floor(c / w);
      for (const l2 of [(l + 1) % N_YAW, (l + N_YAW - 1) % N_YAW]) {
        if (this.fits(c, l2, classic)) relax(c * N_YAW + l2, g[s] + rot, s, c, l2);
      }
      for (let k = 0; k < 8; k++) {
        const x2 = x + N8[k][0], y2 = y + N8[k][1];
        if (x2 < 0 || y2 < 0 || x2 >= w || y2 >= h) continue;
        const c2 = y2 * w + x2;
        if (this.fits(c2, l, classic)) relax(c2 * N_YAW + l, g[s] + this.step[k][l], s, c2, l);
      }
    }
    return null;
  }

  /* Every cell the straight line from a to b runs through, in order, none skipped. */
  crossed(a, b) {
    const { res } = this, cut = [0, 1], out = [];
    for (const [p, q] of [[a.x / res, b.x / res], [a.y / res, b.y / res]]) {
      for (let v = Math.ceil(Math.min(p, q)); v <= Math.max(p, q); v++) if (p !== q) cut.push((v - p) / (q - p));
    }
    cut.sort((u, v) => u - v);
    for (let i = 1; i < cut.length; i++) {
      if (cut[i] - cut[i - 1] < 1e-9) continue;
      const t = (cut[i] + cut[i - 1]) / 2; out.push(this.cellAt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t));
    }
    return out.length ? out : [this.cellAt(a.x, a.y)];
  }

  /* Headings reachable from set r (Uint8Array(40)) by turning in place at cell c. */
  spread(r, c, classic) {
    for (let pass = 0; pass < 2; pass++) for (const dir of [1, N_YAW - 1]) for (let k = 0, l = 0; k < 2 * N_YAW; k++, l = (l + dir) % N_YAW) {
      const m = (l + dir) % N_YAW;
      if (r[l] && !r[m] && this.fits(c, m, classic)) r[m] = 1;
    }
  }

  walk(set, a, b, classic) {  // headings that can slide from a to b, or null
    const r = Uint8Array.from(set);
    let last = -1;
    for (const c of this.crossed(a, b)) {
      if (c === last) continue; last = c;
      let any = 0;
      for (let l = 0; l < N_YAW; l++) { if (r[l] && !this.fits(c, l, classic)) r[l] = 0; any |= r[l]; }
      if (!any) return null;
      this.spread(r, c, classic);
    }
    return r;
  }

  /* String pulling: from each point jump to the farthest later point that a
   * straight line reaches with feasible headings, as long as the jump does not
   * cost more than the stretch of the first path it replaces. */
  pull(raw, classic) {
    const at = [], upTo = [0];  // at: index range in raw of every distinct position
    raw.forEach((p, i) => {
      if (i) upTo.push(upTo[i - 1] + this.move(p.x - raw[i - 1].x, p.y - raw[i - 1].y, raw[i - 1].l) + ringDist(p.l, raw[i - 1].l) * D_YAW / ROBOT.omega);
      const q = at[at.length - 1];
      if (q && raw[q[0]].x === p.x && raw[q[0]].y === p.y) q[1] = i; else at.push([i, i]);
    });
    const out = [raw[0]];
    for (let i = 0; i < at.length - 1;) {
      const a = raw[at[i][1]];
      let best = i + 1;
      for (let j = at.length - 1; j > i + 1; j--) {
        const b = raw[at[j][0]], set = new Uint8Array(N_YAW);
        set[a.l] = 1; this.spread(set, this.cellAt(a.x, a.y), classic);
        const r = this.walk(set, a, b, classic);
        if (!r || !r[b.l]) continue;
        const seg = this.refine([a, b], a.l, b.l, classic);
        if (seg && this.measure(seg).cost <= upTo[at[j][0]] - upTo[at[i][1]] + 1e-3) { best = j; break; }
      }
      out.push(raw[at[best][0]]); i = best;
    }
    return out;
  }

  /* Best heading at every sample of the straightened path (dynamic programme
   * over path sample x heading, the 1D version of the paper's second A*). */
  refine(line, ls, lg, classic) {
    const P = [];
    for (let i = 0; i < line.length; i++) {
      if (i === 0) { P.push({ x: line[0].x, y: line[0].y }); continue; }
      const a = line[i - 1], b = line[i], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / this.res));
      for (let k = 1; k <= n; k++) P.push({ x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n });
    }
    const rot = D_YAW / ROBOT.omega, INF = 1e9, n = P.length;
    const cost = new Float32Array(n * N_YAW).fill(INF), prev = new Int8Array(n * N_YAW), via = new Int8Array(n * N_YAW);
    const turn = (i) => {
      const c = this.cellAt(P[i].x, P[i].y), o = i * N_YAW;
      for (let pass = 0; pass < 2; pass++) for (const dir of [1, N_YAW - 1]) for (let k = 0, l = 0; k < N_YAW; k++, l = (l + dir) % N_YAW) {
        const m = (l + dir) % N_YAW;
        if (cost[o + l] + rot < cost[o + m] - 1e-6 && this.fits(c, m, classic)) { cost[o + m] = cost[o + l] + rot; via[o + m] = via[o + l]; }
      }
    };
    cost[ls] = 0; via[ls] = ls; turn(0);
    for (let i = 1; i < n; i++) {
      const o = i * N_YAW, q = o - N_YAW, on = this.crossed(P[i - 1], P[i]), dx = P[i].x - P[i - 1].x, dy = P[i].y - P[i - 1].y;
      for (let l = 0; l < N_YAW; l++) {
        if (cost[q + l] >= INF || !on.every((c) => this.fits(c, l, classic))) continue;
        cost[o + l] = cost[q + l] + this.move(dx, dy, l); via[o + l] = l;
      }
      turn(i);
    }
    // via[i][l] = heading held while arriving at sample i, before turning there to l
    if (cost[(n - 1) * N_YAW + lg] >= INF) return null;
    const out = []; let l = lg;
    for (let i = n - 1; i >= 0; i--) {
      out.push({ ...P[i], l });
      const a = via[i * N_YAW + l];
      if (a !== l) {  // turn in place, one channel at a time, on the side that is free
        const c = this.cellAt(P[i].x, P[i].y), ways = [1, N_YAW - 1].map((dir) => {
          const w = [];
          for (let m = l; m !== a;) { m = (m + dir) % N_YAW; if (!this.fits(c, m, classic)) return null; w.push(m); }
          return w;
        }).filter(Boolean).sort((u, v) => u.length - v.length);
        for (const m of ways[0] || [a]) out.push({ ...P[i], l: m });
      }
      l = a;
    }
    return out.reverse();
  }

  /* The straightened path with the headings the first search had chosen. */
  carryYaw(raw, line) {
    const out = []; let j = 0;
    for (let i = 0; i < line.length; i++) {
      if (i > 0) {
        const a = line[i - 1], b = line[i]; let k = j;
        while (k < raw.length - 1 && !(raw[k].x === b.x && raw[k].y === b.y)) k++;
        const span = raw.slice(j, k + 1), n = Math.max(1, span.length - 1);
        for (let q = 1; q <= n; q++) out.push({ x: a.x + (b.x - a.x) * q / n, y: a.y + (b.y - a.y) * q / n, l: span[Math.min(q, span.length - 1)].l });
        j = k;
      } else out.push({ x: line[0].x, y: line[0].y, l: raw[0].l });
    }
    const end = raw[raw.length - 1];
    out.push({ x: end.x, y: end.y, l: end.l });
    return out;
  }
}

export function ringDist(a, b) { const d = Math.abs(a - b) % N_YAW; return Math.min(d, N_YAW - d); }

class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(v, k) {
    const K = this.k, V = this.v; let i = K.length; K.push(k); V.push(v);
    while (i > 0) { const p = (i - 1) >> 1; if (K[p] <= k) break; K[i] = K[p]; V[i] = V[p]; i = p; }
    K[i] = k; V[i] = v;
  }
  pop() {
    const K = this.k, V = this.v, out = V[0], k = K.pop(), v = V.pop(), n = K.length;
    if (n) {
      let i = 0;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= k) break; K[i] = K[c]; V[i] = V[c]; i = c; }
      K[i] = k; V[i] = v;
    }
    return out;
  }
}
