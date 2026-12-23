// The motherboard read as a city, in a quiet way: its wide traces are streets (laid out in plan.ts), a straight
// avenue among them, with dark asphalt, kerbs that glow like copper and a faint centre line; points of light run
// along them like data, white one way and red the other; crossings have rounded corners and a via in the middle;
// and the chips are low buildings, a few of their windows lit.
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, DoubleSide, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  ShaderMaterial, Vector3, type MeshToonMaterial,
} from "three";
import { STREETS } from "./plan";
import { EXPOSURE, shown } from "./theme";

/** a stretch of street, `half` its half width */
export interface Seg { a: Vector3; b: Vector3; len: number; along: "x" | "z"; half: number; bus?: boolean }

/** the plan's streets, on the board's surface */
export const streetSegs = (y: number): Seg[] => STREETS.map((s) => {
  const at = (v: number) => (s.along === "x" ? new Vector3(v, y, s.at) : new Vector3(s.at, y, v));
  return { a: at(s.from), b: at(s.to), len: Math.abs(s.to - s.from), along: s.along, half: s.half, bus: s.bus };
});

// ---------------------------------------------------------------- crossings
/** the radius of a crossing's rounded corners: its square is that much larger than the streets are wide */
const CORNER_R = 0.55;
/** `hx`, `hz`: half the widths of the street along z and of the one along x */
interface Junction { x: number; z: number; mask: number; bus: boolean; hx: number; hz: number }

/** Every place where two streets meet, with the arms that leave it (1 east, 2 west, 4 north, 8 south). */
function findJunctions(segs: Seg[]): Junction[] {
  const out: Junction[] = [];
  const zs = segs.filter((s) => s.along === "z"), xs = segs.filter((s) => s.along === "x");
  const seen = new Set<string>();
  for (const v of zs) for (const h of xs) {
    const x = v.a.x, z = h.a.z;
    const z0 = Math.min(v.a.z, v.b.z), z1 = Math.max(v.a.z, v.b.z), x0 = Math.min(h.a.x, h.b.x), x1 = Math.max(h.a.x, h.b.x);
    if (z < z0 - 0.01 || z > z1 + 0.01 || x < x0 - 0.01 || x > x1 + 0.01) continue;
    const key = `${x},${z}`;
    if (seen.has(key)) continue;
    seen.add(key);
    let mask = 0;
    for (const s of xs) if (Math.abs(s.a.z - z) < 0.01) {
      const a = Math.min(s.a.x, s.b.x), b = Math.max(s.a.x, s.b.x);
      if (a <= x + 0.01 && b > x + 0.1) mask |= 1;
      if (b >= x - 0.01 && a < x - 0.1) mask |= 2;
    }
    for (const s of zs) if (Math.abs(s.a.x - x) < 0.01) {
      const a = Math.min(s.a.z, s.b.z), b = Math.max(s.a.z, s.b.z);
      if (a <= z + 0.01 && b > z + 0.1) mask |= 4;
      if (b >= z - 0.01 && a < z - 0.1) mask |= 8;
    }
    out.push({ x, z, mask, bus: !!h.bus, hx: v.half, hz: h.half });
  }
  return out;
}

/** The street pieces between crossings, so the asphalt of two streets never overlaps. */
function piecesBetween(segs: Seg[], js: Junction[]): Seg[] {
  const out: Seg[] = [];
  for (const s of segs) {
    const dir = new Vector3().subVectors(s.b, s.a).normalize();
    const cuts = js
      .filter((j) => (s.along === "z" ? Math.abs(j.x - s.a.x) < 0.01 : Math.abs(j.z - s.a.z) < 0.01))
      .map((j) => ({ t: new Vector3(j.x, s.a.y, j.z).sub(s.a).dot(dir), h: (s.along === "z" ? j.hz : j.hx) + CORNER_R }))
      .filter(({ t }) => t > -0.01 && t < s.len + 0.01)
      .sort((a, b) => a.t - b.t);
    let from = 0;
    for (const { t, h } of [...cuts, { t: Infinity, h: 0 }]) {
      const to = t === Infinity ? s.len : t - h;
      if (to - from > 0.05) {
        const a = s.a.clone().addScaledVector(dir, from), b = s.a.clone().addScaledVector(dir, to);
        out.push({ a, b, len: to - from, along: s.along, half: s.half, bus: s.bus });
      }
      if (t !== Infinity) from = t + h;
    }
  }
  return out;
}

