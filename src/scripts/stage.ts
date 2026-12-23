import { reduced } from "./motion";
// The large object on the page of a project that has no district on the board (the board's slots ran out):
// it floats and turns, and can be dragged. Loaded after the page is idle; the cover behind it works without it.
import {
  CanvasTexture, Color, DirectionalLight, HemisphereLight, MathUtils, Mesh, MeshBasicMaterial, PerspectiveCamera,
  PlaneGeometry, Scene, WebGLRenderer, type Object3D,
} from "three";
import { build, tick } from "./objects";

const dpr = () => Math.min(window.devicePixelRatio || 1, window.innerWidth < 720 ? 1.5 : 2);

interface Spec { kind: string; color: string }
interface Item { obj: Object3D; shadow: Mesh; size: number; appear: number /* 0..1 entrance */ }

function lights(scene: Scene) {
  scene.add(new HemisphereLight(0xffffff, 0x8890a8, 1.9));
  const key = new DirectionalLight(0xffffff, 2.2);
  key.position.set(3, 5, 6);
  scene.add(key);
}

// ---------- soft contact shadows ----------
// A blurred ellipse under each object: it tightens and darkens as the object comes down, spreads as it rises.
let shadowTex: CanvasTexture | null = null;
function shadowTexture() {
  if (shadowTex) return shadowTex;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(0.45, "rgba(255,255,255,0.55)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  shadowTex = new CanvasTexture(c);
  return shadowTex;
}
const shadowGeo = new PlaneGeometry(1, 1);
const darkTheme = () => {
  const t = document.documentElement.dataset.theme;
  return t ? t === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
};
function makeShadow(color: string) {
  const m = new Mesh(shadowGeo, new MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, opacity: 0.3 }));
  m.userData.tint = color;
  m.renderOrder = -1;
  paintShadow(m);
  return m;
}
/** Light theme: a grey-blue shadow. Dark theme: a pool of the object's own colour. */
function paintShadow(m: Mesh) {
  const mat = m.material as MeshBasicMaterial;
  if (darkTheme()) { mat.color = new Color(m.userData.tint as string); m.userData.alpha = 0.34; }
  else { mat.color = new Color("#141b33"); m.userData.alpha = 0.42; }
}
/** Place a shadow under an object; `lift` is how far it floats above its rest, in object sizes. */
function placeShadow(m: Mesh, x: number, floorY: number, size: number, lift: number) {
  const k = Math.max(0, 1 - lift * 0.55);
  m.position.set(x, floorY, -1.2);
  m.scale.set(size * 2.3 * (1.15 - k * 0.15), size * 0.5 * (1.15 - k * 0.15), 1);
  (m.material as MeshBasicMaterial).opacity = (m.userData.alpha as number) * (0.45 + k * 0.55);
}

function readSpecs(el: HTMLElement): Spec[] {
  try { return JSON.parse(el.dataset.objects || "[]"); } catch { return []; }
}

// ---------- the view on the project page ----------
class BigView {
  el: HTMLElement;
  renderer: WebGLRenderer;
  scene = new Scene();
  cam = new PerspectiveCamera(30, 1, 0.1, 100);
  item: Item | null = null;
  visible = true;
  drag: { x: number; y: number; rx: number; ry: number } | null = null;
  rot = { x: -0.15, y: 0.6, vy: 0.004 };
  started = performance.now();

  constructor(el: HTMLElement) {
    this.el = el;
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
    const c = this.renderer.domElement;
    c.setAttribute("aria-hidden", "true");
    c.className = "stage-canvas";
    el.append(c);
    lights(this.scene);
    this.cam.position.set(0, 0, 14);
    const spec = readSpecs(el)[0];
    if (spec) {
      const obj = build(spec.kind, spec.color), shadow = makeShadow(spec.color);
      this.scene.add(shadow, obj);
      this.item = { obj, shadow, size: 1, appear: reduced() ? 1 : 0 };
    }
    this.layout();
    this.bind();
  }

