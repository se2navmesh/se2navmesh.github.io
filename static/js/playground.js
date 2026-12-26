/* The drawing board: draw walls, watch the SE(2) NavMesh and the plan follow. */
import { SE2Grid, ROBOT, N_YAW, N_HALF, D_YAW, FULL } from "./se2grid.js";
import { planFeet, gaitLength } from "./steps.js";
import { SAFE, SOME, START, GOAL, EDGE, GOLD, STAGE_PATH } from "./palette.js";

const $ = (id) => document.getElementById(id);
export const PRESETS = {
  doorway: {
    walls: [[4.6, 0, 4.8, 2.5], [4.6, 3.3, 4.8, 6], [1.0, 4.0, 2.4, 4.8], [6.7, 0, 8.4, 0.5], [6.5, 2.7, 6.9, 3.1], [2.8, 0.6, 3.2, 1.0]],
    start: { x: 1.45, y: 1.75, yaw: Math.PI / 2 }, goal: { x: 8.25, y: 4.55, yaw: Math.PI / 2 },
  },
  corridor: {
    walls: [[2.6, 0, 7.0, 2.5], [2.6, 3.4, 7.0, 6]],
    start: { x: 1.3, y: 1.3, yaw: Math.PI / 2 }, goal: { x: 8.3, y: 4.8, yaw: Math.PI / 2 },
  },
  clutter: {
    walls: [[1.9, 0, 2.7, 0.7], [1.9, 1.7, 2.7, 2.6], [1.9, 3.6, 2.7, 4.4], [1.9, 5.4, 2.7, 6], [3.6, 0, 4.4, 1.3], [3.6, 2.3, 4.4, 3.6], [3.6, 4.6, 4.4, 6],
      [5.3, 0, 6.1, 0.7], [5.3, 1.7, 6.1, 2.6], [5.3, 3.6, 6.1, 4.4], [5.3, 5.4, 6.1, 6], [7.0, 0, 7.8, 1.3], [7.0, 2.3, 7.8, 3.6], [7.0, 4.6, 7.8, 6]],
    start: { x: 1.05, y: 1.25, yaw: Math.PI / 2 }, goal: { x: 8.85, y: 4.85, yaw: Math.PI / 2 },
  },
};
export function applyPreset(G, name) {
  G.occ.fill(0);
  for (const [x0, y0, x1, y1] of PRESETS[name].walls) {
    for (let y = Math.round(y0 / G.res); y < Math.round(y1 / G.res); y++) for (let x = Math.round(x0 / G.res); x < Math.round(x1 / G.res); x++) G.occ[y * G.w + x] = 1;
  }
  G.rebuildAll();
}

const LEGS = [[0.29, 1, 0], [0.29, -1, 0.5], [-0.29, 1, 0.5], [-0.29, -1, 0]].map(([x, s, phase]) => ({ x, y: s * (ROBOT.width / 2 - 0.045), phase }));

if (typeof document !== "undefined" && $("pg-canvas")) boot();

