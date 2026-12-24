/* From geometry to a path: one small scene, shown at every step of the pipeline, tile by tile.
 * Offline all tiles go through the steps. Online, as in the paper, a person first steers the robot
 * with a stick and the tiles around it are built; it plans its own way only on the finished map. */
import * as THREE from "three";
import { $, near, choice, press, still, clamp, ease, onScreen } from "./ui.js";
import { createStage } from "./stage3d.js";
import { createQuadruped, isoMaterial, liveSteps } from "./robot.js";
import { createDriver, createTour, timed } from "./drive.js";
import { SE2Grid, FULL } from "./se2grid.js";
import { walkAlong } from "./route.js";
import { SAFE, SOME, MESH, REBUILT, OUTLINE, PATH, EDGE } from "./palette.js";

const NOTE = {
  offline: ["A finished map: the surface of the scene as triangles.", "The surface is cut into 0.1 m voxels.", "Voxels the robot can stand on are kept: flat enough, low enough steps, enough room overhead.", "Footprint masks test 40 headings on every voxel. Green: all fit. Orange: some fit.", "Voxels with the same headings are joined into polygons. This is the SE(2) NavMesh.", "The planner searches polygons and headings together."],
  online: ["Points from the robot's camera extend the reconstructed surface around it.", "Only the tiles that changed are cut into voxels again.", "Voxels the robot can stand on are kept.", "Footprint masks test 40 headings on every new voxel.", "Only the tiles that changed are rebuilt (green) and merged into the mesh. The rest (blue) stays as it was.", "The map is finished. Only now the robot plans its own path, on the complete mesh."],
};
const canvas = $("pipe-canvas");
if (canvas) near(canvas, () => { try { boot(); } catch (e) { console.warn("pipeline figure unavailable", e); canvas.parentElement.classList.add("failed"); } });

