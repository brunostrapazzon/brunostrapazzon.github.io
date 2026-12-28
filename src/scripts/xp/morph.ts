// Points that fly from one formation to another: the intro's large face and the name under it, made of the
// hologram's points (see intro.ts), and their flight across to the hologram's place.
//
// Targets are either in world space or fixed to the camera (a formation on screen).
// The flight is a quadratic Bézier with a per-point delay.
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, MathUtils, Matrix4, PerspectiveCamera, Points,
  ShaderMaterial, Vector2, Vector3,
} from "three";
import { TRAIL, stirGlsl } from "./trail";
import {
  FINE, LENS, SHADE, inkBlend, inkColors, inkDisc, inkGlsl, inkTone, lit, seenGlsl, sizeGlsl, toneGlsl, turnGlsl, wholeGlsl,
} from "./hologram";

const vert = /* glsl */ `
${stirGlsl}
${toneGlsl}
${sizeGlsl}
${turnGlsl}
${seenGlsl}
${inkGlsl}
${wholeGlsl}
uniform float uE, uBLocal, uPR, uTime, uSwirl, uStir, uNFace, uPhoto, uInk, uThin, uFlying, uFormed;
// how far apart the points are, on the light ground: the face's where they come from and where they go, the name's
uniform vec3 uSpan;
uniform mat4 uCam;
// how far the face turns, what it turns about, and its model's height at that place and its size
uniform vec2 uTurn, uModel;
uniform vec3 uPivot;
uniform vec2 uShift;
attribute vec3 aA, aB;
attribute vec4 aRand;
attribute float aLum, aDim;
// the face's points that go out of sight as it turns (see hologram.ts)
attribute vec3 aNrm;
varying float vLum, vFly, vDim, vHot, vPh, vPx;
void main() {
  float tone = toneOf(aLum, uInk);
  vec3 b = aB;
  mat3 turn = headTurn(uModel.x + (b.y - uPivot.y) / uModel.y, uTurn);
  // the first uNFace points can be a face that turns on its own (the intro's, towards the mouse)
  if (uBLocal > 0.5 && float(gl_VertexID) < uNFace) b = uPivot + turn * (b - uPivot);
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
  // (uFormed: 1 when they leave from a face and a name already in place, which change only as each point sets off)
  float letter = mix(1.0, 0.8, max(uBLocal * e, uFormed * (1.0 - e)));
  // a face drawn as a photograph (uPhoto): once in place, its points are small and take their own tone
  vPh = isFace * mix(e, 1.0 - fly, uFormed);
  float size = mix((1.1 + tone * 1.3 + aRand.y * 0.6) * letter, photoSize(tone, aLum) * fineOf(aLum, 0.0), vPh);
  // (the name's points keep to the size of its letters: apart they would fade, crowded they would glare)
  float reach = float(gl_VertexID) < uNFace ? mix(uPR * 9.0 * uFlying, photoReach(uPx, min(1.0, mix(uSpan.x, uSpan.y, e) * 70.8)), vPh) : uSpan.z * uPx * 0.947;
  float px = size * (1.0 + fly * 0.7 + vHot * 0.7 * mix(1.0, hotOf(tone), vPh)) * reach / -mv.z, cover = 1.0;
  float seen = mix(1.0, aDim, e);
  // (in place, before and after a flight; on the way every point shows)
  // (large before the camera the face is turned by itself; where it lands it stands in the scene)
  if (dot(aNrm, aNrm) > 0.25) {
    vec3 faces = uBLocal > 0.5 ? turn * aNrm : normalize(mix(turn * aNrm, mat3(modelViewMatrix) * aNrm, e) + 1e-5);
    seen *= mix(1.0, seenAt(aNrm, dot(faces, normalize(-mv.xyz)), tone, uInk), max(e * e, uFormed * (1.0 - e) * (1.0 - e)));
  }
  // on the light ground the face and the name are the same dots of ink (see hologram.ts)
  if (uInk > 0.5) {
    bool face = float(gl_VertexID) < uNFace;
    float ink = (face ? inkDot(tone, mix(uSpan.x, uSpan.y, e) * fineOf(aLum, 1.0), -mv.z) * sqrt(seen) : uSpan.z * 1.7 * uPx / max(-mv.z, 0.001)) * (1.0 + vHot * 0.4);
    px = inkSize(ink); cover = inkCover(ink) * (face ? 1.0 : seen);
  } else px = wholeSize(px, cover);
  gl_PointSize = vPx = min(px, 48.0 * uPR);
  // (the name is bright on the dark ground, so on the light one it is dark)
  vLum = uInk > 0.5 && float(gl_VertexID) >= uNFace ? 0.0 : printOf(aLum, tone, uInk);
  vFly = fly;
  vDim = uInk > 0.5 ? cover : cover * seen * (float(gl_VertexID) < uNFace ? 1.0 : uThin);
  // (what does not show is not drawn: the far side of the head)
  if (vDim < 0.002) { gl_PointSize = 0.0; gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }
}`;
const frag = /* glsl */ `
uniform vec3 uColA, uColB, uColC;
uniform float uAlpha, uGain, uLevel, uInk;
${inkDisc}
${inkTone}
${lit}
varying float vLum, vFly, vDim, vHot, vPh, vPx;
void main() {
  float r = length(gl_PointCoord - 0.5);
  // as a photograph the points are soft, wide splats that run together into one lit surface
  float m = mix(1.0 - smoothstep(0.05, 0.5, r), exp(-r * r * 18.0), vPh);
  if (uInk > 0.5) { gl_FragColor = vec4(inkTone(vLum), inkDisc(r, vPx) * min(1.0, uAlpha * vDim)); return; }
  vec3 c = mix(mix(uColA, uColC, vPh), uColB, smoothstep(0.15, 0.9, vLum + vHot * 0.5));
  // as a photograph, shade follows the tone all the way down: dark hair, brows and eyes stay dark
  c *= mix(0.7 + vLum * 0.5 + vFly * 0.9 + vHot * 0.9, lit(vLum) + vHot * 0.6 * hotOf(vLum), vPh);
  gl_FragColor = vec4(c * m * uAlpha * vDim * mix(uLevel, uGain, vPh), 1.0);
}`;

