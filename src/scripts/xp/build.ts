// The board is made of the hologram's points. Where they land, it forms: each part rises out of the board,
// first as a scatter of blue dots like the points themselves, then solid, glowing in their blue until it
// settles into its own colours. One front drives every material on the board: a square that grows from
// under the face (the board's grid is square), each block of the city starting a little ahead or behind
// the others, so the city fills in block by block. The front's size comes from how far the points have
// landed (see the hologram).
import { Color, type Material, type Object3D, type ShaderMaterial } from "three";

/** a front this far out means the whole board is built (the default, so other pages show it whole) */
export const BUILD_DONE = 1e5;

/** shared by every material on the board */
export const BUILD = {
  uBuildR: { value: BUILD_DONE },        // how far the front has gone from the centre
  uBuildW: { value: 16 },                // the width of the band where parts are still forming
  uBuildY: { value: 0 },                 // ground level: parts grow up from it
  uBuildCol: { value: new Color("#2f56ff") },
};

export const buildGlsl = /* glsl */ `
uniform float uBuildR, uBuildW, uBuildY; uniform vec3 uBuildCol;
float bHash(vec2 p) { p = fract(p * vec2(234.34, 435.345)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
// how far the front is past a point: 0 not reached yet, 1 finished
float buildK(vec2 xz, float fine) {
  vec2 block = floor(vec2(xz.x, xz.y - 8.0) / 16.0);
  float d = max(abs(xz.x), abs(xz.y)) + bHash(block + 3.1) * 5.0 + fine * (bHash(floor(xz / 1.5)) - 0.5) * 3.0;
  return clamp((uBuildR - d) / uBuildW, 0.0, 1.0);
}`;

// the part's place on the board (an instance's own origin, so a whole chip rises at once), and its rise
const vertBody = /* glsl */ `
  vec4 bW = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    bW = instanceMatrix * bW;
    vec2 bAt = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz;
  #endif
  bW = modelMatrix * bW;
  #ifndef USE_INSTANCING
    vec2 bAt = bW.xz;
  #endif
  vBuildW = bW.xyz;
  float bUp = smoothstep(0.05, 0.9, buildK(bAt, 0.0));
  if (bW.y > uBuildY) bW.y = uBuildY + (bW.y - uBuildY) * max(bUp, 0.002);
  mvPosition = viewMatrix * bW;
  gl_Position = projectionMatrix * mvPosition;`;

// not reached: nothing; just reached: a sparse scatter of round dots that grow until they merge
const fragStart = /* glsl */ `
  float bK = buildK(vBuildW.xz, 1.0);
  vec3 bCell = floor(vBuildW * 5.0);
  float bDot = length(fract(vBuildW * 5.0) - 0.5);
  float bFill = smoothstep(0.0, 0.45, bK);
  if (bK <= 0.0 || bHash(bCell.xz + bCell.y * vec2(0.37, 0.71)) > bFill * 1.6 || bDot > mix(0.22, 0.9, bFill)) discard;`;
// still forming: the points' blue, brightest at the front
const fragEnd = (glow: number) => /* glsl */ `
  float bGl = 1.0 - smoothstep(0.0, 0.6, bK);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uBuildCol * (0.35 + 1.7 * bGl) * ${glow.toFixed(2)}, bGl * 0.8);`;

const atEnd = (src: string, code: string) => src.replace(/\}\s*$/, `${code}\n}`);
const atStart = (src: string, code: string) => src.replace("void main() {", `void main() {\n${code}`);

const patched = new WeakSet<Material>();

function patch(mat: Material, glow: number) {
  if (patched.has(mat)) return;
  patched.add(mat);
  const sm = mat as ShaderMaterial;
  if (sm.isShaderMaterial) {
    // the board's own flat shaders: they only need the front, not the rise
    Object.assign(sm.uniforms, BUILD);
    sm.vertexShader = atEnd(`varying vec3 vBuildW;\n${sm.vertexShader}`, "  vBuildW = (modelMatrix * vec4(position, 1.0)).xyz;");
    sm.fragmentShader = atEnd(atStart(`varying vec3 vBuildW;\n${buildGlsl}\n${sm.fragmentShader}`, fragStart), fragEnd(glow));
    sm.needsUpdate = true;
    return;
  }
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (sh, renderer) => {
    prev.call(mat, sh, renderer);
    Object.assign(sh.uniforms, BUILD);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vBuildW;\n${buildGlsl}`)
      .replace("#include <project_vertex>", `#include <project_vertex>\n${vertBody}`);
    sh.fragmentShader = atEnd(
      atStart(sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vBuildW;\n${buildGlsl}`), fragStart),
      fragEnd(glow),
    );
  };
  mat.customProgramCacheKey = () => `${key}|build${glow}`;
  mat.needsUpdate = true;
}

/** Every material under `root` follows the front, except objects marked `userData.noBuild`.
 *  Flat surfaces (marked `userData.buildGlow`) glow less, so the front reads as a line, not a flood. */
export function makeBuildable(root: Object3D) {
  root.traverse((o) => {
    if (o.userData.noBuild) return;
    const m = (o as Object3D & { material?: Material | Material[] }).material;
    if (!m) return;
    const glow = (o.userData.buildGlow as number | undefined) ?? 1;
    for (const mat of Array.isArray(m) ? m : [m]) patch(mat, glow);
  });
}
