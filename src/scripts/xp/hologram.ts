// The face as a hologram: points assemble from a cloud, follow the pointer, then fall and land along the
// traces of the board, which forms where they land. The points that leave first (the bottom of the bust)
// land closest to the centre, the last ones (the top of the head) at the board's edge, so the board grows
// outwards behind them. All motion runs in the vertex shader.
import {
  AddEquation, AdditiveBlending, BufferAttribute, BufferGeometry, Color, CustomBlending, OneFactor, OneMinusSrcAlphaFactor, Points, ShaderMaterial,
  SrcAlphaFactor, Vector2, Vector3, Vector4, ZeroFactor,
} from "three";
import { BUILD, buildGlsl } from "./build";
import { EXPOSURE, shown } from "./theme";
import { TRAIL, stirGlsl } from "./trail";

// On the light ground the face is a printed photograph: each point paints its own tone over the paper, from
// graphite (hair, brows, beard) to a pale grey just darker than the paper (the lit skin), so the face keeps its
// shading and its outline (the jaw against the paper), as the photograph has them. Painted, not added up: where the
// points pile up they keep their tone instead of going black. uRamp: the tones, as drawn (see shown in theme.ts).
export const paintGlsl = /* glsl */ `
uniform vec3 uRamp[6], uDot;
uniform vec4 uPaint;
vec3 faceTone(float lum) {
  float k = clamp((lum - uPaint.x) / (uPaint.y - uPaint.x), 0., 1.) * 5.;
  int i = int(min(floor(k), 4.));
  return mix(uRamp[i], uRamp[i + 1], k - float(i));
}`;
/** each of the photograph's points with the tone of its neighbourhood (a gaussian over the face's plane): one
 *  point carries one pixel of the photograph, and painted, a highlight in the hair would show as a pale speck */
export function softLum(pos: Float32Array, lum: Float32Array, count: number, sigma = 0.012) {
  // the points sorted into square cells, one list after another: `at[c]` is where cell c's points start in `list`
  const cell = sigma * 2;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < count; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1];
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  // (an empty border all round, so a cell's neighbours always exist)
  const col = (x: number) => Math.floor((x - x0) / cell) + 1, row = (y: number) => Math.floor((y - y0) / cell) + 1;
  const cols = count ? col(x1) + 2 : 0, rows = count ? row(y1) + 2 : 0;
  const at = new Uint32Array(cols * rows + 1), of = new Uint32Array(count), list = new Uint32Array(count);
  for (let i = 0; i < count; i++) at[(of[i] = row(pos[i * 3 + 1]) * cols + col(pos[i * 3])) + 1]++;
  for (let c = 0; c < cols * rows; c++) at[c + 1] += at[c];
  const next = at.slice();
  for (let i = 0; i < count; i++) list[next[of[i]]++] = i;
  const out = new Float32Array(lum), k = -1 / (2 * sigma * sigma);
  for (let i = 0; i < count; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1];
    let sw = 0, sl = 0;
    for (let c = of[i] - cols; c <= of[i] + cols; c += cols) for (let a = at[c - 1]; a < at[c + 2]; a++) {
      const j = list[a], dx = pos[j * 3] - x, dy = pos[j * 3 + 1] - y, w = Math.exp((dx * dx + dy * dy) * k);
      sw += w; sl += w * lum[j];
    }
    out[i] = sl / sw;
  }
  return out;
}

/** how much of each of the photograph's points is painted on the light ground: the shirt's sparse points, below the
 *  chin and off the neck, would lie on the paper as loose dark dots, so the bust ends at the collar, as a portrait */
export function bustKeep(pos: Float32Array, count: number) {
  const ss = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const keep = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const x = Math.abs(pos[i * 3]), y = pos[i * 3 + 1];
    keep[i] = 1 - ss(-0.45, -0.65, y) * Math.max(ss(0.38, 0.55, x), ss(-0.8, -1.0, y));
  }
  return keep;
}

/** the tones the points paint with on the light ground: the photograph's, dark to pale, and blue */
export function paintUniforms() {
  // (dark to pale in even steps of the screen's own values)
  const dark = [0x0e, 0x13, 0x22], pale = [0xd3, 0xd9, 0xe5];
  const step = (i: number) => "#" + dark.map((d, c) => Math.round(d + (pale[c] - d) * (i / 5)).toString(16).padStart(2, "0")).join("");
  const ramp = Array.from({ length: 6 }, (_, i) => shown(step(i), EXPOSURE));
  return { uRamp: { value: ramp }, uDot: { value: shown("#2140c4", EXPOSURE) }, uPaint: { value: new Vector4(0.05, 0.8, 2, 5) }, uPaintSize: { value: 1.4 } };
}

const vert = /* glsl */ `
${buildGlsl}
${stirGlsl}
float flight(vec3 b) { return 0.22 + 0.13 * clamp(max(abs(b.x), abs(b.z)) / 84., 0., 1.); }
uniform float uTime, uIntro, uFall, uPR, uScale, uVis, uStir, uPhoto, uGain, uInk, uPaintSize;
uniform vec2 uLook;
uniform vec3 uFacePos;
attribute vec3 aScatter, aBoard;
attribute vec4 aRand;
attribute float aLum, aSoft, aKeep;
// the sides and back of the head: the direction the surface faces (zero for the photo's own points, always drawn)
attribute vec3 aNrm;
varying float vLum, vAlpha, vScan, vLand, vPh, vSoft;
mat3 rotY(float a){ float c=cos(a), s=sin(a); return mat3(c,0.,-s, 0.,1.,0., s,0.,c); }
mat3 rotX(float a){ float c=cos(a), s=sin(a); return mat3(1.,0.,0., 0.,c,s, 0.,-s,c); }
void main(){
  vec3 f = position;
#ifdef TWIN
  // the twin of each point, a little to one side: on the light ground the face is drawn with twice the points
  // (about half the spacing between the face's points)
  f.xy += (fract(aRand.zw * 91.7) - .5) * .024;
#endif
  // the face follows the pointer, a little: it keeps looking out at the visitor
  mat3 look = rotY(uLook.x * 0.3) * rotX(-uLook.y * 0.16);
  f = look * f;
  // (a faint drift; much fainter when the points draw the photograph, or its grid would blur)
  f += 0.01 * (1. - 0.85 * uPhoto) * vec3(sin(uTime*1.3 + aRand.z*40.), cos(uTime*1.1 + aRand.z*27.), sin(uTime*0.7 + aRand.z*9.));
  vec3 face = uFacePos + f * uScale;

  float a = clamp(uIntro * 1.7 - aRand.x * 0.7, 0., 1.);
  a = 1. - pow(1. - a, 4.);
  vec3 p = mix(aScatter, face, a);

  // falls from the bottom of the bust up, so the face holds on longest
  // each point leaves in turn, bottom of the bust first, and travels quickly:
  // straight down like rain, then it sweeps along the board to its trace
  float h = clamp((position.y + 1.9) / 3.2, 0., 1.);
  // points going further take longer, so the board's far edge forms last, while the camera rises over it
  float start = h * 0.55 + aRand.x * 0.1;
  float d = clamp((uFall - start) / flight(aBoard), 0., 1.);
  float e = d * d * (3. - 2. * d);
  vec3 ctrl = vec3(mix(p.x, aBoard.x, 0.12), aBoard.y + 1.6 + aRand.w * 1.4, mix(p.z, aBoard.z, 0.12));
  vec3 q = mix(mix(p, ctrl, e), mix(ctrl, aBoard, e), e);
  float fly = sin(d * 3.14159);

  vec4 mv = modelViewMatrix * vec4(q, 1.);
  // where the mouse has just passed, the face's points light up, grow and turn a little (not once they fall)
  vec3 st = stir(mv, uStir * a * (1. - e));
  mv.xy += st.xy;
  gl_Position = projectionMatrix * mv;
  // a face drawn as a photograph (uPhoto): small points, each in its own tone, until they fall
  vPh = uPhoto * (1. - e);
  // (as a photograph a dark point is small, lit by little light; painted on the light ground all are one size, or
  // the paper would show between the dark ones)
  float size = mix(0.9 + aLum * 1.9 + aRand.y * 0.6, 0.9 + mix(aLum, .6, uInk) * 2.4, vPh) * mix(1., 0.75, e) * (1. + fly * 0.6);
  // (as ink the photograph's points are a little wider, so they run together into tone)
  gl_PointSize = min(size * (1. + st.z * 0.7) * (1. + uInk * vPh * uPaintSize) * uPR * (9. / -mv.z), 48. * uPR);

  vLum = aLum;
  vSoft = aSoft;
  vLand = e;
  // the bust fades out towards the bottom, like a projection
  float bust = mix(smoothstep(-1.8, -0.9, position.y), 1., e);
  vAlpha = smoothstep(0., .25, a) * (1. - e * 0.55) * bust * uVis;
  // painted, the bust ends at the collar (see bustKeep)
  vAlpha *= mix(1., aKeep, uInk * vPh);
  // once the board around a landed point is built, the point sinks into it and stays as a faint spark
  vAlpha *= 1. - e * 0.7 * smoothstep(0.4, 1., buildK(aBoard.xz, 0.));
  // a point on the back of the head shows only while its side of the head is turned to the camera, as it would on
  // a solid head (the hologram is drawn without depth, so the back would otherwise lie over the face); falling, all show
  if (dot(aNrm, aNrm) > 0.25) {
    float facing = dot(normalize(mat3(modelViewMatrix) * (look * aNrm)), normalize(-mv.xyz));
    vAlpha *= mix(smoothstep(0.1, 0.5, facing), 1., e);
    // (painted they are not softened as the photograph's are: lighter, so the face stays in front)
    vAlpha *= mix(1., .5, uInk * vPh);
  }
#ifdef TWIN
  // (the twins leave the face as it falls: on the board there are as many points as on the dark ground)
  vAlpha *= 1. - e;
  if (e >= 1.) gl_PointSize = 0.;
#endif
  float band = mod(uTime * 0.55, 1.6) * 3.6 - 2.2;
  vScan = smoothstep(0.12, 0., abs(f.y - band)) * (1. - e) * (1. - 0.75 * vPh) + fly * 0.9 + st.z * 0.32;
}`;