  layout() {
    const r = this.el.getBoundingClientRect(), w = Math.max(1, r.width), h = Math.max(1, r.height);
    this.renderer.setPixelRatio(dpr());
    this.renderer.setSize(w, h, false);
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
    // the object against the world size visible at its distance
    const fh = 2 * this.cam.position.z * Math.tan(MathUtils.degToRad(this.cam.fov / 2));
    if (this.item) this.item.size = Math.min(fh * 0.3, fh * this.cam.aspect * 0.2);
  }

  bind() {
    const local = (e: PointerEvent) => {
      const r = this.el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    this.el.addEventListener("pointermove", (e) => {
      if (!this.drag) return;
      const p = local(e);
      this.rot.vy = (p.x - this.drag.x) * 0.0006;
      this.rot.y = this.drag.ry + (p.x - this.drag.x) * 0.01;
      this.rot.x = MathUtils.clamp(this.drag.rx + (p.y - this.drag.y) * 0.006, -0.9, 0.9);
    }, { passive: true });
    this.el.addEventListener("pointerdown", (e) => {
      const p = local(e);
      this.drag = { x: p.x, y: p.y, rx: this.rot.x, ry: this.rot.y };
      this.el.setPointerCapture(e.pointerId);
    });
    const end = () => { this.drag = null; };
    this.el.addEventListener("pointerup", end);
    this.el.addEventListener("pointercancel", end);
  }

  frame(now: number, dt: number) {
    const it = this.item;
    if (it) {
      const still = reduced(), t = (now - this.started) / 1000;
      if (!still && it.appear < 1 && now - this.started > 250) it.appear = Math.min(1, it.appear + dt * 1.2);
      const a = still ? 1 : 1 - Math.pow(1 - it.appear, 4);
      if (!this.drag && !still) { this.rot.y += this.rot.vy * dt * 60; this.rot.vy += (0.004 - this.rot.vy) * dt * 1.5; this.rot.x += (-0.15 - this.rot.x) * dt * 0.8; }
      it.obj.rotation.set(this.rot.x, this.rot.y, 0);
      const lift = still ? 0 : Math.sin(t * 1.2) * 0.05;
      it.obj.position.set(0, lift * it.size, 0);
      placeShadow(it.shadow, 0, -it.size * 1.3, it.size * a, lift + 0.05);
      it.obj.scale.setScalar(it.size * a);
      tick(it.obj, t, still);
    }
    this.renderer.render(this.scene, this.cam);
  }
}

export function start() {
  const els = [...document.querySelectorAll<HTMLElement>("[data-stage]")];
  if (!els.length) return;
  let views: BigView[] = [];
  try {
    views = els.map((el) => new BigView(el));
  } catch {
    return; // no WebGL: the page keeps its still cover
  }

  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const v = views.find((x) => x.el === e.target);
      if (v) v.visible = e.isIntersecting;
    }
    kick();
  }, { rootMargin: "120px" });
  views.forEach((v) => io.observe(v.el));

  const ro = new ResizeObserver(() => { views.forEach((v) => v.layout()); kick(); });
  views.forEach((v) => ro.observe(v.el));

  let last = performance.now(), raf = 0, idleFrames = 0;
  const loop = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    views.forEach((v) => v.visible && v.frame(now, dt));
    // With reduced motion, draw a few frames after each change and stop.
    if (reduced() && ++idleFrames > 3) { raf = 0; return; }
    raf = document.hidden ? 0 : requestAnimationFrame(loop);
  };
  function kick() { idleFrames = 0; if (!raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(loop); } }
  document.addEventListener("visibilitychange", kick);
  const repaint = () => { views.forEach((v) => v.item && paintShadow(v.item.shadow)); kick(); };
  new MutationObserver(repaint).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", repaint);
  addEventListener("pointermove", () => reduced() && kick(), { passive: true });
  kick();
}