function boot() {
  const st = createStage(canvas, { background: 0xf3f6fe, minDistance: 4, maxDistance: 22 }), { scene } = st; st.camera.near = 1; st.camera.far = 60; st.camera.updateProjectionMatrix();   // thin layers need a fine depth range
  const G = new SE2Grid(64, 48, 0.1), T = G.tile, TW = G.tw, TH = G.th, R = 0.1, W = 6.4, H = 4.8;
  // ── the scene: boxes [x0, y0, z0, x1, y1, z1] ─────────────────
  const WALLS = [[3.0, 0, 0, 3.2, 2.0, 1.2], [3.0, 2.7, 0, 3.2, 4.8, 1.2], [0.9, 3.4, 0, 1.9, 4.2, 0.6], [1.2, 0, 0, 1.6, 1.0, 0.8], [4.4, 0, 1.0, 4.6, 4.8, 1.2]];
  const FLOORS = [[5.0, 2.6, 0, 5.4, 4.8, 0.2], [5.4, 2.6, 0, 6.4, 4.8, 0.4]];
  const high = (x, y) => (y > 2.6 && x > 5.4 ? 0.4 : y > 2.6 && x > 5.0 ? 0.2 : 0);
  G.occ.fill(0);
  const block = (x0, y0, x1, y1) => { for (let y = Math.round(y0 / R); y < Math.round(y1 / R); y++) for (let x = Math.round(x0 / R); x < Math.round(x1 / R); x++) G.occ[y * G.w + x] = 1; };
  WALLS.forEach(([x0, y0, z0, x1, y1]) => { if (z0 < 0.9) block(x0, y0, x1, y1); }); block(5.0, 2.5, 6.4, 2.6);
  G.rebuildAll();

  const solid = isoMaterial("#dfe2e5", "#8b9198", "#abb1b8"), slab = isoMaterial("#ffffff", "#b9bfc6", "#d3d7db"), wire = new THREE.LineBasicMaterial({ color: "#8a9097", transparent: true, opacity: 0.8 }), rim = new THREE.LineBasicMaterial({ color: OUTLINE });
  const flat = (c) => new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const KEPT = flat(MESH), FRESH = flat(REBUILT);
  const cube = new THREE.BoxGeometry(R * 0.93, R * 0.93, R * 0.93), vox = (() => { const m = isoMaterial("#ffffff", "#8b9198", "#b3b9bf"); m.vertexShader = "varying vec3 vN, vC; void main() { vN = normalize(mat3(modelMatrix) * normal); vC = instanceColor; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }"; m.fragmentShader = "uniform vec3 uX, uY; varying vec3 vN, vC; void main() { vec3 w = vN * vN; gl_FragColor = vec4(vC * (w.z + uX * 1.05 * w.x + uY * 1.05 * w.y), 1.0);\n#include <colorspace_fragment>\n}"; return m; })();
  const PAL = { grey: new THREE.Color("#d9dcdf"), dark: new THREE.Color("#a9b0b6"), ok: new THREE.Color("#ffffff"), ok2: new THREE.Color("#eef2f6"), safe: new THREE.Color(SAFE), some: new THREE.Color(SOME), none: new THREE.Color("#e6e8ea") };

  const M4 = new THREE.Matrix4(), tiles = [];
  const clip = (b, x0, y0, x1, y1) => { const c = [Math.max(b[0], x0), Math.max(b[1], y0), b[2], Math.min(b[3], x1), Math.min(b[4], y1), b[5]]; return c[3] - c[0] > 1e-6 && c[4] - c[1] > 1e-6 ? c : null; };
  function box(c, mat, lines) {
    const g = new THREE.BoxGeometry(c[3] - c[0], c[4] - c[1], c[5] - c[2]), m = new THREE.Mesh(g, mat); m.position.set((c[0] + c[3]) / 2, (c[1] + c[4]) / 2, (c[2] + c[5]) / 2);
    if (lines) m.add(new THREE.LineSegments(new THREE.WireframeGeometry(g), wire)); return m;
  }
  function polygonise(x0, y0, x1, y1) {
    const done = new Set(), out = [], key = (x, y) => G.mask[y * G.w + x] * 8 + Math.round(high((x + 0.5) * R, (y + 0.5) * R) / 0.2);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const v = key(x, y); if (v < 8 || done.has(y * G.w + x)) continue; let a = x, b = y;
      while (a + 1 < x1 && key(a + 1, y) === v && !done.has(y * G.w + a + 1)) a++;
      grow: while (b + 1 < y1) { for (let q = x; q <= a; q++) if (key(q, b + 1) !== v || done.has((b + 1) * G.w + q)) break grow; b++; }
      for (let r = y; r <= b; r++) for (let q = x; q <= a; q++) done.add(r * G.w + q);
      out.push([x * R, y * R, (a + 1) * R, (b + 1) * R, high((x + 0.5) * R, (y + 0.5) * R), Math.floor(v / 8) === FULL]);
    }
    return out;
  }
  for (let ty = 0; ty < TH; ty++) for (let tx = 0; tx < TW; tx++) {
    const x0 = tx * T * R, y0 = ty * T * R, x1 = x0 + T * R, y1 = y0 + T * R, root = new THREE.Group(), kinds = {}; scene.add(root);
    const add = (k) => { const g = new THREE.Group(); g.visible = false; root.add(g); kinds[k] = g; return g; };
    const solids = [...WALLS.map((b) => [b, solid]), ...FLOORS.map((b) => [b, slab]), [[0, 0, -0.12, W, H, 0], slab]].map(([b, m]) => [clip(b, x0, y0, x1, y1), m]).filter(([b]) => b);
    solids.forEach(([b, m]) => { (kinds.mesh || add("mesh")).add(box(b, m, true)); (kinds.pale || add("pale")).add(box(b, m, false)); });
    // points on every surface, as a depth camera would see them
    const pts = []; let seed = tx * 7 + ty * 31 + 1; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    solids.forEach(([b]) => { const s = [b[3] - b[0], b[4] - b[1], b[5] - b[2]], top = s[0] * s[1], ex = s[1] * s[2], ey = s[0] * s[2]; for (const [a, f] of [[top, () => [b[0] + rnd() * s[0], b[1] + rnd() * s[1], b[5]]], ...(b[5] > 0.05 ? [[ex, () => [b[0], b[1] + rnd() * s[1], b[2] + rnd() * s[2]]], [ey, () => [b[0] + rnd() * s[0], b[1], b[2] + rnd() * s[2]]]] : [])]) for (let i = 0; i < a * 420; i++) pts.push(...f().map((v) => v + (rnd() - 0.5) * 0.025)); });
    const pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3)); add("points").add(new THREE.Points(pg, new THREE.PointsMaterial({ color: "#4d5a66", size: 0.032 })));
    // voxels
    const cells = [], walls = [];
    for (let y = ty * T; y < (ty + 1) * T; y++) for (let x = tx * T; x < (tx + 1) * T; x++) { const cx = (x + 0.5) * R, cy = (y + 0.5) * R; if (!WALLS.some((b) => b[2] < 0.05 && cx > b[0] && cx < b[3] && cy > b[1] && cy < b[4])) cells.push([cx, cy, high(cx, cy) - R / 2, y * G.w + x]); }
    solids.forEach(([b, m]) => { if (m === solid) for (let z = b[2] + R / 2; z < b[5]; z += R) for (let y = b[1] + R / 2; y < b[4]; y += R) for (let x = b[0] + R / 2; x < b[3]; x += R) walls.push([x, y, z]); });
    cells.slice().forEach(([x, y, z]) => { for (let q = z - R; q > 0; q -= R) walls.push([x, y, q]); });
    for (const k of ["voxels", "stand", "yaw"]) {
      const g = new THREE.InstancedMesh(cube, vox, cells.length + walls.length); let i = 0;
      for (const [x, y, z, c] of cells) { const m = G.mask[c], odd = (Math.round(x / R - 0.5) + Math.round(y / R - 0.5)) & 1; g.setMatrixAt(i, M4.makeTranslation(x, y, z)); g.setColorAt(i++, k === "voxels" ? PAL.grey : G.occ[c] ? PAL.none : k === "stand" ? (odd ? PAL.ok : PAL.ok2) : m === FULL ? PAL.safe : m ? PAL.some : PAL.none); }
      for (const [x, y, z] of walls) { g.setMatrixAt(i, M4.makeTranslation(x, y, z)); g.setColorAt(i++, PAL.dark); }
      g.frustumCulled = false; add(k).add(g);
    }
    // polygons
    const pos = [[], []], edge = []; for (const [a, b, c, d, z, full] of polygonise(tx * T, ty * T, (tx + 1) * T, (ty + 1) * T)) { const h = z + 0.022, e = z + 0.032; pos[full ? 0 : 1].push(a, b, h, c, b, h, c, d, h, a, b, h, c, d, h, a, d, h); edge.push(a, b, e, c, b, e, c, b, e, c, d, e, c, d, e, a, d, e, a, d, e, a, b, e); }
    const pol = add("polys"), parts = pos.map((p, i) => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); const m = new THREE.Mesh(g, KEPT); pol.add(m); return m; }), eg = new THREE.BufferGeometry(); eg.setAttribute("position", new THREE.Float32BufferAttribute(edge, 3)); pol.add(new THREE.LineSegments(eg, rim));
    tiles.push({ root, kinds, parts, x: (x0 + x1) / 2, y: (y0 + y1) / 2, stage: -1, pop: 1, seen: false, order: tx + ty * 0.6 });
  }

  // ── path and robot ────────────────────────────────────────────
  const quad = createQuadruped(), lift = new THREE.Group(); lift.position.z = 0.02; lift.add(quad.root); scene.add(lift);
  const HOME = { x: 0.75, y: 2.2, yaw: Math.PI / 2 }, DECK = { x: 5.95, y: 4.0, yaw: Math.PI };
  /* A planned path: timed poses, a walk along them, and the yellow line. */
  function route(from, to) {
    const P = timed(G, high, from, to); if (P.length < 2) return null;
    const strip = (half, z, color) => { const pos = new Float32Array(P.length * 6), idx = []; let nx = 0, ny = 1; P.forEach((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); if (l > 1e-3) { nx = -dy / l; ny = dx / l; } pos.set([p[0] + nx * half, p[1] + ny * half, p[2] + z, p[0] - nx * half, p[1] - ny * half, p[2] + z], i * 6); if (i) idx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1); }); const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })); m.visible = false; scene.add(m); return m; };
    return { P, end: P[P.length - 1][4], go: walkAlong(quad, P, (x, y) => high(x, y)), lines: [strip(0.048, 0.05, EDGE), strip(0.034, 0.06, PATH)] };
  }
  const drop = (r) => r && r !== first && r.lines.forEach((m) => { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); });
  const first = route(HOME, DECK);

  // ── what every tile shows ─────────────────────────────────────
  let mode = "offline", stage = 0, t = 0, clock = 0, auto = !still, since = 0, way = first;
  const SHOW = [["mesh"], ["voxels"], ["stand"], ["yaw"], ["pale", "polys"], ["pale", "polys"]];
  function setTile(tl, s, pop) {
    if (tl.stage === s) return; tl.stage = s; tl.pop = pop ? 0 : 1; tl.root.visible = s >= 0; if (s < 0) return;
    const on = s === 0 && mode === "online" ? ["points"] : SHOW[s]; for (const k in tl.kinds) tl.kinds[k].visible = on.includes(k);
  }
  const tint = (tl, fresh) => { for (const p of tl.parts) p.material = fresh ? FRESH : KEPT; };

  // ── steering by hand ──────────────────────────────────────────
  /* What the camera sees: nearby tiles, and the next room only through the doorway. */
  const sees = (x, y, tl, far = 1.4) => { if (Math.max(Math.abs(tl.x - x), Math.abs(tl.y - y)) >= far) return false; if ((x - 3.1) * (tl.x - 3.1) >= 0) return true; const h = y + (tl.y - y) * (3.1 - x) / (tl.x - x); return h > 2.0 && h < 2.7; };
  const driver = createDriver(G, high, { speed: 0.85, spin: 1.5 }), walk = liveSteps(quad, (x, y) => high(x, y)), tour = createTour(G, high, driver, tiles, (x, y, tl) => sees(x, y, tl, 1.25));
  const box2 = $("pipe-stick"), pad = $("pipe-pad"), knob = pad.firstElementChild, says = $("pipe-hand"), count = $("pipe-mapped"), stick = { x: 0, y: 0 }, keys = new Set();
  let held = null, mine = false, idle = 0, mapping = true, wait = 0, shown = "";
  const say = (a, b) => { if (a + b === shown) return; shown = a + b; says.textContent = a; count.textContent = b; };
  const push = (e) => { const r = pad.getBoundingClientRect(), k = r.width * 0.34, x = (e.clientX - r.left - r.width / 2) / k, y = -(e.clientY - r.top - r.height / 2) / k, l = Math.max(1, Math.hypot(x, y)); held = [x / l, y / l]; mine = true; idle = 0; st.invalidate(); };
  pad.addEventListener("pointerdown", (e) => { if (!mapping) return; pad.setPointerCapture(e.pointerId); push(e); e.preventDefault(); pad.focus({ preventScroll: true }); });
  pad.addEventListener("pointermove", (e) => { if (held && pad.hasPointerCapture(e.pointerId)) push(e); });
  const letGo = () => { held = null; }; pad.addEventListener("pointerup", letGo); pad.addEventListener("pointercancel", letGo);
  const ARROW = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  pad.addEventListener("keydown", (e) => { if (ARROW[e.key] && mapping) { keys.add(e.key); mine = true; idle = 0; e.preventDefault(); st.invalidate(); } });
  pad.addEventListener("keyup", (e) => keys.delete(e.key)); pad.addEventListener("blur", () => keys.clear());
  /* The stick is meant as seen on the screen: up is away from the viewer. */
  const axes = () => { const c = st.camera.position, o = st.controls.target, x = o.x - c.x, y = o.y - c.y, l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
  function steer(dt) {
    const [fx, fy] = axes(); let want = [0, 0], hand = false;
    if (held) want = held; else if (keys.size) { for (const k of keys) { want[0] += ARROW[k][0]; want[1] += ARROW[k][1]; } const l = Math.max(1, Math.hypot(...want)); want = want.map((v) => v / l); }
    else if (mine && (still || (idle += dt) < 4)) want = [0, 0];
    else if (!still) { if (mine) { mine = false; tour.clear(); } hand = true; const d = tour.step(dt); if (d) want = [d[0] * fy - d[1] * fx, d[0] * fx + d[1] * fy]; }
    const k = held ? 1 : 1 - Math.exp(-dt * (hand ? 6 : 14)); stick.x += (want[0] - stick.x) * k; stick.y += (want[1] - stick.y) * k;
    knob.style.transform = "translate(" + (stick.x * 34).toFixed(1) + "%," + (-stick.y * 34).toFixed(1) + "%)";
    if (!hand) driver.step(dt, stick.x * fy + stick.y * fx, stick.y * fy - stick.x * fx);
    walk.step(dt, driver.pose);
    const p = driver.pose; let n = 0; for (const tl of tiles) { tl.here = sees(p.x, p.y, tl); if (tl.here) tl.seen = true; if (tl.seen) n++; }
    say(mine ? "You steer" : "Steered by a person", "Mapped " + n + " of " + tiles.length + " tiles" + (mine ? "" : ". Try the stick.")); return n === tiles.length;
  }
  function startMapping(p) {
    mapping = true; mine = false; held = null; keys.clear(); wait = 0; stick.x = stick.y = 0; tour.clear(); tiles.forEach((q) => { q.seen = q.here = q.skip = false; q.stage = -2; }); drop(way); way = null;
    driver.reset({ x: p.x, y: p.y, yaw: p.yaw }); walk.reset(driver.pose); box2.classList.remove("off"); steer(0);
  }
  /* The hand lets go: from here to the far end of the scene, then back, always on the finished map. */
  function startWalking() {
    mapping = false; held = null; keys.clear(); knob.style.transform = ""; tiles.forEach((q) => { q.seen = true; q.here = false; });
    const p = way && way !== first ? { x: way.P[way.P.length - 1][0], y: way.P[way.P.length - 1][1], yaw: way.P[way.P.length - 1][3] } : driver.pose, far = (g) => Math.hypot(g.x - p.x, g.y - p.y), old = way;
    way = route(p, far(HOME) > far(DECK) ? HOME : DECK) || first; drop(old); t = 0; box2.classList.add("off"); say("Nobody steers now", "The robot finds its own way.");
  }

  function apply(jump) {
    const online = mode === "online", show = stage === 5;
    tiles.forEach((tl) => {
      if (!online) { const due = since - tl.order * 0.09; if (jump || due > 0) setTile(tl, stage, !jump && !still); tint(tl, false); return; }
      setTile(tl, tl.here ? Math.min(stage, 4) : tl.seen ? 4 : -1, !jump && !still); tint(tl, tl.here && stage === 4);
    });
    if (way && (!online || !mapping)) { const i = way.go(t); way.lines.forEach((m) => { m.visible = show; m.geometry.setDrawRange(online ? i * 6 : 0, Infinity); }); }
    if (first !== way) first.lines.forEach((m) => { m.visible = false; });
    lift.visible = online || show;
  }
  st.frame = (dt) => {
    since += dt; let busy = false;
    if (mode === "online" && mapping) { const all = steer(dt); if (all && !held && !keys.size && (wait += dt) > 1.6) { startWalking(); set(5); } busy = true; }
    else if (stage === 5 && !still) { t += dt * 2.6; if (t > way.end + 3) { if (mode === "online") startWalking(); else t = 0; } busy = true; }
    apply(); tiles.forEach((tl) => { if (tl.pop < 1) { tl.pop = Math.min(1, tl.pop + dt * 3.2); const e = 1 - (1 - tl.pop) ** 3; tl.root.position.z = 0.32 * (1 - e); busy = true; } });
    if (auto) {  // until somebody clicks: every step on the finished map, the walk, then live mapping
      clock += dt; if (stage < 5) { if (clock > 2.8) { clock = 0; set(stage + 1); } } else if (t > way.end + 1.5) toMode("online"); busy = true;
    }
    if (since < 1.4) busy = true;
    return busy;
  };
  function set(s) { stage = Number(s); since = 0; if (stage === 5 && mode === "offline") t = 0; press($("pipe-steps"), "step", stage); $("pipe-note").textContent = NOTE[mode][stage]; if (still) apply(true); st.invalidate(); }
  choice($("pipe-steps"), "step", (v) => {
    auto = false; const s = Number(v);
    if (mode === "online") { if (s === 5 && mapping) startWalking(); else if (s < 5 && !mapping) { const e = way.P[way.go(t)]; startMapping({ x: e[0], y: e[1], yaw: e[3] }); } }
    set(s);
  });
  const toMode = choice($("pipe-mode"), "mode", (v) => {
    if (v === mode) return; mode = v; auto = false; box2.hidden = v !== "online"; $("pipe-first").textContent = v === "online" ? "Point cloud" : "Triangle map"; tiles.forEach((q) => { q.stage = -2; });
    if (v === "online") { startMapping(HOME); stage = 4; } else { drop(way); way = first; t = 0; mapping = false; }
    set(stage);
  }, mode);
  let on = false; onScreen(canvas, (v) => { on = v; });
  st.look([0, 0, 0], [W, H, 0.7], -112, 46, canvas.clientWidth > 1.5 * canvas.clientHeight ? 1 : 1.2); set(still ? 4 : 0); apply(true);
  if (location.search.includes("debug")) window.__pipe = { st, driver, tiles, get state() { return { mode, stage, mapping, mine, seen: tiles.filter((q) => q.seen).length, t, end: way && way.end }; } };
}
