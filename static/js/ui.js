/* Small helpers shared by the figures: elements, tooltip, tables, lazy start. */
export const $ = (id) => document.getElementById(id);
export const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
export const svgEl = (tag, at, text) => { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const k in at) if (at[k] != null) e.setAttribute(k, at[k]); if (text != null) e.textContent = text; return e; };
export const press = (box, attr, v) => box.querySelectorAll("[data-" + attr + "]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset[attr] === String(v))));
export const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

const tip = el("div", "tip"); tip.setAttribute("role", "status"); document.body.appendChild(tip);
export function showTip(x, y, title, rows) {
  tip.replaceChildren(el("div", "tip-title", title));
  for (const [color, value, label] of rows) {
    const r = el("div", "tip-row"), key = el("i"); key.style.background = color || "transparent";
    r.append(key, el("strong", "", value), el("span", "", label)); tip.append(r);
  }
  tip.classList.add("on");
  const w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, x - w / 2)) + "px";
  tip.style.top = (y - h - 14 < 8 ? y + 18 : y - h - 14) + "px";
}
export const hideTip = () => tip.classList.remove("on");
addEventListener("scroll", hideTip, { passive: true });
export function tipOn(node, title, rows) {
  node.addEventListener("pointermove", (e) => showTip(e.clientX, e.clientY, title(), rows()));
  node.addEventListener("pointerleave", hideTip);
  node.addEventListener("focus", () => { const r = node.getBoundingClientRect(); showTip(r.left + r.width / 2, r.top, title(), rows()); });
  node.addEventListener("blur", hideTip);
}

export function fill(table, head, rows) {
  if (!table) return;
  const h = el("tr"); head.forEach((t) => h.append(el("th", "", t))); const th = el("thead"); th.append(h);
  const b = el("tbody"); rows.forEach((r) => { const tr = el("tr"); r.forEach((t) => tr.append(el("td", "", t))); b.append(tr); });
  table.replaceChildren(th, b);
}

/* Buttons with a data attribute act as one switch. Returns a setter. */
export function choice(box, attr, onPick, first) {
  const set = (v, quiet) => { press(box, attr, v); if (!quiet) onPick(String(v)); };
  box.addEventListener("click", (e) => { const b = e.target.closest("[data-" + attr + "]"); if (b && box.contains(b)) set(b.dataset[attr]); });
  if (first != null) set(first, true);
  return set;
}
export function chips(box, attr, items) {
  items.forEach(([v, text]) => { const b = el("button", "chip", text); b.type = "button"; b.dataset[attr] = v; box.append(b); });
}

/* Runs start() once, when the node comes within reach of the screen. */
export function near(node, start, margin = "500px") {
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); start(); } }, { rootMargin: margin });
  io.observe(node);
}
/* Calls on(true) and on(false) as the node enters and leaves the screen. */
export function onScreen(node, on, threshold = 0) {
  new IntersectionObserver((es) => on(es[es.length - 1].isIntersecting), { threshold }).observe(node);
}

/* Goes through the n steps of a figure by itself while it is on screen, until somebody touches it. */
export function autoplay(card, n, go, wait) {
  if (still) return;
  let k = 0, on = false, over = false, timer = 0;
  const next = () => { timer = setTimeout(() => { if (!on || over) return; k = (k + 1) % n; go(k); next(); }, wait(k)); };
  onScreen(card, (v) => { on = v; clearTimeout(timer); if (v && !over) next(); }, 0.5);
  for (const e of ["pointerdown", "keydown", "click"]) card.addEventListener(e, () => { over = true; clearTimeout(timer); }, true);
}
