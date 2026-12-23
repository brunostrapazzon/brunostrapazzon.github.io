// Window manager for the in-page apps: open, focus, stack, drag, close with Escape,
// and load each app's code the first time its window opens.
const wins = new Map<string, HTMLElement>();
document.querySelectorAll<HTMLElement>(".win").forEach((w) => wins.set(w.dataset.app!, w));
const openers = new Map<string, HTMLElement | null>();
const started = new Set<string>();
let z = 60, cascade = 0;
const smallQ = matchMedia("(max-width: 719px)");
const small = () => smallQ.matches;
const byZ = (a: HTMLElement, b: HTMLElement) => Number(b.style.zIndex) - Number(a.style.zIndex);

// On a phone a window covers the whole screen, so it becomes a real modal: aria-modal, and everything else on the
// page (the other windows too) is inert, which keeps Tab and the screen reader inside it. On a desktop the windows
// stay side by side with the page, as non-modal dialogs.
let walled: HTMLElement[] = [];
function wall(top: HTMLElement | null) {
  walled.forEach((el) => (el.inert = false));
  walled = [];
  for (let el = top; el && el.parentElement && el !== document.body; el = el.parentElement) {
    for (const sib of el.parentElement.children) {
      if (sib === el || !(sib instanceof HTMLElement) || sib.inert || sib.tagName === "SCRIPT") continue;
      sib.inert = true;
      walled.push(sib);
    }
  }
}
function syncSheet() {
  const open = [...wins.values()].filter((w) => !w.hidden).sort(byZ);
  const top = small() && open.length ? open[0] : null;
  document.documentElement.classList.toggle("win-sheet", !!top);
  wins.forEach((w) => w.setAttribute("aria-modal", String(w === top)));
  wall(top);
}
smallQ.addEventListener("change", () => {
  syncSheet();
  // turning into a phone with a window open: the focus may now sit behind the modal
  const modal = [...wins.values()].find((o) => o.getAttribute("aria-modal") === "true");
  if (modal && !modal.contains(document.activeElement)) modal.querySelector<HTMLElement>("[data-close]")?.focus({ preventScroll: true });
});

const loaders: Record<string, () => Promise<{ init(root: HTMLElement): void }>> = {
  citizen: () => import("./citizen"),
  ev: () => import("./ev"),
  terminal: () => import("./terminal"),
};

const mark = (id: string, on: boolean) => document.querySelectorAll(`.dock-btn[data-open="${id}"]`).forEach((b) => { b.classList.toggle("is-open", on); b.setAttribute("aria-expanded", String(on)); });

function focusWin(w: HTMLElement) {
  w.style.zIndex = String(++z);
  wins.forEach((o) => o.classList.toggle("win-top", o === w));
}

// an app's code is fetched the first time its window opens; if that fails the window says so, and opening it again retries
const FAIL = document.documentElement.lang.toLowerCase().startsWith("en")
  ? "This app didn’t load. Reload the page to try again."
  : "Este app não carregou. Recarregue a página para tentar de novo.";
function load(id: string, w: HTMLElement) {
  if (started.has(id) || !loaders[id]) return;
  started.add(id);
  loaders[id]().then((m) => { w.querySelector(".win-fail")?.remove(); m.init(w); }, () => {
    started.delete(id);
    if (w.querySelector(".win-fail")) return;
    const p = document.createElement("p");
    p.className = "app-note win-fail";
    p.setAttribute("role", "alert");
    p.textContent = FAIL;
    w.querySelector(".win-body")!.prepend(p);
  });
}

export function openApp(id: string, from?: HTMLElement | null) {
  const w = wins.get(id);
  if (!w) return;
  openers.set(id, from ?? (document.activeElement as HTMLElement));
  if (w.hidden) {
    w.hidden = false;
    if (!small() && !w.dataset.placed) {
      const r = w.getBoundingClientRect();
      const maxH = Math.min(innerHeight * 0.78, 720);
      const x = Math.max(16, (innerWidth - r.width) / 2 + cascade * 28 - 40);
      const y = Math.max(72, Math.min(innerHeight - maxH - 16, (innerHeight - maxH) / 2 + cascade * 24 - 20));
      w.style.left = `${x}px`; w.style.top = `${y}px`;
      w.dataset.placed = "1";
      cascade = (cascade + 1) % 4;
    }
    requestAnimationFrame(() => w.classList.add("win-in"));
  }
  focusWin(w);
  mark(id, true);
  load(id, w);
  const first = w.querySelector<HTMLElement>("input:not([type=checkbox]):not([type=radio])") ?? w.querySelector<HTMLElement>("button:not([data-close]), input") ?? w.querySelector<HTMLElement>("[data-close]");
  syncSheet();
  setTimeout(() => first?.focus({ preventScroll: true }), 30);
}

function closeApp(w: HTMLElement) {
  w.classList.remove("win-in");
  w.hidden = true;
  mark(w.dataset.app!, false);
  syncSheet();
  // back to what opened it, unless another window is still a modal on top (a phone): then into that one
  const back = openers.get(w.dataset.app!);
  const modal = [...wins.values()].find((o) => o.getAttribute("aria-modal") === "true");
  const target = modal && !(back && modal.contains(back)) ? modal.querySelector<HTMLElement>("[data-close]") : back;
  target?.focus({ preventScroll: true });
}

document.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  // only a known app and a window's own close button: the header's menu also carries data-open and data-close
  // (its button's labels, and the menu's open state)
  const open = t.closest<HTMLElement>("[data-open]");
  if (open && wins.has(open.dataset.open!)) { e.preventDefault(); openApp(open.dataset.open!, open); return; }
  const x = t.closest<HTMLElement>(".win [data-close]");
  if (x) closeApp(x.closest<HTMLElement>(".win")!);
});
addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  const top = [...wins.values()].filter((w) => !w.hidden).sort(byZ)[0];
  if (top) closeApp(top);
});

// drag by the title bar; bring to front on any press
wins.forEach((w) => {
  w.addEventListener("pointerdown", () => focusWin(w));
  const bar = w.querySelector<HTMLElement>(".win-bar")!;
  bar.addEventListener("pointerdown", (e) => {
    if (small() || (e.target as HTMLElement).closest("button")) return;
    const r = w.getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    bar.setPointerCapture(e.pointerId);
    w.classList.add("win-drag");
    const move = (ev: PointerEvent) => {
      const x = Math.min(innerWidth - 80, Math.max(-r.width + 120, ev.clientX - dx));
      const y = Math.min(innerHeight - 48, Math.max(56, ev.clientY - dy));
      w.style.left = `${x}px`; w.style.top = `${y}px`;
    };
    const up = () => { bar.removeEventListener("pointermove", move); w.classList.remove("win-drag"); };
    bar.addEventListener("pointermove", move);
    bar.addEventListener("pointerup", up, { once: true });
    bar.addEventListener("pointercancel", up, { once: true });
  });
});

// the terminal can open the other apps
addEventListener("app:open", (e) => openApp((e as CustomEvent<string>).detail));

// the dock stays away while the project list is under it, or it would cover the end of a row
const list = document.querySelector(".rows");
if (list) new IntersectionObserver(([e]) => document.documentElement.classList.toggle("on-list", e.isIntersecting), { rootMargin: "-86% 0px 0px 0px" }).observe(list);

// the dock steps aside while reading downwards and comes back on the way up
let lastY = scrollY;
addEventListener("scroll", () => {
  const y = scrollY, root = document.documentElement;
  if (Math.abs(y - lastY) < 6) return;
  root.classList.toggle("dock-away", y > lastY && y > 200);
  lastY = y;
}, { passive: true });