const frag = /* glsl */ `
uniform vec3 uColA, uColB;
uniform float uTime, uGain, uLevel, uInk;
${paintGlsl}
varying float vLum, vAlpha, vScan, vLand, vPh, vSoft;
void main(){
  float r = length(gl_PointCoord - .5);
  // as a photograph the points are soft, wide splats that run together into one lit surface
  float m = mix(smoothstep(.5, .05, r), exp(-r * r * 18.), vPh);
  // on a light ground (uInk) each point paints over the paper: as a photograph in its own tone (see paintGlsl),
  // falling in blue
  if (uInk > .5) {
    // (a soft disc, cut round at its edge; its fades applied after, so they keep their share)
    m = mix(m, exp(-r * r * uPaint.w) * smoothstep(.5, .4, r), vPh);
    float a = clamp(m * mix(.55 + vScan * .9, uPaint.z, vPh), 0., 1.) * vAlpha;
    gl_FragColor = vec4(mix(uDot, faceTone(vSoft), vPh), a);
    return;
  }
  vec3 c = mix(uColA, uColB, smoothstep(.15, .9, vLum));
  // as a photograph, shade follows the tone all the way down: dark hair, brows and eyes stay dark
  c *= mix(.55 + vScan * 1.8 + vLum * .45, .03 + pow(vLum, 1.25) * 1.3 + vScan * 1.2, vPh);
  // uLevel: how bright each point is otherwise (falling, on the board), lower when there are many
  gl_FragColor = vec4(c * m * vAlpha * mix(uLevel, uGain, vPh), 1.);
}`;

