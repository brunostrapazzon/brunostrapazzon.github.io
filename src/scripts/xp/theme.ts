// The scene follows the page's theme: dark (the night board, glowing) or light (a pale board in daylight, its
// points drawn as ink). Both scenes read the theme when they start and change with it live: the header's button
// sets data-theme on <html>, and without it the system's setting decides (the same rule as the page's CSS).
import { AdditiveBlending, Color, NormalBlending, SRGBColorSpace, TextureSource, type Material, type Object3D, type Texture } from "three";

const dark = matchMedia("(prefers-color-scheme: dark)");
export const isLight = () => {
  const t = document.documentElement.dataset.theme;
  return t === "light" || (t !== "dark" && !dark.matches);
};

/** calls `cb` whenever the theme changes; returns the theme now */
export function onTheme(cb: (light: boolean) => void) {
  let now = isLight();
  const check = () => { const l = isLight(); if (l !== now) { now = l; cb(l); } };
  new MutationObserver(check).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  dark.addEventListener("change", check);
  return now;
}

// ---------- unlit colours, shown as they are ----------
// The scene is tone mapped as a whole (ACES, in the output pass), which greys out a pale colour drawn as it is.
// Surfaces that are not lit (the sky, the fog, the board's own shaders) take the colour that comes out of the
// tone mapping as the one asked for, so the light scene's ground matches the page's paper.
const aces = (x: number[], exposure: number) => {
  const k = exposure / 0.6;
  const [r, g, b] = x.map((v) => v * k);
  const i = [0.59719 * r + 0.35458 * g + 0.04823 * b, 0.076 * r + 0.90834 * g + 0.01566 * b, 0.0284 * r + 0.13383 * g + 0.83777 * b]
    .map((v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081));
  return [
    1.60475 * i[0] - 0.53108 * i[1] - 0.07367 * i[2],
    -0.10208 * i[0] + 1.10813 * i[1] - 0.00605 * i[2],
    -0.00327 * i[0] - 0.07276 * i[1] + 1.07602 * i[2],
  ];
};
/** the colour to draw so that, once tone mapped at `exposure`, the screen shows `hex` */
export function shown(hex: string, exposure: number) {
  const want = new Color(hex);
  const t = [want.r, want.g, want.b], x = t.map((v) => v * 1.5);
  for (let n = 0; n < 60; n++) {
    const f = aces(x, exposure);
    for (let c = 0; c < 3; c++) x[c] *= Math.min(2, Math.max(0.5, (t[c] + 1e-4) / (Math.max(f[c], 0) + 1e-4)));
  }
  return new Color(x[0], x[1], x[2]);
}

// ---------- the board's own colours, turned for daylight ----------
// The light board is the dark one with its lightness turned over: each colour keeps its hue and its colourfulness,
// dark becomes pale and pale becomes dark, so the parts keep their contrast with one another (the same rule
// for the painted textures, pixel by pixel). In sRGB, c + (a − max − min) turns the lightness over and keeps
// the hue and the chroma.
const PAPER = 0.94;
const turn = (r: number, g: number, b: number) => {
  const s = PAPER - Math.max(r, g, b) - Math.min(r, g, b);
  return [r + s, g + s, b + s].map((v) => Math.min(1, Math.max(0, v)));
};
export function lightOf(c: Color) {
  const s = c.clone().convertLinearToSRGB();
  const [r, g, b] = turn(Math.min(1, s.r), Math.min(1, s.g), Math.min(1, s.b));
  return new Color().setRGB(r, g, b, SRGBColorSpace);
}
const turned = new WeakMap<Texture, Texture>();
function lightTexture(t: Texture) {
  let out = turned.get(t);
  if (out) return out;
  const src = t.image as HTMLCanvasElement | undefined;
  if (!src || !(src instanceof HTMLCanvasElement)) return t;
  const cv = document.createElement("canvas");
  cv.width = src.width; cv.height = src.height;
  const g = cv.getContext("2d")!;
  g.drawImage(src, 0, 0);
  const img = g.getImageData(0, 0, cv.width, cv.height), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const [r, gg, b] = turn(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255);
    d[i] = r * 255; d[i + 1] = gg * 255; d[i + 2] = b * 255;
  }
  g.putImageData(img, 0, 0);
  out = t.clone();
  // a clone shares its image with the original: it gets one of its own, or the dark texture would turn light too
  out.source = new TextureSource(cv);
  out.needsUpdate = true;
  turned.set(t, out);
  return out;
}

interface Saved { color?: Color; light?: Color; map?: Texture | null; blending: number }
const saved = new WeakMap<Material, Saved>();
function themeMaterial(m: Material, light: boolean) {
  const mat = m as Material & { color?: Color; map?: Texture | null; vertexColors?: boolean; isShaderMaterial?: boolean; isShadowMaterial?: boolean };
  if (mat.isShaderMaterial || mat.isShadowMaterial) return;
  let s = saved.get(m);
  if (!s) {
    s = { blending: m.blending };
    // a textured or vertex-coloured material keeps its white: its texture or its vertices carry the colour
    if (mat.color && !mat.map && !mat.vertexColors) { s.color = mat.color.clone(); s.light = lightOf(mat.color); }
    if (mat.map) s.map = mat.map;
    saved.set(m, s);
  }
  if (s.color) mat.color!.copy(light ? s.light! : s.color);
  if (s.map) mat.map = light ? lightTexture(s.map) : s.map;
  // light added on a pale ground disappears: in daylight it is laid on instead
  if (s.blending === AdditiveBlending) m.blending = light ? NormalBlending : AdditiveBlending;
}

/** every material under `root`, but objects marked `userData.keepTheme` (and what they hold) keep their colours */
export function themeTree(root: Object3D, light: boolean) {
  // (an instanced mesh coloured per instance keeps its white base, like a vertex-coloured one)
  if (root.userData.keepTheme || (root as Object3D & { instanceColor?: unknown }).instanceColor) return;
  const m = (root as Object3D & { material?: Material | Material[] }).material;
  if (m) for (const x of Array.isArray(m) ? m : [m]) themeMaterial(x, light);
  for (const c of root.children) themeTree(c, light);
}

/** the renderer's exposure, the same in both scenes */
export const EXPOSURE = 1.05;
/** the scene's own colours: its background (also the page's behind it, --scene in the CSS), the sky overhead and
 *  the haze at the horizon, where the board fades into the fog */
export function sceneColors(light: boolean) {
  return light
    ? { bg: shown("#eeeff1", EXPOSURE), top: shown("#eeeff1", EXPOSURE), horizon: shown("#e4e7ee", EXPOSURE) }
    : { bg: new Color("#06080f"), top: new Color("#05070d"), horizon: new Color("#121c4c") };
}
