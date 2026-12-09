// The hologram's own points, after they land on the board, become the page's information: each section's
// title is spelled out by them, letter for letter, and they trace the frame of its panel before the content
// appears. Between sections they come apart and fly to the next formation; before the contact they go back
// to the board, where the face rebuilds from them.
//
// Targets are either in world space (the board) or fixed to the camera (a formation on screen, which then
// follows its heading as the page scrolls). The flight is a quadratic Bézier with a per-point delay.
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, MathUtils, Matrix3, Matrix4, PerspectiveCamera, Points,
  ShaderMaterial, Vector2, Vector3,
} from "three";
import { TRAIL, stirGlsl } from "./trail";

const vert = /* glsl */ `
${stirGlsl}
uniform float uE, uBLocal, uPR, uTime, uSwirl, uStir, uNFace, uPhoto, uGain;
uniform mat4 uCam;
uniform mat3 uFaceRot;
uniform vec3 uPivot;
uniform vec2 uShift;
attribute vec3 aA, aB;
attribute vec4 aRand;
attribute float aLum, aDim;
varying float vLum, vFly, vDim, vHot, vPh;
void main() {
  vec3 b = aB;
  // the first uNFace points can be a face that turns on its own (the intro's, towards the mouse)
  if (uBLocal > 0.5 && float(gl_VertexID) < uNFace) b = uPivot + uFaceRot * (b - uPivot);
  vec3 B = uBLocal > 0.5 ? (uCam * vec4(b + vec3(uShift, 0.0), 1.0)).xyz : b;
  float d = clamp((uE - aRand.x * 0.35) / 0.65, 0.0, 1.0);
  float e = d * d * d * (d * (d * 6.0 - 15.0) + 10.0);
  vec3 ctrl = mix(aA, B, 0.5) + uSwirl * vec3((aRand.y - 0.5) * 5.0, 2.0 + aRand.z * 4.0, (aRand.w - 0.5) * 5.0);
  vec3 q = mix(mix(aA, ctrl, e), mix(ctrl, B, e), e);
  // once in place, the points breathe a little (the face's much less when it draws the photograph, or its grid
  // would blur)
  float isFace = uPhoto * (float(gl_VertexID) < uNFace ? 1.0 : 0.0);
  q += 0.008 * e * (1.0 - 0.85 * isFace) * vec3(sin(uTime * 1.7 + aRand.z * 40.0), cos(uTime * 1.3 + aRand.y * 30.0), 0.0);
  vec4 mv = modelViewMatrix * vec4(q, 1.0);
  // where the mouse has just passed, the points light up, grow and turn a little around it
  vec3 st = stir(mv, uStir * e);
  mv.xy += st.xy;
  vHot = st.z;
  gl_Position = projectionMatrix * mv;
  float fly = sin(d * 3.14159);
  // letters on screen are drawn with slightly bigger points, so the words read clearly
  float letter = mix(1.0, 0.8, uBLocal * e);
  // a face drawn as a photograph (uPhoto): once in place, its points are small and take their own tone
  vPh = isFace * e;
  float size = mix((1.1 + aLum * 1.3 + aRand.y * 0.6) * letter, 0.9 + aLum * 2.4, vPh);
  gl_PointSize = min(size * (1.0 + fly * 0.7 + vHot * 0.7) * uPR * (9.0 / -mv.z), 48.0 * uPR);
  vLum = aLum;
  vFly = fly;
  vDim = mix(1.0, aDim, e);
}`;
const frag = /* glsl */ `
uniform vec3 uColA, uColB;
uniform float uAlpha, uGain, uLevel;
varying float vLum, vFly, vDim, vHot, vPh;
void main() {
  float r = length(gl_PointCoord - 0.5);
  // as a photograph the points are soft, wide splats that run together into one lit surface
  float m = mix(smoothstep(0.5, 0.05, r), exp(-r * r * 18.0), vPh);
  vec3 c = mix(uColA, uColB, smoothstep(0.15, 0.9, vLum + vHot * 0.5));
  // as a photograph, shade follows the tone all the way down: dark hair, brows and eyes stay dark
  c *= mix(0.7 + vLum * 0.5 + vFly * 0.9 + vHot * 0.9, 0.03 + pow(vLum, 1.25) * 1.3 + vHot * 0.6, vPh);
  gl_FragColor = vec4(c * m * uAlpha * vDim * mix(uLevel, uGain, vPh), 1.0);
}`;

