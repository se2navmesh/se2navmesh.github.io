/* The method, step by step: footprint masks, heading layers, and the three stages of ASA. */
import { $, el, svgEl, choice, press, still, clamp, ease, onScreen, autoplay } from "./ui.js";
import { footprintMask, BARE, L, W, CELL, SIZE, MID } from "./mask.js";
import { isoView, tween, along } from "./iso.js";
import { REGION, REGION_B, ACTIVE, FADED, OUTLINE, START, GOAL, PATH, EDGE, PULL, VERTEX, STAGE } from "./palette.js";

const rad = Math.PI / 180;

// ── 1. footprint mask ───────────────────────────────────────────
const maskSvg = $("mask-svg");
if (maskSvg) {
  const K = 26, O = 74, S = SIZE * K, C = O + S / 2, R0 = S / 2 * 1.06 + 14, PRE = {
    door: () => { for (let x = -1; x <= 1; x++) for (const s of [1, -1]) for (let y = 4; y <= MID; y++) wall.add(key(x, s * y)); },
    corner: () => { for (let k = -MID; k <= MID; k++) { wall.add(key(k, -5)); wall.add(key(6, k)); } },
    clear: () => {},
  };
  const key = (x, y) => (y + MID) * SIZE + x + MID, wall = new Set();
  let yaw = 0, step = 9, preset = "door", grab = false; const cache = new Map();
  const maskOf = (i) => { const k = step + ":" + i; if (!cache.has(k)) cache.set(k, step ? footprintMask(i * step * rad, step * rad) : footprintMask(i * rad)); return cache.get(k); };
  const bareOf = (i) => { const k = "bare" + step + ":" + i; if (!cache.has(k)) cache.set(k, step ? footprintMask(i * step * rad, step * rad, BARE) : footprintMask(i * rad, 0, BARE)); return cache.get(k); };  // covered from the middle of the cell
  const count = () => (step ? 360 / step : 360), index = () => { const n = count(); return ((Math.round(yaw / rad / (step || 1)) % n) + n) % n; };
  const fits = (i) => { const m = maskOf(i); for (const c of wall) if (m[c]) return false; return true; };
  maskSvg.setAttribute("viewBox", "0 0 " + (S + 2 * O) + " " + (S + 2 * O));
  const cells = [], grid = svgEl("g", { class: "mask-cells" }), ring = svgEl("g", {}), over = svgEl("g", { class: "mask-robot" });
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const X = O + x * K, Y = O + (SIZE - 1 - y) * K, r = svgEl("rect", { x: X + 0.5, y: Y + 0.5, width: K - 1, height: K - 1, rx: 3, "data-cell": y * SIZE + x }), t = svgEl("text", { x: X + K / 2, y: Y + K / 2 + 4.5, "text-anchor": "middle" }, "0");
    grid.append(r, t); cells.push([r, t]);
  }
  maskSvg.append(grid, ring, over);
  const at = (a, r) => (C + Math.cos(a) * r).toFixed(1) + " " + (C - Math.sin(a) * r).toFixed(1);
  const box = (a, cls) => { const c = Math.cos(a), s = Math.sin(a), k = K / CELL; return svgEl("path", { class: cls, d: "M" + [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([u, v]) => { const x = u * L / 2, y = v * W / 2; return (C + (x * c - y * s) * k).toFixed(1) + " " + (C - (x * s + y * c) * k).toFixed(1); }).join("L") + "Z" }); };
  // everywhere the robot can be: the box enlarged by half a cell to each side, for every heading of the step
  const hull = (P) => { const q = [...P].sort((u, v) => u[0] - v[0] || u[1] - v[1]), half = (Q) => { const h = []; for (const p of Q) { while (h.length > 1 && (h.at(-1)[0] - h.at(-2)[0]) * (p[1] - h.at(-2)[1]) - (h.at(-1)[1] - h.at(-2)[1]) * (p[0] - h.at(-2)[0]) <= 0) h.pop(); h.push(p); } h.pop(); return h; }; return [...half(q), ...half(q.reverse())]; };
  const reach = (a) => { const c = Math.cos(a), s = Math.sin(a), k = K / CELL, P = []; for (const u of [-1, 1]) for (const v of [-1, 1]) for (const e of [-1, 1]) for (const f of [-1, 1]) { const x = u * L / 2, y = v * W / 2; P.push([C + (x * c - y * s) * k + e * K / 2, C - (x * s + y * c) * k + f * K / 2]); } return "M" + hull(P).map((p) => p[0].toFixed(1) + " " + p[1].toFixed(1)).join("L") + "Z"; };
  function draw() {
    const i = index(), m = maskOf(i), core = bareOf(i), a = i * (step || 1) * rad; let hit = 0;
    cells.forEach(([r, t], c) => { const on = m[c], w = wall.has(c); if (on && w) hit++; r.setAttribute("class", w ? (on ? "hit" : "wall") : on ? (core[c] ? "on" : "on near") : ""); t.textContent = on ? 1 : 0; t.setAttribute("class", w || on ? "lit" : ""); });
    ring.replaceChildren(); const n = step ? 360 / step : 40, w = 360 / n * rad; let open = 0;
    for (let q = 0; q < n; q++) {
      const ok = step ? fits(q) : fits(q * 9), mid = q * w, g = Math.min(0.02, w * 0.1); if (ok) open++;
      const now = step ? q === i : Math.round(i / 9) % 40 === q, r1 = R0, r2 = R0 + (now ? 22 : 15);
      ring.append(svgEl("path", { class: (ok ? "open" : "shut") + (now ? " now" : ""), d: step ? "M" + at(mid - w / 2 + g, r1) + "A" + r1 + " " + r1 + " 0 0 0 " + at(mid + w / 2 - g, r1) + "L" + at(mid + w / 2 - g, r2) + "A" + r2 + " " + r2 + " 0 0 1 " + at(mid - w / 2 + g, r2) + "Z" : "M" + at(mid - 0.012, r1) + "L" + at(mid + 0.012, r1) + "L" + at(mid + 0.012, r2) + "L" + at(mid - 0.012, r2) + "Z" }));
    }
    over.replaceChildren(); const d = []; for (let q = 0, n = step ? Math.max(4, step / 3) : 0; q <= n; q++) d.push(reach(a + (n ? (q / n - 0.5) * step * rad : 0)));
    const zone = svgEl("g", { class: "reach" }); zone.append(...d.map((p) => svgEl("path", { class: "edge", d: p })), ...d.map((p) => svgEl("path", { d: p }))); over.append(zone); if (step) over.append(box(a - step / 2 * rad, "sweep"), box(a + step / 2 * rad, "sweep")); over.append(box(step ? a : yaw, "body"), svgEl("rect", { class: "home", x: C - K / 2, y: C - K / 2, width: K, height: K, rx: 3 }));
    const p = Math.cos(step ? a : yaw), s = Math.sin(step ? a : yaw), f = (L / 2 - 0.09) * K / CELL; over.append(svgEl("circle", { class: "nose", cx: C + p * f, cy: C - s * f, r: 6 }));
    $("mask-count").textContent = m.reduce((x, y) => x + y, 0) + " of 225"; $("mask-open").textContent = open + " of " + n;
    const kind = open === n ? ["Safe", ""] : open ? ["Restricted", "restricted"] : ["Blocked", "blocked"], k = $("mask-kind"); k.textContent = kind[0]; k.className = "kind " + kind[1];
    $("mask-note").textContent = !step ? "One mask per heading. It says nothing about the turn between two headings." : step === 9 ? "The paper's setting: 40 headings, 9° apart." : "Wide intervals cover more cells, so narrow passages close.";
    maskSvg.setAttribute("aria-valuenow", Math.round(((yaw / rad) % 360 + 360) % 360)); maskSvg.setAttribute("aria-valuetext", Math.round(((yaw / rad) % 360 + 360) % 360) + " degrees, " + (hit ? "blocked" : "free"));
  }
  const point = (e) => { const r = maskSvg.getBoundingClientRect(), k = (S + 2 * O) / r.width; return [(e.clientX - r.left) * k - C, C - (e.clientY - r.top) * k]; };
  let from = null, wide = 0;
  maskSvg.addEventListener("pointerdown", (e) => { const [x, y] = point(e); from = { x: e.clientX, y: e.clientY, off: yaw - Math.atan2(y, x), cell: e.target.dataset ? e.target.dataset.cell : null }; grab = false; wide = Math.hypot(x, y); maskSvg.setPointerCapture(e.pointerId); idle = false; });
  maskSvg.addEventListener("pointermove", (e) => { if (!from) return; if (!grab && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 5) return; grab = true; const [x, y] = point(e); yaw = Math.atan2(y, x) + (wide > R0 - 6 ? 0 : from.off); draw(); });
  maskSvg.addEventListener("pointerup", (e) => {
    if (from && !grab) { const [x, y] = point(e), cx = Math.floor(x / K + SIZE / 2), cy = Math.floor(y / K + SIZE / 2); if (cx >= 0 && cy >= 0 && cx < SIZE && cy < SIZE) { const c = cy * SIZE + cx; if (wall.has(c)) wall.delete(c); else wall.add(c); press($("mask-preset"), "preset", ""); draw(); } else if (Math.hypot(x, y) > R0 - 6) { yaw = Math.atan2(y, x); draw(); } }
    from = null;
  });
  maskSvg.addEventListener("pointercancel", () => { from = null; });
  maskSvg.addEventListener("keydown", (e) => { const d = { ArrowLeft: 1, ArrowRight: -1, ArrowUp: 1, ArrowDown: -1 }[e.key]; if (!d) return; e.preventDefault(); idle = false; yaw += d * (step || 9) * rad; draw(); });
  choice($("mask-step"), "step", (v) => { step = Number(v); draw(); }, step);
  const load = (v) => { preset = v; wall.clear(); PRE[v](); draw(); }; choice($("mask-preset"), "preset", load, preset); load(preset);
  let idle = !still, on = false; const spin = tween();
  onScreen(maskSvg, (v) => { if (v && !on && idle) { on = true; spin(3600, (k) => { if (!idle) return; yaw = 2 * Math.PI * ease(k); draw(); }); } }, 0.6);
}