function boot() {
  const canvas = $("pg-canvas"), ctx = canvas.getContext("2d"), G = new SE2Grid();
  const W = G.w * G.res, H = G.h * G.res, still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const layer = document.createElement("canvas"), lctx = layer.getContext("2d");
  let robot, goal, mode = "se2", voxels = false, tool = "move", stage = 2, plan = null, route = null, t = 0, playing = false, hold = 0;
  let drag = null, hover = null, k = 100, dirty = true, meshDirty = true, visible = false, last = 0, seen = false, preset = "doorway";
  let home = null;  // where the robot walks back to
  const flash = new Float32Array(G.tw * G.th);
  let tiles = [];

  // ── polygons: equal-heading cells merged into rectangles per tile ──
  function polygonise(tl) {
    const x0 = (tl % G.tw) * G.tile, y0 = Math.floor(tl / G.tw) * G.tile, x1 = Math.min(G.w, x0 + G.tile), y1 = Math.min(G.h, y0 + G.tile);
    const done = new Set(), out = [];
    const key = (x, y) => (mode === "classic" ? (G.disc[y * G.w + x] ? FULL : 0) : G.mask[y * G.w + x]);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const v = key(x, y); if (!v || done.has(y * G.w + x)) continue;
      let a = x, b = y;
      while (a + 1 < x1 && key(a + 1, y) === v && !done.has(y * G.w + a + 1)) a++;
      grow: while (b + 1 < y1) { for (let q = x; q <= a; q++) if (key(q, b + 1) !== v || done.has((b + 1) * G.w + q)) break grow; b++; }
      for (let r = y; r <= b; r++) for (let q = x; q <= a; q++) done.add(r * G.w + q);
      out.push([x, y, a - x + 1, b - y + 1, v]);
    }
    return out;
  }
  const remesh = (list) => { for (const i of list) tiles[i] = polygonise(i); meshDirty = true; };
  const all = () => tiles.map((_, i) => i);
  tiles = Array.from({ length: G.tw * G.th }, () => []);

  const bits = (m) => { let n = 0; for (let i = 0; i < N_HALF; i++) n += (m >> i) & 1; return n; };
  const FACET = ["#b9d3ea", "#c6dbef", "#cfe1f2"];

  // voxels as in the paper: green where all headings fit, orange where some do, white where none does
  function paintVoxels(c, r) {
    c.strokeStyle = "rgba(60,70,80,.3)"; c.lineWidth = Math.max(0.5, k / 130);
    for (let y = 0; y < G.h; y++) for (let x = 0; x < G.w; x++) {
      const i = y * G.w + x; if (G.occ[i]) continue;
      c.fillStyle = G.mask[i] === FULL ? SAFE : G.mask[i] ? SOME : "#fff"; c.fillRect(x * r, y * r, r, r); c.strokeRect(x * r, y * r, r, r);
    }
  }

  function paintLayer() {
    layer.width = canvas.width; layer.height = canvas.height;
    const c = lctx, r = G.res * k;
    c.fillStyle = "#f3f3f5"; c.fillRect(0, 0, layer.width, layer.height);
    if (voxels) paintVoxels(c, r);
    else for (const polys of tiles) for (const [x, y, w, h] of polys) {
      const X = x * r, Y = y * r, X2 = (x + w) * r, Y2 = (y + h) * r, s = x * 7 + y * 13;
      const flip = (x + y) % 2;
      for (const half of [0, 1]) {
        c.fillStyle = FACET[(s + half) % 3]; c.beginPath();
        if (flip) { c.moveTo(X, Y); c.lineTo(X2, Y2); if (half) c.lineTo(X2, Y); else c.lineTo(X, Y2); }
        else { c.moveTo(X2, Y); c.lineTo(X, Y2); if (half) c.lineTo(X2, Y2); else c.lineTo(X, Y); }
        c.closePath(); c.fill(); c.strokeStyle = c.fillStyle; c.lineWidth = 0.6; c.stroke();
      }
      c.strokeStyle = "rgba(29,78,107,.42)"; c.lineWidth = Math.max(0.5, k / 130); c.strokeRect(X, Y, X2 - X, Y2 - Y);
    }
    // walls: a face and a thin side, like the logo; both inside the wall's own cells, so nothing looks closer than it is
    const side = (x, y) => (y + 1 < G.h && !G.occ[(y + 1) * G.w + x] ? 0.07 * k : 0);
    const run = (col, cut) => {
      c.fillStyle = col;
      for (let y = 0; y < G.h; y++) for (let x = 0; x < G.w; x++) {
        if (!G.occ[y * G.w + x]) continue;
        const s = cut(x, y); let a = x; while (a + 1 < G.w && G.occ[y * G.w + a + 1] && cut(a + 1, y) === s) a++;
        c.fillRect(x * r, y * r, (a - x + 1) * r + 0.5, r - s + (s ? 0 : 0.5)); x = a;
      }
    };
    run("#6f767d", () => 0); run("#b5babf", side);
    meshDirty = false;
  }

  // ── planning ──────────────────────────────────────────────────
  function replan() {
    plan = G.plan(robot, goal, mode === "classic");
    setRoute(); readout(); dirty = true;
  }
  function setRoute() {
    route = null; t = 0;
    if (!plan.ok) return;
    const pts = plan.stages[2].pts.map((p) => ({ ...p }));
    let time = 0;
    pts.forEach((p, i) => {
      const a = pts[i - 1], b = pts[i + 1], m = b && (b.x !== p.x || b.y !== p.y) ? b : null;
      p.yaw = m ? G.heading(m.x - p.x, m.y - p.y, p.l) : a && (a.x !== p.x || a.y !== p.y) ? a.yaw : p.l * D_YAW;
      if (a) time += Math.hypot(p.x - a.x, p.y - a.y) > 0 ? G.move(p.x - a.x, p.y - a.y, a.l) : Math.abs(wrap(p.yaw - a.yaw)) / ROBOT.omega;
      p.t = time;
      const d = a ? Math.hypot(p.x - a.x, p.y - a.y) : 0, off = d ? Math.atan2(p.y - a.y, p.x - a.x) - a.yaw : 0;
      p.g = a ? a.g + gaitLength(d, off, wrap(p.yaw - a.yaw), ROBOT.length) : 0;
    });
    route = { pts, total: time };
    if (pts.length > 1) route.feet = planFeet({ legs: LEGS, length: ROBOT.length, lift: 0, total: pts[pts.length - 1].g,
      frame: (g) => ({ ...poseAt(g, "g"), z: 0, slope: 0 }), ground: () => 0 });
  }
  // pose on the route by time, or by gait distance
  function poseAt(v, by = "t") {
    const p = route.pts; let i = 1; while (i < p.length - 1 && p[i][by] < v) i++;
    if (p.length < 2) return { ...p[0] };
    const a = p[i - 1], b = p[i], u = b[by] > a[by] ? Math.max(0, Math.min(1, (v - a[by]) / (b[by] - a[by]))) : 1;
    return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, yaw: a.yaw + wrap(b.yaw - a.yaw) * u, g: a.g + (b.g - a.g) * u };
  }
  const here = () => (route && t > 0 ? poseAt(t) : robot);
  function settle() { const p = here(); robot = { x: p.x, y: p.y, yaw: p.yaw }; t = 0; }
  /* a walking robot can sit between two cells; snap to one that fits */
  function anchor(p) {
    const classic = mode === "classic", l = G.layer(p.yaw);
    if (G.fits(G.cellAt(p.x, p.y), l, classic)) return p;
    for (let r = 1; r <= 2; r++) for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) for (const d of [0, 1, -1]) {
      const c = G.cellAt(p.x + x * G.res, p.y + y * G.res);
      if (G.fits(c, l + d + N_YAW, classic)) { const q = G.centre(c); return { x: q[0], y: q[1], yaw: (l + d) * D_YAW }; }
    }
    return p;
  }

  // ── text ──────────────────────────────────────────────────────
  function readout() {
    const s = $("pg-status"), names = { start: "robot", goal: "goal" };
    if (plan.ok) {
      const f = plan.stages[2];
      s.className = "pg-status ok"; s.textContent = "Path found: " + f.len.toFixed(1) + " m, " + f.cost.toFixed(0) + " s of travel";
    } else if (mode === "classic") {
      s.className = "pg-status bad";
      s.textContent = plan.reason === "path" ? "No path. A yaw-blind mesh needs the 1.07 m circle around the robot to fit." : "The 1.07 m circle does not even fit at the " + names[plan.reason] + ".";
    } else {
      s.className = "pg-status bad";
      s.textContent = plan.reason === "path" ? "No heading sequence gets through." : "The " + names[plan.reason] + " does not fit at this heading. Turn it or move it.";
    }
    const max = plan.ok ? Math.max(...plan.stages.map((q) => q.cost)) : 1;
    document.querySelectorAll("#pg-stages [data-stage]").forEach((b) => {
      const q = plan.ok ? plan.stages[+b.dataset.stage] : null;
      b.querySelector("i").style.width = q ? (100 * q.cost) / max + "%" : "0";
      b.querySelector("output").textContent = q ? q.cost.toFixed(1) + " s" : "–";
      b.setAttribute("aria-pressed", String(+b.dataset.stage === stage));
    });
    $("pg-play").textContent = playing ? "Pause" : "Walk";
    $("pg-play").disabled = !plan.ok;
  }
  const wedges = [];
  {
    const svg = $("pg-dial"), NS = "http://www.w3.org/2000/svg";
    for (let l = 0; l < N_YAW; l++) {
      const a0 = (l - 0.42) * D_YAW, a1 = (l + 0.42) * D_YAW, p = (r, a) => (r * Math.cos(a)).toFixed(2) + " " + (r * Math.sin(a)).toFixed(2);
      const e = document.createElementNS(NS, "path");
      e.setAttribute("d", "M" + p(30, a0) + "L" + p(46, a0) + "A46 46 0 0 1 " + p(46, a1) + "L" + p(30, a1) + "Z");
      svg.insertBefore(e, svg.firstChild); wedges.push(e);
    }
  }
  const open = (c) => (c < 0 ? 0 : mode === "classic" ? (G.disc[c] ? FULL : 0) : G.mask[c]);
  let dialKey = "";
  function dial() {
    const p = here(), c = hover && !drag ? G.cellAt(hover.x, hover.y) : G.cellAt(p.x, p.y), m = open(c), onRobot = !hover || !!drag;
    const key = c + ":" + m + ":" + p.yaw.toFixed(2) + onRobot; if (key === dialKey) return; dialKey = key;
    const cls = m === FULL ? "safe" : "some";
    wedges.forEach((e, l) => e.setAttribute("class", (m >> (l % N_HALF)) & 1 ? cls : "none"));
    const nd = $("pg-needle"); nd.setAttribute("transform", "rotate(" + (p.yaw * 180) / Math.PI + ")"); nd.style.opacity = onRobot ? 1 : 0.18;
    const n = 2 * bits(m), kind = m === FULL ? "Safe" : m ? "Restricted" : "Blocked";
    $("pg-dial-n").textContent = n; $("pg-dial-kind").textContent = kind; $("pg-dial-kind").className = "kind " + kind.toLowerCase();
    $("pg-dial-where").textContent = onRobot ? "at the robot" : "under the cursor";
  }

  // ── drawing ───────────────────────────────────────────────────
  function robotShape(c, p, ghost) {
    const L = ROBOT.length * k, w = ROBOT.width * k;
    if (!ghost) {  // feet stay where they were put down until they step
      const cs = Math.cos(p.yaw), sn = Math.sin(p.yaw);
      const feet = route && route.feet && p.g != null ? route.feet(p.g).feet : LEGS.map((l) => ({ x: p.x + l.x * cs - l.y * sn, y: p.y + l.x * sn + l.y * cs, yaw: p.yaw }));
      c.fillStyle = "#0a1138";
      for (const f of feet) { c.save(); c.translate(f.x * k, f.y * k); c.rotate(f.yaw); rr(c, -0.09 * k, -0.05 * k, 0.18 * k, 0.1 * k, 0.04 * k); c.fill(); c.restore(); }
    }
    c.save(); c.translate(p.x * k, p.y * k); c.rotate(p.yaw);
    if (ghost) {
      c.setLineDash([0.06 * k, 0.05 * k]); c.lineWidth = 0.025 * k; c.strokeStyle = GOAL; c.fillStyle = "rgba(255,255,255,.55)";
      rr(c, -L / 2, -w / 2, L, w, 0.09 * k); c.fill(); c.stroke(); c.setLineDash([]);
      c.fillStyle = GOAL; c.strokeStyle = "#fff"; c.lineWidth = 0.03 * k; c.lineJoin = "round";
      c.beginPath(); c.moveTo(0.3 * k, 0); c.lineTo(-0.18 * k, 0.19 * k); c.lineTo(-0.07 * k, 0); c.lineTo(-0.18 * k, -0.19 * k); c.closePath(); c.stroke(); c.fill();
    } else {
      c.fillStyle = "#c8402a"; rr(c, -L / 2, -w / 2 + 0.05 * k, L, w - 0.07 * k, 0.09 * k); c.fill();
      c.fillStyle = "#ff7a5c"; rr(c, -L / 2, -w / 2 + 0.035 * k, L, w - 0.1 * k, 0.09 * k); c.fill();
      c.fillStyle = "#101a4a"; rr(c, L / 2 - 0.13 * k, -0.15 * k, 0.09 * k, 0.3 * k, 0.04 * k); c.fill();
      c.fillStyle = "#cfe8ff"; for (const y of [-0.07, 0.07]) { c.beginPath(); c.ellipse(L / 2 - 0.085 * k, y * k, 0.018 * k, 0.03 * k, 0, 0, 7); c.fill(); }
    }
    c.restore();
  }
  function handle(p, col) {
    const x = (p.x + Math.cos(p.yaw) * 0.74) * k, y = (p.y + Math.sin(p.yaw) * 0.74) * k;
    ctx.beginPath(); ctx.arc(x, y, Math.max(5, 0.075 * k), 0, 7); ctx.fillStyle = col; ctx.fill(); ctx.lineWidth = Math.max(1.5, 0.025 * k); ctx.strokeStyle = "#fff"; ctx.stroke();
  }
  function line(pts, col, w, dash) {
    ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x * k, p.y * k) : ctx.moveTo(p.x * k, p.y * k)));
    ctx.setLineDash(dash || []); ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineJoin = ctx.lineCap = "round"; ctx.stroke(); ctx.setLineDash([]);
  }
  function footprints(pts) {
    let left = 0; ctx.lineWidth = Math.max(1, 0.014 * k); ctx.strokeStyle = "rgba(16,26,74,.5)";
    for (let i = 1; i < pts.length; i++) {
      left -= Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      if (left > 0) continue; left = 0.42;
      const p = pts[i]; ctx.save(); ctx.translate(p.x * k, p.y * k); ctx.rotate(p.yaw ?? p.l * D_YAW);
      rr(ctx, (-ROBOT.length / 2) * k, (-ROBOT.width / 2) * k, ROBOT.length * k, ROBOT.width * k, 0.07 * k); ctx.stroke(); ctx.restore();
    }
  }
  function draw() {
    if (meshDirty) paintLayer();
    ctx.drawImage(layer, 0, 0);
    const T = G.tile * G.res * k;
    flash.forEach((f, i) => {
      if (f <= 0) return;
      ctx.fillStyle = "rgba(47,100,22," + 0.38 * f + ")"; ctx.strokeStyle = "rgba(47,100,22," + 0.95 * f + ")"; ctx.lineWidth = 0.02 * k;
      const x = (i % G.tw) * T, y = Math.floor(i / G.tw) * T; ctx.fillRect(x, y, T, T); ctx.strokeRect(x, y, T, T);
    });
    if (plan.ok) {
      const S = plan.stages;
      if (stage !== 0) line(S[0].pts, "rgba(29,78,107,.6)", 0.022 * k);
      if (stage !== 1) footprints(stage === 2 ? route.pts : S[0].pts);  // the straightened path is positions only, its headings come in the last stage
      line(S[stage].pts, EDGE, 0.086 * k); line(S[stage].pts, STAGE_PATH[stage], 0.06 * k);
    }
    robotShape(ctx, goal, true); if (tool === "move") handle(goal, GOAL);
    const p = here();
    if (mode === "classic") { ctx.beginPath(); ctx.arc(p.x * k, p.y * k, 0.515 * k, 0, 7); ctx.fillStyle = "rgba(181,122,0,.18)"; ctx.fill(); ctx.strokeStyle = GOLD.mid; ctx.lineWidth = 0.025 * k; ctx.stroke(); }
    robotShape(ctx, p, false); if (tool === "move" && !playing) handle(p, START);
    if (hover && !drag) {
      if (tool !== "move") { const b = brush(hover); ctx.strokeStyle = tool === "wall" ? "#101a4a" : "#c8402a"; ctx.lineWidth = 0.02 * k; ctx.strokeRect(b[0] * G.res * k, b[1] * G.res * k, (b[2] - b[0] + 1) * G.res * k, (b[3] - b[1] + 1) * G.res * k); }
      else if (!pick(hover)) spokes(hover);
    }
  }
  function spokes(p) {  // the feasible headings of one cell, on the map
    const c = G.cellAt(p.x, p.y); if (c < 0 || G.occ[c]) return;
    const m = open(c), q = G.centre(c);
    ctx.lineCap = "round";
    for (let l = 0; l < N_YAW; l++) {
      const on = (m >> (l % N_HALF)) & 1, a = l * D_YAW, r0 = 0.16 * k, r1 = (on ? 0.4 : 0.21) * k;
      ctx.beginPath(); ctx.moveTo(q[0] * k + Math.cos(a) * r0, q[1] * k + Math.sin(a) * r0); ctx.lineTo(q[0] * k + Math.cos(a) * r1, q[1] * k + Math.sin(a) * r1);
      ctx.strokeStyle = on ? "#101a4a" : "rgba(16,26,74,.28)"; ctx.lineWidth = 0.028 * k; ctx.stroke();
    }
  }

  // ── editing ───────────────────────────────────────────────────
  function brush(p) { const n = tool === "wall" ? 2 : 4, x = Math.round(p.x / G.res - n / 2), y = Math.round(p.y / G.res - n / 2); return [x, y, x + n - 1, y + n - 1]; }
  function under(x, y, p) {  // a wall here would block the pose
    const c = G.cellAt(p.x, p.y), m = G.masks[G.layer(p.yaw) % N_HALF], dx = x - c % G.w, dy = y - Math.floor(c / G.w);
    for (let j = 0; j < m.length; j += 2) if (m[j] === dx && m[j + 1] === dy) return true;
    return false;
  }
  function paint(a, b) {
    const val = tool === "wall" ? 1 : 0, n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.08)), now = here();
    let box = null;
    for (let i = 0; i <= n; i++) {
      const [x0, y0, x1, y1] = brush({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n });
      for (let y = Math.max(0, y0); y <= Math.min(G.h - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(G.w - 1, x1); x++) {
        const c = y * G.w + x;
        if (G.occ[c] === val || (val && (under(x, y, now) || under(x, y, goal)))) continue;
        G.occ[c] = val; box = box ? [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)] : [x, y, x, y];
      }
    }
    if (!box) return;
    const list = G.tilesFor(...box), t0 = performance.now();
    for (const i of list) G.rebuildTile(i);
    const ms = performance.now() - t0;
    for (const i of list) flash[i] = 1;
    remesh(list);
    $("pg-tiles").textContent = "Local update: " + list.length + " of " + G.tw * G.th + " tiles rebuilt in " + (ms < 0.1 ? "<0.1" : ms.toFixed(1)) + " ms";
    robot = anchor(here()); replan();
  }

  const pt = (e) => { const r = canvas.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H }; };
  function pick(p, touch) {
    const near = (x, y, d) => Math.hypot(p.x - x, p.y - y) < d, r = here(), m = touch ? 1.7 : 1;
    if (!playing && near(r.x + Math.cos(r.yaw) * 0.74, r.y + Math.sin(r.yaw) * 0.74, 0.16 * m)) return "turn-robot";
    if (near(goal.x + Math.cos(goal.yaw) * 0.74, goal.y + Math.sin(goal.yaw) * 0.74, 0.16 * m)) return "turn-goal";
    if (near(r.x, r.y, 0.42)) return "robot";
    if (near(goal.x, goal.y, 0.42)) return "goal";
    return null;
  }
  const clampPos = (p) => ({ x: Math.max(0.05, Math.min(W - 0.05, p.x)), y: Math.max(0.05, Math.min(H - 0.05, p.y)) });
  canvas.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    const p = pt(e); hover = p;
    if (tool === "move") {
      const what = pick(p, e.pointerType !== "mouse"); if (!what) return;
      if (what.includes("robot")) { settle(); playing = false; }
      const o = what.endsWith("goal") ? goal : robot; drag = { what, dx: o.x - p.x, dy: o.y - p.y };
    } else { drag = { what: "paint", last: p }; paint(p, p); }
    canvas.setPointerCapture(e.pointerId); e.preventDefault(); dirty = true;
  });
  canvas.addEventListener("pointermove", (e) => {
    const p = pt(e); hover = e.pointerType === "mouse" || drag ? p : null; dirty = true;
    if (!drag) { canvas.style.cursor = tool === "move" ? (pick(p) ? "grab" : "crosshair") : "cell"; return; }
    if (drag.what === "paint") { paint(drag.last, p); drag.last = p; return; }
    const o = drag.what.endsWith("goal") ? goal : robot;
    if (drag.what.startsWith("turn")) o.yaw = Math.atan2(p.y - o.y, p.x - o.x);
    else Object.assign(o, clampPos({ x: p.x + drag.dx, y: p.y + drag.dy }));
    replan();
  });
  const up = (e) => { drag = null; if (e.pointerType !== "mouse") hover = null; dirty = true; };
  canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("pointerleave", () => { if (!drag) { hover = null; dirty = true; } });
  canvas.addEventListener("touchstart", (e) => {  // let the page scroll unless something is grabbed
    const r = canvas.getBoundingClientRect(), q = e.touches[0], p = { x: ((q.clientX - r.left) / r.width) * W, y: ((q.clientY - r.top) / r.height) * H };
    if (tool !== "move" || pick(p, true)) e.preventDefault();
  }, { passive: false });
  canvas.addEventListener("keydown", (e) => {
    const d = { ArrowLeft: [-0.1, 0, 0], ArrowRight: [0.1, 0, 0], ArrowUp: [0, -0.1, 0], ArrowDown: [0, 0.1, 0], "[": [0, 0, -D_YAW], "]": [0, 0, D_YAW] }[e.key];
    if (!d) return; e.preventDefault(); settle(); playing = false;
    Object.assign(robot, clampPos({ x: robot.x + d[0], y: robot.y + d[1] })); robot.yaw += d[2]; replan();
  });

  // ── controls ──────────────────────────────────────────────────
  const group = (id, attr, fn) => document.querySelectorAll("#" + id + " [data-" + attr + "]").forEach((b) => b.addEventListener("click", () => { press(id, attr, b.dataset[attr]); fn(b.dataset[attr]); }));
  const press = (id, attr, v) => document.querySelectorAll("#" + id + " [data-" + attr + "]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset[attr] === v)));
  // switching the map type asks the same question again, from the same start
  group("pg-mode", "mode", (v) => {
    const next = v === "classic" ? "classic" : "se2"; voxels = v === "voxels"; meshDirty = dirty = true;
    if (next === mode) return;  // the same map, drawn as voxels or as polygons
    mode = next; t = 0; remesh(all()); replan(); if (!plan.ok) playing = false; readout();
  });
  group("pg-tools", "tool", (v) => { tool = v; dirty = true; });
  group("pg-presets", "preset", (v) => { load(v); playing = plan.ok && !still; readout(); });
  group("pg-stages", "stage", (v) => { stage = +v; readout(); dirty = true; });
  $("pg-play").addEventListener("click", () => { if (!plan.ok) return; if (route && t >= route.total) t = 0; playing = !playing; readout(); });
  $("pg-reset").addEventListener("click", () => { load(preset); playing = false; readout(); });
  function load(name) {
    preset = name; home = null; const P = PRESETS[name]; applyPreset(G, name); robot = { ...P.start }; goal = { ...P.goal }; hold = 0;
    remesh(all()); flash.fill(0); $("pg-tiles").textContent = "Draw a wall: only the tiles it touches are rebuilt."; replan();
  }

  function resize() {
    const w = canvas.clientWidth, d = Math.min(window.devicePixelRatio || 1, 2); if (!w) return;
    canvas.width = Math.round(w * d); canvas.height = Math.round((w * d * H) / W); k = canvas.width / W; meshDirty = dirty = true;
    if (plan) draw();
  }
  function frame(now) {
    if (!visible) return;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0; last = now;
    if (playing && route && !drag) {
      if (t < route.total) { t = Math.min(route.total, t + dt * 2.4); dirty = true; }
      else if ((hold += dt) > 1.4) {  // arrived: swap ends and walk back
        hold = 0; const g = { ...goal }; goal = { x: homeOf().x, y: homeOf().y, yaw: homeOf().yaw }; home = g; robot = { ...g }; replan(); playing = plan.ok; readout();
      }
    }
    for (let i = 0; i < flash.length; i++) if (flash[i] > 0) { flash[i] = Math.max(0, flash[i] - dt * 1.4); dirty = true; }
    if (dirty) { draw(); dial(); dirty = false; }
    requestAnimationFrame(frame);
  }
  const homeOf = () => home || PRESETS[preset].start;

  load("doorway"); new ResizeObserver(resize).observe(canvas); resize(); dial(); readout();
  new IntersectionObserver((es) => {
    visible = es[0].isIntersecting; last = 0;
    if (visible) { if (!seen && !still) { seen = true; playing = plan.ok; readout(); } requestAnimationFrame(frame); }
  }, { threshold: 0.25 }).observe(canvas);
}

function wrap(a) { a %= 2 * Math.PI; return a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a; }
function rr(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }
