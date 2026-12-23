// The board itself and what it sits on. The board is a slab with a plated edge: solder mask with a fine grid,
// scattered vias and a bright line along the border, so from above it reads as one printed circuit board.
// Around it is the floor of the case, dark and plain, fading into the fog.
import { BoxGeometry, Color, DataTexture, Group, LinearFilter, MathUtils, Mesh, MeshBasicMaterial, PlaneGeometry, ShaderMaterial, Vector2 } from "three";
import { BUILD } from "./build";
import { EXPOSURE, shown } from "./theme";

const vert = /* glsl */ `
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const frag = /* glsl */ `
uniform float uFog;
uniform vec3 uFogColor, uBase, uTrace, uHot, uGrid;
uniform vec2 uCenter, uHalf;
varying vec3 vW;

float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
// antialiased line: 1 on the line, 0 away from it
float line(float d, float w) { float fw = fwidth(d) * 1.2; return 1.0 - smoothstep(w, w + fw, abs(d)); }

void main() {
  vec2 p = vW.xz;
  vec3 col = uBase;
  // a fine grid, one unit
  vec2 gf = abs(fract(p + 0.5) - 0.5);
  col += uGrid * max(line(gf.x, 0.004), line(gf.y, 0.004));
  // vias scattered over the board: small rings
  vec2 c = floor(p / 1.5), l = p - (c + 0.5) * 1.5;
  float via = step(h21(c + 2.7), 0.05) * line(length(l) - 0.1, 0.03);
  col = mix(col, uTrace, via * 0.8);
  // the plated edge, and a keep-out band just inside it
  vec2 e = uHalf - abs(p - uCenter);
  float edge = line(min(e.x, e.y) - 0.35, 0.2);
  float band = line(min(e.x, e.y) - 1.4, 0.03);
  col = mix(col, uHot * 1.6, edge);
  col += uTrace * band * 0.5;
  float f = 1.0 - exp(-pow(uFog * length(vW - cameraPosition), 2.0));
  gl_FragColor = vec4(mix(col, uFogColor, f), 1.0);
}`;

/** a square's soft shadow: full in the middle, gone at the edges, over `rim` of its side */
export function softShade(rim = 0.16) {
  const n = 32, d = new Uint8Array(n * n * 4);
  const side = (i: number) => Math.min(1, Math.min(i + 0.5, n - i - 0.5) / (n * rim));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) d.set([255, 255, 255, 255 * (side(x) * side(y)) ** 1.5], (y * n + x) * 4);
  const t = new DataTexture(d, n, n);
  t.minFilter = t.magFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** The board's top at height y, centred on `center` (x, z) with half-size `half`; and the case floor below it. */
export function buildGround(y: number, center: Vector2, half: Vector2) {
  const uniforms = {
    uFog: { value: 0.02 }, uFogColor: { value: new Color("#06080f") }, uBase: { value: new Color("#0b1020") },
    uTrace: { value: new Color("#22398f") }, uHot: { value: new Color("#4d72ff") }, uGrid: { value: new Color(0.010, 0.014, 0.030) },
    uCenter: { value: center }, uHalf: { value: half },
  };
  const group = new Group();
  const top = new Mesh(new PlaneGeometry(half.x * 2, half.y * 2), new ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms }));
  top.rotation.x = -Math.PI / 2;
  top.position.set(center.x, y, center.y);
  // the slab's sides, so the board has a thickness when seen from low down
  const T = 1.1;
  const side = new Mesh(new BoxGeometry(half.x * 2, T, half.y * 2), new MeshBasicMaterial({ color: "#0a1024" }));
  side.position.set(center.x, y - T / 2 - 0.01, center.y);
  // the case floor: plain and dark, far enough below to read as a separate surface
  const NIGHT = new Color("#04060b"), PAPER = shown("#eef0f5", EXPOSURE);
  const floor = new Mesh(new PlaneGeometry(1600, 1600), new MeshBasicMaterial({ color: NIGHT }));
  floor.userData.keepTheme = true;
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = y - 4;
  // the board forms with the hologram's points; its wide surfaces glow less as they do, and the case was always there
  top.userData.buildGlow = 0.2;
  side.userData.buildGlow = 0.4;
  floor.userData.noBuild = true;
  // and the board's shadow on it, which by day lifts the pale board off the pale case
  const shadow = new Mesh(new PlaneGeometry(half.x * 2 + 44, half.y * 2 + 44), new MeshBasicMaterial({ color: "#39435f", map: softShade(0.15), transparent: true, opacity: 0.5, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(center.x - 3, y - 3.9, center.y - 2);
  shadow.userData.keepTheme = true;
  // (whole, not dot by dot: it comes up once the board has formed)
  shadow.userData.noBuild = true;
  shadow.onBeforeRender = () => { shadow.material.opacity = 0.5 * MathUtils.smoothstep(BUILD.uBuildR.value, 70, 112); };
  shadow.visible = false;
  group.add(top, side, floor, shadow);
  // the light board: pale solder mask, its grid a shade darker, the vias and the plated edge in the page's blue
  const light = { base: shown("#adb9d5", EXPOSURE), trace: shown("#7f94d2", EXPOSURE), hot: new Color("#3d63ff").multiplyScalar(0.9) };
  const darkCols = { base: uniforms.uBase.value.clone(), trace: uniforms.uTrace.value.clone(), hot: uniforms.uHot.value.clone(), grid: uniforms.uGrid.value.clone() };
  return {
    mesh: group, uniforms,
    setTheme(on: boolean) {
      shadow.visible = on;
      // (by day as pale as the page's paper)
      floor.material.color.copy(on ? PAPER : NIGHT);
      uniforms.uBase.value.copy(on ? light.base : darkCols.base);
      uniforms.uTrace.value.copy(on ? light.trace : darkCols.trace);
      uniforms.uHot.value.copy(on ? light.hot : darkCols.hot);
      if (on) uniforms.uGrid.value.copy(light.base).multiplyScalar(-0.07); else uniforms.uGrid.value.copy(darkCols.grid);
    },
  };
}
