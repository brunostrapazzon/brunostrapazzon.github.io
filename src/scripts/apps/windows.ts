// Window manager for the in-page apps: open, focus, stack, drag, close with Escape,
// and load each app's code the first time its window opens.
const wins = new Map<string, HTMLElement>();
document.querySelectorAll<HTMLElement>(".win").forEach((w) => wins.set(w.dataset.app!, w));
const openers = new Map<string, HTMLElement | null>();
const started = new Set<string>();
let z = 60, cascade = 0;
const small = () => matchMedia("(max-width: 719px)").matches;

const loaders: Record<string, () => Promise<{ init(root: HTMLElement): void }>> = {
  citizen: () => import("./citizen"),
  ev: () => import("./ev"),
  terminal: () => import("./terminal"),
};

const mark = (id: string, on: boolean) => document.querySelectorAll(`.dock-btn[data-open="${id}"]`).forEach((b) => b.classList.toggle("is-open", on));

function focusWin(w: HTMLElement) {
  w.style.zIndex = String(++z);
  wins.forEach((o) => o.classList.toggle("win-top", o === w));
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
  if (!started.has(id) && loaders[id]) { started.add(id); loaders[id]().then((m) => m.init(w)); }
  const first = w.querySelector<HTMLElement>("input:not([type=checkbox]):not([type=radio])") ?? w.querySelector<HTMLElement>("button:not([data-close]), input") ?? w.querySelector<HTMLElement>("[data-close]");
  setTimeout(() => first?.focus({ preventScroll: true }), 30);
  document.documentElement.classList.toggle("win-sheet", small());
}

function closeApp(w: HTMLElement) {
  w.classList.remove("win-in");
  w.hidden = true;
  mark(w.dataset.app!, false);
  const back = openers.get(w.dataset.app!);
  back?.focus({ preventScroll: true });
  if (![...wins.values()].some((o) => !o.hidden)) document.documentElement.classList.remove("win-sheet");
}

document.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const open = t.closest<HTMLElement>("[data-open]");
  if (open) { e.preventDefault(); openApp(open.dataset.open!, open); return; }
  const x = t.closest<HTMLElement>("[data-close]");
  if (x) closeApp(x.closest<HTMLElement>(".win")!);
});
addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  const top = [...wins.values()].filter((w) => !w.hidden).sort((a, b) => Number(b.style.zIndex) - Number(a.style.zIndex))[0];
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

// the dock steps aside while reading downwards and comes back on the way up
let lastY = -1;
addEventListener("scroll", () => {
  const y = scrollY, root = document.documentElement;
  if (lastY < 0) { lastY = y; return; }
  if (Math.abs(y - lastY) < 6) return;
  root.classList.toggle("dock-away", y > lastY && y > 200);
  lastY = y;
}, { passive: true });
