/* A small 3D stage: camera, orbit, resize, and drawing only while visible and needed. z is up. */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { onScreen } from "./ui.js";

export function createStage(canvas, { background = null, fov = 32, minDistance = 2, maxDistance = 80 } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: background == null });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  if (background != null) renderer.setClearColor(background, 1); else renderer.setClearColor(0, 0);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 400);
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { enableDamping: true, dampingFactor: 0.12, maxPolarAngle: 1.45, minDistance, maxDistance, enableZoom: false, screenSpacePanning: false });
  canvas.style.touchAction = "pan-y";
  // the wheel scrolls the page until the figure has been grabbed once
  canvas.addEventListener("pointerdown", () => { controls.enableZoom = true; });
  canvas.addEventListener("pointerleave", () => { controls.enableZoom = false; });
  const st = { THREE, renderer, scene, camera, controls, canvas, frame: null, draw: null, width: 1, height: 1, visible: false };
  let need = true, raf = 0, last = 0, sized = false, framing = null;   // framing: a view asked for before the size was known
  st.invalidate = () => { need = true; if (st.visible && !raf) raf = requestAnimationFrame(loop); };
  function loop(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    const moving = st.frame ? st.frame(dt, now) : false, turned = controls.update();
    if (need || moving || turned) { need = false; if (st.draw) st.draw(); else renderer.render(scene, camera); }
    if (moving || turned) { if (!raf) raf = requestAnimationFrame(loop); } else if (!raf) last = 0;
  }
  controls.addEventListener("change", st.invalidate); controls.addEventListener("start", st.invalidate);
  new ResizeObserver(() => {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
    st.width = w; st.height = h; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    sized = true; if (framing) { const f = framing; framing = null; f(); }
    if (st.resized) st.resized(w, h);
    st.invalidate();
  }).observe(canvas);
  canvas.addEventListener("webglcontextrestored", () => setTimeout(st.invalidate, 0));   // the graphics driver was reset: draw again
  onScreen(canvas, (v) => { st.visible = v; last = 0; if (v) st.invalidate(); });

  /* Looks at a box from azimuth and elevation (degrees), so that it fills the frame. */
  st.look = (min, max, azim, elev, zoom = 1) => {
    if (!sized) framing = () => st.look(min, max, azim, elev, zoom);
    const lo = new THREE.Vector3(...min), hi = new THREE.Vector3(...max), c = lo.clone().add(hi).multiplyScalar(0.5);
    const a = (azim * Math.PI) / 180, e = (elev * Math.PI) / 180, d = new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e));
    const tv = Math.tan((camera.fov * Math.PI) / 360), th = tv * camera.aspect;
    const right = new THREE.Vector3(-Math.sin(a), Math.cos(a), 0), up = new THREE.Vector3().crossVectors(d, right);
    let far = 0; const p = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
      p.set(i & 1 ? hi.x : lo.x, i & 2 ? hi.y : lo.y, i & 4 ? hi.z : lo.z).sub(c);
      far = Math.max(far, p.dot(d) + Math.max(Math.abs(p.dot(right)) / th, Math.abs(p.dot(up)) / tv));
    }
    controls.target.copy(c); camera.position.copy(c).addScaledVector(d, (far * 1.04) / zoom); controls.update(); st.invalidate();
  };
  /* Same, but fits the points of the given objects tightly and centres them in the frame. */
  st.fit = (objects, azim, elev, fill = 0.92) => {
    if (!sized) framing = () => st.fit(objects, azim, elev, fill);
    const pts = [];
    for (const o of objects) { o.updateMatrixWorld(true); o.traverse((m) => { const p = m.geometry && m.geometry.attributes.position; if (!p) return; const k = Math.max(1, Math.floor(p.count / 2500)); for (let i = 0; i < p.count; i += k) pts.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld)); }); }
    if (!pts.length) return;
    const a = (azim * Math.PI) / 180, e = (elev * Math.PI) / 180, d = new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e));
    const right = new THREE.Vector3(-Math.sin(a), Math.cos(a), 0), up = new THREE.Vector3().crossVectors(d, right), tv = Math.tan((camera.fov * Math.PI) / 360), th = tv * camera.aspect;
    const c = new THREE.Box3().setFromPoints(pts).getCenter(new THREE.Vector3()), q = new THREE.Vector3(); let dist = 30;
    for (let n = 0; n < 12; n++) {
      let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
      for (const p of pts) { q.copy(p).sub(c); const w = Math.max(0.2, dist - q.dot(d)), x = q.dot(right) / w / th, y = q.dot(up) / w / tv; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      c.addScaledVector(right, ((x0 + x1) / 2) * th * dist).addScaledVector(up, ((y0 + y1) / 2) * tv * dist);
      dist *= Math.max(x1 - x0, y1 - y0) / 2 / fill;
    }
    controls.target.copy(c); camera.position.copy(c).addScaledVector(d, dist); controls.update(); st.invalidate();
  };
  st.dispose = () => renderer.dispose();
  return st;
}

/* Matte grey model material: soft light from above, optional cut height and reveal time. */
export function clayMaterial(extra = {}) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide, extensions: { derivatives: true },
    uniforms: { uTop: { value: new THREE.Color("#f1f2f4") }, uSide: { value: new THREE.Color("#b9bfc6") }, uCut: { value: 1e6 }, uNow: { value: 1e6 }, uFade: { value: 1 } },
    vertexShader: `
      attribute float when; varying vec3 vW; varying float vT;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vT = when; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `
      uniform vec3 uTop, uSide; uniform float uCut, uNow, uFade; varying vec3 vW; varying float vT;
      void main() {
        if (vW.z > uCut || vT > uNow) discard;
        vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
        float up = abs(n.z), side = 0.5 + 0.5 * abs(dot(n.xy, vec2(0.8, 0.6)));
        vec3 c = mix(uSide * mix(0.82, 1.04, side), uTop, smoothstep(0.25, 0.95, up));
        gl_FragColor = vec4(c, uFade);
        #include <colorspace_fragment>
      }`,
    ...extra,
  });
}

/* Quantised positions to a geometry in metres. */
export function quantGeometry(pos, tri, lo, step) {
  const g = new THREE.BufferGeometry(), p = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) p[i + k] = lo[k] + pos[i + k] * step;
  g.setAttribute("position", new THREE.BufferAttribute(p, 3));
  if (tri) g.setIndex(new THREE.BufferAttribute(tri, 1));
  return g;
}