// ── 2. layers and graph ─────────────────────────────────────────
const lay = $("layers-svg");
if (lay) {
  const DEG = [0, 45, 90, 135], n = DEG.length, GAP = 1.55;
  const REG = [
    { name: "Room A", pts: [[0, 0], [3, 0], [3, 1.1], [3, 1.9], [3, 3], [0, 3]], at: [1.35, 1.5] },
    { name: "Doorway", pts: [[3, 1.1], [4.3, 1.1], [4.3, 1.9], [3, 1.9]], at: [3.65, 1.5] },
    { name: "Room B", pts: [[4.3, 0], [7.3, 0], [7.3, 3], [4.3, 3], [4.3, 1.9], [4.3, 1.1]], at: [6, 1.5] },
  ];
  const NODE = [{ p: [0.9, 0.9], r: [0] }, { p: [3, 1.5], r: [0, 1] }, { p: [4.3, 1.5], r: [1, 2] }, { p: [6.4, 2.1], r: [2] }];
  const ok = [[1, 1, 1, 1], [1, 0, 0, 0], [1, 1, 1, 1]], from = 2, to = 2;
  let stage = 0, lift = 0, graph = 0, prog = 0, walk = 0; const run = tween(), go = tween();
  const v = isoView(lay, { width: 720, height: 560, centre: [3.65, 1.5], scale: 74, tilt: 0.52, azim: -0.32, limit: [-0.85, 0.5], at: [0.53, 0.78], redraw: () => draw() });
  const turn = 45 * rad / 0.5, move = (a, b, l) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.atan2(dy, dx) - DEG[l] * rad; return Math.hypot(dx, dy) * (Math.abs(Math.cos(t)) / 0.5 + Math.abs(Math.sin(t)) / 0.1); };
  const has = (i, l) => NODE[i].r.some((r) => ok[r][l]);
  const EDGES = []; for (let l = 0; l < n; l++) { for (let i = 0; i < 3; i++) EDGES.push({ a: [i, l], b: [i + 1, l], r: i }); if (l < n - 1) for (let i = 0; i < 4; i++) EDGES.push({ a: [i, l], b: [i, l + 1], spin: true }); }
  const alive = (e) => (e.spin ? NODE[e.a[0]].r.some((r) => ok[r][e.a[1]] && ok[r][e.b[1]]) : ok[e.r][e.a[1]]);
  function solve() {  // Dijkstra on 16 nodes
    const id = ([i, l]) => l * 4 + i, D = Array(16).fill(Infinity), P = Array(16).fill(-1), done = new Set(); if (!ok[0][from] || !ok[2][to]) return null; D[id([0, from])] = 0;
    for (;;) {
      let u = -1; for (let k = 0; k < 16; k++) if (!done.has(k) && D[k] < Infinity && (u < 0 || D[k] < D[u])) u = k; if (u < 0) break; done.add(u);
      for (const e of EDGES) { if (!alive(e)) continue; for (const [a, b] of [[e.a, e.b], [e.b, e.a]]) { if (id(a) !== u) continue; const c = D[u] + (e.spin ? turn : move(NODE[a[0]].p, NODE[b[0]].p, a[1])); if (c < D[id(b)] - 1e-9) { D[id(b)] = c; P[id(b)] = u; } } }
    }
    const end = id([3, to]); if (D[end] === Infinity) return null; const out = []; for (let k = end; k >= 0; k = P[k]) out.push([k % 4, Math.floor(k / 4)]); return { path: out.reverse(), cost: D[end] };
  }
  let sol = solve();
  function draw() {
    v.at = [0.53, 0.5 + 0.28 * lift]; const g = svgEl("g", {}), z = (l) => l * GAP * lift;
    for (let l = 0; l < n; l++) {
      if (l && lift < 0.02) break;
      const a = l ? clamp(lift * 1.5, 0, 1) : 1, y = z(l);
      g.append(v.poly([[-0.25, -0.25], [7.55, -0.25], [7.55, 3.25], [-0.25, 3.25]], y - 0.02, { fill: "#fff", stroke: "#c9cdd1", "stroke-width": 1.2, "fill-opacity": 0.86 * a, "stroke-opacity": a }));
      REG.forEach((r, i) => {
        const flat = lift < 0.02, open = flat ? ok[i].some(Boolean) : ok[i][l], base = i === 1 ? REGION_B : REGION;
        g.append(v.poly(r.pts, y, open ? { fill: base, "fill-opacity": (flat ? 1 : 0.7) * a, stroke: OUTLINE, "stroke-width": 1.4, "stroke-opacity": a } : { fill: "#f3f3f5", "fill-opacity": 0.8 * a, stroke: "#a9b0b6", "stroke-width": 1.3, "stroke-dasharray": "5 4", "stroke-opacity": a }));
      });
      if (lift > 0.4) { const t = clamp(lift * 2 - 0.9, 0, 1); g.append(Object.assign(v.robot(-1.05, 1.55, y, DEG[l] * rad, 0.86, 0.49)), v.text([-1.05, 0.3], y, DEG[l] + "°", { class: "lab", opacity: t })); }
      if (graph > 0) for (const e of EDGES) {
        if (!alive(e) || e.a[1] !== l) continue; const A = NODE[e.a[0]].p, B = NODE[e.b[0]].p;
        if (e.spin) g.append(v.line([[...A, 0], [...A, GAP * lift]], y, { stroke: EDGE, "stroke-width": 1.6, "stroke-dasharray": "4 4", opacity: 0.75 * graph })); else g.append(v.line([A, B], y + 0.01, { stroke: EDGE, "stroke-width": 1.6, opacity: 0.85 * graph }));
      }
      if (graph > 0) for (let i = 0; i < 4; i++) if (has(i, l)) g.append(v.dot(NODE[i].p, y, 5.5, { fill: VERTEX, stroke: EDGE, "stroke-width": 1.6, opacity: graph }));
    }
    if (lift < 0.98) REG.forEach((r) => g.append(v.text(r.at, 0, r.name, { class: "lab", opacity: 1 - lift })));
    if (prog > 0 && sol) {
      const P = sol.path.map(([i, l]) => [...NODE[i].p, z(l)]), Q = P.map(([x, y, h]) => v.project(x, y, h)), cut = [Q[0]]; let len = 0; const seg = Q.slice(1).map((q, i) => Math.hypot(q[0] - Q[i][0], q[1] - Q[i][1])), sum = seg.reduce((a, b) => a + b, 0) * prog;
      for (let i = 0; i < seg.length; i++) { if (len + seg[i] <= sum) { cut.push(Q[i + 1]); len += seg[i]; } else { const u = (sum - len) / seg[i]; cut.push([Q[i][0] + (Q[i + 1][0] - Q[i][0]) * u, Q[i][1] + (Q[i + 1][1] - Q[i][1]) * u]); break; } }
      const d = "M" + cut.map((q) => q[0].toFixed(1) + " " + q[1].toFixed(1)).join("L"); for (const [c, w] of [[EDGE, 8.4], [PATH, 6]]) g.append(svgEl("path", { d, fill: "none", stroke: c, "stroke-width": w, "stroke-linecap": "round", "stroke-linejoin": "round" }));
      const S = P[0], E = P[P.length - 1]; for (const [p, s, c, k] of [[S, "S", START, "#fff"], [E, "G", GOAL, "#fff"]]) { const q = v.project(...p); g.append(svgEl("circle", { cx: q[0], cy: q[1], r: 13, fill: c, stroke: "#fff", "stroke-width": 2 }), svgEl("text", { x: q[0], y: q[1] + 5, "text-anchor": "middle", class: "pin", style: "fill:" + k }, s)); }
      if (walk > 0) { const T = [0]; for (let i = 1; i < P.length; i++) T.push(T[i - 1] + Math.max(0.25, Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]) || 0.7)); const w = walk * T[T.length - 1]; let i = 0; while (i < T.length - 2 && T[i + 1] < w) i++; const u = clamp((w - T[i]) / (T[i + 1] - T[i]), 0, 1), a = P[i], b = P[i + 1], A = DEG[sol.path[i][1]], B = DEG[sol.path[i + 1][1]]; g.append(v.robot(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, (A + (B - A) * u) * rad, 0.86, 0.49)); }
    }
    lay.replaceChildren(g);
  }
  const NOTE = ["Three regions. In the doorway the robot only fits lengthwise.", "One copy of the floor per heading. A region appears only in the layers where the robot fits.", "Every dot is a place at one heading. Lines join the dots the robot can move or turn between.", ""];
  const say = () => { $("layers-note").textContent = stage < 3 ? NOTE[stage] : sol ? "Turn to 0°, pass the doorway, turn back: " + sol.cost.toFixed(1) + " s at the robot's speed limits." : "No path: these headings leave no way from S to G."; };
  function go2(s) {
    stage = Number(s); sol = solve(); say(); const a = [lift, graph, prog], b = [stage ? 1 : 0, stage > 1 ? 1 : 0, stage > 2 && sol ? 1 : 0]; walk = 0; go(0, () => {});
    run(still ? 0 : 900, (k) => { const e = ease(k); lift = a[0] + (b[0] - a[0]) * e; graph = a[1] + (b[1] - a[1]) * e; prog = a[2] + (b[2] - a[2]) * e; draw(); }, () => { if (stage > 2 && sol && !still) go(5200, (k) => { walk = Math.max(1e-3, k); draw(); }); });
  }
  const set = choice($("layers-stage"), "stage", go2, 0);
  const table = $("layers-table"), head = el("tr"); head.append(el("th")); DEG.forEach((d) => head.append(el("th", "", d + "°"))); table.append(head);
  REG.forEach((r, i) => { const tr = el("tr"); tr.append(el("th", "", r.name)); DEG.forEach((d, l) => { const td = el("td"), b = el("button", "bit", ok[i][l]); b.type = "button"; const lab = () => { b.textContent = ok[i][l]; b.setAttribute("aria-pressed", String(!!ok[i][l])); b.setAttribute("aria-label", r.name + ", heading " + d + " degrees, " + (ok[i][l] ? "fits" : "does not fit")); }; lab(); b.addEventListener("click", () => { ok[i][l] = ok[i][l] ? 0 : 1; lab(); if (stage === 0) set("1"); else go2(stage); }); td.append(b); tr.append(td); }); table.append(tr); });
  draw(); say(); autoplay(lay.closest(".card"), 4, set, (k) => [2200, 2800, 3200, 7500][k]);
}

