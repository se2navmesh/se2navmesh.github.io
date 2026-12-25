/* Planning tasks: four planners race along their own paths, and what each finds in a given planning time.
 * Path cost is the time the robot needs at its speed limits, so the race shows the cost directly. */
import * as THREE from "three";
import { $, el, svgEl, near, choice, chips, fill, showTip, hideTip, still, clamp } from "./ui.js";
import { loadPack } from "./pack.js";
import { createStage, clayMaterial } from "./stage3d.js";
import { regionMaterial, meshOf, scanOf, drop } from "./coverage.js";
import { createQuadruped } from "./robot.js";
import { walkAlong } from "./route.js";
import { PLANNER, REGION, FADED, OUTLINE, START, GOAL, EDGE } from "./palette.js";

// view: azimuth and elevation from which the scan hides nothing of the robots on their way
const TASKS = [
  { id: "00114", place: "Garage", text: "Up a narrow staircase to the next floor.", view: [140, 47] },
  { id: "00403", place: "Store", text: "Out of a tight aisle and around the shelf.", view: [100, 45] },
  { id: "00473", place: "Gym", text: "Up one floor, by the stairs and through a narrow doorway.", view: [-130, 63] },
  { id: "00654", place: "Forum", text: "Across the whole floor, through doorways and past furniture.", view: [-120, 47] },
  { id: "00700", place: "Studio", text: "Open space, no tight passage. Here RRT-SE2NM finds a first path slightly sooner, but ASA's path costs less.", view: [-80, 48] },
];
const RACERS = ["ASA", "PRM-SE2NM", "RRT*-SE2NM", "RRT-SE2NM"];

const box = $("race");
if (box) near(box, () => start().catch((e) => { console.warn("tasks unavailable", e); $("race-loading").textContent = "This figure could not be loaded."; }), "900px");

async function start() {
  const res = await fetch("./static/data/tasks.json"); if (!res.ok) throw new Error("tasks.json: " + res.status);
  const DATA = await res.json();
  chips($("task-chips"), "task", TASKS.map((t, i) => [i, "Task " + (i + 1) + ": " + t.place]));
  const curves = curveChart(DATA); let race = null, task = 0;
  const pick = (v) => { task = Number(v); $("task-text").textContent = TASKS[task].text; curves(task); if (race) race(task); };
  choice($("task-chips"), "task", pick, 0); pick(0);
  try { race = raceView(DATA); race(task); } catch (e) { console.warn("race unavailable", e); box.classList.add("failed"); }
}

