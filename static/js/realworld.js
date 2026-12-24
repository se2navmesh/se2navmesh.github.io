/* Real-world runs: each clip plays in time with the map beside it. The robot's place on a map comes
   from a table [seconds in the recording, share of the route]. */
import { $, el, svgEl, choice, chips, still, clamp, onScreen } from "./ui.js";
import { OFFICE, OUTDOOR, FLOORS } from "./realworld-data.js";
import { along } from "./iso.js";
import { START, GOAL } from "./palette.js";

const IMG = "./static/images/real/", VID = "./static/videos/";
/* A part covers the seconds from..to of the clip. "speed" is recorded seconds per second of the clip. */
const TABS = [
  { id: "garden", name: "Roof garden", clip: "garden", size: [1286, 530], cam: [0, 0, 560, 314], view: [560, 0, 726, 530], speed: 8, legend: true,
    parts: [{ name: "Live mapping", from: 0, to: 71.2, marks: [[0, "The map starts empty and grows as the robot walks."], [126, "Along the railing. Only the tiles near the robot change."], [288, "Around the far end of the garden."], [432, "Back at the terrace: the loop closes on tiles built minutes ago."], [505, "Down the middle, until the mesh covers the whole garden."]] },
      { name: "Finished map", fade: ["garden_real", "garden_mesh"], text: "Slide between the garden from above and the finished mesh." }] },
  { id: "outdoor", name: "Outdoor stairs", clip: "outdoor", size: [960, 540], speed: 4, map: "outdoor_map", data: OUTDOOR, alt: "Outdoor stairs and platform with the mesh and the planned path.",
    parts: [{ from: 0, to: 53, route: 0, track: [[0, 0], [17, 0.135], [33, 0.19], [49, 0.278], [62, 0.303], [81, 0.352], [97, 0.425], [105, 0.452], [113, 0.472], [129, 0.517], [145, 0.583], [161, 0.655], [177, 0.757], [187, 0.822], [212, 0.99]],
      marks: [[0, "Heading for the first stairs."], [38, "Up the first flight."], [64, "The second flight, after a tight turn on the landing."], [88, "Up the third flight."], [104, "Around the wall."], [121, "The last flight, then along the building."], [158, "Out onto the platform."], [174, "Past tables and chairs to the goal."]] }] },
  { id: "floors", name: "Three floors", clip: "floors", size: [960, 540], speed: 3, map: "floors_map", data: FLOORS, alt: "The mesh of a stairwell over three floors with the planned path.", labels: [[0.84, 0.69, "Floor 0"], [0.87, 0.27, "Floor 1"], [0.09, 0.1, "Floor 2"]],
    parts: [{ from: 0, to: 34.9, route: 0, track: [[0, 0], [5, 0], [11, 0.1], [22, 0.28], [26, 0.303], [29, 0.312], [38, 0.39], [47, 0.46], [54, 0.55], [60, 0.605], [64, 0.635], [74, 0.71], [81, 0.725], [91, 0.895], [97, 0.945], [99, 0.955], [105, 1]],
      marks: [[0, "Floor 0. The goal is two floors up."], [11, "Up the first flight."], [28, "A turn on the landing, then the second flight."], [42, "Floor 1, across the hall."], [65, "Up the third flight."], [83, "The last flight."], [97, "Floor 2, and through the door."]] }] },
  { id: "office", name: "Office floor", clip: "office", size: [960, 540], speed: 5, map: "office_map", data: OFFICE, alt: "Office floor seen from above, with the mesh in blue.", top: true,
    parts: [{ name: "Corridor run", from: 0, to: 27.6, route: 0, track: [[0, 0], [2, 0], [19, 0.1], [26, 0.125], [72, 0.39], [88, 0.513], [113, 0.8], [133, 0.985], [138, 1]], marks: [[0, "Past the bins and into the corridor."], [28, "The long, narrow corridor. The whole run is 41 m."], [118, "The end of the corridor."]] },
      { name: "Through a doorway", from: 27.6, to: 41.08, route: 1, track: [[0, 0], [14, 0.17], [20, 0.27], [26, 0.36], [60, 0.92], [64, 0.97], [67.4, 1]], marks: [[0, "A run of 19 m, starting in the open area."], [26, "Along the corridor."], [60, "Through the doorway."]] },
      { name: "Around the furniture", from: 41.08, to: 51.7, route: 2, track: [[0, 0], [4.5, 0], [9, 0.05], [12, 0.09], [27, 0.382], [33, 0.47], [39, 0.56], [45, 0.66], [51, 0.8], [53.4, 0.84]], marks: [[0, "Out through the doorway again, for a run of 18 m."], [21, "Out of the corridor."], [38, "Past a cart and between the furniture to the goal."]] }] },
  { id: "tight", name: "Tight spots", clip: "tables", size: [1920, 540], cam: [0, 0, 960, 540], view: [960, 0, 960, 540], speed: 1, note: "Two runs through the same gap, filmed from the front and from above. Both views are steadied on the tables; where the drone looked away, the view from above is filled in from the same recording.",
    parts: [{ name: "Between tables", from: 0, to: 24.4, marks: [[0, "Lining up with the gap."], [4, "0.8 m between the tables: the robot fits lengthwise only."], [19, "Out on the other side, free to turn again."]] },
      { name: "Under a crane", image: "tight_crane", text: "Under an overhanging crane: free floor below, blocked where the legs stand." }] },
];

