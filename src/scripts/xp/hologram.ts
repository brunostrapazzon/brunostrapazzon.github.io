// The face as a hologram: points assemble from a cloud, follow the pointer, then fall and land along the
// traces of the board, which forms where they land. The points that leave first (the bottom of the bust)
// land closest to the centre, the last ones (the top of the head) at the board's edge, so the board grows
// outwards behind them. All motion runs in the vertex shader.
import {
  AddEquation, AdditiveBlending, BufferAttribute, BufferGeometry, Color, CustomBlending, OneFactor, OneMinusSrcColorFactor, Points, ShaderMaterial,
  Vector2, Vector3, ZeroFactor,
} from "three";
import { BUILD, buildGlsl } from "./build";
import { TRAIL, stirGlsl } from "./trail";

const vert = /* glsl */ `
${buildGlsl}
${stirGlsl}
float flight(vec3 b) { return 0.22 + 0.13 * clamp(max(abs(b.x), abs(b.z)) / 84., 0., 1.); }
uniform float uTime, uIntro, uFall, uPR, uScale, uVis, uStir, uPhoto, uGain, uInk;
uniform vec2 uLook;
uniform vec3 uFacePos;
attribute vec3 aScatter, aBoard;
attribute vec4 aRand;
attribute float aLum;
// the sides and back of the head: the direction the surface faces (zero for the photo's own points, always drawn)
attribute vec3 aNrm;
varying float vLum, vAlpha, vScan, vLand, vPh;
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
  float size = mix(0.9 + aLum * 1.9 + aRand.y * 0.6, 0.9 + aLum * 2.4, vPh) * mix(1., 0.75, e) * (1. + fly * 0.6);
  // (as ink the photograph's points are a little wider, so they run together into tone)
  gl_PointSize = min(size * (1. + st.z * 0.7) * (1. + uInk * vPh * .5) * uPR * (9. / -mv.z), 48. * uPR);

  vLum = aLum;
  vLand = e;
  // the bust fades out towards the bottom, like a projection
  float bust = mix(smoothstep(-1.8, -0.9, position.y), 1., e);
  vAlpha = smoothstep(0., .25, a) * (1. - e * 0.55) * bust * uVis;
  // as ink the dark shirt would weigh more than the face: the bust fades out sooner
  vAlpha *= mix(1., smoothstep(-1.5, -0.85, position.y), uInk * vPh);
  // once the board around a landed point is built, the point sinks into it and stays as a faint spark
  vAlpha *= 1. - e * 0.7 * smoothstep(0.4, 1., buildK(aBoard.xz, 0.));
  // a point on the back of the head shows only while its side of the head is turned to the camera, as it would on
  // a solid head (the hologram is drawn without depth, so the back would otherwise lie over the face); falling, all show
  if (dot(aNrm, aNrm) > 0.25) {
    float facing = dot(normalize(mat3(modelViewMatrix) * (look * aNrm)), normalize(-mv.xyz));
    vAlpha *= mix(smoothstep(0.1, 0.5, facing), 1., e);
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
uniform vec3 uColA, uColB, uInkA, uInkB;
uniform float uTime, uGain, uLevel, uInk, uInkK;
varying float vLum, vAlpha, vScan, vLand, vPh;
void main(){
  float r = length(gl_PointCoord - .5);
  // as a photograph the points are soft, wide splats that run together into one lit surface
  float m = mix(smoothstep(.5, .05, r), exp(-r * r * 18.), vPh);
  // on a light ground (uInk) the points are ink: each takes away a share of the light behind it (the blending
  // multiplies by 1 − this colour), so together they darken the paper as together they light the dark scene up.
  // uInkA/B say how much of each channel the ink holds back: near neutral as a photograph (a saturated ink turns
  // purple where the points pile up), blue falling. As a photograph the dark parts (hair, brows, eyes) take the
  // most and the skin keeps a mid tone, so the face keeps its shading. uInkK: less ink per point where the face is
  // drawn smaller on screen than its points (a phone), or they would run together into one dark mass
  if (uInk > .5) {
    m = mix(m, exp(-r * r * 9.), vPh);
    float ink = mix(.55 + vScan * .9, pow(1. - vLum, 1.8) * 2.6 + vScan * .3, vPh);
    gl_FragColor = vec4(clamp(mix(uInkB, uInkA, vPh) * m * vAlpha * ink * mix(3., 1.3 * uInkK, vPh) * mix(uLevel, uGain, vPh), 0., 1.), 1.);
    return;
  }
  vec3 c = mix(uColA, uColB, smoothstep(.15, .9, vLum));
  // as a photograph, shade follows the tone all the way down: dark hair, brows and eyes stay dark
  c *= mix(.55 + vScan * 1.8 + vLum * .45, .03 + pow(vLum, 1.25) * 1.3 + vScan * 1.2, vPh);
  // uLevel: how bright each point is otherwise (falling, on the board), lower when there are many
  gl_FragColor = vec4(c * m * vAlpha * mix(uLevel, uGain, vPh), 1.);
}`;

/** light adds up (the dark theme); ink holds light back (the light theme): dst × (1 − src) */
export function inkBlend(mat: ShaderMaterial, on: boolean) {
  mat.blending = on ? CustomBlending : AdditiveBlending;
  mat.blendEquation = AddEquation;
  mat.blendSrc = ZeroFactor;
  mat.blendDst = OneMinusSrcColorFactor;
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
  /** light added on the dark scene, or ink laid on the light one */
  setInk(on: boolean): void;
}

