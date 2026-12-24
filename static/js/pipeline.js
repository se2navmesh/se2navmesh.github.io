/* From geometry to a path: one small scene, shown at every step of the pipeline, tile by tile.
 * Offline all tiles go through the steps; online only the ones around the walking robot. */
import * as THREE from "three";
import { $, near, choice, press, still, clamp, ease, onScreen } from "./ui.js";
import { createStage } from "./stage3d.js";
import { createQuadruped, isoMaterial } from "./robot.js";
import { SE2Grid, FULL, D_YAW, ROBOT } from "./se2grid.js";
import { walkAlong } from "./route.js";
import { SAFE, SOME, MESH, REBUILT, OUTLINE, PATH, EDGE } from "./palette.js";

const NOTE = {
  offline: ["A finished map: the surface of the scene as triangles.", "The surface is cut into 0.1 m voxels.", "Voxels the robot can stand on are kept: flat enough, low enough steps, enough room overhead.", "Footprint masks test 40 headings on every voxel. Green: all fit. Orange: some fit.", "Voxels with the same headings are joined into polygons. This is the SE(2) NavMesh.", "The planner searches polygons and headings together."],
  online: ["Points from the robot's camera extend the reconstructed surface around it.", "Only the tiles that changed are cut into voxels again.", "Voxels the robot can stand on are kept.", "Footprint masks test 40 headings on every new voxel.", "The rebuilt tiles (green) are merged into the mesh; the rest (blue) stays as it was.", "The robot plans on the mesh it has so far."],
};
const canvas = $("pipe-canvas");
if (canvas) near(canvas, () => { try { boot(); } catch (e) { console.warn("pipeline figure unavailable", e); canvas.parentElement.classList.add("failed"); } });

