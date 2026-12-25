/* Results: small charts, plain HTML and SVG. */
import { PLANNERS, UPDATES, REFINE } from "./results-data.js";
import { $, el, svgEl, press, showTip, hideTip, tipOn, fill, choice, still, clamp, ease } from "./ui.js";
import { PLANNER, UPDATE, STAGE } from "./palette.js";

// ── planners ────────────────────────────────────────────────────
const plan = $("plan-rows");
if (plan) {
  let where = "Studio";
  const items = PLANNERS.map((p) => {
    const r = el("div", "bar-row plan"); r.tabIndex = 0;
    const name = el("span", "bar-name", p[0]), sr = el("span", "bar-sr"), plot = el("span", "bar-plot"), line = el("span", "bar-line"), bar = el("i", "bar"), val = el("span", "bar-val");
    bar.style.background = PLANNER[p[0]].color; line.append(bar, val); plot.append(line); r.append(name, sr, plot); plan.append(r);
    if (p[0] === "ASA") r.classList.add("lead");
    const at = () => (where === "Gym" ? [p[2], p[3]] : [p[4], p[5]]);
    tipOn(r, () => p[0] + ", " + where, () => [[PLANNER[p[0]].color, at()[1].toFixed(2), "SPC"], [null, at()[0] + "%", "success rate"]]);
    return () => { const [s, c] = at(); sr.textContent = s + "%"; bar.style.width = 100 * c + "%"; val.textContent = c.toFixed(2); };
  });
  const paint = () => { items.forEach((f) => f()); press($("plan-where"), "where", where); };
  $("plan-where").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { where = b.dataset.where; paint(); }));
  paint();
  fill($("plan-table"), ["Planner", "Gym success", "Gym SPC", "Studio success", "Studio SPC"], PLANNERS.map((p) => [p[0], p[2] + "%", p[3].toFixed(2), p[4] + "%", p[5].toFixed(2)]));
}

