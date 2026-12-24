/* Hero: the SE(2) NavMesh logo as a live 3D scene.
 *
 * The geometry is the logo's own, lifted back into 3D (logo-scene.js), and the
 * camera uses the same projection, so the SVG and the first 3D frame line up
 * and can be cross-faded. Without WebGL, or with reduced motion, the SVG stays. */
import * as THREE from "three";
import { LOGO } from "./logo-scene.js";
import { createQuadruped, isoMaterial, planSteps } from "./robot.js";
import { gaitLength } from "./steps.js";

const holder = document.getElementById("hero-scene");
const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
if (holder && !still) { try { boot(); } catch (e) { console.warn("hero scene unavailable", e); } }

function boot() {
  const canvas = holder.querySelector("canvas");
  const BLEED = 1.3;                       // canvas is 30 % larger than the SVG box
  const { z1: Z1, z2: Z2 } = LOGO;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0xffffff, 0);

  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-5 * BLEED, 5 * BLEED, 4.035 * BLEED, -4.035 * BLEED, 0.1, 80);
  cam.up.set(0, 0, 1);
  const target = new THREE.Vector3(...LOGO.target);
  const pivot = new THREE.Vector3(9.9, -1.6, 0.9);  // what the view turns around
  const az0 = THREE.MathUtils.degToRad(LOGO.azim), el0 = THREE.MathUtils.degToRad(LOGO.elev);
  const lookDir = (az, el) => new THREE.Vector3(-Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), -Math.sin(el));
  function setView(az, el) {
    // keep the pivot where the logo view shows it
    cam.position.copy(target).addScaledVector(lookDir(az0, el0), -30);
    cam.lookAt(target); cam.updateMatrixWorld();
    const p0 = pivot.clone().applyMatrix4(cam.matrixWorldInverse);
    const d = lookDir(az, el);
    cam.position.copy(pivot).addScaledVector(d, -30);
    cam.lookAt(pivot); cam.updateMatrixWorld();
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    cam.position.addScaledVector(right, -p0.x).addScaledVector(up, -p0.y);
    cam.updateMatrixWorld();
  }

  // ── building ──────────────────────────────────────────────────
  const floorMat = isoMaterial("#ebf1fd", "#9fb0da", "#c6d3ef");
  const wallMat = isoMaterial("#b9c9ec", "#7389c2", "#94a8d8");
  const slab = (shape, top, thick, mat = floorMat) => {
    const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 10 });
    const m = new THREE.Mesh(g, mat); m.position.z = top - thick; scene.add(m); return m;
  };
  const poly = (pts) => { const s = new THREE.Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); return s; };
  // rounded polygon: r per corner
  const rounded = (pts) => {
    const s = new THREE.Shape(), n = pts.length;
    pts.forEach(([x, y, r], i) => {
      const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
      const u = [a[0] - x, a[1] - y], v = [b[0] - x, b[1] - y], lu = Math.hypot(...u), lv = Math.hypot(...v), q = r || 0;
      const p = [x + (u[0] / lu) * q, y + (u[1] / lu) * q], e = [x + (v[0] / lv) * q, y + (v[1] / lv) * q];
      if (i) s.lineTo(...p); else s.moveTo(...p);
      if (q) s.quadraticCurveTo(x, y, ...e);
    });
    s.closePath(); return s;
  };
  const C = 0.42;
  slab(rounded([[6.35, -4.77, C], [13.7, -4.77, C], [13.7, -2.66], [6.35, -2.66, C]]), 0, 0.21);
  slab(rounded([[11.6, -0.3], [13.7, -0.3], [13.7, 1.8, C], [11.6, 1.8]]), Z1, 0.39);
  for (const [x, z] of [[8.45, Z2], [11.6, Z1]]) {  // backing under the two ramp joints, or they show a hairline
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 2.1), floorMat); m.position.set(x, 0.75, z - 0.014); scene.add(m);
  }
  for (let i = 0; i < 4; i++) {
    const y = -2.66 + i * 0.59, z = (Z1 / 5) * (i + 1);
    slab(poly([[11.6, y], [13.7, y], [13.7, y + 0.59], [11.6, y + 0.59]]), z, 0.39);
  }
  slab(rounded([[6.35, -4.77, C], [9.96, -4.77, C], [9.96, -0.83, C], [8.45, -0.83], [8.45, 1.8], [6.35, 1.8, C]]), Z2, 0.21);
  { // ramp: a sheared box from the landing to the upper floor
    const g = new THREE.BoxGeometry(3.15, 2.1, 0.21), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) - 0.105 + (Z1 + Z2) / 2 - (p.getX(i) / 3.15) * (Z2 - Z1));
    g.computeVertexNormals();
    // the walkable face keeps the plain floor colour
    const n = g.attributes.normal;
    for (let i = 0; i < n.count; i++) if (n.getZ(i) > 0.5) n.setXYZ(i, 0, 0, 1);
    const m = new THREE.Mesh(g, floorMat); m.position.set(10.025, 0.75, 0); scene.add(m);
  }
  for (const [x, y] of [[6.53, -2.88], [8.34, -2.83], [6.53, -4.53], [8.34, -4.56]]) {
    slab(poly([[x - 0.05, y - 0.05], [x + 0.05, y - 0.05], [x + 0.05, y + 0.05], [x - 0.05, y + 0.05]]), Z2 - 0.21, Z2 - 0.21);
  }
  for (const y of [-3.0, -4.44]) slab(rounded([[8.84, y - 0.066, 0.06], [11.21, y - 0.066, 0.06], [11.21, y + 0.066, 0.06], [8.84, y + 0.066, 0.06]]), 0.42, 0.42, wallMat);
  slab(poly([[6.35, -2.99], [6.51, -2.99], [6.51, -2.34], [6.35, -2.34]]), Z2 + 0.722, 0.722, wallMat);
  slab(rounded([[6.35, -2.99], [8.19, -2.99, 0.16], [8.19, -2.34, 0.16], [6.35, -2.34]]), Z2 + 0.906, 0.184, wallMat);

  const shade = (shape, z, opacity) => {
    const m = new THREE.Mesh(new THREE.ShapeGeometry(shape, 10), new THREE.MeshBasicMaterial({
      color: "#101a4a", transparent: true, opacity, depthWrite: false }));
    m.position.z = z; m.renderOrder = 4; scene.add(m);
  };
  shade(rounded([[6.35, -4.77, C], [9.96, -4.77], [9.96, -2.66], [6.35, -2.66, C]]), 0.019, 0.1);
  shade(rounded([[6.52, -2.99], [8.19, -2.99, 0.16], [8.19, -2.34, 0.16], [6.52, -2.34]]), Z2 + 0.019, 0.14);

  // ── route ─────────────────────────────────────────────────────
  const corners = [[7.858, -3.715, 0], [11.45, -3.715, 0], [11.929, -3.256, 0], [12.258, -2.926, 0.144], [12.258, -0.3, Z1], [12.258, -0.04, Z1],
    [11.864, 0.354, Z1], [11.6, 0.354, Z1], [8.448, 0.354, Z2], [8.186, 0.354, Z2], [7.792, -0.04, Z2], [7.792, -1.09, Z2], [8.712, -2.141, Z2],
    [8.712, -3.585, Z2], [8.582, -3.715, Z2], [7.531, -3.715, Z2]].map((p) => new THREE.Vector3(...p));
  const route = smooth(corners, 0.03, 0.3), S = [0];
  for (let i = 1; i < route.length; i++) S.push(S[i - 1] + route[i].distanceTo(route[i - 1]));
  const TOTAL = S[S.length - 1];
  const at = (s, out) => {
    const q = Math.max(0, Math.min(TOTAL, s));
    let lo = 0, hi = S.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= q) lo = m; else hi = m; }
    return out.lerpVectors(route[lo], route[hi], (q - S[lo]) / Math.max(1e-6, S[hi] - S[lo]));
  };

  // ── navmesh facets with a pulse that runs along the route ──────
  const pulse = { value: -5 };
  {
    const pos = [], col = [], arc = [], c = new THREE.Color();
    for (const f of LOGO.facets) {
      const contour = f.p.map((p) => new THREE.Vector2(p[0], p[1]));
      c.set(f.c);
      for (const t of THREE.ShapeUtils.triangulateShape(contour, [])) {
        const v = t.map((i) => f.p[i]);
        const up = (v[1][0] - v[0][0]) * (v[2][1] - v[0][1]) - (v[1][1] - v[0][1]) * (v[2][0] - v[0][0]);
        for (const q of up > 0 ? v : [v[0], v[2], v[1]]) {
          pos.push(q[0], q[1], q[2] + 0.004 + f.k * 0.0009); col.push(c.r, c.g, c.b); arc.push(nearestArc(q));
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("tint", new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute("arc", new THREE.Float32BufferAttribute(arc, 1));
    const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uPulse: pulse }, side: THREE.DoubleSide,
      vertexShader: "attribute vec3 tint; attribute float arc; varying vec3 vC; varying float vS; void main(){ vC=tint; vS=arc; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
      fragmentShader: "uniform float uPulse; varying vec3 vC; varying float vS; void main(){ float d=uPulse-vS; float w=d>0.0?exp(-d*1.1):exp(d*7.0); gl_FragColor=vec4(mix(vC,vec3(0.85,0.95,1.0),0.5*w),1.0);\n#include <colorspace_fragment>\n}",
    }));
    mesh.renderOrder = 3; scene.add(mesh);
  }
  function nearestArc(q) {
    let best = 0, d = 1e9;
    for (let i = 0; i < route.length; i += 2) {
      const r = route[i], e = (r.x - q[0]) ** 2 + (r.y - q[1]) ** 2 + 4 * (r.z - q[2]) ** 2;
      if (e < d) { d = e; best = S[i]; }
    }
    return best;
  }

  // ── path ribbon, arrows, rings, pin ───────────────────────────
  const yellow = new THREE.MeshBasicMaterial({ color: "#ffbf1f", side: THREE.DoubleSide });
  const white = new THREE.MeshBasicMaterial({ color: "#ffffff", side: THREE.DoubleSide });
  const pale = new THREE.MeshBasicMaterial({ color: "#ebf1fd", side: THREE.DoubleSide });
  scene.add(at3(new THREE.Mesh(ribbon(route, 0.05), yellow), 0, 0, 0.03, 5));
  function at3(m, x, y, z, order) { m.position.set(x, y, z); m.renderOrder = order; return m; }

  const lift = (sx, sy, z) => {  // logo pixel at height z -> world
    const Y = (sy + z * Math.cos(el0) * 100) / Math.sin(el0);
    return [(sx * Math.cos(az0) + Y * Math.sin(az0)) / 100, (sx * Math.sin(az0) - Y * Math.cos(az0)) / 100];
  };
  const arrowShape = (k) => poly([[0.36 * k, 0], [-0.26 * k, 0.28 * k], [-0.12 * k, 0], [-0.26 * k, -0.28 * k]]);
  const arrow = (x, y, z, yaw, pitch) => {
    const g = new THREE.Group();
    const a = new THREE.Mesh(new THREE.ShapeGeometry(arrowShape(1.22)), white); a.position.x = -0.01; a.renderOrder = 6;
    const b = new THREE.Mesh(new THREE.ShapeGeometry(arrowShape(1)), yellow); b.position.z = 0.012; b.renderOrder = 7;
    g.add(a, b); g.rotation.order = "ZYX"; g.rotation.z = yaw; g.rotation.y = -pitch; g.position.set(x, y, z + 0.07); scene.add(g);
  };
  { const p = lift(350, 581, 0); arrow(p[0], -3.715, 0, 0, 0); }
  arrow(10.1, 0.354, Z1 + ((11.6 - 10.1) / 3.15) * (Z2 - Z1), Math.PI, Math.atan((Z2 - Z1) / 3.15));
  { const p = lift(232, 301, Z2); arrow(p[0], p[1], Z2, -Math.PI / 2, 0); }
  const ringAt = (p) => {
    scene.add(at3(new THREE.Mesh(new THREE.CircleGeometry(0.23, 40), yellow), p.x, p.y, p.z + 0.075, 6));
    scene.add(at3(new THREE.Mesh(new THREE.CircleGeometry(0.115, 32), pale), p.x, p.y, p.z + 0.085, 7));
  };
  ringAt(route[0]); ringAt(route[route.length - 1]);

  const pin = new THREE.Group();
  {
    const s = new THREE.Shape(), r = 0.255, cy = 0.62, a = 0.52;
    s.moveTo(0, 0); s.lineTo(r * Math.cos(-a), cy + r * Math.sin(-a)); s.absarc(0, cy, r, -a, Math.PI + a, false); s.lineTo(0, 0);
    pin.add(new THREE.Mesh(new THREE.ShapeGeometry(s, 24), yellow));
    const h = new THREE.Mesh(new THREE.CircleGeometry(0.1, 28), white); h.position.set(0, cy, 0.01); pin.add(h);
    pin.children.forEach((m, i) => { m.renderOrder = 14 + i; });
    pin.position.copy(route[route.length - 1]); pin.position.z += 0.08; scene.add(pin);
  }

  // ── robots ────────────────────────────────────────────────────
  const a = new THREE.Vector3(), b = new THREE.Vector3(), p = new THREE.Vector3();
  const shadowGeo = new THREE.CircleGeometry(0.17, 20);
  const shadowMat = new THREE.MeshBasicMaterial({ color: "#0a1138", transparent: true, opacity: 0.2, depthWrite: false });
  // body pose at distance s along the route
  const frameAt = (s) => {
    at(s, p); at(s - 0.55, a); at(s + 0.55, b);
    const dx = b.x - a.x, dy = b.y - a.y;
    return { x: p.x, y: p.y, z: (a.z + b.z + p.z) / 3, yaw: Math.atan2(dy, dx), slope: (b.z - a.z) / Math.max(0.2, Math.hypot(dx, dy)) };
  };
  // gait length along the route, and back
  const GN = 600, gait = [0];
  for (let i = 1, y0 = frameAt(0).yaw; i <= GN; i++) { const y = frameAt((i / GN) * TOTAL).yaw; gait.push(gait[i - 1] + gaitLength(TOTAL / GN, 0, Math.atan2(Math.sin(y - y0), Math.cos(y - y0)), 0.9)); y0 = y; }
  const gaitAt = (s) => { const q = clamp((s / TOTAL) * GN, 0, GN), i = Math.min(GN - 1, Math.floor(q)); return gait[i] + (gait[i + 1] - gait[i]) * (q - i); };
  const atGait = (g) => { let lo = 0, hi = GN; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (gait[m] <= g) lo = m; else hi = m; } return ((lo + clamp((g - gait[lo]) / (gait[hi] - gait[lo]), 0, 1)) / GN) * TOTAL; };
  // walkable surface near height z; over the stairs that is the mesh across the step edges
  const groundAt = (x, y, z) => {
    const levels = [0];
    if (x > 11.4) levels.push(y > -0.3 ? Z1 : clamp(Z1 / 5 + (y + 2.66) * (Z1 / 5 / 0.59), 0, Z1));
    if (x <= 8.45 || y < -0.83) levels.push(Z2); else if (x <= 11.6 && y > -0.3) levels.push(Z1 + ((11.6 - x) / 3.15) * (Z2 - Z1));
    return levels.reduce((m, l) => (Math.abs(l - z) < Math.abs(m - z) ? l : m)) + 0.03;
  };
  const robots = [5.55, 15.2].map((s0) => {
    const q = createQuadruped({ length: 1.458, width: 0.789, height: 1.18, outline: 0.022 });
    const blobs = q.legs.map(() => { const m = new THREE.Mesh(shadowGeo, shadowMat); m.renderOrder = 8; q.root.add(m); return m; });
    scene.add(q.root);
    return { ...q, s: s0, walk: planSteps(q, { total: gait[GN], frame: (g) => frameAt(atGait(g)), ground: groundAt }), blobs };
  });
  const HOLD = 1.5, CYCLE = TOTAL + HOLD;
  const ease = (x) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
  let landed = 0;
  function place(r, ds) {
    r.s += ds; if (r.s >= CYCLE) r.s -= CYCLE;
    r.walk(gaitAt(r.s));
    r.blobs.forEach((m, i) => { const l = r.legs[i]; m.position.set(l.fx, l.fy, l.fz - l.air + 0.05); m.scale.setScalar(1 - Math.min(0.5, l.air * 3)); });
    const k = Math.min(ease(r.s / 0.8), 1 - ease((r.s - TOTAL - HOLD + 0.8) / 0.8));
    r.root.scale.setScalar(Math.max(0.001, k)); r.root.visible = k > 0.01;
    if (r.s > TOTAL && r.s - ds <= TOTAL) landed = 1;
  }

  // ── view control: slight parallax, drag to look around ────────
  let mx = 0, my = 0, daz = 0, del = 0, az = 0, el = 0, drag = null, released = -1e9;
  holder.addEventListener("pointermove", (e) => {
    const r = holder.getBoundingClientRect();
    if (drag) { daz = drag.daz - (e.clientX - drag.x) * 0.006; del = drag.del + (e.clientY - drag.y) * 0.005; daz = clamp(daz, -0.9, 0.7); del = clamp(del, -0.38, 0.75); return; }
    if (e.pointerType !== "mouse") return;
    mx = ((e.clientX - r.left) / r.width - 0.5) * 2; my = ((e.clientY - r.top) / r.height - 0.5) * 2;
  });
  holder.addEventListener("pointerleave", () => { mx = my = 0; });
  holder.addEventListener("pointerdown", (e) => { if (e.button) return; drag = { x: e.clientX, y: e.clientY, daz, del }; holder.setPointerCapture(e.pointerId); holder.classList.add("is-dragging"); });
  const drop = () => { drag = null; released = performance.now(); holder.classList.remove("is-dragging"); };
  holder.addEventListener("pointerup", drop); holder.addEventListener("pointercancel", drop);

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w && h) renderer.setSize(w, h, false);
  }
  new ResizeObserver(resize).observe(canvas); resize();

  let visible = true, last = 0, shown = false, T = 0;
  new IntersectionObserver((es) => { visible = es[0].isIntersecting; last = 0; if (visible) requestAnimationFrame(frame); }).observe(holder);
  function frame(now) {
    if (!visible || document.hidden) return;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0; last = now; T += dt;
    if (!drag && now - released > 1800) { daz *= Math.exp(-dt * 2.2); del *= Math.exp(-dt * 2.2); }
    az += (daz - mx * 0.07 - az) * Math.min(1, dt * 7); el += (del + my * 0.04 - el) * Math.min(1, dt * 7);
    setView(az0 + az, el0 + el);
    for (const r of robots) place(r, dt * 0.9);
    pulse.value = ((T * 4.2) % (TOTAL + 14)) - 5;
    landed *= Math.exp(-dt * 3);
    pin.quaternion.copy(cam.quaternion);
    pin.scale.setScalar(1 + 0.28 * landed + 0.02 * Math.sin(T * 2.4));
    renderer.render(scene, cam);
    if (!shown && T > 0.05) { shown = true; holder.classList.add("is-live"); }
    requestAnimationFrame(frame);
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden && visible) { last = 0; requestAnimationFrame(frame); } });
}

function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }

/* dense polyline with corners averaged over +-w */
function smooth(pts, step, w) {
  const d = [];
  for (let i = 1; i < pts.length; i++) {
    const n = Math.max(1, Math.round(pts[i].distanceTo(pts[i - 1]) / step));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) d.push(new THREE.Vector3().lerpVectors(pts[i - 1], pts[i], k / n));
  }
  const r = Math.round(w / step);
  return d.map((_, i) => {
    const k = Math.min(r, i, d.length - 1 - i), s = new THREE.Vector3();
    for (let j = -k; j <= k; j++) s.add(d[i + j]);
    return s.multiplyScalar(1 / (2 * k + 1));
  });
}

function ribbon(line, half) {
  const pos = [], idx = [];
  line.forEach((p, i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = (-(b.y - a.y) / l) * half, ny = ((b.x - a.x) / l) * half;
    pos.push(p.x + nx, p.y + ny, p.z, p.x - nx, p.y - ny, p.z);
    if (i) { const k = 2 * i; idx.push(k - 2, k - 1, k, k, k - 1, k + 1); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  return g;
}