function boot() {
  const st = createStage(canvas, { background: 0xf3f6fe, minDistance: 4, maxDistance: 22 }), { scene } = st;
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
    const pos = [[], []], edge = []; for (const [a, b, c, d, z, full] of polygonise(tx * T, ty * T, (tx + 1) * T, (ty + 1) * T)) { const h = z + 0.012, e = z + 0.02; pos[full ? 0 : 1].push(a, b, h, c, b, h, c, d, h, a, b, h, c, d, h, a, d, h); edge.push(a, b, e, c, b, e, c, b, e, c, d, e, c, d, e, a, d, e, a, d, e, a, b, e); }
    const pol = add("polys"), parts = pos.map((p, i) => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); const m = new THREE.Mesh(g, KEPT); pol.add(m); return m; }), eg = new THREE.BufferGeometry(); eg.setAttribute("position", new THREE.Float32BufferAttribute(edge, 3)); pol.add(new THREE.LineSegments(eg, rim));
    tiles.push({ root, kinds, parts, x: (x0 + x1) / 2, y: (y0 + y1) / 2, stage: -1, pop: 1, seen: false, order: tx + ty * 0.6 });
  }

  // ── path and robot ────────────────────────────────────────────
  const plan = G.plan({ x: 0.75, y: 2.2, yaw: Math.PI / 2 }, { x: 5.95, y: 4.0, yaw: Math.PI }), way = (plan.ok ? plan.stages[2].pts : []), P = [];
  way.forEach((p, i) => { const last = P[i - 1]; let yaw = p.l * D_YAW, t = 0; if (last) { const d = Math.atan2(Math.sin(yaw - last[3]), Math.cos(yaw - last[3])); yaw = last[3] + d; t = last[4] + G.move(p.x - way[i - 1].x, p.y - way[i - 1].y, way[i - 1].l) + Math.abs(d) / ROBOT.omega; } P.push([p.x, p.y, high(p.x, p.y), yaw, t]); });
  P.forEach((p, i) => { let s = 0, n = 0; for (let k = -2; k <= 2; k++) { const q = P[i + k]; if (q) { s += high(q[0], q[1]); n++; } } p[2] = s / n; });
  const END = P[P.length - 1][4], quad = createQuadruped(), lift = new THREE.Group(); lift.position.z = 0.02; lift.add(quad.root); scene.add(lift);
  const go = walkAlong(quad, P, (x, y) => high(x, y));
  const strip = (half, z, color) => { const pos = new Float32Array(P.length * 6), idx = []; let nx = 0, ny = 1; P.forEach((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); if (l > 1e-3) { nx = -dy / l; ny = dx / l; } pos.set([p[0] + nx * half, p[1] + ny * half, p[2] + z, p[0] - nx * half, p[1] - ny * half, p[2] + z], i * 6); if (i) idx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1); }); const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })); scene.add(m); return m; };
  const path = [strip(0.048, 0.05, EDGE), strip(0.034, 0.06, PATH)];

  // ── what every tile shows ─────────────────────────────────────
  let mode = "offline", stage = 0, t = 0, clock = 0, auto = !still, since = 0;
  const SHOW = [["mesh"], ["voxels"], ["stand"], ["yaw"], ["pale", "polys"], ["pale", "polys"]];
  function setTile(tl, s, pop) {
    if (tl.stage === s) return; tl.stage = s; tl.pop = pop ? 0 : 1; tl.root.visible = s >= 0; if (s < 0) return;
    const on = s === 0 && mode === "online" ? ["points"] : SHOW[s]; for (const k in tl.kinds) tl.kinds[k].visible = on.includes(k);
  }
  const tint = (tl, fresh) => { for (const p of tl.parts) p.material = fresh ? FRESH : KEPT; };
  function apply(jump) {
    const online = mode === "online", i = go(t), p = P[i];
    tiles.forEach((tl) => {
      if (!online) { const due = since - tl.order * 0.09; if (jump || due > 0) setTile(tl, stage, !jump && !still); tint(tl, false); return; }
      const d = Math.max(Math.abs(tl.x - p[0]), Math.abs(tl.y - p[1])), here = d < 1.7; if (here) tl.seen = true;
      setTile(tl, here ? stage : tl.seen ? 4 : -1, !jump && !still); tint(tl, here && stage >= 4);
    });
    const show = stage === 5; path.forEach((m) => { m.visible = show; m.geometry.setDrawRange(show && online ? i * 6 : 0, Infinity); }); lift.visible = online || show;
  }
  st.frame = (dt) => {
    since += dt; let busy = false;
    if ((mode === "online" || stage === 5) && !still) { t += dt * 2.6; if (t > END + 3) { t = 0; if (mode === "online") tiles.forEach((q) => { q.seen = false; }); } busy = true; }
    apply(); tiles.forEach((tl) => { if (tl.pop < 1) { tl.pop = Math.min(1, tl.pop + dt * 3.2); const e = 1 - (1 - tl.pop) ** 3; tl.root.position.z = 0.32 * (1 - e); busy = true; } });
    if (auto) { clock += dt; if (clock > 2.8) { clock = 0; if (stage < 5) set(stage + 1); else auto = false; } busy = true; }
    if (since < 1.4) busy = true;
    return busy;
  };
  function set(s) { stage = Number(s); since = 0; if (stage === 5 && mode === "offline") t = 0; press($("pipe-steps"), "step", stage); $("pipe-note").textContent = NOTE[mode][stage]; if (still) apply(true); st.invalidate(); }
  choice($("pipe-steps"), "step", (v) => { auto = false; set(v); });
  choice($("pipe-mode"), "mode", (v) => { mode = v; auto = false; t = v === "online" ? 0.01 : 0; if (still && v === "online") t = END * 0.6; tiles.forEach((q) => { q.seen = false; q.stage = -2; }); if (still) for (let k = 0; k < t; k += 0.3) { const keep = t; t = k; apply(true); t = keep; } if (v === "online" && stage < 4) stage = 4; $("pipe-first").textContent = v === "online" ? "Point cloud" : "Triangle map"; set(stage); }, mode);
  let on = false; onScreen(canvas, (v) => { on = v; });
  st.look([0, 0, 0], [W, H, 0.7], -112, 46, 1.22); set(still ? 4 : 0); apply(true);
  if (location.search.includes("debug")) window.__pipe = { set: (m, s, time) => { auto = false; press($("pipe-mode"), "mode", m); mode = m; tiles.forEach((q) => { q.seen = false; q.stage = -2; }); stage = s; if (m === "online") for (let k = 0; k < time; k += 0.3) { t = k; apply(true); } t = time; since = 9; set(s); apply(true); }, st };
}