/** light adds up (the dark theme); on the light one each point paints over what is behind it */
export function inkBlend(mat: ShaderMaterial, on: boolean) {
  mat.blending = on ? CustomBlending : AdditiveBlending;
  mat.blendEquation = AddEquation;
  mat.blendSrc = SrcAlphaFactor;
  mat.blendDst = OneMinusSrcAlphaFactor;
  // (the alpha stays as it is: the canvas is see-through where its alpha is 0)
  mat.blendEquationAlpha = AddEquation;
  mat.blendSrcAlpha = ZeroFactor;
  mat.blendDstAlpha = OneFactor;
}

export interface Hologram {
  points: Points;
  uniforms: Record<string, { value: unknown }>;
  update(o: { time: number; intro: number; fall: number; look: Vector2 }): void;
  /** how far out (square distance from the centre) the points have landed at a given fall, -1 before the first */
  reach(fall: number): number;
  /** the face's own points (x, y, z per point), before it is placed and scaled */
  model: Float32Array;
  /** how many of them are the photo's (the first ones); the rest are the sides and back of the head */
  front: number;
  /** each point's tone as painted on the light ground (see softLum), and how much of it is painted (see bustKeep) */
  soft: Float32Array;
  keep: Float32Array;
  /** light added on the dark scene, or ink laid on the light one */
  setInk(on: boolean): void;
}

/** the shader's law: when each point leaves the face, from its height and its random delay */
const leaves = (y: number, rand: number) => Math.min(1, Math.max(0, (y + 1.9) / 3.2)) * 0.55 + rand * 0.1;
/** and how long its flight takes, longer the further from the centre it lands (in units of the fall) */
const flight = (x: number, z: number) => 0.22 + 0.13 * Math.min(1, Math.max(Math.abs(x), Math.abs(z)) / 84);
/** distance from the centre as the board's front measures it: a square, like the board's grid */
const square = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z));

/** the indices of `v`, from its smallest value to its largest (its values within ±1000). The value and the index are
 *  packed into one number each: sorting plain numbers is many times faster than sorting with a comparison */
function order(v: Float32Array) {
  const n = v.length, keys = new Float64Array(n), out = new Uint32Array(n);
  for (let i = 0; i < n; i++) keys[i] = Math.round((v[i] + 1000) * 1e6) * 1048576 + i;
  keys.sort();
  for (let k = 0; k < n; k++) out[k] = keys[k] % 1048576;
  return out;
}

/** bytes per point in face.bin (int16 x, y, z, brightness) and in face-back.bin (the same, then int8 the direction
 *  the surface faces, and a 0): see scripts/face-from-photo.mjs */
const FRONT = 8, BACK = 12;

