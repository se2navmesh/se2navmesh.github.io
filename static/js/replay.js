/* Online updates: replays the mesh that the online pipeline built during a recorded walk.
 * The asset stores a tile only when its geometry changed, so any moment can be rebuilt. */
import * as THREE from "three";
import { $, el, svgEl, near, still, clamp } from "./ui.js";
import { loadPack } from "./pack.js";
import { createStage, clayMaterial, quantGeometry } from "./stage3d.js";
import { createQuadruped, planSteps } from "./robot.js";
import { gaitLength } from "./steps.js";
import { MESH, REBUILT, OUTLINE, PATH, EDGE } from "./palette.js";

const canvas = $("replay-canvas");
if (canvas) near(canvas, () => boot().catch((e) => { console.warn("replay unavailable", e); $("replay-read").textContent = "The 3D replay could not be loaded."; }));

const mmss = (t) => Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");

async function boot() {
  const st = createStage(canvas, { background: 0xf3f6fe, maxDistance: 70 });
  const [D, surf] = await Promise.all([loadPack("./static/replay/walk.bin"), loadPack("./static/replay/surface.bin")]);
  const { scene, camera, controls } = st, T = D.duration, FRAMES = D.frame.length - 1;

  const clay = clayMaterial();
  const sg = quantGeometry(surf.pos, surf.tri, surf.lo, surf.step);
  sg.setAttribute("when", new THREE.BufferAttribute(Float32Array.from(surf.when, (v) => v * 2), 1));
  scene.add(new THREE.Mesh(sg, clay));

  // ── tiles ─────────────────────────────────────────────────────
  const n = D.tile.length, vAt = new Uint32Array(n + 1), iAt = new Uint32Array(n + 1), frameOf = new Uint16Array(n);
  for (let i = 0; i < n; i++) { vAt[i + 1] = vAt[i] + D.verts[i]; iAt[i + 1] = iAt[i] + D.tris[i]; }
  for (let f = 0; f < FRAMES; f++) for (let i = D.frame[f]; i < D.frame[f + 1]; i++) frameOf[i] = f;
  const tiles = Array.from({ length: D.tiles }, () => ({ writes: [], shown: -1, mesh: null }));
  for (let i = 0; i < n; i++) tiles[D.tile[i]].writes.push(i);
  const BLUE = new THREE.Color(MESH), GREEN = new THREE.Color(REBUILT), LINE = new THREE.LineBasicMaterial({ color: OUTLINE, transparent: true, opacity: 0.4 });
  const geos = new Map();
  function geometry(i) {
    if (geos.has(i)) return geos.get(i);
    const nv = D.verts[i], p = new Float32Array(nv * 3), o = vAt[i] * 3, tri = D.tri.subarray(iAt[i] * 3, iAt[i + 1] * 3);
    for (let k = 0; k < nv * 3; k++) p[k] = D.pos[o + k] * D.step;
    const pos = new THREE.BufferAttribute(p, 3), g = new THREE.BufferGeometry(), e = new THREE.BufferGeometry(), used = new Map(), edge = [];
    g.setAttribute("position", pos); g.setIndex(Array.from(tri));
    for (let t = 0; t < tri.length; t += 3) for (let k = 0; k < 3; k++) { const a = tri[t + k], b = tri[t + (k + 1) % 3], key = Math.min(a, b) * 256 + Math.max(a, b); used.set(key, (used.get(key) || 0) + 1); }
    for (const [key, c] of used) if (c === 1) edge.push(key >> 8, key & 255);
    e.setAttribute("position", pos); e.setIndex(edge);
    const out = [g, e]; geos.set(i, out); return out;
  }
  for (const t of tiles) {
    const mat = new THREE.MeshBasicMaterial({ color: BLUE, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    t.mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat); t.line = new THREE.LineSegments(new THREE.BufferGeometry(), LINE);
    t.mesh.position.z = 0.07; t.line.position.z = 0.075; t.mesh.visible = t.line.visible = false; scene.add(t.mesh, t.line);
  }

  // ── robot and trail ───────────────────────────────────────────
  const N = D.pose.length / 4, dt = D.poseDt, P = D.pose, gait = [0];
  const slope = (i) => { const a = Math.max(0, i - 2), b = Math.min(N - 1, i + 2), d = Math.hypot(P[b * 4] - P[a * 4], P[b * 4 + 1] - P[a * 4 + 1]); return d < 0.12 ? 0 : clamp((P[b * 4 + 2] - P[a * 4 + 2]) / d, -0.5, 0.5); };
  for (let i = 1; i < N; i++) {
    const a = (i - 1) * 4, b = i * 4, dx = P[b] - P[a], dy = P[b + 1] - P[a + 1], d = Math.hypot(dx, dy), turn = P[b + 3] - P[a + 3];
    gait.push(gait[i - 1] + (d < 0.012 && Math.abs(turn) < 0.02 ? 0 : gaitLength(d, d > 1e-4 ? Math.atan2(dy, dx) - P[a + 3] : 0, turn, 0.93)));
  }
  const poseAt = (q) => { const i = clamp(Math.floor(q), 0, N - 2), u = clamp(q - i, 0, 1), m = (k) => P[i * 4 + k] + (P[i * 4 + 4 + k] - P[i * 4 + k]) * u; return { x: m(0), y: m(1), z: m(2), yaw: m(3), slope: slope(i) * (1 - u) + slope(i + 1) * u }; };
  const atGait = (g) => { let lo = 0, hi = N - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (gait[m] <= g) lo = m; else hi = m; } return lo + (gait[hi] > gait[lo] ? clamp((g - gait[lo]) / (gait[hi] - gait[lo]), 0, 1) : 0); };
  const quad = createQuadruped(), lift = new THREE.Group(); lift.position.z = 0.09; lift.add(quad.root); scene.add(lift);
  const walk = planSteps(quad, { total: gait[N - 1], frame: (g) => poseAt(atGait(g)), ground: (x, y, z) => z });
  const trail = new THREE.BufferGeometry(), rim = new THREE.BufferGeometry(), tp = new Float32Array(N * 6), rp = new Float32Array(N * 6), ti = [], HALF = 0.055, RIM = 1.55;
  for (let i = 0; i < N; i++) {
    const a = Math.max(0, i - 1) * 4, b = Math.min(N - 1, i + 1) * 4, dx = P[b] - P[a], dy = P[b + 1] - P[a + 1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * HALF, ny = dx / l * HALF, z = P[i * 4 + 2] + 0.13;
    tp.set([P[i * 4] + nx, P[i * 4 + 1] + ny, z, P[i * 4] - nx, P[i * 4 + 1] - ny, z], i * 6);
    rp.set([P[i * 4] + nx * RIM, P[i * 4 + 1] + ny * RIM, z - 0.012, P[i * 4] - nx * RIM, P[i * 4 + 1] - ny * RIM, z - 0.012], i * 6);
    if (i) ti.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
  }
  trail.setAttribute("position", new THREE.BufferAttribute(tp, 3)); trail.setIndex(ti); rim.setAttribute("position", new THREE.BufferAttribute(rp, 3)); rim.setIndex(ti);
  for (const [g, color] of [[rim, EDGE], [trail, PATH]]) scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })));

  // ── how much changed, second by second ────────────────────────
  const svg = $("replay-bars"), clip = svgEl("clipPath", { id: "replay-done" }), bars = svgEl("rect", { x: 0, y: 0, width: 0, height: 26 }); clip.append(bars);
  let d = ""; const STEP = 2, top = 40;
  for (let f = 0; f < FRAMES; f += STEP) { let c = 0; for (let i = f; i < Math.min(FRAMES, f + STEP); i++) c += D.frame[i + 1] - D.frame[i]; const h = 26 * Math.min(1, c / top); d += "M" + (f + 0.25) + " 26v" + -h.toFixed(1) + "h1.5v" + h.toFixed(1) + "z"; }
  svg.setAttribute("viewBox", "0 0 " + FRAMES + " 26"); svg.setAttribute("preserveAspectRatio", "none");
  svg.append(clip, svgEl("path", { d, class: "todo" }), svgEl("path", { d, class: "done", "clip-path": "url(#replay-done)" }));

  // ── one moment ────────────────────────────────────────────────
  let t = 0, playing = false, rate = 6, view = "map", first = true;
  const goal = new THREE.Box3(), pt = new THREE.Vector3();
  const read = $("replay-read"), range = $("replay-time"), play = $("replay-play"), follow = $("replay-follow"), whole = $("replay-map");
  range.max = Math.floor(T * 10);
  function show() {
    const F = Math.min(FRAMES - 1, Math.floor(t / D.frameDt)); let alive = 0, fresh = 0;
    goal.makeEmpty();
    for (const tl of tiles) {
      let lo = -1, hi = tl.writes.length; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (frameOf[tl.writes[m]] <= F) lo = m; else hi = m; }
      const w = lo < 0 ? -1 : tl.writes[lo], full = w >= 0 && D.tris[w] > 0;
      if (w !== tl.shown) { tl.shown = w; tl.mesh.visible = tl.line.visible = full; if (full) { const [g, e] = geometry(w); tl.mesh.geometry = g; tl.line.geometry = e; } }
      if (!full) continue;
      alive++; const age = t - frameOf[w] * D.frameDt; if (age <= D.frameDt) fresh++;
      tl.mesh.material.color.copy(GREEN).lerp(BLUE, clamp((age - 1) / 2.5, 0, 1));
      const k = vAt[w] * 3; goal.expandByPoint(pt.set(D.pos[k] * D.step, D.pos[k + 1] * D.step, D.pos[k + 2] * D.step));
    }
    clay.uniforms.uNow.value = t + 1;
    const q = t / dt, qi = clamp(Math.floor(q), 0, N - 1), qn = Math.min(N - 1, qi + 1);
    walk(gait[qi] + (gait[qn] - gait[qi]) * clamp(q - qi, 0, 1));
    trail.setDrawRange(0, qi * 6); rim.setDrawRange(0, qi * 6);
    range.value = Math.round(t * 10); range.setAttribute("aria-valuetext", mmss(t) + " of " + mmss(T));
    read.replaceChildren(mmss(t) + " · rebuilt in the last second: ", el("b", "", fresh + " of " + alive + " tiles"));
    bars.setAttribute("width", (FRAMES * t) / T);
    st.invalidate();
  }

  // ── camera: frames the mesh so far, or follows the robot ──────
  const want = new THREE.Vector3(), dir = new THREE.Vector3(); let span = 12;
  function steer(step, jump) {
    if (view === "free") return false;
    const p = poseAt(t / dt), k = jump ? 1 : 1 - Math.exp(-step * 2.2);
    dir.copy(camera.position).sub(controls.target).normalize();
    let size;
    if (view === "follow") { want.set(p.x, p.y, p.z + 0.4); size = 9; }
    else { goal.expandByPoint(pt.set(p.x, p.y, p.z)); goal.getCenter(want); goal.getSize(pt); size = Math.max(9, Math.hypot(pt.x, pt.y) * (camera.aspect < 1.1 ? 1.6 : 1.08)); }
    const off = controls.target.distanceTo(want) + Math.abs(span - size);
    span += (size - span) * k; controls.target.lerp(want, k); camera.position.copy(controls.target).addScaledVector(dir, span);
    return off > 0.03;
  }
  controls.target.set(0, 0, 0); camera.position.set(-5, -9, 10.5);
  const setView = (v) => { view = v; span = camera.position.distanceTo(controls.target); follow.setAttribute("aria-pressed", String(v === "follow")); whole.setAttribute("aria-pressed", String(v === "map")); st.invalidate(); };
  controls.addEventListener("start", () => setView("free"));
  follow.addEventListener("click", () => setView(view === "follow" ? "map" : "follow")); whole.addEventListener("click", () => setView("map"));

  const setPlay = (v) => { playing = v; play.textContent = v ? "Pause" : t >= T ? "Replay" : "Play"; st.invalidate(); };
  play.addEventListener("click", () => { if (!playing && t >= T) t = 0; first = false; setPlay(!playing); });
  range.addEventListener("input", () => { first = false; setPlay(false); t = range.value / 10; show(); });
  $("replay-rate").addEventListener("click", (e) => { rate = { 3: 6, 6: 15, 15: 3 }[rate]; e.currentTarget.textContent = rate + "×"; });

  st.frame = (step) => {
    if (playing) { t = Math.min(T, t + step * rate); show(); if (t >= T) setPlay(false); }
    return steer(step) || playing;
  };
  t = still ? T : 24; show(); steer(0, true); canvas.parentElement.classList.add("ready");
  if (!still) new IntersectionObserver((es, io) => { if (es[0].isIntersecting && first) { io.disconnect(); setPlay(true); } }, { threshold: 0.6 }).observe(canvas);
  if (location.search.includes("debug")) window.__replay = { set: (v) => { first = false; setPlay(false); t = v; show(); steer(0, true); }, st };
}
