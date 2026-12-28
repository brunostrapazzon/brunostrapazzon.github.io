// The face as a hologram: points assemble from a cloud, follow the pointer, then fall and land along the
// traces of the board, which forms where they land. The points that leave first (the bottom of the bust)
// land closest to the centre, the last ones (the top of the head) at the board's edge, so the board grows
// outwards behind them. All motion runs in the vertex shader.
import {
  AddEquation, AdditiveBlending, BufferAttribute, BufferGeometry, Color, CustomBlending, OneFactor, OneMinusSrcAlphaFactor, Points, ShaderMaterial,
  Matrix3, SrcAlphaFactor, Vector2, Vector3, ZeroFactor,
} from "three";
import { BUILD, buildGlsl } from "./build";
import { EXPOSURE, shown } from "./theme";
import { TRAIL, stirGlsl } from "./trail";

/** how far apart the face's points are, in the model's units (scripts/face-from-photo.mjs prints it) */
export const SPACING = 0.0125;
/** the photograph's points on the dark ground, against the size they had when they were 5.6 photo pixels apart */
export const FINE = 4.8 / 5.6;
/** the blue of the photograph's shades on the dark ground */
export const SHADE = "#5b7be8";
/** shared by everything drawn as points: how many of the canvas's own pixels a unit covers, one unit away */
export const LENS = { uPx: { value: 1000 } };

// On the light ground everything is printed in greys, like a pencil halftone: every point is a round, crisp dot, large
// and dark grey where the photograph is dark, small and pale grey where it is light. The face, its falling points and
// the name are all the same dot, so they read as one drawing.
/** toneOf(lum): the ears' points are kept as 4 + 0..1, their rim as 4: light on the dark ground, dark on the light one, or it
 *  would be lost in either; the neck's under the lobe as 6 + 0..1, the shade the lobe stands out against. The shirt's points carry only their shading, kept as 2 + 0..1: a white shirt on the dark ground, a black
 *  one on the light (the seam under the collar, 0, is what stands out against it: darker on one, lighter on the other) */
export const toneGlsl = /* glsl */ `
float toneOf(float lum, float ink) { return lum < 1.5 ? lum : lum > 5.5 ? mix(ink > .5 ? .36 : .5, ink > .5 ? .52 : .1, lum - 6.) : lum > 3.5 ? (lum < 4.05 ? (ink > .5 ? .16 : .64) : mix(ink > .5 ? .16 : .36, ink > .5 ? .45 : .74, lum - 4.)) : ink > .5 ? (lum < 2.05 ? .45 : .03 + .34 * pow(lum - 2., 1.3)) : lum < 2.05 ? .3 : mix(.39, .7, lum - 2.); }
// the shirt's points stand closer than the face's (--shirt 1.4) and are as much smaller, so that a black or a white one has
// the skin's fine grain; in ink a little smaller still, for the paper to show between them, and their grey stays dark
float fineOf(float lum, float ink) { return lum < 1.5 ? 1. : ink > .5 ? .84 : .845; }
float printOf(float lum, float tone, float ink) { return lum > 1.5 && lum < 3.5 && ink > .5 ? tone * .6 : tone; }`;
/** hotOf(lum): what the mouse lights up gains less where it is already light, or the forehead would burn out */
const hot = /* glsl */ `
float hotOf(float lum) { return 1. - .85 * smoothstep(.2, .6, lum); }`;
/** photoSize(tone, lum): how large a point is on the dark ground, drawn as a photograph: a dark one is small, lit by
 *  little light; the shirt's are all large, so that it is solid without being the brightest thing there */
export const sizeGlsl = /* glsl */ `
${hot}
float photoSize(float tone, float lum) { return (1.25 + (lum < 1.5 || lum > 3.5 ? tone : max(tone, .45)) * 1.95) * FINE; }
// (they keep to the size the face has on the screen: apart they would fade, crowded they would glare)
float photoReach(float px, float k) { return px * .00953 * k; }`;
/** wholeSize(px, cover): a point smaller than about a pixel would blink as it drifts between them: it is drawn that large,
 *  and as much fainter */