export interface Formation { local: boolean; pts: Float32Array; dim?: Float32Array; anchor?: HTMLElement; anchorTop?: number }

export function buildMorph(start: Float32Array, lum: Float32Array, pr: number) {
  const n = start.length / 3;
  const g = new BufferGeometry();
  const A = new Float32Array(start), B = new Float32Array(start);
  const rnd = new Float32Array(n * 4);
  let s = 4242;
  const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < n * 4; i++) rnd[i] = r();
  g.setAttribute("position", new BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute("aA", new BufferAttribute(A, 3));
  g.setAttribute("aB", new BufferAttribute(B, 3));
  g.setAttribute("aRand", new BufferAttribute(rnd, 4));
  g.setAttribute("aLum", new BufferAttribute(lum, 1));
  const DIM = new Float32Array(n).fill(1);
  g.setAttribute("aDim", new BufferAttribute(DIM, 1));
  const uniforms = {
    uE: { value: 1 }, uSwirl: { value: 1 }, uBLocal: { value: 0 }, uPR: { value: pr }, uTime: { value: 0 }, uAlpha: { value: 1 },
    uCam: { value: new Matrix4() }, uShift: { value: new Vector2() },
    uColA: { value: new Color("#2f56ff") }, uColB: { value: new Color("#cfe2ff") },
    // reacting to the mouse (off by default), and a face among the points that turns (none by default)
    uStir: { value: 0 }, uNFace: { value: 0 }, uFaceRot: { value: new Matrix3() }, uPivot: { value: new Vector3() },
    uPhoto: { value: 0 }, uGain: { value: 1 }, uLevel: { value: 1 },
    ...TRAIL,
  };
  const mat = new ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms, transparent: true, depthWrite: false, blending: AdditiveBlending });
  const points = new Points(g, mat);
  points.frustumCulled = false;
  points.visible = false;

  let current: Formation = { local: false, pts: new Float32Array(start) };
  let t0 = -1e9;
  // how long the current flight takes (seconds)
  let DURATION = 1.7;
  const v = new Vector3(), ctrl = new Vector3(), bw = new Vector3();

  /** where point i is right now, in world space (the same law as the shader) */
  function now(i: number, e0: number, cam: Matrix4, shift: Vector2, out: Vector3) {
    const ax = A[i * 3], ay = A[i * 3 + 1], az = A[i * 3 + 2];
    bw.set(B[i * 3], B[i * 3 + 1], B[i * 3 + 2]);
    // the same turn as the shader gives the face
    if (current.local && i < uniforms.uNFace.value) bw.sub(uniforms.uPivot.value).applyMatrix3(uniforms.uFaceRot.value).add(uniforms.uPivot.value);
    if (current.local) bw.set(bw.x + shift.x, bw.y + shift.y, bw.z).applyMatrix4(cam);
    const d = MathUtils.clamp((e0 - rnd[i * 4] * 0.35) / 0.65, 0, 1);
    const e = d * d * d * (d * (d * 6 - 15) + 10);
    const k = uniforms.uSwirl.value;
    ctrl.set((ax + bw.x) / 2 + k * (rnd[i * 4 + 1] - 0.5) * 5, (ay + bw.y) / 2 + k * (2 + rnd[i * 4 + 2] * 4), (az + bw.z) / 2 + k * (rnd[i * 4 + 3] - 0.5) * 5);
    v.set(ax, ay, az).lerp(ctrl, e);
    const w = ctrl.clone().lerp(bw, e);
    return out.copy(v.lerp(w, e));
  }

  return {
    points,
    n,
    get formation() { return current; },
    /** put the points somewhere at once (world space), with no flight */
    place(pts: Float32Array) {
      A.set(pts); B.set(pts); DIM.fill(1);
      for (const k of ["aA", "aB", "aDim"]) (g.getAttribute(k) as BufferAttribute).needsUpdate = true;
      current = { local: false, pts: new Float32Array(pts) };
      uniforms.uBLocal.value = 0;
      t0 = -1e9;
    },
    /** fly from wherever the points are now to a new formation, in `duration` seconds */
    to(f: Formation, time: number, cam: Matrix4, duration = 1.7) {
      const e0 = Math.min(1, (time - t0) / DURATION);
      const shift = uniforms.uShift.value;
      const p = new Vector3();
      for (let i = 0; i < n; i++) { now(i, e0, cam, shift, p); A[i * 3] = p.x; A[i * 3 + 1] = p.y; A[i * 3 + 2] = p.z; }
      B.set(f.pts);
      if (f.dim) DIM.set(f.dim); else DIM.fill(1);
      (g.getAttribute("aDim") as BufferAttribute).needsUpdate = true;
      (g.getAttribute("aA") as BufferAttribute).needsUpdate = true;
      (g.getAttribute("aB") as BufferAttribute).needsUpdate = true;
      current = f;
      uniforms.uBLocal.value = f.local ? 1 : 0;
      // flights to the screen stay tight; flights back to the board can swing wide
      uniforms.uSwirl.value = f.local ? 0.3 : 1;
      uniforms.uShift.value.set(0, 0);
      t0 = time;
      DURATION = duration;
    },
    /** progress of the current flight, 0..1 */
    progress(time: number) { return Math.min(1, (time - t0) / DURATION); },
    /** seconds since the points arrived (negative while flying) */
    rested(time: number) { return time - t0 - DURATION; },
    update(time: number, camera: PerspectiveCamera, shift: Vector2) {
      uniforms.uE.value = Math.min(1, (time - t0) / DURATION);
      uniforms.uTime.value = time;
      uniforms.uCam.value.copy(camera.matrixWorld);
      uniforms.uShift.value.copy(shift);
    },
    uniforms,
  };
}