// ── 3. ASA ──────────────────────────────────────────────────────
const asa = $("asa-svg");
if (asa) {
  // the mesh of the paper's figure; y points down there, so it is flipped here
  const P = {}, put = { A: [65, 1038.6], B: [116, 984], C: [210, 1038.6], D: [373.6, 984], E: [268, 1038.6], F: [338, 1106], G: [406.8, 1125.5], H: [427.7, 1091.4], I: [521.2, 1084.6], J: [523, 1138.6], K: [582, 1152], L: [622.7, 1120.7], M: [605.6, 1074.7], N: [565.8, 1060.5], O: [761.5, 1089], Q: [65, 1099.5], R: [216, 1115.6], S: [107, 947.2], T: [226.5, 933], U: [422, 945], V: [469.5, 1012.5] };
  for (const k in put) P[k] = [put[k][0], -put[k][1]];
  const SEQ = ["ABC", "BDEC", "DFE", "DHGF", "GHIJ", "IJKLMN", "MLO"], REST = ["ACQ", "QCER", "BSTD", "TUD", "HVNI"], CUT = ["BC", "DE", "DF", "GH", "IJ", "LM"], NUM = [[143, 1035], [238, 1024], [322, 1056], [384, 1086], [470, 1122], [570, 1117], [636, 1106]];
  const S = [100, -1020], G = [672, -1095.5], mid = (e) => [(P[e[0]][0] + P[e[1]][0]) / 2, (P[e[0]][1] + P[e[1]][1]) / 2];
  const cross = (p, q, e) => { const a = P[e[0]], b = P[e[1]], d = (p[0] - q[0]) * (a[1] - b[1]) - (p[1] - q[1]) * (a[0] - b[0]), t = ((p[0] - a[0]) * (a[1] - b[1]) - (p[1] - a[1]) * (a[0] - b[0])) / d; return [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]; };
  const FIRST = [S, ...CUT.map(mid), G], TAUT = [S, cross(S, P.E, "BC"), P.E, cross(P.E, P.H, "DF"), P.H, cross(P.H, G, "IJ"), cross(P.H, G, "LM"), G];
  const YAW = [0, -22.5, -45];
  // heading layers along the path: what each leg uses
  const LEG1 = [0, 0, 2, 2, 0, 0, 0], LEG2 = [1, 1, 1, 1, 0, 0, 0];
  const poly = SEQ.concat(REST), centre = [418, -1050];
  const ST = [
    { lift: 0, rest: 1, pull: 0, path: 0, legs: LEG1, num: 0, robot: 0, note: "The mesh, a start and a goal. Each pose has a position and a heading." },
    { lift: 1, rest: 1, pull: 0, path: 1, legs: LEG1, num: 0, robot: 0, note: "A* searches all heading layers at once. The path runs through the middles of shared edges and changes layer where the robot turns." },
    { lift: 0, rest: 0, pull: 0, path: 1, legs: LEG1, num: 1, robot: 0, note: "Only the order of the regions is kept: a corridor from start to goal." },
    { lift: 0, rest: 0, pull: 1, path: 1, legs: LEG1, num: 0, robot: 1, note: "The path is pulled tight like a string inside the corridor. It is shorter, but the old headings no longer match its direction." },
    { lift: 1, rest: 0, pull: 1, path: 1, legs: LEG2, num: 0, robot: 0, note: "The straight path is cut where it crosses region borders, and a second A* chooses the heading of every piece again." },
    { lift: 0, rest: 0, pull: 1, path: 1, legs: LEG2, num: 0, robot: 1, note: "The final path: short, and walked mostly forward." },
  ];
  let stage = 0, cur = { lift: 0, rest: 1, pull: 0, path: 0, num: 0 }, legs = LEG1, walk = 0; const run = tween(), go = tween(), GAP = 178;
  const v = isoView(asa, { width: 900, height: 500, centre, scale: 1.13, tilt: 0.9, azim: 0, limit: [-0.45, 0.45], at: [0.54, 0.5], redraw: () => draw() });
  const lerp = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  function draw() {
    const g = svgEl("g", {}), { lift, rest, pull, path, num } = cur; v.tilt = 0.9 - 0.42 * lift; v.at = [0.54, 0.5 + 0.34 * lift]; v.scale = 1.13 - 0.1 * lift;
    const z = (l) => (2 - l) * GAP * lift, pts = FIRST.map((p, i) => lerp(p, TAUT[i], pull)), order = lift < 0.02 ? [0] : [2, 1, 0];
    // way points with the layer of each leg; turns happen at the way points
    const way = []; pts.forEach((p, i) => { const a = i ? legs[i - 1] : 0, b = i < 7 ? legs[i] : 0; way.push([p, a]); if (a !== b) { const s = Math.sign(b - a); for (let l = a + s; l !== b + s; l += s) way.push([p, l]); } });
    for (const l of order) {
      const y = z(l), active = (name, k) => lift < 0.02 || (k < 7 && (legs[k] === l || (stage < 3 && k > 1 && k < 4 && l === 1)));
      const fade = lift < 0.02 ? 1 : l === 0 ? 1 : clamp(lift * 1.6, 0, 1);
      poly.forEach((name, k) => { if (k > 6 && rest < 0.02) return; const act = active(name, k); g.append(v.poly([...name].map((c) => P[c]), y, { fill: act ? (k > 6 || lift < 0.02 ? REGION : ACTIVE) : FADED, stroke: act ? OUTLINE : "#fff", "stroke-width": act ? 1.5 : 2, opacity: fade * (k > 6 ? rest : 1) })); });
      if (lift > 0.3) g.append(svgEl("g", { opacity: clamp(lift * 2 - 0.8, 0, 1) })), g.lastChild.append(v.robot(8, -1062, y, YAW[l] * rad, 56, 32), v.text([8, -1112], y, Math.abs(YAW[l]) + "°", { class: "lab" }));
    }
    if (num > 0) NUM.forEach((p, i) => g.append(v.text([p[0], -p[1] - 5], 0, i + 1, { class: "num", opacity: num })));
    if (path > 0) {
      const Q = way.map(([p, l]) => v.project(p[0], p[1], z(l))), d = "M" + Q.map((q) => q[0].toFixed(1) + " " + q[1].toFixed(1)).join("L");
      const long = Q.slice(1).reduce((a, q, i) => a + Math.hypot(q[0] - Q[i][0], q[1] - Q[i][1]), 0);
      for (const [c, w] of [[EDGE, 8.4], [pull > 0.01 && pull < 0.99 ? PULL : PATH, 6]]) g.append(svgEl("path", { d, fill: "none", stroke: c, "stroke-width": w, "stroke-linecap": "round", "stroke-linejoin": "round", "stroke-dasharray": path < 1 ? long * path + " " + long : null }));
      if (path > 0.98) way.slice(1, -1).forEach(([p, l], i) => { if (lift < 0.02 && pull > 0.98 && legs === LEG1) { if (p !== pts[2] && p !== pts[4]) return; } g.append(v.dot(p, z(l), 5, { fill: "#fff", stroke: EDGE, "stroke-width": 1.8 })); });
    }
    for (const [p, s, c, k] of [[S, "S", START, "#fff"], [G, "G", GOAL, "#fff"]]) { const q = v.project(p[0], p[1], z(0)); g.append(svgEl("circle", { cx: q[0], cy: q[1], r: 14, fill: c, stroke: "#fff", "stroke-width": 2 }), svgEl("text", { x: q[0], y: q[1] + 5.5, "text-anchor": "middle", class: "pin", style: "fill:" + k }, s)); }
    if (walk > 0) {
      const T = [0]; for (let i = 1; i < way.length; i++) T.push(T[i - 1] + (way[i][0] === way[i - 1][0] ? 34 : Math.hypot(way[i][0][0] - way[i - 1][0][0], way[i][0][1] - way[i - 1][0][1])));
      const w = walk * T[T.length - 1]; let i = 0; while (i < T.length - 2 && T[i + 1] < w) i++; const u = clamp((w - T[i]) / (T[i + 1] - T[i]), 0, 1), p = lerp(way[i][0], way[i + 1][0], u), a = YAW[way[i][1]], b = YAW[way[i + 1][1]]; g.append(v.robot(p[0], p[1], 0, (a + (b - a) * u) * rad, 56, 32));
    }
    asa.replaceChildren(g);
  }
  const setStage = (s) => {
    stage = Number(s); const to = ST[stage], a = { ...cur }; press($("asa-steps"), "step", stage); $("asa-note").textContent = to.note; $("asa-prev").disabled = stage === 0; $("asa-next").disabled = stage === ST.length - 1;
    const swap = legs !== to.legs; legs = to.legs; walk = 0; go(0, () => {}); if (swap && to.lift) a.path = 0;
    run(still ? 0 : 1100, (k) => { const e = ease(k); for (const q of ["lift", "rest", "pull", "num", "path"]) cur[q] = a[q] + (to[q] - a[q]) * e; draw(); }, () => { if (to.robot && !still) go(5200, (k) => { walk = Math.max(1e-3, k); draw(); }); });
  };
  const toStep = choice($("asa-steps"), "step", setStage); autoplay(asa.closest(".card"), 6, toStep, (k) => [2200, 3400, 2800, 7000, 3400, 7500][k]); $("asa-prev").addEventListener("click", () => setStage(Math.max(0, stage - 1))); $("asa-next").addEventListener("click", () => setStage(Math.min(ST.length - 1, stage + 1)));
  setStage(0);
}
