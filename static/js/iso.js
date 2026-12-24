/* Tilted 2D: draws flat layers stacked in space as SVG. Dragging turns the view. */
import { svgEl, clamp } from "./ui.js";

export function isoView(svg, { width, height, centre, scale, tilt = 0.5, azim = -0.5, limit = [-1.2, 1.2], at = [0.5, 0.5], redraw }) {
  svg.setAttribute("viewBox", "0 0 " + width + " " + height);
  const v = { azim, tilt, scale, at };
  v.project = (x, y, z = 0) => {
    const c = Math.cos(v.azim), s = Math.sin(v.azim), dx = x - centre[0], dy = y - centre[1];
    return [width * v.at[0] + (dx * c - dy * s) * v.scale, height * v.at[1] - (dx * s + dy * c) * v.scale * v.tilt - z * v.scale * Math.sqrt(1 - v.tilt * v.tilt)];
  };
  const xy = (p, z) => { const q = v.project(p[0], p[1], z + (p[2] || 0)); return q[0].toFixed(1) + " " + q[1].toFixed(1); };
  v.line = (pts, z, at) => svgEl("path", { d: "M" + pts.map((p) => xy(p, z)).join("L"), fill: "none", "stroke-linejoin": "round", "stroke-linecap": "round", ...at });
  v.poly = (pts, z, at) => svgEl("path", { d: "M" + pts.map((p) => xy(p, z)).join("L") + "Z", "stroke-linejoin": "round", ...at });
  v.dot = (p, z, r, at) => { const q = v.project(p[0], p[1], z); return svgEl("circle", { cx: q[0].toFixed(1), cy: q[1].toFixed(1), r, ...at }); };
  v.text = (p, z, s, at) => { const q = v.project(p[0], p[1], z); return svgEl("text", { x: q[0].toFixed(1), y: q[1].toFixed(1), "text-anchor": "middle", ...at }, s); };
  /* Robot seen from above: body, face, at a heading. */
  v.robot = (x, y, z, yaw, l, w, fill = "#ff7a5c") => {
    const c = Math.cos(yaw), s = Math.sin(yaw), g = svgEl("g", {}), b = (u, t) => [x + u * c - t * s, y + u * s + t * c], k = l * 0.09;
    const ring = [[l / 2 - k, w / 2], [l / 2, w / 2 - k], [l / 2, -w / 2 + k], [l / 2 - k, -w / 2], [-l / 2 + k, -w / 2], [-l / 2, -w / 2 + k], [-l / 2, w / 2 - k], [-l / 2 + k, w / 2]];
    g.append(v.poly(ring.map(([u, t]) => b(u, t)), z, { fill, stroke: "#101a4a", "stroke-width": 1.5 }), v.poly([b(l * 0.32, w * 0.28), b(l * 0.42, w * 0.28), b(l * 0.42, -w * 0.28), b(l * 0.32, -w * 0.28)], z, { fill: "#101a4a" }));
    return g;
  };
  let grab = null;
  svg.style.touchAction = "pan-y"; svg.classList.add("turnable");
  svg.addEventListener("pointerdown", (e) => { if (e.target.closest("[data-hit]")) return; grab = [e.clientX, v.azim]; svg.setPointerCapture(e.pointerId); });
  svg.addEventListener("pointermove", (e) => { if (!grab) return; v.azim = clamp(grab[1] + (e.clientX - grab[0]) * 0.006, ...limit); redraw(); });
  for (const n of ["pointerup", "pointercancel"]) svg.addEventListener(n, () => { grab = null; });
  return v;
}

/* Runs draw(k) from 0 to 1 over ms; a new run replaces the old one. */
export function tween() {
  let raf = 0;
  return (ms, draw, done) => {
    cancelAnimationFrame(raf); if (!(ms > 0)) { draw(1); if (done) done(); return; }
    const t0 = performance.now(), step = (now) => { const k = clamp((now - t0) / ms, 0, 1); draw(k); if (k < 1) raf = requestAnimationFrame(step); else if (done) done(); };
    raf = requestAnimationFrame(step);
  };
}
export const along = (pts, s) => {  // point at share s of a polyline's length, with direction and segment
  const seg = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1])), sum = seg.reduce((a, b) => a + b, 0); let d = clamp(s, 0, 1) * sum, i = 0;
  while (i < seg.length - 1 && d > seg[i]) d -= seg[i++];
  const u = seg[i] ? Math.min(1, d / seg[i]) : 0, a = pts[i], b = pts[i + 1];
  return { x: a[0] + (b[0] - a[0]) * u, y: a[1] + (b[1] - a[1]) * u, i, u };
};