/** the shader's law: when each point leaves the face, from its height and its random delay */
const leaves = (y: number, rand: number) => Math.min(1, Math.max(0, (y + 1.9) / 3.2)) * 0.55 + rand * 0.1;
/** and how long its flight takes, longer the further from the centre it lands (in units of the fall) */
const flight = (x: number, z: number) => 0.22 + 0.13 * Math.min(1, Math.max(Math.abs(x), Math.abs(z)) / 84);
/** distance from the centre as the board's front measures it: a square, like the board's grid */
const square = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z));

export async function buildHologram(url: string, facePos: Vector3, scale: number, sample: (n: number) => Float32Array, every = 1, backUrl?: string): Promise<Hologram> {
  const [buf, backBuf] = await Promise.all([
    fetch(url).then((r) => r.arrayBuffer()),
    // the back of the head is an extra: without it the face is drawn as before
    backUrl ? fetch(backUrl).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null) : null,
  ]);
  const all = new Int16Array(buf);
  // phones keep every second point
  const q = every === 1 ? all : all.filter((_, k) => Math.floor(k / 4) % every === 0);
  const front = q.length / 4;
  // face-back.bin: x, y, z, brightness as face.bin, then the surface's direction and a 0
  // (a truncated or wrong file is left out: 8 int16 per point)
  const ball = backBuf && backBuf.byteLength % 16 === 0 ? new Int16Array(backBuf) : new Int16Array(0);
  const qb = every === 1 ? ball : ball.filter((_, k) => Math.floor(k / 8) % every === 0);
  const n = front + qb.length / 8;
  const pos = new Float32Array(n * 3), lum = new Float32Array(n), scat = new Float32Array(n * 3), rnd = new Float32Array(n * 4);
  const nrm = new Float32Array(n * 3);
  let s = 99;
  const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < n; i++) {
    if (i < front) {
      pos[i * 3] = q[i * 4] / 8000; pos[i * 3 + 1] = q[i * 4 + 1] / 8000; pos[i * 3 + 2] = q[i * 4 + 2] / 8000 - 0.45;
      lum[i] = q[i * 4 + 3] / 32767;
    } else {
      const j = (i - front) * 8;
      pos[i * 3] = qb[j] / 8000; pos[i * 3 + 1] = qb[j + 1] / 8000; pos[i * 3 + 2] = qb[j + 2] / 8000 - 0.45;
      lum[i] = qb[j + 3] / 32767;
      nrm.set([qb[j + 4] / 32767, qb[j + 5] / 32767, qb[j + 6] / 32767], i * 3);
    }
    const th = r() * Math.PI * 2, ph = Math.acos(2 * r() - 1), rad = 7 + r() * 9;
    scat[i * 3] = facePos.x + Math.sin(ph) * Math.cos(th) * rad;
    scat[i * 3 + 1] = facePos.y + Math.cos(ph) * rad * 0.6;
    scat[i * 3 + 2] = facePos.z + Math.sin(ph) * Math.sin(th) * rad - 4;
    rnd.set([r(), r(), r(), r()], i * 4);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("aLum", new BufferAttribute(lum, 1));
  g.setAttribute("aNrm", new BufferAttribute(nrm, 3));
  g.setAttribute("aScatter", new BufferAttribute(scat, 3));
  g.setAttribute("aRand", new BufferAttribute(rnd, 4));
  // the first points to leave land nearest the centre: sort the landing spots by distance, the points by departure
  const spots = sample(n);
  const leave = new Float32Array(n), far = new Float32Array(n);
  for (let i = 0; i < n; i++) { leave[i] = leaves(pos[i * 3 + 1], rnd[i * 4]); far[i] = square(spots[i * 3], spots[i * 3 + 2]); }
  const byLeave = Array.from({ length: n }, (_, i) => i).sort((a, b) => leave[a] - leave[b]);
  const byDist = Array.from({ length: n }, (_, i) => i).sort((a, b) => far[a] - far[b]);
  const land = new Float32Array(n * 3);
  byLeave.forEach((pi, k) => land.set(spots.subarray(byDist[k] * 3, byDist[k] * 3 + 3), pi * 3));
  g.setAttribute("aBoard", new BufferAttribute(land, 3));
  // a point is all but landed 85% of the way through its flight
  const landed = byLeave.map((i, k) => leave[i] + 0.85 * flight(spots[byDist[k] * 3], spots[byDist[k] * 3 + 2]));
  const reached = byDist.map((k) => far[k]);
  const uniforms = {
    ...BUILD,
    ...TRAIL,
    uStir: { value: 0 },
    uPhoto: { value: 0 }, uGain: { value: 1 }, uLevel: { value: 1 },
    uTime: { value: 0 }, uVis: { value: 1 }, uIntro: { value: 0 }, uFall: { value: 0 }, uPR: { value: Math.min(devicePixelRatio, 2) },
    uScale: { value: scale }, uLook: { value: new Vector2() }, uFacePos: { value: facePos },
    uColA: { value: new Color("#2f56ff") }, uColB: { value: new Color("#cfe2ff") },
    uInk: { value: 0 }, uInkA: { value: new Color(1, 0.98, 0.94) }, uInkB: { value: new Color(1, 0.5, 0) }, uInkK: { value: 1 },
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