export const wholeGlsl = /* glsl */ `
float wholeSize(float px, inout float cover) { float d = max(px, 1.6), k = px / d; cover *= k * k; return d; }`;
/** headTurn(y, look): the head turns on its neck towards the mouse, and the shoulders all but stay where they are.
 *  y: how high in the face's model, look: how far it turns, sideways and up or down, in radians */
export const turnGlsl = /* glsl */ `
mat3 rotY(float a){ float c=cos(a), s=sin(a); return mat3(c,0.,-s, 0.,1.,0., s,0.,c); }
mat3 rotX(float a){ float c=cos(a), s=sin(a); return mat3(1.,0.,0., 0.,c,s, 0.,-s,c); }
mat3 headTurn(float y, vec2 look) { vec2 a = look * mix(.05, 1., smoothstep(-1.1, -.35, y)); return rotY(a.x) * rotX(a.y); }`;
/** seenAt(n, k, tone, ink): how much of a point shows, k: how squarely its surface faces the viewer (1: fully). The sides' points crowd
 *  together where the surface turns away, and would draw a hard line there, so each gives less the more it turns (the
 *  photo's own points, whose direction only says when they hide, have no upward part). The hair gives up less: its edge
 *  is what closes the head; ink gives up nothing, for its dots only cover each other */
export const seenGlsl = /* glsl */ `
float seenAt(vec3 n, float k, float tone, float ink) { return smoothstep(.02, .22, k) * (n.y == 0. || ink > .5 ? 1. : min(1., mix(.55, 1., clamp(k, 0., 1.)) * mix(1.9, 1., smoothstep(.15, .33, tone)))); }`;
/** inkDot(lum, span, z): a dot's width in the canvas's pixels, for points `span` apart seen from z away */
export const inkGlsl = /* glsl */ `
uniform float uPx;
float inkDot(float lum, float span, float z) {
  float dark = 1. - clamp((lum - .1) / .72, 0., 1.);
  // (the widest dots run together into solid grey; the ones for skin stay apart)
  float gap = span * uPx / max(z, .001); // (behind the camera it is cut anyway)
  // (packed closer than about two pixels they wash out into a paler grey, so there they are drawn a little larger)
  return gap * mix(1.1, 1.3, dark * dark) * sqrt(.09 + .91 * dark) * mix(1.4, 1., smoothstep(.9, 2.2, gap));
}
// what is thinner than a pixel and a half is drawn that wide, and fainter for it: no flicker, about the same grey
// (the point is drawn a pixel wider than the dot, for its soft edge)
float inkSize(float d) { return max(d, 1.5) + 1.; }
float inkCover(float d) { float k = clamp(d / 1.5, 0., 1.); return pow(k, 1.4); }`;
/** the dot itself: r from its middle (0 to .5), px its drawn width */
export const inkDisc = /* glsl */ `
float inkDisc(float r, float px) { return clamp((.5 - r) * px, 0., 1.); }`;
/** how brightly a tone glows on the dark ground: the lightest skin is held back, or its points melt into a glare, and the
 *  darkest hair, brows and beard keep a little light, or they would vanish into the ground */
export const lit = /* glsl */ `
${hot}
float lit(float lum) { return .15 + pow(lum - .74 * max(0., lum - .5), .95) * 1.05; }`;
/** the light ground's two greys: the photograph's darkest places (and the name), and its lightest */
export const inkColors = () => ({ uInkDark: { value: shown("#3f4145", EXPOSURE) }, uInkPale: { value: shown("#a6a8ac", EXPOSURE) } });
export const inkTone = /* glsl */ `
uniform vec3 uInkDark, uInkPale;
vec3 inkTone(float lum) { return mix(uInkDark, uInkPale, smoothstep(.12, .8, lum)); }`;

