import { KEY, reduced } from "./motion";
// Interactions shared by every page. Small on purpose: the 3D layer loads later, on its own.
const root = document.documentElement;
const EN = root.lang.toLowerCase().startsWith("en");

// ---------- theme ----------
const themeBtn = document.querySelector<HTMLButtonElement>("[data-theme-toggle]");
const metaTheme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
const isDark = () => (root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches);
function syncTheme() {
  const dark = isDark();
  themeBtn?.setAttribute("aria-label", EN ? (dark ? "Switch to light theme" : "Switch to dark theme") : (dark ? "Mudar para o tema claro" : "Mudar para o tema escuro"));
  metaTheme?.setAttribute("content", dark ? "#0c0e13" : "#f3f4f7");
}
themeBtn?.addEventListener("click", () => {
  const next = isDark() ? "light" : "dark";
  const apply = () => { root.dataset.theme = next; syncTheme(); };
  try { localStorage.setItem("theme", next); } catch {}
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (doc.startViewTransition && !reduced()) doc.startViewTransition(apply); else apply();
});
syncTheme();

// ---------- motion ----------
// The header button keeps the choice (it wins over the system's setting) and reloads, so the 3D and every
// script start again in the chosen mode instead of each one listening for a change.
const motionBtn = document.querySelector<HTMLButtonElement>("[data-motion-toggle]");
if (motionBtn) {
  motionBtn.setAttribute("aria-pressed", String(reduced()));
  motionBtn.addEventListener("click", () => {
    try { localStorage.setItem(KEY, reduced() ? "full" : "reduce"); } catch { return; }
    location.reload();
  });
}

// ---------- intro ----------
// While the home page's intro plays, the header, the dock and the hero's links are see-through; inert keeps the
// keyboard and screen readers out of them too. The hero's h1 stays reachable, so the page still has its name.
if (root.classList.contains("intro")) {
  const hidden = [...document.querySelectorAll<HTMLElement>(".site-header, .dock, .xp-hero .hero-actions, .xp-hero .hero-also")];
  const sync = () => {
    const on = root.classList.contains("intro");
    hidden.forEach((el) => (el.inert = on));
    if (!on) watch.disconnect();
  };
  const watch = new MutationObserver(sync);
  watch.observe(root, { attributes: true, attributeFilter: ["class"] });
  sync();
}

// ---------- header ----------
const header = document.querySelector<HTMLElement>(".site-header");
const onScroll = () => header?.toggleAttribute("data-scrolled", window.scrollY > 8);
addEventListener("scroll", onScroll, { passive: true });
onScroll();

const menuBtn = document.querySelector<HTMLButtonElement>(".menu-btn");
if (header && menuBtn) {
  const label = menuBtn.querySelector(".label");
  const set = (open: boolean, focusBack = false) => {
    menuBtn.setAttribute("aria-expanded", String(open));
    header.toggleAttribute("data-open", open);
    document.body.style.overflow = open ? "hidden" : "";
    // Keep keyboard and screen reader focus inside the open menu.
    document.querySelectorAll<HTMLElement>("main, .site-footer, .brand").forEach((el) => { el.inert = open; });
    if (label) label.textContent = open ? menuBtn.dataset.close || "" : menuBtn.dataset.open || "";
    if (open) header.querySelector<HTMLElement>(".nav a")?.focus();
    else if (focusBack) menuBtn.focus();
  };
  menuBtn.addEventListener("click", () => set(menuBtn.getAttribute("aria-expanded") !== "true"));
  header.querySelectorAll(".nav a").forEach((a) => a.addEventListener("click", () => set(false)));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && header.hasAttribute("data-open")) set(false, true); });
  matchMedia("(min-width: 820px)").addEventListener("change", (m) => m.matches && set(false));
}