// ── the race ────────────────────────────────────────────────────
function raceView(DATA) {
  const st = createStage($("race-canvas"), { background: 0xffffff, maxDistance: 90 }), note = $("race-loading");
  const clay = clayMaterial({ side: THREE.FrontSide }), line = new THREE.LineBasicMaterial({ color: OUTLINE, transparent: true, opacity: 0.22 });
  const pale = regionMaterial(REGION, REGION, FADED);
  const shade = (hex, k) => "#" + new THREE.Color(hex).multiplyScalar(k).getHexString();
  const rows = $("race-rows"), items = RACERS.map((name, k) => {
    const c = PLANNER[name].color, b = el("button", "race-row"), bar = el("span", "race-bar"), got = el("i"), val = el("output");
    b.type = "button"; b.setAttribute("aria-pressed", "true"); b.style.setProperty("--c", c); bar.append(got); b.append(el("span", "race-name", name), bar, val); rows.append(b);
    const quad = createQuadruped({ paint: [c, shade(c, 0.45), shade(c, 0.68)] }), lift = new THREE.Group(); lift.position.z = 0.08; lift.add(quad.root); lift.visible = false; st.scene.add(lift);
    const it = { name, k, quad, lift, bar, got, val, on: true, ribbon: null, wire: null, color: c };
    b.addEventListener("click", () => { it.on = !it.on; b.setAttribute("aria-pressed", String(it.on)); show(); });
    return it;
  });
  const flag = (text, color) => {
    const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d");
    g.fillStyle = color; g.beginPath(); g.arc(64, 52, 44, 0, 7); g.fill(); g.beginPath(); g.moveTo(34, 82); g.lineTo(64, 124); g.lineTo(94, 82); g.fill();
    g.fillStyle = "#fff"; g.font = "600 52px Inter, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, 64, 55);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, sizeAttenuation: false })); s.material.map.colorSpace = THREE.SRGBColorSpace;
    s.scale.set(0.062, 0.062, 1); s.center.set(0.5, 0.03); s.renderOrder = 20; s.visible = false; st.scene.add(s); return s;
  };
  const S = flag("S", START), G = flag("G", GOAL);
  let world = null, turn = 0, t = 0, end = 1, rate = 6, playing = false, seen = false, ready = false;
  const range = $("race-time"), play = $("race-play"), clock = $("race-clock");

  function prepare(it, path) {
    const P = path.poses, n = P.length; it.end = path.cost; it.P = P; it.go = walkAlong(it.quad, P);
    const pos = new Float32Array(n * 6), rim = new Float32Array(n * 6), idx = [], half = 0.045 + 0.012 * (3 - it.k), up = 0.09 + 0.012 * (3 - it.k), wire = [];
    let nx = 0, ny = 1;
    P.forEach((p, i) => {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); if (l > 1e-3) { nx = -dy / l; ny = dx / l; }
      pos.set([p[0] + nx * half, p[1] + ny * half, p[2] + up, p[0] - nx * half, p[1] - ny * half, p[2] + up], i * 6); const h = half + 0.028; rim.set([p[0] + nx * h, p[1] + ny * h, p[2] + up - 0.006, p[0] - nx * h, p[1] - ny * h, p[2] + up - 0.006], i * 6); wire.push(p[0], p[1], p[2] + up);
      if (i) idx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
    });
    const g = new THREE.BufferGeometry(), w = new THREE.BufferGeometry(), e = new THREE.BufferGeometry(); e.setAttribute("position", new THREE.BufferAttribute(rim, 3)); e.setIndex(idx); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); w.setAttribute("position", new THREE.Float32BufferAttribute(wire, 3));
    it.ribbon = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: it.color, side: THREE.DoubleSide })); it.wire = new THREE.Line(w, new THREE.LineBasicMaterial({ color: shade(it.color, 0.45), transparent: true, opacity: 0.6 })); it.edge = new THREE.Mesh(e, new THREE.MeshBasicMaterial({ color: EDGE, side: THREE.DoubleSide }));
    world.add(it.edge, it.ribbon, it.wire);
  }
  function show() {
    if (!ready) return;
    S.position.z = items[0].P[0][2] + 0.2 + 0.8 * clamp(1 - t / 4, 0, 1);
    for (const it of items) {
      it.i = it.go(Math.min(t, it.end)); it.lift.visible = it.ribbon.visible = it.edge.visible = it.wire.visible = it.on;
      for (const m of [it.ribbon, it.edge]) m.geometry.setDrawRange(0, t >= it.end ? Infinity : it.i * 6);
      it.got.style.width = (100 * Math.min(1, t / it.end)) + "%"; it.val.textContent = it.end.toFixed(1) + " s"; it.val.classList.toggle("in", t >= it.end);
    }
    range.value = Math.round((1000 * t) / end); clock.textContent = Math.round(t) + " s"; range.setAttribute("aria-valuetext", clock.textContent); st.invalidate();
  }
  const setPlay = (v) => { playing = v; play.textContent = v ? "Pause" : t >= end ? "Race again" : "Start race"; st.invalidate(); };
  play.addEventListener("click", () => { if (!playing && t >= end) t = 0; seen = true; setPlay(!playing); });
  range.addEventListener("input", () => { seen = true; setPlay(false); t = (range.value / 1000) * end; show(); });
  st.frame = (dt) => { if (playing) { t = Math.min(end, t + dt * rate); show(); if (t >= end) setPlay(false); } return playing; };
  const auto = () => { if (!seen && ready && !still && inView) { seen = true; setPlay(true); } };
  let inView = false; new IntersectionObserver((es) => { inView = es[0].isIntersecting; auto(); }, { threshold: 0.55 }).observe($("race-canvas"));

  const load = async (i) => {
    const my = ++turn, T = TASKS[i]; ready = false; setPlay(false); note.hidden = false; note.textContent = "Loading the scan…";
    const D = await loadPack("./static/regions/" + T.id + ".bin").catch(() => null); if (my !== turn) return;
    if (!D) { note.textContent = "This scan could not be loaded."; return; }
    if (world) drop(world);
    world = new THREE.Group(); const m = meshOf(D, "se2", pale, line, 0.04); pale.uniforms.uFade.value = 0; world.add(scanOf(D, clay), m); st.scene.add(world);
    items.forEach((it) => prepare(it, DATA[i].paths[it.name]));
    end = Math.max(...items.map((it) => it.end)); rate = items[0].end / (still ? 6 : 7); items.forEach((it) => { it.bar.style.width = (100 * it.end) / end + "%"; });
    const a = items[0].P[0], b = items[0].P.at(-1); S.position.set(a[0], a[1], a[2] + 1); G.position.set(b[0], b[1], b[2] + 0.25); S.visible = G.visible = true;
    const tall = new THREE.Points(new THREE.BufferGeometry().setFromPoints(items.flatMap((it) => it.P.flatMap((p) => [-0.5, 0.5].flatMap((q) => [new THREE.Vector3(p[0] + q, p[1], p[2] + 1), new THREE.Vector3(p[0], p[1] + q, p[2] + 1)])))));
    st.fit([...items.map((it) => it.wire), tall], ...T.view, 0.86); tall.geometry.dispose();   // room for the robots, not only for their paths
    t = still ? end : 0; ready = true; note.hidden = true; show(); if (seen && !still) setPlay(true); else auto();
  };
  if (location.search.includes("debug")) window.__race = { set: (v) => { seen = true; setPlay(false); t = v * end; show(); }, st };
  return load;
}