/** The pixels an element's text covers, drawn character by character where the browser laid each one out
 *  (relative to the element's box). */
function inkOf(text: HTMLElement) {
  const rect = text.getBoundingClientRect();
  const scale = 1;
  const cs = getComputedStyle(text);
  // a margin all round: with a tight line height, descenders (p, g) and accents reach outside the element's box
  const pad = Math.ceil(parseFloat(cs.fontSize) * 0.5);
  const org = { left: rect.left - pad, top: rect.top - pad };
  const cv = document.createElement("canvas");
  cv.width = Math.max(1, Math.ceil((rect.width + pad * 2) * scale)); cv.height = Math.max(1, Math.ceil((rect.height + pad * 2) * scale));
  const g = cv.getContext("2d", { willReadFrequently: true })!;
  g.font = `${cs.fontWeight} ${parseFloat(cs.fontSize) * scale}px ${cs.fontFamily}`;
  // the titles use the wide cut of the typeface
  if ("fontStretch" in g) (g as CanvasRenderingContext2D & { fontStretch: string }).fontStretch = "semi-expanded";
  g.fillStyle = "#fff";
  g.textBaseline = "alphabetic";
  const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const str = node.textContent ?? "";
    for (let i = 0; i < str.length; i++) {
      if (!str[i].trim()) continue;
      range.setStart(node, i); range.setEnd(node, i + 1);
      const cr = range.getBoundingClientRect();
      if (!cr.width) continue;
      // the baseline: a character's box spans the font's ascent and descent, so it sits one ascent below the top
      const m = g.measureText(str[i]);
      const ascent = m.fontBoundingBoxAscent && m.fontBoundingBoxDescent
        ? (cr.height * m.fontBoundingBoxAscent) / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) : cr.height * 0.8;
      g.fillText(str[i], (cr.left - org.left) * scale, (cr.top - org.top + ascent) * scale);
    }
  }
  const data = g.getImageData(0, 0, cv.width, cv.height).data;
  const ink: [number, number][] = [];
  for (let y = 0; y < cv.height; y += 1) for (let x = 0; x < cv.width; x += 1) if (data[(y * cv.width + x) * 4 + 3] > 120) ink.push([x, y]);
  return { ink, rect, org, scale };
}

/** maps a point on screen (px) to the camera's own space, at a given distance in front of it */
function screenToLocal(camera: PerspectiveCamera, dist: number) {
  const iw = innerWidth, ih = innerHeight;
  const halfH = dist * Math.tan(MathUtils.degToRad(camera.fov / 2)), halfW = halfH * camera.aspect;
  return (px: number, py: number, out: Float32Array, k: number) => {
    out[k] = ((px / iw) * 2 - 1) * halfW; out[k + 1] = -((py / ih) * 2 - 1) * halfH; out[k + 2] = -dist;
  };
}