const vert = /* glsl */ `
${buildGlsl}
${stirGlsl}
${toneGlsl}
${sizeGlsl}
${turnGlsl}
${seenGlsl}
${inkGlsl}
${wholeGlsl}
float flight(vec3 b) { return 0.22 + 0.13 * clamp(max(abs(b.x), abs(b.z)) / 84., 0., 1.); }
uniform float uTime, uIntro, uFall, uPR, uScale, uVis, uStir, uPhoto, uInk;
// 1 at the contact, where there is no board for the points to come from: they gather out of the air
uniform float uAlone;
uniform vec2 uLook;
uniform vec3 uFacePos;
// how the face stands in the scene, and how much larger than its own size: it keeps facing the camera (see experience.ts)
uniform mat3 uStand;
uniform float uGrow;
attribute vec3 aScatter, aBoard;
attribute vec4 aRand;
attribute float aLum;
// the direction a point has to be seen from: where the surface faces, on the sides and back of the head; for the photo's
// points, one that turns away as the head hides them (zero: always drawn)
attribute vec3 aNrm;
varying float vLum, vAlpha, vScan, vPh, vPx;
void main(){
  float tone = toneOf(aLum, uInk);
  vec3 f = position;
  // the face follows the pointer, a little: it keeps looking out at the visitor
  mat3 look = headTurn(position.y, uLook * vec2(.25, .14));
  f = look * f;
  // (a faint drift; much fainter when the points draw the photograph, or its grid would blur)
  f += 0.01 * (1. - 0.85 * uPhoto) * vec3(sin(uTime*1.3 + aRand.z*40.), cos(uTime*1.1 + aRand.z*27.), sin(uTime*0.7 + aRand.z*9.));
  float c = clamp((uFall - .1 * aRand.y) / mix(.3, .9, uAlone), 0., 1.);
  // (out of the air, the features come through well before the last points are in place)
  c = mix(c * c * (3. - 2. * c), pow(c, 1.7), uAlone);
  vec3 out3 = vec3(aRand.z, aRand.w, fract(aRand.x * 7.3 + aRand.y * 3.1)) - .5;
  f += c * mix(1., 1.5, uAlone) * (out3 * (.5 + 1.5 * aRand.y * aRand.y) + vec3(position.x, position.y + .3, 0.) * .16 * aRand.w
    + .07 * vec3(sin(position.y * 5. + uTime * .7), cos(position.x * 5. + uTime * .6), 0.));
  // (out of the air the shirt's straight edge is the last to close: until then its points hang loose under it)
  f.y -= uAlone * smoothstep(0., .35, c) * (1. - smoothstep(-1.21, -.75, position.y)) * aRand.w * aRand.w * .5;
  vec3 face = uFacePos + uStand * f * (uScale * uGrow);

  float a = clamp(uIntro * 1.7 - aRand.x * 0.7, 0., 1.);
  a = 1. - pow(1. - a, 4.);
  vec3 p = mix(aScatter, face, a);

  // the whole bust comes loose at once into a cloud of points, as in the intro, and from the cloud each point leaves in
  // its own time: straight down like rain, then it sweeps along the board to its trace
  float h = clamp((position.y + 1.9) / 3.2, 0., 1.);
  // points going further take longer, so the board's far edge forms last, while the camera rises over it
  float start = 0.04 + h * 0.06 + aRand.x * 0.55;
  float d = clamp((uFall - start) / flight(aBoard), 0., 1.) * (1. - uAlone);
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
  float loose = max(e, mix(c, smoothstep(0., .7, c), uAlone));
  vPh = uPhoto * (1. - loose);
  // (as a photograph a dark point is small, lit by little light)
  float size = mix(0.9 + tone * 1.9 + aRand.y * 0.6, photoSize(tone, aLum) * fineOf(aLum, 0.), vPh) * mix(1., 0.75, e) * (1. + fly * 0.6);
  float px = size * (1. + st.z * 0.7 * mix(1., hotOf(tone), vPh)) * mix(uPR * 9. * mix(uGrow, 1., e), photoReach(uPx, uGrow), vPh) / -mv.z, cover = 1.;
  float show = 1.;
  // a point on the back of the head shows only while its side of the head is turned to the camera, as it would on
  // a solid head (the hologram is drawn without depth, so the back would otherwise lie over the face); falling, all show
  if (dot(aNrm, aNrm) > 0.25) show *= seenAt(aNrm, dot(normalize(mat3(modelViewMatrix) * (uStand * look * aNrm)), normalize(-mv.xyz)), tone, uInk);
  show = mix(show, 1., loose);
  // on the light ground, a dot of ink: as large as the photograph is dark there, until it falls; what fades there
  // shrinks away, in the same tone
  if (uInk > .5) {
    float ink = mix(inkDot(tone, SPACING * uScale * uGrow * fineOf(aLum, 1.), -mv.z) * sqrt(show) * (1. + st.z * .4), px * mix(.7, .9, uAlone), loose);
    px = inkSize(ink); cover = inkCover(ink);
    show = 1.;
  } else px = wholeSize(px, cover);
  gl_PointSize = vPx = min(px, 48. * uPR);

  vLum = printOf(aLum, tone, uInk);
  vAlpha = smoothstep(0., .25, a) * (1. - e * 0.55) * show * uVis * cover;
  // once the board around a landed point is built, the point sinks into it and stays as a faint spark
  // (ink would only be specks of dirt on a pale board)
  // the cloud is dimmer than the face, or so many points would add up to a glare, and what is left of it is gone before
  // the board under it has to be read
  vec2 gone = uAlone > .5 ? vec2(.45, .85) : uInk > .5 ? vec2(.3, .5) : vec2(.24, .46);
  vAlpha *= mix(1., uInk > .5 ? 1. : mix(.6, .45, uAlone), smoothstep(0., .12, c) * (1. - e)) * (1. - smoothstep(gone.x, gone.y, uFall) * mix(c * (1. - e), 1., uAlone));
  vAlpha *= 1. - e * (uInk > .5 ? 1. : .95) * smoothstep(uInk > .5 ? 0. : .2, uInk > .5 ? .35 : .7, buildK(aBoard.xz, 0.));
  // and it dims as it sweeps along the board, so the last of them do not lie over the projects like dust
  vAlpha *= 1. - (uInk > .5 ? .97 : .85) * smoothstep(uInk > .5 ? .2 : .35, uInk > .5 ? .7 : .95, e);
  float band = mod(uTime * 0.55, 1.6) * 3.6 - 2.2;
  vScan = (1. - smoothstep(0., 0.12, abs(f.y - band))) * (1. - loose) * (1. - 0.9 * vPh) + fly * 0.9 + st.z * 0.32;
  // what does not show is not drawn at all
  if (vAlpha < .002) { gl_PointSize = 0.; gl_Position = vec4(2., 2., 2., 1.); }
}`;

