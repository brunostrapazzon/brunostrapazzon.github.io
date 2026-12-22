// The intro. Before anything else, the face fills the middle of the screen with the name under it, both made
// of points that come in from every direction. The page waits there (it does not scroll yet) until the visitor
// scrolls, swipes or presses a key; then the points leave the large face and the name and fly to the
// hologram's place on the right, the hologram takes over from them, and the rest of the opening appears.
// While it waits, the face turns to look at the mouse, and the points the mouse passes near move aside and
// light up (see trail.ts).
//
// The intro is armed before the first paint by a small script in the page head (see Base.astro), which also
// drops it for reduced motion, links to a section and the back button. The page's own start-up script lets
// the page open normally if the 3D cannot start in time.
import { MathUtils, Matrix4, Vector2, Vector3, type PerspectiveCamera } from "three";
import { buildMorph, sampleText, type Formation } from "./morph";

/** how far in front of the camera the large face and the name are drawn */
const D = 7;
/** the part of the face model that is fitted on screen: from the top of the head down to the neck
 *  (the bust below it fades out, as in the hologram) */
const NECK = -0.8;
/** how far a point's twin sits from it (the light ground draws the face with twice the points), in the model's units */
const JIT = 0.024;

export interface IntroView {
  /** the rest of the opening (0 hidden, 1 shown) */
  hero: number;
  /** the hologram's framing on the right (0 centred, 1 as it is after the intro) */
  offset: number;
  /** the hologram itself, which takes over from the intro's points */
  holo: number;
  /** the hologram following the pointer */
  look: number;
  /** still running: keep every frame */
  busy: boolean;
}

const DONE: IntroView = { hero: 1, offset: 1, holo: 1, look: 1, busy: false };

