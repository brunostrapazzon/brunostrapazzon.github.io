// The motherboard read as a city, in a quiet way: its wide traces are avenues on a 12-unit grid, with dark
// asphalt, kerbs that glow like copper and a faint centre line; points of light run along them like data,
// white one way and red the other; crossings have rounded corners and a via in the middle; and the chips
// are low buildings, a few of their windows lit. Large parts of the board (the socket, the memory, the
// slots) sit in areas the streets go around.
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, DoubleSide, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  ShaderMaterial, Vector3, type MeshToonMaterial,
} from "three";
import { EXPOSURE, shown } from "./theme";

export const ROAD_W = 2.2;
export interface Seg { a: Vector3; b: Vector3; len: number; along: "x" | "z"; bus?: boolean }
/** A rectangle the streets go around; its edges lie on street lines, so streets end in clean T crossings. */
export interface Area { x0: number; x1: number; z0: number; z1: number }

/** The street grid inside the board's outline: avenues at x = 6 + 12k (north-south) and z = 12k (east-west),
 *  cut where they would pass through one of the areas. */
export function streetPlan(b: Area, y: number, busZ: number, areas: Area[]): Seg[] {
  const segs: Seg[] = [];
  const cut = (lo: number, hi: number, holes: [number, number][]) => {
    let parts: [number, number][] = [[lo, hi]];
    for (const [h0, h1] of holes) parts = parts.flatMap(([a, c]) => (h1 <= a || h0 >= c ? [[a, c]] : [[a, h0], [h1, c]].filter(([u, v]) => v - u > 0.5)) as [number, number][]);
    return parts;
  };
  for (let x = 6 + 12 * Math.ceil((b.x0 + 1 - 6) / 12); x < b.x1 - 1; x += 12) {
    const holes = areas.filter((a) => a.x0 < x && x < a.x1).map((a) => [a.z0, a.z1] as [number, number]);
    for (const [z0, z1] of cut(b.z0, b.z1, holes)) segs.push({ a: new Vector3(x, y, z1), b: new Vector3(x, y, z0), len: z1 - z0, along: "z" });
  }
  for (let z = 12 * Math.ceil((b.z0 + 1) / 12); z < b.z1 - 1; z += 12) {
    const holes = areas.filter((a) => a.z0 < z && z < a.z1).map((a) => [a.x0, a.x1] as [number, number]);
    for (const [x0, x1] of cut(b.x0, b.x1, holes)) segs.push({ a: new Vector3(x0, y, z), b: new Vector3(x1, y, z), len: x1 - x0, along: "x", bus: z === busZ });
  }
  return segs;
}

/** Does a rectangle (centre, size) touch a street of the plan? */
export function onStreet(segs: Seg[], x: number, z: number, w: number, d: number, pad = 0.4) {
  const hw = ROAD_W / 2 + pad;
  return segs.some((s) => {
    if (s.along === "z") {
      const z0 = Math.min(s.a.z, s.b.z), z1 = Math.max(s.a.z, s.b.z);
      return Math.abs(x - s.a.x) < hw + w / 2 && z + d / 2 > z0 - hw && z - d / 2 < z1 + hw;
    }
    const x0 = Math.min(s.a.x, s.b.x), x1 = Math.max(s.a.x, s.b.x);
    return Math.abs(z - s.a.z) < hw + d / 2 && x + w / 2 > x0 - hw && x - w / 2 < x1 + hw;
  });
}

// ---------------------------------------------------------------- crossings
/** half the size of a crossing's square: the road's half width plus the radius of its rounded corners */
export const CORNER_R = 0.55;
export const JUNCTION_H = ROAD_W / 2 + CORNER_R;
export interface Junction { x: number; z: number; mask: number; bus: boolean }

/** Every place where two streets meet, with the arms that leave it (1 east, 2 west, 4 north, 8 south). */
export function findJunctions(segs: Seg[]): Junction[] {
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
    out.push({ x, z, mask, bus: !!h.bus });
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
      .map((j) => new Vector3(j.x, s.a.y, j.z).sub(s.a).dot(dir))
      .filter((t) => t > -0.01 && t < s.len + 0.01)
      .sort((a, b) => a - b);
    let from = 0;
    for (const t of [...cuts, Infinity]) {
      const to = t === Infinity ? s.len : t - JUNCTION_H;
      if (to - from > 0.05) {
        const a = s.a.clone().addScaledVector(dir, from), b = s.a.clone().addScaledVector(dir, to);
        out.push({ a, b, len: to - from, along: s.along, bus: s.bus });
      }
      if (t !== Infinity) from = t + JUNCTION_H;
    }
  }
  return out;
}