// ── success and SPC over planning time ──────────────────────────
function curveChart(DATA) {
  const box = $("curve-chart"), ORDER = ["ASA", "A*", "PRM-SE2NM", "PRM", "RRT*-SE2NM", "RRT*", "RRT-SE2NM", "RRT"], off = new Set();
  const style = (name) => ({ stroke: PLANNER[name].color, dash: PLANNER[name].dash, hollow: PLANNER[name].hollow });
  const mark = (name, x, y, r) => {
    const q = style(name), at = { fill: q.hollow ? "#fff" : q.stroke, stroke: q.hollow ? q.stroke : "#fff", "stroke-width": q.hollow ? 1.8 : 1 };
    if (PLANNER[name].mark === "square") return svgEl("rect", { x: x - r * 0.85, y: y - r * 0.85, width: r * 1.7, height: r * 1.7, ...at });
    return svgEl("path", { d: "M" + Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / 5, d = i % 2 ? r * 0.5 : r * 1.25; return (x + Math.cos(a) * d).toFixed(1) + " " + (y + Math.sin(a) * d).toFixed(1); }).join("L") + "Z", "stroke-linejoin": "round", ...at });
  };
  let task = 0, metric = 2, geo = null;
  const at = (c, x, k) => { let i = 0; while (i + 1 < c[0].length && c[0][i + 1] <= x) i++; return c[k][i]; };
  const legend = $("curve-legend");
  ORDER.forEach((name) => {
    const b = el("button", "key-toggle"), s = svgEl("svg", { width: 26, height: 10, "aria-hidden": "true" }), q = style(name); b.type = "button"; b.setAttribute("aria-pressed", "true");
    s.append(svgEl("line", { x1: 1, x2: 25, y1: 5, y2: 5, stroke: q.stroke, "stroke-width": 3, "stroke-dasharray": q.dash })); if (PLANNER[name].mark) s.append(mark(name, 13, 5, 4)); b.append(s, name); legend.append(b);
    b.addEventListener("click", () => { if (off.has(name)) off.delete(name); else off.add(name); b.setAttribute("aria-pressed", String(!off.has(name))); draw(); });
  });
  const label = (ms) => (ms < 1000 ? (ms < 10 ? ms.toFixed(ms < 3 ? 1 : 0) : Math.round(ms)) + " ms" : (ms / 1000).toFixed(ms < 9950 ? 1 : 0) + " s");
  function draw() {
    const W = Math.max(280, box.clientWidth), H = 300, m = { l: 42, r: 14, t: 14, b: 40 }, lo = 0, hi = 5;
    const x = (ms) => m.l + ((Math.log10(Math.max(1, ms)) - lo) / (hi - lo)) * (W - m.l - m.r), y = (v) => H - m.b - v * (H - m.t - m.b);
    const svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, width: W, height: H, role: "img", "aria-label": (metric === 1 ? "Success rate" : "SPC") + " of eight planners over planning time in task " + (task + 1) + ". ASA solves the task within about 0.1 s." });
    svg.append(svgEl("rect", { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, class: "panel" }));
    for (const v of [0, 0.25, 0.5, 0.75, 1]) svg.append(svgEl("line", { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: v ? "grid" : "axis" }), svgEl("text", { x: m.l - 8, y: y(v) + 4, class: "tick", "text-anchor": "end" }, metric === 1 ? v * 100 + "%" : v));
    [[1, "1 ms"], [10, "10 ms"], [100, "100 ms"], [1000, "1 s"], [1e4, "10 s"], [1e5, "100 s"]].forEach(([v, s], i) => svg.append(svgEl("text", { x: x(v), y: H - m.b + 18, class: "tick", "text-anchor": i === 5 ? "end" : i ? "middle" : "start" }, s)));
    svg.append(svgEl("text", { x: W - m.r, y: H - 4, class: "tick", "text-anchor": "end" }, "Planning time, log scale"));
    for (const name of ["RRT", "RRT-SE2NM", "RRT*", "RRT*-SE2NM", "PRM", "PRM-SE2NM", "ASA", "A*"]) {
      if (off.has(name)) continue;
      const c = DATA[task].curves[name], q = style(name), budget = c[0].length < 6; let d = "";
      c[0].forEach((ms, i) => { const X = x(ms).toFixed(1), Y = y(c[metric][i]).toFixed(1); d += !i ? "M" + X + " " + y(0).toFixed(1) : budget ? "L" + X + " " + Y : "H" + X + "V" + Y; });
      if (budget) d = d.replace(/^M\S+ \S+L(\S+) /, (s, X) => "M" + X + " "); else d += "H" + x(1e5).toFixed(1);
      svg.append(svgEl("path", { d, fill: "none", stroke: q.stroke, "stroke-width": name === "ASA" ? 3 : 2, "stroke-dasharray": q.dash, "stroke-linejoin": "round" }));
      if (budget) c[0].slice(1).forEach((ms, i) => svg.append(mark(name, x(ms), y(c[metric][i + 1]), 5)));
    }
    const cross = svgEl("g", { class: "cross" }), v = svgEl("line", { y1: m.t, y2: H - m.b }); cross.append(v); cross.style.display = "none"; svg.append(cross);
    box.replaceChildren(svg); geo = { x, m, W, cross, v, svg };
    fill($("curve-table"), ["Planner", "100 ms", "1 s", "10 s", "100 s"], ORDER.map((n) => [n, ...[100, 1000, 1e4, 1e5].map((ms) => { const v = at(DATA[task].curves[n], ms, metric); return metric === 1 ? Math.round(v * 100) + "%" : v.toFixed(2); })]));
  }
  const show = (ms, cx, cy) => {
    geo.cross.style.display = ""; geo.v.setAttribute("x1", geo.x(ms)); geo.v.setAttribute("x2", geo.x(ms));
    showTip(cx, cy, "After " + label(ms) + " of planning", ORDER.filter((n) => !off.has(n)).map((n) => { const v = at(DATA[task].curves[n], ms, metric); return [style(n).stroke, metric === 1 ? Math.round(v * 100) + "%" : v.toFixed(2), n]; }));
  };
  const out = () => { if (geo) geo.cross.style.display = "none"; hideTip(); };
  box.addEventListener("pointermove", (e) => { const r = geo.svg.getBoundingClientRect(), u = ((e.clientX - r.left) * (geo.W / r.width) - geo.m.l) / (geo.W - geo.m.l - geo.m.r); if (u < 0 || u > 1) { out(); return; } show(10 ** (u * 5), e.clientX, r.top + 10); });
  box.addEventListener("pointerleave", out); box.addEventListener("blur", out); box.tabIndex = 0;
  let key = 2; box.addEventListener("keydown", (e) => { const d = { ArrowLeft: -0.25, ArrowRight: 0.25 }[e.key]; if (!d) return; e.preventDefault(); key = clamp(key + d, 0, 5); const r = geo.svg.getBoundingClientRect(); show(10 ** key, r.left + geo.x(10 ** key), r.top + 40); });
  choice($("curve-metric"), "metric", (v) => { metric = Number(v); draw(); }, metric);
  new ResizeObserver(draw).observe(box);
  return (i) => { task = i; $("curve-title").textContent = "Task " + (i + 1) + ", 100 runs per planner"; draw(); };
}
