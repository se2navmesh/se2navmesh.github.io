/* Coverage: one scan and two meshes, with a divider between them or on top of each other. */
import * as THREE from "three";
import { $, el, near, choice, chips, tipOn, fill, clamp, press, still } from "./ui.js";
import { AREA, OUTLINE } from "./palette.js";
import { loadPack } from "./pack.js";
import { createStage, clayMaterial, quantGeometry } from "./stage3d.js";
import { SCENES } from "./results-data.js";

export const VIEWS = {  // azimuth and elevation that show most of the floor
  "00114": [-72, 47], "00403": [-60, 52], "00473": [-65, 50], "00654": [-75, 50], "00700": [-80, 48], "00797": [-60, 52],
};

/* Flat polygon colours. Regions other than the largest one can be faded. */
export function regionMaterial(safe, some, pale) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    uniforms: { uSafe: { value: new THREE.Color(safe) }, uSome: { value: new THREE.Color(some) }, uPale: { value: new THREE.Color(pale) }, uFade: { value: 1 } },
    vertexShader: "attribute float rank, safe; varying float vR, vS; void main() { vR = rank; vS = safe; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform vec3 uSafe, uSome, uPale; uniform float uFade; varying float vR, vS; void main() { vec3 c = mix(uSome, uSafe, step(0.5, vS)); if (vR > 0.5) c = mix(c, uPale, uFade); gl_FragColor = vec4(c, 1.0);\n#include <colorspace_fragment>\n}",
  });
}
export function meshOf(D, name, material, line, lift) {
  const g = quantGeometry(D[name + "Pos"], D[name + "Tri"], D.lo, D.step), e = new THREE.BufferGeometry(), group = new THREE.Group();
  g.setAttribute("rank", new THREE.BufferAttribute(Float32Array.from(D[name + "Rank"]), 1));
  g.setAttribute("safe", new THREE.BufferAttribute(Float32Array.from(D[name + "Safe"]), 1));
  e.setAttribute("position", g.getAttribute("position")); e.setIndex(new THREE.BufferAttribute(D[name + "Edge"], 1));
  group.add(new THREE.Mesh(g, material), new THREE.LineSegments(e, line)); group.position.z = lift; g.computeBoundingBox();
  return group;
}
export const scanOf = (D, material) => new THREE.Mesh(quantGeometry(D.clayPos, D.clayTri, D.lo, D.step), material);
export const drop = (group) => { group.traverse((o) => o.geometry && o.geometry.dispose()); group.removeFromParent(); };

let scene = 0, metric = "largest", mode = "divider", show3d = null;
const box = $("coverage");
if (box) {
  chips($("compare-scenes"), "scene", SCENES.map((s, i) => [i, s.name]));
  const rows = $("area-rows"), bars = [];
  SCENES.forEach((s, i) => {
    const r = el("button", "bar-row"); r.type = "button"; r.dataset.scene = i;
    const plot = el("span", "bar-plot"), pair = [];
    for (const cls of ["ours", "other"]) { const line = el("span", "bar-line"), bar = el("i", "bar " + cls), val = el("span", "bar-val"); line.append(bar, val); plot.append(line); pair.push([bar, val]); }
    r.append(el("span", "bar-name", s.name), plot); rows.append(r); bars.push(pair);
    tipOn(r, () => s.name, () => [[AREA.ours.mid, s[metric][1].toFixed(1) + " m²", "SE(2) NavMesh"], [AREA.classic.mid, s[metric][0].toFixed(1) + " m²", "classical NavMesh"], [null, (s[metric][1] / s[metric][0]).toFixed(1) + "×", "ratio"]]);
  });
  const paint = () => {
    rows.dataset.show = metric;
    const max = Math.max(...SCENES.map((s) => s[metric][1]));
    SCENES.forEach((s, i) => [1, 0].forEach((side, k) => { bars[i][k][0].style.width = (100 * s[metric][side]) / max + "%"; bars[i][k][1].textContent = s[metric][side].toFixed(0); }));
    if (show3d) { show3d.fade(metric === "largest"); show3d.mode(mode); }
    const s = SCENES[scene];
    $("cov-ours").textContent = s[metric][1].toFixed(1) + " m²"; $("cov-other").textContent = s[metric][0].toFixed(1) + " m²";
  };
  choice($("area-metric"), "metric", (v) => { metric = v; paint(); }, metric);
  choice($("cover-view"), "view", (v) => { mode = v; box.classList.toggle("added", v === "added"); $("cover-legend").hidden = v === "added"; $("added-legend").hidden = v !== "added"; paint(); }, mode);
  const pick = (i) => {
    scene = Number(i); const s = SCENES[scene];
    press($("compare-scenes"), "scene", scene); press(rows, "scene", scene);
    $("compare-facts").textContent = s.name + ": " + s.polygons[1].toLocaleString("en") + " polygons built in " + s.build[1].toFixed(0) + " ms. The classical NavMesh has " + s.polygons[0].toLocaleString("en") + ", built in " + s.build[0].toFixed(0) + " ms.";
    paint(); if (show3d) show3d.load(s.id);
  };
  choice($("compare-scenes"), "scene", pick); choice(rows, "scene", pick); pick(0);
  fill($("area-table"), ["Scene", "Classical, total", "SE(2), total", "Classical, largest region", "SE(2), largest region"], SCENES.map((s) => [s.name, ...[s.total, s.largest].flat().map((v) => v.toFixed(1) + " m²")]));
  near(box, () => { try { show3d = viewer(); paint(); show3d.load(SCENES[scene].id); } catch (e) { console.warn("coverage viewer unavailable", e); box.classList.add("failed"); } });
}

