// Points that fly from one formation to another: the intro's large face and the name under it, made of the
// hologram's points (see intro.ts), and their flight across to the hologram's place.
//
// Targets are either in world space or fixed to the camera (a formation on screen).
// The flight is a quadratic Bézier with a per-point delay.
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, MathUtils, Matrix3, Matrix4, PerspectiveCamera, Points,
  ShaderMaterial, Vector2, Vector3,
} from "three";
import { TRAIL, stirGlsl } from "./trail";
import { inkBlend, paintGlsl, paintUniforms } from "./hologram";

const vert = /* glsl */ `
${stirGlsl}
uniform float uE, uBLocal, uPR, uTime, uSwirl, uStir, uNFace, uPhoto, uGain, uInk, uJit, uPaintSize;
uniform mat4 uCam;
uniform mat3 uFaceRot;
uniform vec3 uPivot;
uniform vec2 uShift;
attribute vec3 aA, aB;
attribute vec4 aRand;
attribute float aLum, aDim, aSoft, aKeep;
varying float vLum, vFly, vDim, vHot, vPh, vSoft;
void main() {
  vec3 b = aB;
#ifdef TWIN
  // the twin of each point, a little to one side (uJit: the face's spacing between points, in its own space)
  b.xy += (fract(aRand.zw * 91.7) - 0.5) * uJit;
#endif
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
  // (painted on the light ground the face's points are all one size, as the hologram's)
  float size = mix((1.1 + aLum * 1.3 + aRand.y * 0.6) * letter, 0.9 + mix(aLum, 0.6, uInk) * 2.4, vPh);
  // (as ink the photograph's points are a little wider, so they run together into tone)
  gl_PointSize = min(size * (1.0 + fly * 0.7 + vHot * 0.7) * (1.0 + uInk * vPh * uPaintSize) * uPR * (9.0 / -mv.z), 48.0 * uPR);
  vLum = aLum;
  vSoft = aSoft;
  vFly = fly;
  vDim = mix(1.0, aDim, e);
  // painted, the bust ends at the collar (see bustKeep in hologram.ts), clear of the name
  vDim *= mix(1.0, aKeep, uInk * vPh);
#ifdef TWIN
  // (only the face, once in place, has twins)
  vDim *= vPh;
  if (vPh <= 0.0) gl_PointSize = 0.0;
#endif
}`;
const frag = /* glsl */ `
uniform vec3 uColA, uColB;
uniform float uAlpha, uGain, uLevel, uInk;
${paintGlsl}
varying float vLum, vFly, vDim, vHot, vPh, vSoft;
void main() {
  float r = length(gl_PointCoord - 0.5);
  // as a photograph the points are soft, wide splats that run together into one lit surface
  float m = mix(smoothstep(0.5, 0.05, r), exp(-r * r * 18.0), vPh);
  // on a light ground the points paint over the paper, as the hologram's (see hologram.ts): the face in the
  // photograph's own tones, the name in blue
  if (uInk > 0.5) {
    m = mix(m, exp(-r * r * uPaint.w) * smoothstep(0.5, 0.4, r), vPh);
    float a = clamp(m * mix(2.0 + vFly + vHot, uPaint.z, vPh), 0.0, 1.0) * uAlpha * vDim;
    gl_FragColor = vec4(mix(uDot, faceTone(vSoft), vPh), a);
    return;
  }
  vec3 c = mix(uColA, uColB, smoothstep(0.15, 0.9, vLum + vHot * 0.5));
  // as a photograph, shade follows the tone all the way down: dark hair, brows and eyes stay dark
  c *= mix(0.7 + vLum * 0.5 + vFly * 0.9 + vHot * 0.9, 0.03 + pow(vLum, 1.25) * 1.3 + vHot * 0.6, vPh);
  gl_FragColor = vec4(c * m * uAlpha * vDim * mix(uLevel, uGain, vPh), 1.0);
}`;

export interface Formation { local: boolean; pts: Float32Array; dim?: Float32Array }

/** `soft`, `keep`: each point's tone as painted on the light ground and how much of it is painted (see softLum and
 *  bustKeep in hologram.ts) */
export function buildMorph(start: Float32Array, lum: Float32Array, pr: number, soft = lum, keep = new Float32Array(lum.length).fill(1)) {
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
  g.setAttribute("aSoft", new BufferAttribute(soft, 1));
  g.setAttribute("aKeep", new BufferAttribute(keep, 1));
  const DIM = new Float32Array(n).fill(1);
  g.setAttribute("aDim", new BufferAttribute(DIM, 1));
  const uniforms = {
    uE: { value: 1 }, uSwirl: { value: 1 }, uBLocal: { value: 0 }, uPR: { value: pr }, uTime: { value: 0 }, uAlpha: { value: 1 },
    uCam: { value: new Matrix4() }, uShift: { value: new Vector2() },
    uColA: { value: new Color("#2f56ff") }, uColB: { value: new Color("#cfe2ff") },
    uInk: { value: 0 },
    ...paintUniforms(),
    // how far a face point's twin sits from it, in the space the face is formed in (see intro.ts)
    uJit: { value: 0 },
    // reacting to the mouse (off by default), and a face among the points that turns (none by default)
    uStir: { value: 0 }, uNFace: { value: 0 }, uFaceRot: { value: new Matrix3() }, uPivot: { value: new Vector3() },
    uPhoto: { value: 0 }, uGain: { value: 1 }, uLevel: { value: 1 },
    ...TRAIL,
  };
  const mat = new ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms, transparent: true, depthWrite: false, blending: AdditiveBlending });
  const points = new Points(g, mat);
  points.frustumCulled = false;
  points.visible = false;
  // the face's twins: the same points again, a little to one side, drawn only on the light ground (same uniforms)
  const twinMat = new ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms, defines: { TWIN: "" }, transparent: true, depthWrite: false });
  const twin = new Points(g, twinMat);
  twin.frustumCulled = false;
  twin.visible = false;
  points.add(twin);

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
    /** light added on the dark scene, or ink laid on the light one */
    setInk(on: boolean) { uniforms.uInk.value = on ? 1 : 0; inkBlend(mat, on); inkBlend(twinMat, on); twin.visible = on; },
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