const frag = /* glsl */ `
uniform vec3 uColA, uColB, uColC;
uniform float uGain, uLevel, uInk;
${inkDisc}
${inkTone}
${lit}
varying float vLum, vAlpha, vScan, vPh, vPx;
void main(){
  float r = length(gl_PointCoord - .5);
  if (uInk > .5) { gl_FragColor = vec4(inkTone(vLum), inkDisc(r, vPx) * vAlpha); return; }
  // as a photograph the points are soft, wide splats that run together into one lit surface
  float m = mix(1. - smoothstep(.05, .5, r), exp(-r * r * 18.), vPh);
  // (the photograph's shades are a paler blue than the falling points)
  vec3 c = mix(mix(uColA, uColC, vPh), uColB, smoothstep(.15, .9, vLum));
  // as a photograph, shade follows the tone all the way down: dark hair, brows and eyes stay dark
  c *= mix(.55 + vScan * 1.8 + vLum * .45, lit(vLum) + vScan * 1.2 * hotOf(vLum), vPh);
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
  /** light added on the dark scene, or ink laid on the light one */
  setInk(on: boolean): void;
}

/** the shader's law: when each point leaves the face, from its height and its random delay */
const leaves = (y: number, rand: number) => 0.04 + Math.min(1, Math.max(0, (y + 1.9) / 3.2)) * 0.06 + rand * 0.55;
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

/** bytes per point in face.bin (int16 x, y, z, uint8 brightness, int8 the turn that hides the point, in degrees, or 127: the shirt;
 *  from 100 on, an ear, 100 added to its turn) and in
 *  face-back.bin (int16 x, y, z, brightness, int8 the direction the surface faces, and 1 for an ear's point behind the cheek, 2 for the neck's under the lobe, 3 for the cheek's before it): see scripts/face-from-photo.mjs */
const FRONT = 8, BACK = 12, CLOTH = 127, EAR = 100;

export async function buildHologram(url: string, facePos: Vector3, scale: number, sample: (n: number) => Float32Array, backUrl?: string): Promise<Hologram> {
  const [buf, backBuf] = await Promise.all([
    fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.arrayBuffer(); }),
    // the back of the head is an extra: without it the face is drawn as before
    backUrl ? fetch(backUrl).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null) : null,
  ]);
  const q = new Int16Array(buf), qByte = new DataView(buf), front = buf.byteLength / FRONT;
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
    if (i < front) {
      lum[i] = qByte.getUint8(i * FRONT + 6) / 255;
      // half gone at that turn (the shader fades a point out as its direction nears a right angle to the view)
      let turn = qByte.getInt8(i * FRONT + 7);
      const cloth = turn === CLOTH;
      if (cloth) lum[i] += 2; // (see toneOf)
      else if (Math.abs(turn) >= EAR) { lum[i] += 4; turn -= Math.sign(turn) * EAR; }
      if (turn && !cloth) {
        const a = ((84 - Math.max(8, Math.abs(turn))) * Math.PI) / 180;
        nrm[i * 3] = Math.sign(turn) * Math.sin(a); nrm[i * 3 + 2] = Math.cos(a);
      }
    } else {
      lum[i] = from[at + 3] / 32767;
      for (let c = 0; c < 3; c++) nrm[i * 3 + c] = dir[(i - front) * BACK + 8 + c] / 127;
      // (rounded to 0, it would pass for one of the photo's: see seenAt; the ears' points behind the cheeks do, on purpose)
      if (!dir[(i - front) * BACK + 11]) nrm[i * 3 + 1] ||= 1e-4;
      else if (dir[(i - front) * BACK + 11] < 3) lum[i] += 2 + 2 * dir[(i - front) * BACK + 11]; // (4 or 6: see toneOf)
    }
    const th = r() * Math.PI * 2, ph = Math.acos(2 * r() - 1), rad = 7 + r() * 9;
    scat[i * 3] = facePos.x + Math.sin(ph) * Math.cos(th) * rad;
    scat[i * 3 + 1] = facePos.y + Math.cos(ph) * rad * 0.6;
    scat[i * 3 + 2] = facePos.z + Math.sin(ph) * Math.sin(th) * rad - 4;
    for (let c = 0; c < 4; c++) rnd[i * 4 + c] = r();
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
    ...LENS,
    uStir: { value: 0 },
    uPhoto: { value: 0 }, uGain: { value: 1 }, uLevel: { value: 1 },
    uTime: { value: 0 }, uVis: { value: 1 }, uIntro: { value: 0 }, uFall: { value: 0 }, uAlone: { value: 0 }, uPR: { value: Math.min(devicePixelRatio, 2) },
    uScale: { value: scale }, uLook: { value: new Vector2() }, uFacePos: { value: facePos }, uStand: { value: new Matrix3() }, uGrow: { value: 1 },
    uColA: { value: new Color("#2f56ff") }, uColB: { value: new Color("#cfe2ff") }, uColC: { value: new Color(SHADE) },
    uInk: { value: 0 }, ...inkColors(),
  };
  const defines = { SPACING, FINE };
  const mat = new ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms, defines, transparent: true, depthWrite: false, blending: AdditiveBlending });
  const points = new Points(g, mat);
  points.frustumCulled = false;
  return {
    points,
    uniforms,
    model: pos,
    front,
    setInk(on) { uniforms.uInk.value = on ? 1 : 0; inkBlend(mat, on); },
    update({ time, intro, fall, look }) {
      uniforms.uTime.value = time; uniforms.uIntro.value = intro; uniforms.uFall.value = fall;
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