export function buildIntro(o: {
  /** the face model (x, y, z per point) and the brightness of each point */
  model: Float32Array; lum: Float32Array;
  /** and its tone as painted on the light ground, and how much of it is painted (see softLum and bustKeep in hologram.ts) */
  soft: Float32Array; keep: Float32Array;
  /** where each of the hologram's points is in the scene, its face formed and still */
  face: Float32Array;
  /** the hologram's scale, which the face lands in */
  faceScale: number;
  /** the name's text, laid out by the page; its letters are filled with points */
  name: HTMLElement;
  nName: number; pr: number;
  /** how bright each of the face's points is, drawn as a photograph (dense faces need less) */
  gain: number;
}) {
  const html = document.documentElement;
  const nFace = o.model.length / 3, n = nFace + o.nName;
  const lum = new Float32Array(n);
  lum.set(o.lum);
  lum.fill(0.85, nFace);
  const soft = new Float32Array(lum), keep = new Float32Array(n).fill(1);
  soft.set(o.soft);
  keep.set(o.keep);
  const m = buildMorph(new Float32Array(n * 3), lum, o.pr, soft, keep);
  // the face's points (the first ones) turn together, towards the mouse
  m.uniforms.uNFace.value = nFace;
  // drawn as a photograph, like the hologram it hands over to
  m.uniforms.uPhoto.value = 1;
  m.uniforms.uGain.value = o.gain;
  // drawn (unseen) from the start, so its shader is compiled with the rest of the scene before the first frame
  m.points.visible = true;
  m.uniforms.uAlpha.value = 0;

  // the bust fades out below the neck, as in the hologram
  const bust = new Float32Array(n);
  for (let i = 0; i < nFace; i++) bust[i] = MathUtils.smoothstep(o.model[i * 3 + 1], -1.95, -0.95);

  // the part of the model that has to fit on screen
  let xMin = Infinity, xMax = -Infinity, yMax = -Infinity, zSum = 0, zN = 0;
  for (let i = 0; i < nFace; i++) {
    const x = o.model[i * 3], y = o.model[i * 3 + 1];
    if (y < NECK) continue;
    xMin = Math.min(xMin, x); xMax = Math.max(xMax, x); yMax = Math.max(yMax, y);
    zSum += o.model[i * 3 + 2]; zN++;
  }
  const zMid = zSum / Math.max(1, zN);

  let s = 7;
  const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  // where the points come from: all around the view, far out, never behind the camera
  const from = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, rad = 8 + r() * 16;
    from[i * 3] = Math.cos(a) * rad * 1.6; from[i * 3 + 1] = Math.sin(a) * rad; from[i * 3 + 2] = -D - 3 - r() * 14;
  }
  // when they leave, the name's points go into the face (and fade as they arrive)
  const into = Array.from({ length: o.nName }, () => Math.floor(r() * nFace));

  /** the large face, centred above the name, and the name itself, in the camera's own space */
  function formation(camera: PerspectiveCamera): Formation {
    const pts = new Float32Array(n * 3), dim = new Float32Array(n);
    const ih = innerHeight;
    const halfH = D * Math.tan(MathUtils.degToRad(camera.fov / 2)), halfW = halfH * camera.aspect;
    const unit = (2 * halfH) / ih;                       // local units per screen pixel
    const nr = o.name.getBoundingClientRect();
    // the face fills the space between the top of the screen and the name, its neck reaching into the name
    // (a margin at the top: the head has depth, and its front comes out larger than the plane it is fitted in)
    const top = ih * 0.12, bottom = nr.top + nr.height * 0.2;
    const k = Math.min(((bottom - top) * unit) / (yMax - NECK), (2 * halfW * 0.74) / (xMax - xMin));
    const midY = halfH - ((top + bottom) / 2) * unit, xc = (xMin + xMax) / 2;
    for (let i = 0; i < nFace; i++) {
      pts[i * 3] = (o.model[i * 3] - xc) * k;
      pts[i * 3 + 1] = midY + (o.model[i * 3 + 1] - (yMax + NECK) / 2) * k;
      pts[i * 3 + 2] = -D + o.model[i * 3 + 2] * k;
      dim[i] = bust[i];
    }
    pts.set(sampleText(o.name, o.nName, camera, D), nFace * 3);
    dim.fill(1.1, nFace);
    // the head turns about its own middle
    m.uniforms.uPivot.value.set(0, midY, -D + zMid * k);
    m.uniforms.uJit.value = JIT * k;
    return { local: true, pts, dim };
  }

  /** the hologram's own place: the face points to their twins, the name's points into the face */
  function landing(): Formation {
    const pts = new Float32Array(n * 3), dim = new Float32Array(n);
    pts.set(o.face);
    dim.set(bust.subarray(0, nFace));
    into.forEach((j, i) => pts.set(o.face.subarray(j * 3, j * 3 + 3), (nFace + i) * 3));
    m.uniforms.uJit.value = JIT * o.faceScale;
    return { local: false, pts, dim };
  }

  type State = "wait" | "forming" | "ready" | "leaving" | "done";
  let state: State = "wait", tBegin = 0, tLeave = 0, relayout = false;
  // a scroll, swipe or key before the 3D was ready counts too
  let wanted = html.dataset.introGo === "1";
  const evs = ["wheel", "touchmove", "keydown", "pointerdown"] as const;
  const want = (e: Event) => {
    if (e.type === "keydown" && ["Shift", "Control", "Alt", "Meta"].includes((e as KeyboardEvent).key)) return;
    wanted = true;
  };
  evs.forEach((e) => addEventListener(e, want, { passive: true }));

  function finish() {
    state = "done";
    m.points.visible = false;
    evs.forEach((e) => removeEventListener(e, want));
    removeEventListener("hashchange", away);
    removeEventListener("scroll", away);
    html.classList.remove("intro", "intro-formed", "intro-out");
  }
  // the page was taken elsewhere while the intro waited (a link to a section, the back button): it ends at once
  function away() { if (state !== "done" && state !== "leaving" && (location.hash || scrollY > 40)) finish(); }
  addEventListener("hashchange", away);
  addEventListener("scroll", away, { passive: true });

  const v = new Vector3(), still = new Vector2(), yaw = new Matrix4(), pitch = new Matrix4();
  return {
    points: m.points,
    setInk: m.setInk,
    /** the points' size in the canvas's own pixels, when its resolution changes */
    scalePoints(k: number) { m.uniforms.uPR.value *= k; },
    /** the layout changed (the window was resized): the formation is drawn again */
    relayout() { relayout = true; },
    /** `look`: where the mouse is (-1..1 across and down the screen), already smoothed */
    update(time: number, camera: PerspectiveCamera, look: Vector2): IntroView {
      if (state === "done") return DONE;
      if (state === "wait") {
        // the page already opened without it (the 3D took too long)
        if (!html.classList.contains("intro")) { finish(); return DONE; }
        camera.updateMatrixWorld();
        const start = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
          v.fromArray(from, i * 3).applyMatrix4(camera.matrixWorld).toArray(start, i * 3);
        }
        m.place(start);
        m.to(formation(camera), time, camera.matrixWorld, 2.8);
        m.uniforms.uSwirl.value = 0.5;
        m.points.visible = true;
        state = "forming";
        tBegin = time;
        relayout = false;   // laid out just now
      }
      if (relayout && (state === "forming" || state === "ready")) m.to(formation(camera), time, camera.matrixWorld, 0.6);
      relayout = false;
      if (state === "forming" && m.progress(time) >= 0.97) { state = "ready"; html.classList.add("intro-formed"); }
      if (state === "ready" && wanted) {
        camera.updateMatrixWorld();
        m.to(landing(), time, camera.matrixWorld, 1.9);
        // a low arc: the cloud drifts across to the right instead of bursting upwards
        m.uniforms.uSwirl.value = 0.35;
        html.classList.add("intro-out");
        state = "leaving";
        tLeave = time;
        // the page scrolls again once the points are on their way
        setTimeout(() => html.classList.remove("intro", "intro-formed"), 1200);
      }
      m.update(time, camera, still);
      // the large face looks straight out at the visitor, turning only a little towards the mouse
      const k = MathUtils.smoothstep(time - tBegin, 1.5, 3.2);
      m.uniforms.uFaceRot.value.setFromMatrix4(yaw.makeRotationY(look.x * 0.26 * k).multiply(pitch.makeRotationX(-look.y * 0.16 * k)));
      // the points react to the mouse once they are in place, not while they fly off
      m.uniforms.uStir.value = state === "leaving" ? 0 : 1;
      const p = m.progress(time);
      if (state === "leaving" && p >= 1) { finish(); return DONE; }
      const out = state === "leaving" ? time - tLeave : -1;
      // tens of thousands of points in flight add up to a glare: they are dimmer while they fly
      const flying = Math.sin(Math.PI * p);
      m.uniforms.uAlpha.value = (1 - 0.62 * flying) * (state === "leaving" ? 1 - MathUtils.smoothstep(p, 0.86, 1) : MathUtils.smoothstep(time - tBegin, 0, 0.8));
      return {
        hero: out < 0 ? 0 : MathUtils.smoothstep(out, 0.7, 1.8),
        offset: out < 0 ? 0 : MathUtils.smootherstep(out, 0.1, 1.9),
        holo: state === "leaving" ? MathUtils.smoothstep(p, 0.82, 1) : 0,
        look: 0,
        busy: true,
      };
    },
  };
}