export async function buildHologram(url: string, facePos: Vector3, scale: number, sample: (n: number) => Float32Array, backUrl?: string): Promise<Hologram> {
  const [buf, backBuf] = await Promise.all([
    fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.arrayBuffer(); }),
    // the back of the head is an extra: without it the face is drawn as before
    backUrl ? fetch(backUrl).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null) : null,
  ]);
  const q = new Int16Array(buf), front = buf.byteLength / FRONT;
  // (a truncated or wrong file is left out)
  const back = backBuf && backBuf.byteLength % BACK === 0 ? backBuf : new ArrayBuffer(0);
  const qb = new Int16Array(back), dir = new Int8Array(back);
  const n = front + back.byteLength / BACK;
  const pos = new Float32Array(n * 3), lum = new Float32Array(n), scat = new Float32Array(n * 3), rnd = new Float32Array(n * 4);
  const nrm = new Float32Array(n * 3);
  let s = 99;
  const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < n; i++) {
    // both files start alike, a point every 4 or every 6 numbers
    const [from, at] = i < front ? [q, i * 4] : [qb, (i - front) * 6];
    pos[i * 3] = from[at] / 8000; pos[i * 3 + 1] = from[at + 1] / 8000; pos[i * 3 + 2] = from[at + 2] / 8000 - 0.45;
    lum[i] = from[at + 3] / 32767;
    if (i >= front) for (let c = 0; c < 3; c++) nrm[i * 3 + c] = dir[(i - front) * BACK + 8 + c] / 127;
    const th = r() * Math.PI * 2, ph = Math.acos(2 * r() - 1), rad = 7 + r() * 9;
    scat[i * 3] = facePos.x + Math.sin(ph) * Math.cos(th) * rad;
    scat[i * 3 + 1] = facePos.y + Math.cos(ph) * rad * 0.6;
    scat[i * 3 + 2] = facePos.z + Math.sin(ph) * Math.sin(th) * rad - 4;
    for (let c = 0; c < 4; c++) rnd[i * 4 + c] = r();
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("aLum", new BufferAttribute(lum, 1));
  // (the photograph's own points, softened; the back of the head keeps its tones)
  const soft = softLum(pos, lum, front);
  g.setAttribute("aSoft", new BufferAttribute(soft, 1));
  const keep = bustKeep(pos, n);
  g.setAttribute("aKeep", new BufferAttribute(keep, 1));
  g.setAttribute("aNrm", new BufferAttribute(nrm, 3));
  g.setAttribute("aScatter", new BufferAttribute(scat, 3));
  g.setAttribute("aRand", new BufferAttribute(rnd, 4));
  // the first points to leave land nearest the centre: sort the landing spots by distance, the points by departure
  const spots = sample(n);
  const leave = new Float32Array(n), far = new Float32Array(n);
  for (let i = 0; i < n; i++) { leave[i] = leaves(pos[i * 3 + 1], rnd[i * 4]); far[i] = square(spots[i * 3], spots[i * 3 + 2]); }
  const byLeave = order(leave), byDist = order(far);
  const land = new Float32Array(n * 3), landed = new Float32Array(n), reached = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const from = byDist[k] * 3, to = byLeave[k] * 3;
    land[to] = spots[from]; land[to + 1] = spots[from + 1]; land[to + 2] = spots[from + 2];
    // a point is all but landed 85% of the way through its flight
    landed[k] = leave[byLeave[k]] + 0.85 * flight(spots[from], spots[from + 2]);
    reached[k] = far[byDist[k]];
  }
  g.setAttribute("aBoard", new BufferAttribute(land, 3));
  const uniforms = {
    ...BUILD,
    ...TRAIL,
    uStir: { value: 0 },
    uPhoto: { value: 0 }, uGain: { value: 1 }, uLevel: { value: 1 },
    uTime: { value: 0 }, uVis: { value: 1 }, uIntro: { value: 0 }, uFall: { value: 0 }, uPR: { value: Math.min(devicePixelRatio, 2) },
    uScale: { value: scale }, uLook: { value: new Vector2() }, uFacePos: { value: facePos },
    uColA: { value: new Color("#2f56ff") }, uColB: { value: new Color("#cfe2ff") },
    uInk: { value: 0 },
    ...paintUniforms(),
  };
  const mat = new ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms, transparent: true, depthWrite: false, blending: AdditiveBlending });
  const points = new Points(g, mat);
  points.frustumCulled = false;
  let ink = false;
  // the twins: the same points again, a little to one side, drawn only on the light ground (same uniforms)
  const twinMat = new ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms, defines: { TWIN: "" }, transparent: true, depthWrite: false });
  const twin = new Points(g, twinMat);
  twin.frustumCulled = false;
  twin.visible = false;
  points.add(twin);
  return {
    points,
    uniforms,
    model: pos,
    front,
    soft,
    keep,
    setInk(on) { ink = on; uniforms.uInk.value = on ? 1 : 0; inkBlend(mat, on); inkBlend(twinMat, on); twin.visible = on; },
    update({ time, intro, fall, look }) {
      uniforms.uTime.value = time; uniforms.uIntro.value = intro; uniforms.uFall.value = fall;
      // (once every point has landed the twins are all gone: they are not drawn at all)
      twin.visible = ink && fall < 1;
      (uniforms.uLook.value as Vector2).copy(look);
    },
    reach(fall) {
      // how many points have landed: the times are in order, so a binary search
      let lo = 0, hi = n;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (landed[mid] <= fall) lo = mid + 1; else hi = mid; }
      return lo ? reached[lo - 1] : -1;
    },
  };
}
