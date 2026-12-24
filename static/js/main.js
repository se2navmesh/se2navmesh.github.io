/* Page behaviour that is not a demo: the navigation. */
const nav = document.querySelector(".nav"), menu = document.getElementById("nav-toggle"), links = [...document.querySelectorAll(".nav-links a")];
menu.addEventListener("click", () => { const open = nav.classList.toggle("open"); menu.setAttribute("aria-expanded", String(open)); });
links.forEach((a) => a.addEventListener("click", () => { nav.classList.remove("open"); menu.setAttribute("aria-expanded", "false"); }));
addEventListener("scroll", () => nav.classList.toggle("stuck", scrollY > 12), { passive: true });

const targets = links.map((a) => document.querySelector(a.getAttribute("href"))).filter(Boolean);
const spy = new IntersectionObserver((es) => {
  for (const e of es) if (e.isIntersecting) links.forEach((a) => a.classList.toggle("here", a.getAttribute("href") === "#" + e.target.id));
}, { rootMargin: "-40% 0px -55% 0px" });
targets.forEach((t) => spy.observe(t));