const RIGHT = new Vector3(1, 0, 0), UP = new Vector3(0, 1, 0);

export interface Formation { local: boolean; pts: Float32Array; dim?: Float32Array }

export function buildMorph(start: Float32Array, lum: Float32Array, pr: number, nrm: Float32Array) {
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
  g.setAttribute("aNrm", new BufferAttribute(nrm, 3));
  const DIM = new Float32Array(n).fill(1);
  g.setAttribute("aDim", new BufferAttribute(DIM, 1));
  const uniforms = {
    uE: { value: 1 }, uSwirl: { value: 1 }, uBLocal: { value: 0 }, uPR: { value: pr }, uTime: { value: 0 }, uAlpha: { value: 1 },
    uCam: { value: new Matrix4() }, uShift: { value: new Vector2() },
    uColA: { value: new Color("#2f56ff") }, uColB: { value: new Color("#cfe2ff") }, uColC: { value: new Color(SHADE) },
    uInk: { value: 0 }, ...inkColors(), uSpan: { value: new Vector3() }, uThin: { value: 1 }, uFlying: { value: 1 }, uFormed: { value: 0 },
    // reacting to the mouse (off by default), and a face among the points that turns (none by default)
    uStir: { value: 0 }, uNFace: { value: 0 }, uTurn: { value: new Vector2() }, uModel: { value: new Vector2(0, 1) }, uPivot: { value: new Vector3() },
    uPhoto: { value: 0 }, uGain: { value: 1 }, uLevel: { value: 1 },
    ...TRAIL,
    ...LENS,
  };
  const mat = new ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms, defines: { FINE }, transparent: true, depthWrite: false, blending: AdditiveBlending });
  const points = new Points(g, mat);
  points.frustumCulled = false;
  points.visible = false;

  let current: Formation = { local: false, pts: new Float32Array(start) };
  let t0 = -1e9;
  // how long the current flight takes (seconds)
  let DURATION = 1.7;
  const v = new Vector3(), w = new Vector3(), ctrl = new Vector3(), bw = new Vector3();

  /** where point i is right now, in world space (the same law as the shader) */
  function now(i: number, e0: number, cam: Matrix4, shift: Vector2, out: Vector3) {
    const ax = A[i * 3], ay = A[i * 3 + 1], az = A[i * 3 + 2];
    bw.set(B[i * 3], B[i * 3 + 1], B[i * 3 + 2]);
    // the same turn as the shader gives the face
    if (current.local && i < uniforms.uNFace.value) {
      const at = uniforms.uPivot.value, m = uniforms.uModel.value, t = uniforms.uTurn.value;
      const k = MathUtils.lerp(0.05, 1, MathUtils.smoothstep(m.x + (bw.y - at.y) / m.y, -1.1, -0.35));
      bw.sub(at).applyAxisAngle(RIGHT, t.y * k).applyAxisAngle(UP, t.x * k).add(at);
    }
    if (current.local) bw.set(bw.x + shift.x, bw.y + shift.y, bw.z).applyMatrix4(cam);
    const d = MathUtils.clamp((e0 - rnd[i * 4] * 0.35) / 0.65, 0, 1);
    const e = d * d * d * (d * (d * 6 - 15) + 10);
    const k = uniforms.uSwirl.value;
    ctrl.set((ax + bw.x) / 2 + k * (rnd[i * 4 + 1] - 0.5) * 5, (ay + bw.y) / 2 + k * (2 + rnd[i * 4 + 2] * 4), (az + bw.z) / 2 + k * (rnd[i * 4 + 3] - 0.5) * 5);
    v.set(ax, ay, az).lerp(ctrl, e);
    return out.copy(v.lerp(w.copy(ctrl).lerp(bw, e), e));
  }

  return {
    points,
    n,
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
    update(time: number, camera: PerspectiveCamera, shift: Vector2) {
      uniforms.uE.value = Math.min(1, (time - t0) / DURATION);
      uniforms.uTime.value = time;
      uniforms.uCam.value.copy(camera.matrixWorld);
      uniforms.uShift.value.copy(shift);
    },
    /** light added on the dark scene, or ink laid on the light one */
    setInk(on: boolean) { uniforms.uInk.value = on ? 1 : 0; inkBlend(mat, on); },
    uniforms,
  };
}