// ── update time over one walk ───────────────────────────────────
const box = $("time-chart");
if (box) {
  const T = 585.5, TOP = 600, LIMIT = 200;  // ms per update at 5 Hz
  let upto = 1, playing = false, svg, geo, U2 = UPDATES[0];
  const draw = () => {
    const W = Math.max(300, box.clientWidth), H = W < 560 ? 260 : 320, m = { l: 48, r: W < 560 ? 14 : 92, t: 16, b: 38 };
    const x = (t) => m.l + (t / T) * (W - m.l - m.r), y = (v) => H - m.b - (v / TOP) * (H - m.t - m.b);
    svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, width: W, height: H, role: "img", "aria-label": "Update time in milliseconds over a 585 second walk with " + U2.cell + " cells. Local updates stay below 200 ms, global rebuilds pass it and reach " + Math.round(Math.max(...U2.global.map((p) => p[3]))) + " ms." });
    svg.append(svgEl("rect", { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, class: "panel" }));
    for (const v of [0, 200, 400, 600]) { svg.append(svgEl("line", { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: v ? "grid" : "axis" }), svgEl("text", { x: m.l - 8, y: y(v) + 4, class: "tick", "text-anchor": "end" }, v.toLocaleString("en"))); }
    for (let t = 0; t <= 500; t += W < 560 ? 200 : 100) svg.append(svgEl("text", { x: x(t), y: H - m.b + 18, class: "tick", "text-anchor": "middle" }, t));
    svg.append(svgEl("text", { x: W - m.r, y: H - 4, class: "tick", "text-anchor": "end" }, "Time into the walk (s)"), svgEl("text", { x: m.l, y: 10, class: "tick", "text-anchor": "start" }, "Update time (ms)"));
    const clip = svgEl("clipPath", { id: "walked" }), cr = svgEl("rect", { x: 0, y: 0, height: H, width: W }); clip.append(cr); svg.append(clip);
    const g = svgEl("g", { "clip-path": "url(#walked)" });
    for (const k of ["global", "local"]) {  // mesh construction, geometry loading on top of it, and the whole update as a line
      const c = UPDATE[k], U = U2[k], run = (f) => U.map((p, i) => (i ? "L" : "M") + x(p[0]).toFixed(1) + " " + y(f(p)).toFixed(1)).join(""), close = "L" + x(U.at(-1)[0]) + " " + y(0) + "L" + x(U[0][0]) + " " + y(0) + "Z";
      g.append(svgEl("path", { d: run((p) => p[1] + p[2]) + close, fill: c.pale }), svgEl("path", { d: run((p) => p[2]) + close, fill: c.mid }), svgEl("path", { d: run((p) => p[3]), fill: "none", stroke: c.dark, "stroke-width": 1.4, "stroke-linejoin": "round", "stroke-linecap": "round" }));
    }
    svg.append(g, svgEl("line", { x1: m.l, x2: W - m.r, y1: y(LIMIT), y2: y(LIMIT), class: "limit" }), svgEl("text", { x: m.l + 6, y: y(LIMIT) - 6, class: "note" }, "200 ms (5 Hz)"));
    if (W >= 560) for (const [k, t] of [["global", "Global rebuild"], ["local", "Local update"]]) svg.append(svgEl("text", { x: W - m.r + 8, y: y(U2[k].at(-1)[3]) + 4, class: "end" }, t));
    const cross = svgEl("g", { class: "cross" }), vl = svgEl("line", { y1: m.t, y2: H - m.b }), dots = ["global", "local"].map((k) => svgEl("circle", { r: 5, fill: UPDATE[k].dark, stroke: "#fff", "stroke-width": 2 }));
    cross.append(vl, ...dots); cross.style.display = "none"; svg.append(cross);
    box.replaceChildren(svg); geo = { x, y, m, W, cr, cross, vl, dots }; walked();
  };
  const walked = () => geo.cr.setAttribute("width", geo.x(T * upto));
  const show = (i, cx, cy) => {
    const L = U2.local[i], Gl = U2.global[i]; geo.cross.style.display = ""; geo.vl.setAttribute("x1", geo.x(L[0])); geo.vl.setAttribute("x2", geo.x(L[0]));
    [Gl, L].forEach((p, j) => { geo.dots[j].setAttribute("cx", geo.x(p[0])); geo.dots[j].setAttribute("cy", geo.y(p[3])); });
    showTip(cx, cy, Math.round(L[0]) + " s into the walk", [[UPDATE.global.dark, Math.round(Gl[3]) + " ms", "global rebuild"], [UPDATE.local.dark, Math.round(L[3]) + " ms", "local update"], [null, "200 ms", "5 Hz budget"]]);
  };
  box.addEventListener("pointermove", (e) => {
    const r = svg.getBoundingClientRect(), t = (((e.clientX - r.left) * (geo.W / r.width) - geo.m.l) / (geo.W - geo.m.l - geo.m.r)) * T;
    if (t < 0 || t > T) { out(); return; }
    show(Math.max(0, Math.min(U2.local.length - 1, Math.round((t / T) * U2.local.length - 0.5))), e.clientX, r.top + 6);
  });
  const out = () => { if (geo) geo.cross.style.display = "none"; hideTip(); };
  box.addEventListener("pointerleave", out); box.addEventListener("blur", out);
  let key = 200; box.tabIndex = 0;
  box.addEventListener("keydown", (e) => { const d = { ArrowLeft: -8, ArrowRight: 8 }[e.key]; if (!d) return; e.preventDefault(); key = Math.max(0, Math.min(U2.local.length - 1, key + d)); const r = svg.getBoundingClientRect(); show(key, r.left + geo.x(U2.local[key][0]), r.top + 60); });
  new ResizeObserver(draw).observe(box); draw();
  const replay = () => {
    if (playing || still) return; playing = true; const t0 = performance.now();
    const step = (now) => { upto = Math.min(1, Math.max(0, (now - t0) / 3200)); walked(); if (upto < 1) requestAnimationFrame(step); else playing = false; };
    requestAnimationFrame(step);
  };
  $("time-replay").addEventListener("click", replay);
  const io = new IntersectionObserver((es) => { if (es[0].isIntersecting) { io.disconnect(); replay(); } }, { threshold: 0.5 }); io.observe(box);
  const near = (u, k, t) => Math.round(u[k][Math.min(u[k].length - 1, Math.round((t / T) * u[k].length))][3]) + " ms";
  fill($("time-table"), ["Time", ...UPDATES.flatMap((u) => ["Local, " + u.cell, "Global, " + u.cell])], [10, 50, 100, 200, 300, 400, 500, 580].map((t) => [t + " s", ...UPDATES.flatMap((u) => [near(u, "local", t), near(u, "global", t)])]));
  choice($("time-cell"), "cell", (v) => { U2 = UPDATES[Number(v)]; draw(); }, 0);
}