// ---------------------------------------------------------------- avenues
const roadVert = /* glsl */ `
attribute float aBus;
varying vec2 vUv; varying vec3 vW; varying float vBus;
void main() { vUv = uv; vBus = aBus; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const roadFrag = /* glsl */ `
uniform vec3 uAsphalt, uCurb, uLane, uLit, uFogColor; uniform float uFog, uBusX;
varying vec2 vUv; varying vec3 vW; varying float vBus;
void main() {
  float v = vUv.y, u = vUv.x, fw = fwidth(v) * 1.5;
  float curb = 1.0 - smoothstep(0.05, 0.05 + fw, min(v, 1.0 - v));
  float dash = step(fract((u + 0.45) / 1.8), 0.5) * step(0.3, u) * (1.0 - smoothstep(0.012, 0.012 + fw, abs(v - 0.5)));
  // the timeline avenue lights up from west to east as the timeline is read
  float lit = vBus * (1.0 - smoothstep(uBusX - 0.5, uBusX + 0.5, vW.x));
  // seen from far above, the streets sink into the board: the kerbs dim to faint traces
  float dist = length(vW - cameraPosition);
  float near = 1.0 - 0.92 * smoothstep(55.0, 140.0, dist);
  vec3 col = uAsphalt;
  col = mix(col, mix(uCurb, uLit, lit), curb * mix(0.3, 1.0, near) * near);
  col += uLane * dash * (0.32 + lit * 0.5) * near;
  float f = 1.0 - exp(-pow(uFog * dist, 2.0));
  gl_FragColor = vec4(mix(col, uFogColor, f), 1.0);
}`;

const junctionFrag = /* glsl */ `
uniform vec3 uAsphalt, uCurb, uLane, uLit, uFogColor; uniform float uFog, uBusX, uHW, uRC;
varying vec2 vUv; varying vec3 vW; varying float vBus, vMask;
float bit(float m, float b) { return mod(floor(m / b + 0.01), 2.0); }
void main() {
  vec2 p = vUv; float H = uHW + uRC;
  float ax = p.x > 0.0 ? bit(vMask, 1.0) : bit(vMask, 2.0);
  float az = p.y > 0.0 ? bit(vMask, 4.0) : bit(vMask, 8.0);
  float a = abs(p.x), b = abs(p.y);
  // distance to the kerb, inside the crossing; the corners between two arms are rounded
  float d;
  if (ax > 0.5 && az > 0.5) d = length(vec2(a, b) - vec2(H)) - uRC;
  else if (ax > 0.5) d = uHW - b;
  else if (az > 0.5) d = uHW - a;
  else d = min(uHW - a, uHW - b);
  if (d < 0.0) discard;
  float fw = fwidth(d) * 1.5;
  float curb = 1.0 - smoothstep(0.11, 0.11 + fw, d);
  // a via in the middle of the crossing: a copper ring around a dark drill hole
  float r = length(p), rw = fwidth(r) * 1.5;
  float ring = (1.0 - smoothstep(0.5, 0.5 + rw, r)) * smoothstep(0.3, 0.3 + rw, r);
  float hole = 1.0 - smoothstep(0.24, 0.24 + rw, r);
  float lit = vBus * (1.0 - smoothstep(uBusX - 0.5, uBusX + 0.5, vW.x));
  float dist = length(vW - cameraPosition);
  float near = 1.0 - 0.92 * smoothstep(55.0, 140.0, dist);
  vec3 col = uAsphalt;
  col = mix(col, mix(uCurb, uLit, lit) * 0.55, ring * near);
  col = mix(col, vec3(0.006, 0.008, 0.016), hole);
  col = mix(col, mix(uCurb, uLit, lit), curb * mix(0.3, 1.0, near) * near);
  float f = 1.0 - exp(-pow(uFog * dist, 2.0));
  gl_FragColor = vec4(mix(col, uFogColor, f), 1.0);
}`;
const junctionVert = /* glsl */ `
attribute float aBus; attribute float aMask;
varying vec2 vUv; varying vec3 vW; varying float vBus, vMask;
void main() { vUv = uv; vBus = aBus; vMask = aMask; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

export function buildRoads(all: Seg[]) {
  const js = findJunctions(all);
  const segs = piecesBetween(all, js);
  const pos: number[] = [], uv: number[] = [], bus: number[] = [];
  for (const s of segs) {
    const dir = new Vector3().subVectors(s.b, s.a).normalize();
    const n = new Vector3(-dir.z, 0, dir.x).multiplyScalar(ROAD_W / 2);
    const a0 = s.a.clone().add(n), a1 = s.a.clone().sub(n), b0 = s.b.clone().add(n), b1 = s.b.clone().sub(n);
    const quad: [Vector3, number, number][] = [[a0, 0, 0], [a1, 0, 1], [b0, s.len, 0], [a1, 0, 1], [b1, s.len, 1], [b0, s.len, 0]];
    for (const [p, u, v] of quad) { pos.push(p.x, p.y, p.z); uv.push(u, v); bus.push(s.bus ? 1 : 0); }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute("aBus", new BufferAttribute(new Float32Array(bus), 1));
  const uniforms = {
    uAsphalt: { value: new Color("#0a0f20") }, uCurb: { value: new Color("#4d72ff").multiplyScalar(1.6) },
    uLane: { value: new Color("#8fa2d8").multiplyScalar(0.9) }, uLit: { value: new Color("#ffd27a").multiplyScalar(1.15) },
    uFogColor: { value: new Color("#06080f") }, uFog: { value: 0.02 }, uBusX: { value: -999 },
  };
  const mesh = new Mesh(g, new ShaderMaterial({ vertexShader: roadVert, fragmentShader: roadFrag, uniforms, side: DoubleSide }));
  mesh.frustumCulled = false;
  // the crossings: one square each, drawn by their own shader with the same colours
  const H = JUNCTION_H, y = all[0]?.a.y ?? 0;
  const jp: number[] = [], ju: number[] = [], jb: number[] = [], jm: number[] = [];
  for (const j of js) {
    const c: [number, number][] = [[-H, -H], [H, -H], [H, H], [-H, -H], [H, H], [-H, H]];
    for (const [dx, dz] of c) { jp.push(j.x + dx, y, j.z + dz); ju.push(dx, dz); jb.push(j.bus ? 1 : 0); jm.push(j.mask); }
  }
  const jg = new BufferGeometry();
  jg.setAttribute("position", new BufferAttribute(new Float32Array(jp), 3));
  jg.setAttribute("uv", new BufferAttribute(new Float32Array(ju), 2));
  jg.setAttribute("aBus", new BufferAttribute(new Float32Array(jb), 1));
  jg.setAttribute("aMask", new BufferAttribute(new Float32Array(jm), 1));
  const juni = { ...uniforms, uHW: { value: ROAD_W / 2 }, uRC: { value: CORNER_R } };
  const crossings = new Mesh(jg, new ShaderMaterial({ vertexShader: junctionVert, fragmentShader: junctionFrag, uniforms: juni, side: DoubleSide }));
  crossings.frustumCulled = false;
  mesh.userData.buildGlow = crossings.userData.buildGlow = 0.3;
  mesh.add(crossings);
  // daylight: pale grey asphalt a shade under the board, kerbs in the page's blue, white lines, an amber avenue
  const dark = Object.fromEntries(Object.entries(uniforms).map(([k, u]) => [k, u.value instanceof Color ? u.value.clone() : null]));
  const light: Record<string, Color> = {
    uAsphalt: shown("#c4ccdc", EXPOSURE), uCurb: new Color("#3d63ff"), uLane: new Color(0.5, 0.52, 0.58), uLit: new Color("#e8920c"),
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
  const geo = new BoxGeometry(0.34, 0.08, 0.16);
  const mesh = new InstancedMesh(geo, new MeshBasicMaterial({ toneMapped: false }), count);
  mesh.userData.keepTheme = true; // white, tinted per car: setTheme picks the day colours itself
  const head = new Color(1.0, 1.05, 1.25), tail = new Color(1.5, 0.12, 0.1);
  // in daylight the cars are dark: navy one way, red the other
  const headDay = new Color("#1b2552"), tailDay = new Color("#c4261c");
  const total = segs.reduce((s, x) => s + x.len, 0);
  const pick = () => { let t = r() * total, i = 0; while (i < segs.length - 1 && t > segs[i].len) { t -= segs[i].len; i++; } return i; };
  const cars = Array.from({ length: count }, (_, i) => {
    const lane = r() < 0.5 ? 1 : -1;
    mesh.setColorAt(i, lane > 0 ? head : tail);
    return { s: pick(), t: r(), lane, v: 2.6 + r() * 3.2 };
  });
  // each street's way to the side, out to its lanes; and the cars' turn, written once per street they enter
  const sides = segs.map((s) => { const d = new Vector3().subVectors(s.b, s.a).normalize(); return new Vector3(-d.z, 0, d.x).multiplyScalar(0.5); });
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