/** n points spread over an element's letters, fixed to the camera at a given distance */
export function sampleText(text: HTMLElement, n: number, camera: PerspectiveCamera, dist: number) {
  const { ink, rect, org, scale } = inkOf(text);
  const toLocal = screenToLocal(camera, dist);
  const pts = new Float32Array(n * 3);
  let s = 31;
  const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < n; i++) {
    const [x, y] = ink.length ? ink[Math.floor(r() * ink.length)] : [rect.width / 2, rect.height / 2];
    toLocal(org.left + (x + r()) / scale, org.top + (y + r()) / scale, pts, i * 3);
  }
  return pts;
}

/** Points that draw an element's text (letter by letter, where it sits on screen) and the frame of a box,
 *  as positions fixed to the camera at a given distance. */
export function sampleFormation(text: HTMLElement, frame: HTMLElement | null, n: number, camera: PerspectiveCamera, dist = 10): Formation {
  const ih = innerHeight;
  const toLocal = screenToLocal(camera, dist);
  const { ink, rect, org, scale } = inkOf(text);
  const pts = new Float32Array(n * 3);
  const dim = new Float32Array(n).fill(1);
  // no more points than the letters can hold, or they blur into a blob of light
  // one point per pixel of ink at most, so the letters keep their edges
  const nText = Math.min(Math.floor(n * 0.62), Math.max(400, Math.round(ink.length * 0.85)));
  const nFrame = frame ? Math.min(n - nText, 2600) : 0;
  let s = 77;
  const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  // shuffle the ink so each point takes a different pixel
  for (let i = ink.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [ink[i], ink[j]] = [ink[j], ink[i]]; }
  for (let i = 0; i < nText; i++) {
    const [x, y] = ink.length ? ink[i % ink.length] : [rect.width / 2, rect.height / 2];
    toLocal(org.left + (x + 0.5) / scale, org.top + (y + 0.5) / scale, pts, i * 3);
    dim[i] = 1.15;   // the letters are the brightest part
  }
  if (frame) {
    // the panel's outline, its corners rounded like the glass
    const fr = frame.getBoundingClientRect(), rad = Math.min(28, fr.width / 4, fr.height / 4);
    const perim = 2 * (fr.width + fr.height);
    for (let i = 0; i < nFrame; i++) {
      let t = r() * perim, x = 0, y = 0;
      if (t < fr.width) { x = fr.left + t; y = fr.top; }
      else if ((t -= fr.width) < fr.height) { x = fr.right; y = fr.top + t; }
      else if ((t -= fr.height) < fr.width) { x = fr.right - t; y = fr.bottom; }
      else { t -= fr.width; x = fr.left; y = fr.bottom - t; }
      // pull the corners in so the outline follows the rounded edge
      const cx = MathUtils.clamp(x, fr.left + rad, fr.right - rad), cy = MathUtils.clamp(y, fr.top + rad, fr.bottom - rad);
      const dx = x - cx, dy = y - cy, dl = Math.hypot(dx, dy);
      if (dl > rad) { x = cx + (dx / dl) * rad; y = cy + (dy / dl) * rad; }
      toLocal(x, y, pts, (nText + i) * 3);
    }
  }
  // the rest are faint rows of data inside the panel, the content it is about to show
  const rest = n - nText - nFrame;
  const box = (frame ?? text).getBoundingClientRect();
  const left = box.left + 28, right = box.right - 28, top = rect.bottom + 28, bottom = Math.min(box.bottom - 24, top + ih * 1.2);
  for (let i = 0; i < rest; i++) {
    const k = (nText + nFrame + i) * 3;
    if (bottom - top < 30) { toLocal(rect.left + r() * rect.width, rect.top + r() * rect.height, pts, k); dim[nText + nFrame + i] = 0.25; continue; }
    const rows = Math.floor((bottom - top) / 22);
    const row = Math.floor(r() * rows);
    const len = 0.35 + 0.6 * ((row * 0.618) % 1);
    toLocal(left + r() * (right - left) * len, top + row * 22, pts, k);
    dim[nText + nFrame + i] = 0.22;
  }
  return { local: true, pts, dim, anchor: text, anchorTop: rect.top };
}