// ---------------------------------------------------------------- avenues
const roadVert = /* glsl */ `
attribute float aBus, aWide;
varying vec2 vUv; varying vec3 vW; varying float vBus, vWide;
void main() { vUv = uv; vBus = aBus; vWide = aWide; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const roadFrag = /* glsl */ `
uniform vec3 uAsphalt, uCurb, uLane, uLit, uFogColor; uniform float uFog, uBusX;
varying vec2 vUv; varying vec3 vW; varying float vBus, vWide;
void main() {
  // (v: how far across the street, in the board's units, so that kerbs and lines are the same on all of them)
  float v = vUv.y * vWide, u = vUv.x, fw = fwidth(v) * 1.5;
  float curb = 1.0 - smoothstep(0.11, 0.11 + fw, min(v, vWide - v));
  float dash = step(fract((u + 0.45) / 1.8), 0.5) * step(0.3, u) * (1.0 - smoothstep(0.027, 0.027 + fw, abs(v - vWide * 0.5)));
  // the timeline avenue lights up from west to east as the timeline is read
  float lit = vBus * (1.0 - smoothstep(uBusX - 0.5, uBusX + 0.5, vW.x));
  // seen from far above the kerbs dim, so the chips and the wires stand out, but the grid of streets still reads
  float dist = length(vW - cameraPosition);
  float near = 1.0 - 0.58 * smoothstep(55.0, 140.0, dist);
  vec3 col = uAsphalt;
  col = mix(col, mix(uCurb, uLit, lit), curb * mix(0.3, 1.0, near) * near);
  col += uLane * dash * (0.32 + lit * 0.5) * near;
  float f = 1.0 - exp(-pow(uFog * dist, 2.0));
  gl_FragColor = vec4(mix(col, uFogColor, f), 1.0);
}`;

const junctionFrag = /* glsl */ `
uniform vec3 uAsphalt, uCurb, uLane, uLit, uFogColor; uniform float uFog, uBusX, uRC;
varying vec2 vUv, vHalf; varying vec3 vW; varying float vBus, vMask;
float bit(float m, float b) { return mod(floor(m / b + 0.01), 2.0); }
void main() {
  vec2 p = vUv;
  float ax = p.x > 0.0 ? bit(vMask, 1.0) : bit(vMask, 2.0);
  float az = p.y > 0.0 ? bit(vMask, 4.0) : bit(vMask, 8.0);
  float a = abs(p.x), b = abs(p.y);
  // distance to the kerb, inside the crossing; the corners between two arms are rounded
  float d;
  if (ax > 0.5 && az > 0.5) d = length(vec2(a, b) - vHalf - uRC) - uRC;
  else if (ax > 0.5) d = vHalf.y - b;
  else if (az > 0.5) d = vHalf.x - a;
  else d = min(vHalf.x - a, vHalf.y - b);
  if (d < 0.0) discard;
  float fw = fwidth(d) * 1.5;
  float curb = 1.0 - smoothstep(0.11, 0.11 + fw, d);
  // a via in the middle of the crossing: a copper ring around a dark drill hole
  float r = length(p), rw = fwidth(r) * 1.5;
  float ring = (1.0 - smoothstep(0.5, 0.5 + rw, r)) * smoothstep(0.3, 0.3 + rw, r);
  float hole = 1.0 - smoothstep(0.24, 0.24 + rw, r);
  float lit = vBus * (1.0 - smoothstep(uBusX - 0.5, uBusX + 0.5, vW.x));
  float dist = length(vW - cameraPosition);
  float near = 1.0 - 0.58 * smoothstep(55.0, 140.0, dist);
  vec3 col = uAsphalt;
  col = mix(col, mix(uCurb, uLit, lit) * 0.55, ring * near);
  col = mix(col, vec3(0.006, 0.008, 0.016), hole);
  col = mix(col, mix(uCurb, uLit, lit), curb * mix(0.3, 1.0, near) * near);
  float f = 1.0 - exp(-pow(uFog * dist, 2.0));
  gl_FragColor = vec4(mix(col, uFogColor, f), 1.0);
}`;
const junctionVert = /* glsl */ `
attribute float aBus, aMask; attribute vec2 aHalf;
varying vec2 vUv, vHalf; varying vec3 vW; varying float vBus, vMask;
void main() { vUv = uv; vBus = aBus; vMask = aMask; vHalf = aHalf; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

export function buildRoads(all: Seg[]) {
  const js = findJunctions(all);
  const segs = piecesBetween(all, js);
  const pos: number[] = [], uv: number[] = [], bus: number[] = [], wide: number[] = [];
  for (const s of segs) {
    const dir = new Vector3().subVectors(s.b, s.a).normalize();
    const n = new Vector3(-dir.z, 0, dir.x).multiplyScalar(s.half);
    const a0 = s.a.clone().add(n), a1 = s.a.clone().sub(n), b0 = s.b.clone().add(n), b1 = s.b.clone().sub(n);
    const quad: [Vector3, number, number][] = [[a0, 0, 0], [a1, 0, 1], [b0, s.len, 0], [a1, 0, 1], [b1, s.len, 1], [b0, s.len, 0]];
    for (const [p, u, v] of quad) { pos.push(p.x, p.y, p.z); uv.push(u, v); bus.push(s.bus ? 1 : 0); wide.push(s.half * 2); }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute("aBus", new BufferAttribute(new Float32Array(bus), 1));
  g.setAttribute("aWide", new BufferAttribute(new Float32Array(wide), 1));
  const uniforms = {
    uAsphalt: { value: new Color("#0a0f20") }, uCurb: { value: new Color("#4d72ff").multiplyScalar(1.6) },
    uLane: { value: new Color("#8fa2d8").multiplyScalar(0.9) }, uLit: { value: new Color("#ffd27a").multiplyScalar(1.15) },
    uFogColor: { value: new Color("#06080f") }, uFog: { value: 0.02 }, uBusX: { value: -999 },
  };
  const mesh = new Mesh(g, new ShaderMaterial({ vertexShader: roadVert, fragmentShader: roadFrag, uniforms, side: DoubleSide }));
  mesh.frustumCulled = false;
  // the crossings: one square each, drawn by their own shader with the same colours
  const y = all[0]?.a.y ?? 0;
  const jp: number[] = [], ju: number[] = [], jb: number[] = [], jm: number[] = [], jh: number[] = [];
  for (const j of js) {
    const X = j.hx + CORNER_R, Z = j.hz + CORNER_R;
    const c: [number, number][] = [[-X, -Z], [X, -Z], [X, Z], [-X, -Z], [X, Z], [-X, Z]];
    for (const [dx, dz] of c) { jp.push(j.x + dx, y, j.z + dz); ju.push(dx, dz); jh.push(j.hx, j.hz); jb.push(j.bus ? 1 : 0); jm.push(j.mask); }
  }
  const jg = new BufferGeometry();
  jg.setAttribute("position", new BufferAttribute(new Float32Array(jp), 3));
  jg.setAttribute("uv", new BufferAttribute(new Float32Array(ju), 2));
  jg.setAttribute("aBus", new BufferAttribute(new Float32Array(jb), 1));
  jg.setAttribute("aMask", new BufferAttribute(new Float32Array(jm), 1));
  jg.setAttribute("aHalf", new BufferAttribute(new Float32Array(jh), 2));
  const juni = { ...uniforms, uRC: { value: CORNER_R } };
  const crossings = new Mesh(jg, new ShaderMaterial({ vertexShader: junctionVert, fragmentShader: junctionFrag, uniforms: juni, side: DoubleSide }));
  crossings.frustumCulled = false;
  mesh.userData.buildGlow = crossings.userData.buildGlow = 0.3;
  mesh.add(crossings);
  // daylight: pale grey asphalt a shade under the board, kerbs in the page's blue, white lines, an amber avenue
  const dark = Object.fromEntries(Object.entries(uniforms).map(([k, u]) => [k, u.value instanceof Color ? u.value.clone() : null]));
  const light: Record<string, Color> = {
    uAsphalt: shown("#98a5c3", EXPOSURE), uCurb: new Color("#3d63ff"), uLane: new Color(0.7, 0.72, 0.78), uLit: new Color("#e8920c"),
  };
  return {
    mesh, uniforms,
    setTheme(on: boolean) {
      for (const k of Object.keys(light)) (uniforms[k as keyof typeof uniforms].value as Color).copy(on ? light[k] : dark[k]!);
    },
  };
}

// ---------------------------------------------------------------- traffic: points of light on the traces
export function buildTraffic(segs: Seg[], count: number, r: () => number) {
  const geo = new BoxGeometry(0.3, 0.06, 0.12);
  const mesh = new InstancedMesh(geo, new MeshBasicMaterial({ toneMapped: false }), count);
  mesh.userData.keepTheme = true; // white, tinted per car: setTheme picks the day colours itself
  // (dim enough not to flare as they pass right under the camera on the avenue)
  const head = new Color(0.62, 0.68, 0.9), tail = new Color(0.72, 0.07, 0.06);
  // in daylight the cars are plain colours: blue one way, red the other
  const headDay = new Color("#3553c4"), tailDay = new Color("#c4261c");
  const total = segs.reduce((s, x) => s + x.len, 0);
  const pick = () => { let t = r() * total, i = 0; while (i < segs.length - 1 && t > segs[i].len) { t -= segs[i].len; i++; } return i; };
  const cars = Array.from({ length: count }, (_, i) => {
    const lane = r() < 0.5 ? 1 : -1;
    mesh.setColorAt(i, lane > 0 ? head : tail);
    return { s: pick(), t: r(), lane, v: 2.6 + r() * 3.2 };
  });
  // each street's way to the side, out to its lanes; and the cars' turn, written once per street they enter
  const sides = segs.map((s) => { const d = new Vector3().subVectors(s.b, s.a).normalize(); return new Vector3(-d.z, 0, d.x).multiplyScalar(s.half * 0.45); });
  const m = new Matrix4(), at = mesh.instanceMatrix.array;
  const enter = (i: number) => mesh.setMatrixAt(i, m.makeRotationY(segs[cars[i].s].along === "z" ? Math.PI / 2 : 0));
  cars.forEach((_, i) => enter(i));
  mesh.frustumCulled = false;
  function tick(dt: number) {
    for (let i = 0; i < count; i++) {
      const c = cars[i];
      c.t += (c.lane * c.v * dt) / segs[c.s].len;
      if (c.t > 1 || c.t < 0) { c.s = pick(); c.t = c.lane > 0 ? 0 : 1; enter(i); }
      const { a, b } = segs[c.s], side = sides[c.s];
      at[i * 16 + 12] = a.x + (b.x - a.x) * c.t + side.x * c.lane;
      at[i * 16 + 13] = a.y + 0.1;
      at[i * 16 + 14] = a.z + (b.z - a.z) * c.t + side.z * c.lane;
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  function setTheme(on: boolean) {
    cars.forEach((c, i) => mesh.setColorAt(i, c.lane > 0 ? (on ? headDay : head) : (on ? tailDay : tail)));
    mesh.instanceColor!.needsUpdate = true;
  }
  return { mesh, tick, setTheme };
}

/** Lit windows on the sides of every chip body, sized in world units so tall and short buildings match. */
export const DAY = { value: 0 };
export function addWindows(mat: MeshToonMaterial, groundY: number) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uGround = { value: groundY };
    sh.uniforms.uDay = DAY;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vCityW; varying vec3 vCityN;")
      .replace("#include <project_vertex>", `#include <project_vertex>
        #ifdef USE_INSTANCING
          vCityW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vCityW = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif
        vCityN = objectNormal;`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uGround, uDay; varying vec3 vCityW; varying vec3 vCityN;")
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        if (abs(vCityN.y) < 0.5) {
          vec2 q = vec2(abs(vCityN.x) > 0.5 ? vCityW.z : vCityW.x, vCityW.y - uGround);
          vec2 cell = floor(q / vec2(0.34, 0.28)), f = fract(q / vec2(0.34, 0.28));
          float win = step(0.2, f.x) * step(f.x, 0.8) * step(0.28, f.y) * step(f.y, 0.78);
          float h = fract(sin(dot(cell + floor(vCityW.xz * 0.37) * 7.0, vec2(12.9898, 78.233))) * 43758.5453);
          float lit = step(0.84, h) * step(0.14, q.y);
          vec3 wc = mix(vec3(1.0, 0.7, 0.4), vec3(0.55, 0.72, 1.0), step(0.55, fract(h * 7.13)));
          // by day the windows are panes of glass a shade darker than the walls, none of them lit
          diffuseColor.rgb *= 1.0 - 0.32 * win * uDay;
          totalEmissiveRadiance += wc * win * lit * 0.6 * (1.0 - uDay);
        }`);
  };
  mat.needsUpdate = true;
}