// ── what refinement does to the cost ────────────────────────────
const ref = $("refine-chart");
if (ref) {
  const A = REFINE.cost[0], N = A.length, mean = (k) => REFINE.cost[k].reduce((s, v, i) => s + v / A[i], 0) / N - 1;
  const STEP = [["First A* path", "Every dot is one planning task. On the line, the cost has not changed yet."], ["Straightened", "Straightening alone makes the path shorter but costlier: the old headings no longer match."], ["Refined", "With new headings, the cost falls below that of the first path."]];
  let step = 0, k = 0, raf = 0, geo = null;
  const top = Math.ceil(Math.max(...REFINE.cost.flat()) / 40) * 40, at = (i) => { const f = Math.floor(k), u = k - f, a = REFINE.cost[f][i], b = REFINE.cost[Math.min(2, f + 1)][i]; return a + (b - a) * u; };
  function draw() {
    const W = Math.max(280, ref.clientWidth), H = Math.min(400, W * 0.78), m = { l: 48, r: 14, t: 16, b: 40 }, x = (v) => m.l + (v / top) * (W - m.l - m.r), y = (v) => H - m.b - (v / top) * (H - m.t - m.b);
    const svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, width: W, height: H, role: "img", "aria-label": "Path cost of " + N + " tasks before and after straightening and heading refinement." });
    svg.append(svgEl("rect", { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, class: "panel" }));
    for (let v = 0; v <= top; v += 40) svg.append(svgEl("line", { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: v ? "grid" : "axis" }), svgEl("text", { x: m.l - 8, y: y(v) + 4, class: "tick", "text-anchor": "end" }, v), svgEl("text", { x: x(v), y: H - m.b + 18, class: "tick", "text-anchor": "middle" }, v));
    svg.append(svgEl("line", { x1: x(0), y1: y(0), x2: x(top), y2: y(top), class: "limit" }), svgEl("text", { x: W - m.r, y: H - 4, class: "tick", "text-anchor": "end" }, "Cost of the first A* path (s)"), svgEl("text", { x: m.l + 6, y: 12, class: "tick" }, "Cost now (s)"));
    const dots = A.map((v, i) => { const c = svgEl("circle", { r: 4.5, cx: x(v), stroke: "#fff", "stroke-width": 1 }); svg.append(c); return c; }), fit = svgEl("line", { x1: x(0), y1: y(0), x2: x(top), class: "fit" }); svg.append(fit);
    ref.replaceChildren(svg); geo = { x, y, dots, W, svg, fit }; move();
  }
  function move() { let sum = 0; geo.dots.forEach((c, i) => { const v = at(i); sum += v / A[i]; c.setAttribute("cy", geo.y(v)); c.setAttribute("fill", STAGE[Math.round(k)].mid); }); geo.fit.style.stroke = STAGE[Math.round(k)].dark; const s = sum / N, e = top / Math.max(1, s); geo.fit.setAttribute("x2", geo.x(e)); geo.fit.setAttribute("y2", geo.y(e * s)); }
  const set = (v) => {
    step = Number(v); $("refine-note").textContent = STEP[step][1]; const g = mean(step); $("refine-mean").textContent = step ? (g > 0 ? "+" : "−") + Math.abs(g * 100).toFixed(0) + "%" : "0%"; $("refine-len").textContent = step ? "−" + ((1 - REFINE.length[1].reduce((s, q, i) => s + q / REFINE.length[0][i], 0) / N) * 100).toFixed(1) + "%" : "0%";
    cancelAnimationFrame(raf); const from = k, t0 = performance.now(), ms = still ? 0 : 800, run = (now) => { const u = ms ? clamp((now - t0) / ms, 0, 1) : 1; k = from + (step - from) * ease(u); move(); if (u < 1) raf = requestAnimationFrame(run); }; run(t0);
  };
  new ResizeObserver(draw).observe(ref); draw(); const pick = choice($("refine-steps"), "step", (v) => { touched = true; set(v); }, 0); let touched = false; set(0);
  ref.addEventListener("pointermove", (e) => { const r = geo.svg.getBoundingClientRect(), s = geo.W / r.width, X = (e.clientX - r.left) * s, Y = (e.clientY - r.top) * s; let b = -1, d = 26; A.forEach((v, i) => { const q = Math.hypot(geo.x(v) - X, geo.y(at(i)) - Y); if (q < d) { d = q; b = i; } }); geo.dots.forEach((c, i) => c.setAttribute("r", i === b ? 7 : 4.5)); if (b < 0) { hideTip(); return; } showTip(e.clientX, e.clientY, "One task", ["first A* path", "straightened", "refined"].map((s, j) => [STAGE[j].mid, REFINE.cost[j][b].toFixed(1) + " s", s])); });
  ref.addEventListener("pointerleave", () => { hideTip(); if (geo) geo.dots.forEach((c) => c.setAttribute("r", 4.5)); });
  fill($("refine-table"), ["Stage", "Mean cost change", "Mean length change"], [["Straightened", "+" + (mean(1) * 100).toFixed(1) + "%", $("refine-len").textContent], ["Refined", "−" + (-mean(2) * 100).toFixed(1) + "%", "same path"]]);
  if (!still) new IntersectionObserver((es, io) => { if (!es[0].isIntersecting) return; io.disconnect(); [1, 2].forEach((s, i) => setTimeout(() => { if (!touched) { pick(s, true); set(s); } }, 900 + i * 2200)); }, { threshold: 0.6 }).observe(ref);
}