/** The pixels an element's text covers, drawn character by character where the browser laid each one out
 *  (relative to the element's box). */
function inkOf(text: HTMLElement) {
  const rect = text.getBoundingClientRect();
  const cs = getComputedStyle(text);
  // a margin all round: with a tight line height, descenders (p, g) and accents reach outside the element's box
  const pad = Math.ceil(parseFloat(cs.fontSize) * 0.5);
  const org = { left: rect.left - pad, top: rect.top - pad };
  const cv = document.createElement("canvas");
  cv.width = Math.max(1, Math.ceil(rect.width + pad * 2)); cv.height = Math.max(1, Math.ceil(rect.height + pad * 2));
  const g = cv.getContext("2d", { willReadFrequently: true })!;
  g.font = `${cs.fontWeight} ${parseFloat(cs.fontSize)}px ${cs.fontFamily}`;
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
      g.fillText(str[i], cr.left - org.left, cr.top - org.top + ascent);
    }
  }
  const data = g.getImageData(0, 0, cv.width, cv.height).data;
  // each covered pixel, as one number: y * width + x
  const ink: number[] = [];
  for (let k = 0; k < cv.width * cv.height; k++) if (data[k * 4 + 3] > 120) ink.push(k);
  return { ink, width: cv.width, rect, org };
}

/** maps a point on screen (px) to the camera's own space, at a given distance in front of it */
function screenToLocal(camera: PerspectiveCamera, dist: number) {
  const iw = innerWidth, ih = innerHeight;
  const halfH = dist * Math.tan(MathUtils.degToRad(camera.fov / 2)), halfW = halfH * camera.aspect;
  return (px: number, py: number, out: Float32Array, k: number) => {
    out[k] = ((px / iw) * 2 - 1) * halfW; out[k + 1] = -((py / ih) * 2 - 1) * halfH; out[k + 2] = -dist;
  };
}

/** n points spread evenly over an element's letters, fixed to the camera at a given distance, and how far apart they
 *  are there */
export function sampleText(text: HTMLElement, n: number, camera: PerspectiveCamera, dist: number) {
  const { ink, width, rect, org } = inkOf(text);
  const toLocal = screenToLocal(camera, dist);
  const pts = new Float32Array(n * 3);
  let s = 31;
  const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  // each point keeps clear of the ones before it (purely random ones clump, and leave holes in the letters); when no
  // room is left the last few go anywhere
  const gap = Math.sqrt(ink.length / n), R = gap * 0.76, cols = Math.ceil(width / R) + 1, near = new Map<number, number[]>();
  for (let i = 0, tries = 0; i < n; tries++) {
    const k = ink[Math.floor(r() * ink.length)];
    const x = (ink.length ? k % width : rect.width / 2) + r(), y = (ink.length ? Math.floor(k / width) : rect.height / 2) + r();
    if (ink.length && tries < n * 12) {
      const c = Math.floor(x / R) + Math.floor(y / R) * cols;
      let free = true;
      for (let a = -1; a <= 1 && free; a++) for (let b = -1; b <= 1 && free; b++) {
        const l = near.get(c + a + b * cols);
        if (l) for (let j = 0; j < l.length; j += 2) if ((l[j] - x) ** 2 + (l[j + 1] - y) ** 2 < R * R) { free = false; break; }
      }
      if (!free) continue;
      const l = near.get(c);
      if (l) l.push(x, y); else near.set(c, [x, y]);
    }
    toLocal(org.left + x, org.top + y, pts, i++ * 3);
  }
  return { pts, span: gap * ((2 * dist * Math.tan(MathUtils.degToRad(camera.fov / 2))) / innerHeight) };
}