const box = $("real");
if (box) {
  const tabs = $("real-tabs"), cam = $("real-cam"), side = $("real-side"), text = $("real-text"), note = $("real-note"), seg = $("real-routes"), play = $("real-play"), range = $("real-time"), dots = $("real-dots"), clock = $("real-clock"), run = $("real-run");
  const video = el("video"); video.muted = true; video.playsInline = true; video.setAttribute("playsinline", ""); video.setAttribute("aria-label", "Recording of the run, without sound"); video.disablePictureInPicture = true; video.disableRemotePlayback = true;
  const badge = el("span", "real-badge"), files = {};
  let tab = null, part = null, map = null, view = null, goal = null, wish = false, seen = false, raf = 0, said = "", ready = false;

  const picture = (name, alt) => { const i = el("img"); i.src = IMG + name + ".webp"; i.alt = alt; i.decoding = "async"; return i; };
  const mmss = (s) => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
  const raw = (t) => (t - part.from) * tab.speed;                       // clip time -> seconds in the recording
  const look = (table, v, a, b) => { let i = 1; while (i < table.length - 1 && table[i][a] < v) i++; const p = table[i - 1], q = table[i]; return p[b] + (q[b] - p[b]) * clamp((v - p[a]) / (q[a] - p[a] || 1), 0, 1); };
  const say = (t) => { if (t !== said) { said = t; text.textContent = t; } };
  const last = () => tab.parts.reduce((m, p) => Math.max(m, p.to || 0), 0);
  const now = () => (goal != null ? goal : ready ? video.currentTime : (part && part.from) || 0);
  const label = () => { if (ready || !wish) badge.textContent = tab.speed > 1 ? tab.speed + "× faster" : "Real time"; play.textContent = wish ? "Pause" : now() >= last() - 0.05 ? "Again" : "Play"; };

  /* A clip is fetched whole, so that every place on the slider can be reached at once. */
  function fetchClip(name) {
    if (files[name]) return files[name];
    const f = files[name] = { tell: null };
    f.url = (async () => {
      const r = await fetch(VID + name + ".mp4"); if (!r.ok) throw new Error(r.status);
      const all = Number(r.headers.get("content-length")) || 0, bits = [], from = r.body.getReader(); let got = 0;
      for (;;) { const { done, value } = await from.read(); if (done) break; bits.push(value); got += value.length; if (all && f.tell) f.tell(got / all); }
      return URL.createObjectURL(new Blob(bits, { type: "video/mp4" }));
    })();
    f.url.catch(() => { delete files[name]; });
    return f;
  }
  async function load() {
    const mine = tab; if (video.dataset.clip === mine.clip) return;
    const f = fetchClip(mine.clip); f.tell = (s) => { if (tab === mine && !ready) badge.textContent = "Loading " + Math.round(s * 100) + "%"; };
    try {
      const url = await f.url; if (tab !== mine || video.dataset.clip === mine.clip) return;
      video.dataset.clip = mine.clip; video.src = url;
      video.addEventListener("loadeddata", () => { if (tab !== mine) return; ready = true; label(); if (goal != null) video.currentTime = goal; if (wish && seen) go(); }, { once: true });
    } catch (e) { if (tab === mine) { wish = false; label(); badge.textContent = "The video could not be loaded"; } }
  }

  function go() { wish = true; if (!ready) { load(); label(); return; } if (now() >= last() - 0.05) seek(0); video.play().catch(() => { wish = false; label(); }); label(); loop(); }
  function halt() { wish = false; video.pause(); label(); }
  const resume = (again) => { if (again && now() < last() - 0.05) go(); else { wish = false; label(); } };   // after dragging
  function loop() { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { if (goal == null) show(video.currentTime); if (!video.paused) loop(); }); }
  function seek(t) { goal = clamp(t, 0, last()); show(goal); if (!ready) load(); else if (!video.seeking) video.currentTime = goal; }
  video.addEventListener("seeked", () => { if (goal != null && Math.abs(goal - video.currentTime) > 0.03) { video.currentTime = goal; return; } goal = null; show(video.currentTime); if (!wish) label(); });
  video.addEventListener("ended", () => { wish = false; show(last()); label(); });

  /* Everything that follows the time of the clip. */
  function show(t) {
    if (!part || !part.to) return;
    const clips = tab.parts.filter((p) => p.to), at = clips.find((p) => t < p.to - 1e-3) || clips[clips.length - 1];
    if (at !== part) { part = at; setPart(tab.parts.indexOf(part), true); if (map) drawRoute(); }
    range.value = Math.round(t / last() * 1000);
    const s = Math.max(0, raw(t)), len = (part.to - part.from) * tab.speed; clock.textContent = mmss(Math.min(s, len)) + " / " + mmss(len);
    let k = 0; part.marks.forEach(([m], i) => { if (s >= m - 0.01) k = i; }); say(part.marks[k][1]);
    const key = tab.parts.indexOf(part) + "-" + k; dots.querySelectorAll("button").forEach((b) => b.classList.toggle("now", b.dataset.key === key));
    if (view && ready && video.readyState > 1) view.ctx.drawImage(video, ...tab.view, 0, 0, tab.view[2], tab.view[3]);
    if (map) {
      const share = look(part.track, s, 0, 1), p = along(map.pts, share), b = along(map.pts, Math.min(1, share + 0.006)), a = along(map.pts, Math.max(0, share - 0.006)), deg = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
      map.bot.setAttribute("transform", "translate(" + p.x.toFixed(1) + " " + p.y.toFixed(1) + ")" + (tab.top ? " rotate(" + deg.toFixed(1) + ")" : "")); for (const l of map.done.children) l.setAttribute("stroke-dasharray", share.toFixed(4) + " 1.1");
      map.stops.forEach((g, i) => g.classList.toggle("now", i === k));
    }
  }

  /* The map: routes, stops and the robot. Press or drag along a route to go there. */
  function buildMap() {
    const [w, h] = tab.data.size, wrap = el("div", "real-map"), svg = svgEl("svg", { viewBox: "0 0 1000 " + (1000 * h / w).toFixed(1), "aria-hidden": "true" }); wrap.style.aspectRatio = w + " / " + h;
    wrap.append(picture(tab.map, tab.alt), svg); (tab.labels || []).forEach(([x, y, t]) => { const b = el("span", "real-label", t); b.style.left = x * 100 + "%"; b.style.top = y * 100 + "%"; wrap.append(b); });
    const high = 1000 * h / w; side.replaceChildren(wrap); map = { svg, pts: null, all: tab.data.routes.map((r) => r.map(([x, y]) => [x * 1000, y * high])) };
    let held = null;
    const reach = (e, only) => {
      const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 1000, y = (e.clientY - r.top) / r.height * high; let best = { d: 1e9 };
      tab.parts.forEach((p) => {
        if (only && p !== only) return; const q = map.all[p.route], at = [0]; for (let i = 1; i < q.length; i++) at.push(at[i - 1] + Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]));
        for (let i = 1; i < q.length; i++) { const dx = q[i][0] - q[i - 1][0], dy = q[i][1] - q[i - 1][1], u = clamp(((x - q[i - 1][0]) * dx + (y - q[i - 1][1]) * dy) / (dx * dx + dy * dy || 1), 0, 1), d = Math.hypot(q[i - 1][0] + u * dx - x, q[i - 1][1] + u * dy - y); if (d < best.d) best = { d, part: p, share: (at[i - 1] + u * (at[i] - at[i - 1])) / at[at.length - 1] }; }
      });
      return best;
    };
    const jump = (b) => seek(clamp(b.part.from + look(b.part.track, b.share, 1, 0) / tab.speed, b.part.from, b.part.to - 0.01));
    svg.addEventListener("pointerdown", (e) => { const b = reach(e); if (b.d > 90) return; held = { part: b.part, play: wish }; video.pause(); svg.setPointerCapture(e.pointerId); jump(b); });
    svg.addEventListener("pointermove", (e) => { if (held) jump(reach(e, held.part)); });
    const drop = () => { if (!held) return; const again = held.play; held = null; resume(again); }; svg.addEventListener("pointerup", drop); svg.addEventListener("pointercancel", drop);
    drawRoute();
  }
  function drawRoute() {
    const { svg, all } = map, pts = map.pts = all[part.route]; svg.replaceChildren();
    const line = (p, c) => svgEl("path", { d: "M" + p.map((q) => q[0].toFixed(1) + " " + q[1].toFixed(1)).join("L"), class: c, pathLength: 1 });
    all.forEach((r, i) => { if (i !== part.route) svg.append(line(r, "route-off")); }); map.done = svgEl("g", {}); map.done.append(line(pts, "route-edge"), line(pts, "route-done")); svg.append(line(pts, "route-base"), map.done);
    map.stops = part.marks.map(([s]) => { const p = along(pts, look(part.track, s, 0, 1)), g = svgEl("g", { class: "stop" }); g.append(svgEl("circle", { cx: p.x, cy: p.y, r: 9 })); svg.append(g); return g; });
    for (const [p, t, c] of [[pts[0], "S", START], [pts[pts.length - 1], "G", GOAL]]) svg.append(svgEl("circle", { cx: p[0], cy: p[1], r: 21, fill: c, stroke: "#fff", "stroke-width": 3 }), svgEl("text", { x: p[0], y: p[1] + 8, "text-anchor": "middle", class: "pin", style: "font-size:24px;fill:#fff" }, t));
    map.bot = svgEl("g", { class: "bot" });
    if (tab.top) { const l = 0.93 * tab.data.metre * 1000 * 2.4, w = l * 0.57; map.bot.append(svgEl("circle", { r: l * 0.85, class: "bot-ring" }), svgEl("rect", { x: -l / 2, y: -w / 2, width: l, height: w, rx: w * 0.2, fill: "#ff7a5c", stroke: "#101a4a", "stroke-width": 3 }), svgEl("rect", { x: l * 0.3, y: -w * 0.3, width: l * 0.11, height: w * 0.6, rx: 2, fill: "#101a4a" })); }
    else map.bot.append(svgEl("circle", { r: 32, class: "bot-ring" }), svgEl("circle", { r: 18, fill: "#ff7a5c", stroke: "#fff", "stroke-width": 5 }));
    svg.append(map.bot);
  }

  function open(id) {
    video.pause(); cancelAnimationFrame(raf); goal = null; ready = false; tab = TABS.find((t) => t.id === id); map = view = part = null; said = "";
    video.removeAttribute("src"); delete video.dataset.clip; video.poster = VID + tab.clip + ".webp"; video.load();
    seg.replaceChildren(); tab.parts.forEach((p, i) => { if (!p.name) return; const b = el("button", "", p.name); b.type = "button"; b.dataset.route = i; seg.append(b); }); seg.hidden = tab.parts.length < 2;
    dots.replaceChildren(); tab.parts.forEach((p, i) => { if (p.to) p.marks.forEach(([s, t], k) => { const b = el("button"), at = p.from + s / tab.speed; b.type = "button"; b.dataset.key = i + "-" + k; b.setAttribute("aria-label", t); b.title = t; b.style.left = "calc(9px + (100% - 18px) * " + (at / last()).toFixed(4) + ")"; b.addEventListener("click", () => seek(at + 0.02)); dots.append(b); }); });
    pick(0);
  }
  /* A part is a stretch of the clip, a pair of pictures to slide between, or one picture. */
  function pick(i) {
    const p = tab.parts[i], same = part && part.to && p.to, clip = !!p.to;
    if (same) { seek(p.from + 0.01); return; }
    part = p; setPart(i, true); box.classList.toggle("solo", !clip); play.hidden = clock.hidden = dots.hidden = side.hidden = !clip; run.hidden = !!p.image; note.textContent = clip ? tab.note || "The surroundings are blurred on purpose." : "";
    if (!clip) {
      video.pause(); wish = false; cam.style.aspectRatio = "";
      if (p.fade) { const over = el("div", "real-fade"), a = picture(p.fade[0], "The roof garden from above."), b = picture(p.fade[1], "The finished mesh of the roof garden."); over.append(a, b); cam.replaceChildren(over); range.value = 500; b.style.opacity = 0.5; p.top = b; }
      else cam.replaceChildren(picture(p.image, p.text));
      say(p.text); return;
    }
    const [W, H] = tab.size, [x, y, w, h] = tab.cam || [0, 0, W, H]; cam.style.aspectRatio = w + " / " + h;
    Object.assign(video.style, { width: W / w * 100 + "%", height: H / h * 100 + "%", left: -x / w * 100 + "%", top: -y / h * 100 + "%" }); cam.replaceChildren(video, badge);
    if (tab.map) buildMap(); else {
      const c = el("canvas"), wrap = el("div", tab.view[2] === tab.cam[2] ? "real-view level" : "real-view"); [, , c.width, c.height] = tab.view; c.setAttribute("role", "img"); c.setAttribute("aria-label", tab.legend ? "The mesh growing around the robot, in time with the recording." : "The same gap from above."); wrap.append(c); view = { ctx: c.getContext("2d") };
      if (tab.legend) { const l = el("div", "real-legend"); for (const [k, t] of [["new", "just rebuilt"], ["old", "kept"]]) l.append(el("span", k, t)); wrap.append(l); }
      const first = new Image(), mine = view; first.onload = () => { if (view === mine && !ready) mine.ctx.drawImage(first, ...tab.view, 0, 0, tab.view[2], tab.view[3]); }; first.src = VID + tab.clip + ".webp"; side.replaceChildren(wrap);
    }
    show(ready ? video.currentTime : p.from); label();
    if (seen && !still) go();
  }

  const setPart = choice(seg, "route", (v) => pick(Number(v)));
  play.addEventListener("click", () => (wish ? halt() : go()));
  let held = null;
  range.addEventListener("input", () => { if (part.fade) { part.top.style.opacity = range.value / 1000; return; } if (held == null) { held = wish; video.pause(); } seek(range.value / 1000 * last()); });
  range.addEventListener("change", () => { const again = held; held = null; if (part.to) resume(again); });
  chips(tabs, "tab", TABS.map((t) => [t.id, t.name])); choice(tabs, "tab", open, TABS[0].id);
  tabs.addEventListener("pointerover", (e) => { const b = e.target.closest("[data-tab]"); if (b && seen) fetchClip(TABS.find((t) => t.id === b.dataset.tab).clip); });
  open(TABS[0].id);
  let begun = false;
  onScreen(box, (on) => { seen = on; if (!on) { video.pause(); return; } if (wish || (!begun && !still && part.to)) go(); begun = true; }, 0.25);
}