// Current section in the nav.
const navLinks = [...document.querySelectorAll<HTMLAnchorElement>('.nav a[href*="#"]')];
if (navLinks.length && "IntersectionObserver" in window) {
  const byId = new Map(navLinks.map((a) => [a.hash.slice(1), a]));
  // only while the middle of the screen is inside that section: scrolled back to the top, nothing is marked
  const inView = new Set<string>();
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (e.isIntersecting) inView.add(e.target.id); else inView.delete(e.target.id); });
    const current = [...byId.keys()].find((id) => inView.has(id));
    navLinks.forEach((x) => { if (x !== byId.get(current ?? "")) x.removeAttribute("aria-current"); });
    if (current) byId.get(current)!.setAttribute("aria-current", "true");
  }, { rootMargin: "-45% 0px -50% 0px" });
  byId.forEach((_, id) => { const s = document.getElementById(id); if (s) io.observe(s); });
}

// ---------- project filters ----------
const chips = [...document.querySelectorAll<HTMLButtonElement>("[data-filter]")];
const rows = [...document.querySelectorAll<HTMLElement>(".row[data-themes]")];
const filterStatus = document.querySelector<HTMLElement>("[data-filter-status]");
const PARAM = EN ? "theme" : "tema";
function filterBy(chip: HTMLButtonElement, animate: boolean) {
  const f = chip.dataset.filter!;
  chips.forEach((c) => c.setAttribute("aria-pressed", String(c === chip)));
  const apply = () => {
    let n = 0;
    rows.forEach((r) => { const on = f === "*" || (r.dataset.themes || "").split(" ").includes(f); r.hidden = !on; if (on) n++; });
    if (filterStatus) filterStatus.textContent = EN ? `${n} ${n === 1 ? "project" : "projects"} listed` : `${n} ${n === 1 ? "projeto" : "projetos"} na lista`;
  };
  // The filter lives in the URL, so a filtered list can be shared or bookmarked.
  const url = new URL(location.href);
  if (f === "*") url.searchParams.delete(PARAM); else url.searchParams.set(PARAM, f);
  history.replaceState(history.state, "", url);
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (animate && doc.startViewTransition && !reduced()) doc.startViewTransition(apply); else apply();
}
chips.forEach((chip) => chip.addEventListener("click", () => filterBy(chip, true)));
const initial = new URLSearchParams(location.search).get(PARAM);
const initialChip = initial ? chips.find((c) => c.dataset.filter === initial) : undefined;
if (initialChip) filterBy(initialChip, false);

// ---------- copy contact details ----------
const copyStatus = document.querySelector<HTMLElement>("[data-copy-status]");
document.querySelectorAll<HTMLButtonElement>("[data-copy]").forEach((btn) => {
  const label = btn.textContent;
  let t = 0;
  btn.addEventListener("click", async () => {
    const value = btn.dataset.copy!;
    let ok = false;
    try { await navigator.clipboard.writeText(value); ok = true; } catch {
      const ta = document.createElement("textarea");
      ta.value = value; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.append(ta); ta.select();
      try { ok = document.execCommand("copy"); } catch {}
      ta.remove();
    }
    if (!ok) return;
    btn.textContent = btn.dataset.doneLabel || "";
    btn.setAttribute("data-done", "");
    if (copyStatus) copyStatus.textContent = EN ? `${value} copied` : `${value} copiado`;
    clearTimeout(t);
    t = window.setTimeout(() => { btn.textContent = label; btn.removeAttribute("data-done"); }, 2000);
  });
});

// ---------- screenshots open over the page ----------
const viewer = document.querySelector<HTMLDialogElement>("dialog.viewer");
if (viewer && typeof viewer.showModal === "function") {
  const img = document.createElement("img");
  viewer.append(img);
  viewer.querySelector("button")?.addEventListener("click", () => viewer.close());
  viewer.addEventListener("click", (e) => { if (e.target === viewer) viewer.close(); });
  viewer.addEventListener("close", () => img.removeAttribute("src"));
  document.querySelectorAll<HTMLAnchorElement>("a.shot-frame").forEach((a) => a.addEventListener("click", (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    img.alt = a.querySelector("img")?.alt || "";
    img.src = a.href;
    viewer.showModal();
  }));
}