function viewer() {
  const canvas = $("coverage-canvas"), note = $("coverage-loading"), cut = $("coverage-cut");
  const st = createStage(canvas, { background: 0xffffff, maxDistance: 90 });
  const clay = clayMaterial({ side: THREE.FrontSide }), line = new THREE.LineBasicMaterial({ color: OUTLINE, transparent: true, opacity: 0.16 });
  const ours = regionMaterial(AREA.ours.mid, "#5fb8ac", AREA.ours.pale), other = regionMaterial(AREA.classic.mid, AREA.classic.mid, AREA.classic.pale);
  // the second view: the classical mesh, and under it the part that only the SE(2) NavMesh covers, which grows in
  const extra = regionMaterial(AREA.ours.mid, AREA.ours.mid, AREA.ours.pale), floor = new THREE.Color("#f1f2f4"), full = ["uSafe", "uSome", "uPale"].map((k) => [extra.uniforms[k].value, extra.uniforms[k].value.clone()]);
  let world = null, a = null, b = null, at = 0.5, turn = 0, added = false, grown = 0;
  const grow = (v) => { grown = v; for (const [c, end] of full) c.copy(floor).lerp(end, v); };
  const dress = () => { if (!a) return; a.children[0].material = added ? extra : ours; b.position.z = added ? 0.09 : 0.05; };
  st.frame = (dt) => { if (!added || !world || grown >= 1) return false; grow(still ? 1 : Math.min(1, grown + dt / 1.2)); return true; };
  st.controls.addEventListener("start", () => cut.classList.add("quiet")); st.controls.addEventListener("end", () => cut.classList.remove("quiet"));
  st.draw = () => {
    if (!world) return;
    if (added) { a.visible = b.visible = true; st.renderer.render(st.scene, st.camera); return; }
    const { renderer, scene: sc, camera, width: w, height: h } = st, x = Math.round(w * at);
    renderer.setScissorTest(true);
    a.visible = true; b.visible = false; renderer.setScissor(0, 0, x, h); renderer.render(sc, camera);
    a.visible = false; b.visible = true; renderer.setScissor(x, 0, w - x, h); renderer.render(sc, camera);
    renderer.setScissorTest(false);
  };
  const place = (v) => { at = clamp(v, 0.02, 0.98); cut.style.left = at * 100 + "%"; cut.setAttribute("aria-valuenow", Math.round(at * 100)); st.invalidate(); };
  cut.addEventListener("pointerdown", (e) => { cut.setPointerCapture(e.pointerId); e.preventDefault(); cut.focus({ preventScroll: true }); });
  cut.addEventListener("pointermove", (e) => { if (!cut.hasPointerCapture(e.pointerId)) return; const r = canvas.getBoundingClientRect(); place((e.clientX - r.left) / r.width); });
  cut.addEventListener("keydown", (e) => { const d = { ArrowLeft: -0.03, ArrowRight: 0.03, Home: -1, End: 1 }[e.key]; if (d) { e.preventDefault(); place(at + d); } });
  place(0.5);
  return {
    fade: (v) => { ours.uniforms.uFade.value = other.uniforms.uFade.value = extra.uniforms.uFade.value = v ? 1 : 0; st.invalidate(); },
    mode: (v) => { if (added === (v === "added")) return; added = v === "added"; grow(0); dress(); st.invalidate(); },
    async load(id) {
      const my = ++turn; note.textContent = "Loading the scan…"; note.hidden = false;
      try {
        const D = await loadPack("./static/regions/" + id + ".bin"); if (my !== turn) return;
        if (world) drop(world);
        world = new THREE.Group(); a = meshOf(D, "se2", ours, line, 0.05); b = meshOf(D, "classic", other, line, 0.05);
        world.add(scanOf(D, clay), a, b); st.scene.add(world); note.hidden = true; grow(0); dress();
        st.fit([a, b], ...VIEWS[id], 0.86);
      } catch (e) { if (my === turn) note.textContent = "This scan could not be loaded."; console.warn(e); }
    },
  };
}