// ---------- entrances ----------
function splitChars(el: HTMLElement, words = false) {
  let k = 0;
  const text = el.textContent || "";
  el.setAttribute("aria-label", text);
  el.textContent = "";
  const add = (parent: HTMLElement, ch: string) => {
    const s = document.createElement("span");
    s.className = "ch"; s.textContent = ch; s.setAttribute("aria-hidden", "true");
    s.style.setProperty("--k", String(k++));
    parent.append(s);
  };
  if (words) {
    text.split(" ").forEach((w, i, all) => {
      const span = document.createElement("span");
      span.className = "word"; span.setAttribute("aria-hidden", "true");
      for (const ch of w) add(span, ch);
      el.append(span);
      if (i < all.length - 1) el.append(" ");
    });
  } else for (const ch of text) {
    // Spaces stay plain text: inside an inline-block they would collapse to nothing.
    if (ch === " ") el.append(" "); else add(el, ch);
  }
}
// Titles are split into letters only when they are about to scroll in, so the first load stays light.
const toSplit = [...document.querySelectorAll<HTMLElement>(".sec-title, .contact-h")];
const split = (el: HTMLElement) => { if (!el.dataset.split) { el.dataset.split = "1"; splitChars(el, el.classList.contains("contact-h")); } };
if ("IntersectionObserver" in window) {
  const pre = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { split(e.target as HTMLElement); pre.unobserve(e.target); } }), { rootMargin: "400px 0px" });
  toSplit.forEach((el) => pre.observe(el));
} else toSplit.forEach(split);

// Stagger order inside each group.
document.querySelectorAll(".rows").forEach((list) => list.querySelectorAll<HTMLElement>(".row").forEach((r, i) => r.style.setProperty("--i", String(i))));
document.querySelectorAll<HTMLElement>("[data-reveal-group]").forEach((g) => g.querySelectorAll<HTMLElement>("[data-reveal]").forEach((el, i) => el.style.setProperty("--i", String(i))));
document.querySelectorAll(".stickers").forEach((g) => g.querySelectorAll<HTMLElement>(".sticker").forEach((el, i) => el.style.setProperty("--i", String(i))));

function countUp(el: HTMLElement) {
  const raw = el.textContent || "";
  const m = raw.match(/^(\D*)(\d+(?:[.,]\d+)?)(.*)$/);
  if (!m || reduced()) return;
  const [, pre, num, post] = m;
  const dec = (num.split(/[.,]/)[1] || "").length;
  const sep = num.includes(",") ? "," : ".";
  const end = parseFloat(num.replace(",", "."));
  if (!end) return;
  const t0 = performance.now(), dur = 1100;
  el.setAttribute("aria-label", raw);
  const step = (now: number) => {
    const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
    el.textContent = pre + (end * e).toFixed(dec).replace(".", sep) + post;
    if (p < 1) requestAnimationFrame(step); else el.textContent = raw;
  };
  requestAnimationFrame(step);
}

if (root.classList.contains("anim")) {
  const targets = document.querySelectorAll<HTMLElement>("[data-reveal], .row, .rows, .sec-title, .stickers, .contact-h, [data-count]");
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      const el = e.target as HTMLElement;
      if (el.matches(".sec-title, .contact-h")) split(el);
      el.classList.add("in");
      if (el.hasAttribute("data-count")) countUp(el);
      io.unobserve(el);
    });
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });
  targets.forEach((el) => io.observe(el));
  root.classList.add("anim-ok");
}

// ---------- the 3D layer, once the page has settled ----------
// It is decoration, so it never competes with the first paint: it loads on the visitor's first
// move (pointer, touch, scroll or key) or, failing that, a few seconds after the page has loaded.
if (document.querySelector("[data-stage], [data-thumb]")) {
  let started = false;
  const events = ["pointermove", "pointerdown", "touchstart", "scroll", "keydown", "wheel"];
  const load = () => {
    if (started) return;
    started = true;
    events.forEach((ev) => removeEventListener(ev, load));
    const run = () => import("./stage").then((m) => m.start()).catch(() => {});
    "requestIdleCallback" in window ? (window as any).requestIdleCallback(run, { timeout: 800 }) : setTimeout(run, 50);
  };
  events.forEach((ev) => addEventListener(ev, load, { once: true, passive: true }));
  const later = () => setTimeout(load, 6000);
  if (document.readyState === "complete") later(); else addEventListener("load", later, { once: true });
}
