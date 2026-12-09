// Turns a 3D head scan (GLB or OBJ, as exported by Polycam, RealityScan or Luma) into the
// hologram points the home page loads: public/xp/face.bin (int16 x, y, z, brightness per point).
//
//   node scripts/face-from-scan.mjs scan.glb [--rotate-y 0] [--keep 0.62] [--points n] [--back 0] [--style photo]
//
// --style     photo (the default): the texture's own tone, cleaned up (a floor of light so nothing reads as a
//             hole), with the relief of the face's own
//             shape lit from the front-left: a clean face, recognisable as a photograph.
//             sculpt: the shape's light alone, like a lit bust, with a little of the texture (--texture).
//             lines: a sparse, dim surface with the edges of the features drawn as bright lines.
// --texture   sculpt: how much of the texture's tone is mixed into the shading (default 0.4)
// --rotate-x  tilts the head (degrees, positive lifts the chin)
// --rotate-y  turns the head (degrees) until it faces the viewer; check shots/face-scan-preview.png
// --keep      how much of the scan to keep, measured from the top (head and some shoulder)
// --points    how many points to sample over the surface (photo 80000, lines 17000)
// --wound     1 when the triangles already face outward (scripts/face-relief.mjs output)
// --back      1 keeps the surfaces facing away (the back of the head); by default they are left out, since in a
//             see-through hologram they would lie over the face and blur it
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--") && !/^-?\d/.test(a));
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? Number(args[i + 1]) : d; };
if (!file) { console.error("usage: node scripts/face-from-scan.mjs scan.glb [--rotate-y deg] [--keep 0.62] [--points 17000]"); process.exit(1); }
const STYLE = args.includes("--style") ? args[args.indexOf("--style") + 1] : "photo";
const PHOTO = STYLE !== "lines", SCULPT = STYLE === "sculpt", TEXW = opt("texture", 0.4);
const TILT = (opt("rotate-x", 0) * Math.PI) / 180;
const ROT = (opt("rotate-y", 0) * Math.PI) / 180, KEEP = opt("keep", 0.62), N = opt("points", PHOTO ? 80000 : 17000), BACK = opt("back", 0) === 1;
// --wound 1: the triangles already face outward (counter-clockwise seen from outside), as a relief made by
// scripts/face-relief.mjs does; otherwise each is turned to face away from the body's vertical axis
const WOUND = opt("wound", 0) === 1;

// ---------- loading: triangles with uv, plus a texture sampler ----------
// The texture gives each point its brightness, and two more readings that make the features read in the
// hologram (as the photo version does): local contrast (eyes, brows and lips stand out from the skin around
// them) and edge strength (Sobel), where extra bright points are drawn.
async function decode(buf) {
  const grey = async (sigma) => {
    let img = sharp(buf).removeAlpha().greyscale();
    if (sigma) img = img.blur(sigma);
    const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
    return { data, w: info.width, h: info.height };
  };
  const base = await grey(0), wide = await grey(Math.max(4, base.w / 300)), soft = await grey(1.2);
  // the tone of a point is read from a lightly softened texture, so skin grain does not turn into speckle
  const tone = await grey(Math.max(1.5, base.w / 900));
  const { w, h } = base;
  // Sobel on the lightly blurred texture
  const grad = new Float32Array(w * h), S = soft.data;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const gx = (S[i + 1] - S[i - 1]) * 2 + (S[i - w + 1] - S[i - w - 1]) + (S[i + w + 1] - S[i + w - 1]);
    const gy = (S[i + w] - S[i - w]) * 2 + (S[i + w - 1] - S[i - w - 1]) + (S[i + w + 1] - S[i - w + 1]);
    grad[i] = Math.hypot(gx, gy) / 255;
  }
  const at = (u, v) => {
    const x = Math.min(w - 1, Math.max(0, Math.floor((((u % 1) + 1) % 1) * w)));
    const y = Math.min(h - 1, Math.max(0, Math.floor((((v % 1) + 1) % 1) * h)));
    return y * w + x;
  };
  const lum = (u, v) => (PHOTO ? tone : base).data[at(u, v)] / 255;
  lum.detail = (u, v) => { const i = at(u, v); return Math.min(1, Math.max(0, 0.5 + ((base.data[i] - wide.data[i]) / 255) * 2.2)); };
  lum.grad = (u, v) => grad[at(u, v)];
  return lum;
}

async function loadGLB(path) {
  const b = readFileSync(path);
  if (b.readUInt32LE(0) !== 0x46546c67) throw new Error("not a GLB file");
  let off = 12, json, bin;
  while (off < b.length) {
    const len = b.readUInt32LE(off), type = b.readUInt32LE(off + 4);
    const chunk = b.subarray(off + 8, off + 8 + len);
    // the JSON chunk is padded with spaces (some exporters use zeros)
    if (type === 0x4e4f534a) json = JSON.parse(chunk.toString("utf8").replace(/[\u0000\s]+$/, ""));
    else if (type === 0x004e4942) bin = chunk;
    off += 8 + len;
  }
  const view = (i) => { const v = json.bufferViews[i]; return bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength); };
  const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const read = (ai) => {
    const a = json.accessors[ai], v = json.bufferViews[a.bufferView], n = comps[a.type];
    const src = view(a.bufferView), stride = v.byteStride || 0, base = a.byteOffset ?? 0;
    const size = { 5126: 4, 5125: 4, 5123: 2, 5121: 1 }[a.componentType];
    const get = { 5126: (o) => src.readFloatLE(o), 5125: (o) => src.readUInt32LE(o), 5123: (o) => src.readUInt16LE(o), 5121: (o) => src.readUInt8(o) }[a.componentType];
    const out = new Float64Array(a.count * n);
    for (let i = 0; i < a.count; i++) for (let c = 0; c < n; c++) out[i * n + c] = get(base + i * (stride || size * n) + c * size);
    return out;
  };
  // world matrix per mesh node (translation, rotation, scale or matrix; parents included)
  const mul = (a, b) => { const r = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) r[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return r; };
  const local = (n) => {
    if (n.matrix) return n.matrix;
    const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], [sx, sy, sz] = n.scale ?? [1, 1, 1], [tx, ty, tz] = n.translation ?? [0, 0, 0];
    return [
      (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
      2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
      2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
      tx, ty, tz, 1,
    ];
  };
  const tris = [];
  let sampler = null;
  const walk = async (ni, parent) => {
    const n = json.nodes[ni], m = mul(parent, local(n));
    if (n.mesh !== undefined) for (const p of json.meshes[n.mesh].primitives) {
      const pos = read(p.attributes.POSITION), uv = p.attributes.TEXCOORD_0 !== undefined ? read(p.attributes.TEXCOORD_0) : null;
      const idx = p.indices !== undefined ? read(p.indices) : Float64Array.from({ length: pos.length / 3 }, (_, i) => i);
      const tex = json.materials?.[p.material]?.pbrMetallicRoughness?.baseColorTexture;
      if (tex && !sampler) {
        const img = json.images[json.textures[tex.index].source];
        sampler = await decode(img.bufferView !== undefined ? view(img.bufferView) : readFileSync(resolve(dirname(path), img.uri)));
      }
      const P = (i) => { const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]; return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]]; };
      for (let t = 0; t < idx.length; t += 3) {
        const [a, b2, c] = [idx[t], idx[t + 1], idx[t + 2]];
        tris.push({ v: [P(a), P(b2), P(c)], uv: uv ? [[uv[a * 2], uv[a * 2 + 1]], [uv[b2 * 2], uv[b2 * 2 + 1]], [uv[c * 2], uv[c * 2 + 1]]] : null });
      }
    }
    for (const c of n.children ?? []) await walk(c, m);
  };
  const id = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const ni of json.scenes[json.scene ?? 0].nodes) await walk(ni, id);
  return { tris, sampler };
}

async function loadOBJ(path) {
  const txt = readFileSync(path, "utf8"), v = [], vt = [], tris = [];
  let mtl = null;
  for (const line of txt.split(/\r?\n/)) {
    const p = line.trim().split(/\s+/);
    if (p[0] === "v") v.push(p.slice(1, 4).map(Number));
    else if (p[0] === "vt") vt.push(p.slice(1, 3).map(Number));
    else if (p[0] === "mtllib") mtl = p.slice(1).join(" ");
    else if (p[0] === "f") {
      const f = p.slice(1).map((s) => s.split("/").map((x) => (x ? Number(x) : 0)));
      const at = (i, arr) => (i > 0 ? arr[i - 1] : arr[arr.length + i]);
      for (let k = 1; k < f.length - 1; k++) {
        const c = [f[0], f[k], f[k + 1]];
        tris.push({ v: c.map((x) => at(x[0], v)), uv: c.every((x) => x[1]) ? c.map((x) => at(x[1], vt)) : null });
      }
    }
  }
  let sampler = null;
  if (mtl) {
    const m = readFileSync(resolve(dirname(path), mtl), "utf8").match(/map_Kd\s+(.+)/);
    if (m) sampler = await decode(readFileSync(resolve(dirname(path), m[1].trim())));
  }
  // OBJ textures use v from the bottom
  for (const t of tris) if (t.uv) t.uv = t.uv.map(([a, b]) => [a, 1 - b]);
  return { tris, sampler };
}

const { tris, sampler } = file.toLowerCase().endsWith(".obj") ? await loadOBJ(file) : await loadGLB(file);
if (!tris.length) throw new Error("no triangles found");

// ---------- turn, crop to head and shoulders, normalise ----------
const cos = Math.cos(ROT), sin = Math.sin(ROT);
for (const t of tris) t.v = t.v.map(([x, y, z]) => [x * cos + z * sin, y, -x * sin + z * cos]);
// the tilt, about the head (its top 30%): positive lifts the chin
if (TILT) {
  let top = -Infinity, bot = Infinity, hz = 0, hn = 0;
  for (const t of tris) for (const p of t.v) { top = Math.max(top, p[1]); bot = Math.min(bot, p[1]); }
  const hy = top - 0.15 * (top - bot);
  for (const t of tris) for (const p of t.v) if (p[1] > top - 0.3 * (top - bot)) { hz += p[2]; hn++; }
  hz /= hn;
  const ct = Math.cos(TILT), st = Math.sin(TILT);
  for (const t of tris) t.v = t.v.map(([x, y, z]) => [x, hy + (y - hy) * ct + (z - hz) * st, hz - (y - hy) * st + (z - hz) * ct]);
}
let minY = Infinity, maxY = -Infinity;
for (const t of tris) for (const p of t.v) { minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
const cut = maxY - KEEP * (maxY - minY);
const kept = tris.filter((t) => t.v.some((p) => p[1] > cut));
// centre on the head (top 40% of what is kept)
let cx = 0, cz = 0, n = 0;
for (const t of kept) for (const p of t.v) if (p[1] > maxY - 0.4 * (maxY - cut)) { cx += p[0]; cz += p[2]; n++; }
cx /= n; cz /= n;
const scale = 3.12 / (maxY - cut);
// the surfaces that face the viewer (+z), judged by their outward normal around the body's vertical axis
const frontness = (t) => {
  const [a, b, c] = t.v;
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  let nx = u[1] * w[2] - u[2] * w[1], nz = u[0] * w[1] - u[1] * w[0];
  const ny = u[2] * w[0] - u[0] * w[2], len = Math.hypot(nx, ny, nz) || 1;
  const mx = (a[0] + b[0] + c[0]) / 3 - cx, mz = (a[2] + b[2] + c[2]) / 3 - cz;
  if (!WOUND && nx * mx + nz * mz < 0) { nx = -nx; nz = -nz; }
  return nz / len;
};
const front = BACK ? kept : kept.filter((t) => frontness(t) > -0.3);
// photo: as many points per area of the picture as the camera sees it, so surfaces seen edge-on (the sides of
// the face) do not pile up into a bright rim
const seen = PHOTO ? front.map((t) => Math.max(0.06, frontness(t))) : null;

// smooth normals at the corners (the faces around each corner averaged), pointing outwards
if (PHOTO) {
  const key = (p) => `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)},${Math.round(p[2] * 1e5)}`;
  const acc = new Map();
  for (const t of front) {
    const [a, b, c] = t.v;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let nv = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const mx = (a[0] + b[0] + c[0]) / 3 - cx, mz = (a[2] + b[2] + c[2]) / 3 - cz;
    if (!WOUND && nv[0] * mx + nv[2] * mz < 0) nv = nv.map((x) => -x);
    for (const p of t.v) { const k = key(p), sum = acc.get(k) ?? [0, 0, 0]; acc.set(k, [sum[0] + nv[0], sum[1] + nv[1], sum[2] + nv[2]]); }
  }
  for (const t of front) t.n = t.v.map((p) => { const v = acc.get(key(p)), l = Math.hypot(...v) || 1; return v.map((x) => x / l); });
}
// the light: from the front, a touch from above and to the left
const LIGHT = (() => { const v = [-0.3, 0.22, 1], l = Math.hypot(...v); return v.map((x) => x / l); })();

// ---------- area-weighted sampling ----------
const area = (t) => { const [a, b, c] = t.v; const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]; return 0.5 * Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]); };
const cum = []; let total = 0;
for (const t of front) { total += area(t); cum.push(total); }
let s = 12345;
const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
const pts = [];
// the head (the upper part of what is kept), where the features are drawn
const neck = maxY - 0.62 * (maxY - cut);
const pick = () => {
  let lo;
  do {
    const r = rnd() * total;
    lo = 0; let hi = cum.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < r) lo = mid + 1; else hi = mid; }
  } while (seen && rnd() > seen[lo]);
  const t = front[lo];
  let a = rnd(), b = rnd();
  if (a + b > 1) { a = 1 - a; b = 1 - b; }
  const c = 1 - a - b;
  const P = [0, 1, 2].map((k) => t.v[0][k] * c + t.v[1][k] * a + t.v[2][k] * b);
  const uv = t.uv && sampler ? [t.uv[0][0] * c + t.uv[1][0] * a + t.uv[2][0] * b, t.uv[0][1] * c + t.uv[1][1] * a + t.uv[2][1] * b] : null;
  let shade = 0, nz = 0;
  if (t.n) {
    const nv = [0, 1, 2].map((k) => t.n[0][k] * c + t.n[1][k] * a + t.n[2][k] * b), l = Math.hypot(...nv) || 1;
    shade = Math.max(0, (nv[0] * LIGHT[0] + nv[1] * LIGHT[1] + nv[2] * LIGHT[2]) / l);
    nz = nv[2] / l;
  }
  return { P, uv, shade, nz };
};
const place = (P) => [(P[0] - cx) * scale, 1.23 - (maxY - P[1]) * scale, (P[2] - cz) * scale + 0.45];
// the surface, denser where the texture has local contrast (as the photo version: eyes, brows, lips)
for (let i = 0, tries = 0; i < N && tries < N * 20; tries++) {
  const { P, uv, shade, nz } = pick();
  if (P[1] < cut) continue;
  const L = uv ? sampler(...uv) : 0.6;
  // photo: most of the points go to the head, fewer to the neck and shoulders
  if (PHOTO && P[1] < neck && rnd() > 0.3) continue;
  if (!PHOTO && uv && P[1] > neck) {
    const D = sampler.detail(...uv);
    if (rnd() > 0.35 + 0.65 * Math.abs(D - 0.5) * 2 + 0.25 * L) continue;
  }
  pts.push([...place(P), L, P[1] > neck, shade, nz]);
  i++;
}
// and bright points along the strong edges of the face, so its features read as lines of light
const EDGES = PHOTO ? 0 : Math.round(N * 0.28);
for (let i = 0, tries = 0; sampler && i < EDGES && tries < EDGES * 60; tries++) {
  const { P, uv } = pick();
  if (!uv || P[1] < neck || P[2] - cz < 0) continue;
  const g = sampler.grad(...uv);
  if (g < 0.18 || rnd() > Math.min(1, g * 2.2)) continue;
  pts.push([...place(P), 2]);   // above the range: they stay brightest after the spread below
  i++;
}
// spread the brightness over the whole range: a dark scan (hair, shade) would make a dim hologram
// (photo: the range is taken from the head alone, so a white shirt does not squeeze the face's tones)
const lums = pts.filter((p) => !PHOTO || p[4]).map((p) => p[3]).filter((l) => l <= 1).sort((a, b) => a - b);
const lo5 = lums[Math.floor(lums.length * (PHOTO ? 0.02 : 0.05))], hi95 = lums[Math.floor(lums.length * (PHOTO ? 0.98 : 0.95))];
const norm = (l) => Math.min(1, Math.max(0, (l - lo5) / Math.max(1e-3, hi95 - lo5)));
// photo: the texture's own light and shade over the whole range, as in a black-and-white picture;
// lines: the surface stays mostly dim (the hologram's blue), the edges of the features are the bright lines
// sculpt: the shape's own light, a soft fill so nothing goes black, and a little of the texture's tone
// (lifted, so dark patches only dim the light a touch and never leave a hole)
// The head is read in model units (y as placed: 1.23 at the top of the head); the hair above the brow line is
// let down (it recedes, so the forehead reads as skin), the flat top of a scan fades out, and the shoulders
// stay quieter than the face.
const ss = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
const sculpt = (p) => {
  const [x, y] = p;
  // the forehead, from the brows up to the hairline, front-facing: plain skin, whatever hair lies over it,
  // lit as a smooth rounded brow rather than by the strands' relief
  const brow = ss(0.47, 0.56, y) * (1 - ss(0.8, 0.92, y)) * (1 - ss(0.55, 0.7, Math.abs(x))) * ss(0.15, 0.4, p[6]);
  const sm = (() => { const v = [x * 1.1, (y - 0.4) * 0.9, 1], l = Math.hypot(...v); return Math.max(0, (v[0] * LIGHT[0] + v[1] * LIGHT[1] + v[2] * LIGHT[2]) / l); })();
  const lit = 0.2 + 0.8 * Math.pow(p[5] * (1 - brow) + sm * brow, 1.1);
  // the eyes: there the texture's own tone shows almost fully (iris and pupil dark, the white and the lids light),
  // so they look out instead of being blank like a statue's
  const eye = (1 - ss(0.05, 0.1, Math.abs(y - 0.37))) * ss(0.06, 0.12, Math.abs(x)) * (1 - ss(0.42, 0.52, Math.abs(x)));
  const t = norm(p[3]), tex = (Math.pow(t, 0.55) * (1 - eye) + Math.pow(t, 0.9) * eye) * (1 - brow) + brow;
  const w = TEXW + (0.85 - TEXW) * eye;
  let v = 0.1 + 0.9 * lit * (1 - w + w * tex);
  const hair = (1 - Math.min(1, t / 0.32)) * ss(0.25, 0.45, y) * (1 - brow);
  v *= 1 - 0.55 * hair;
  v *= ss(1.23, 1.11, y) * 0.75 + 0.25;
  v *= 0.35 + 0.65 * ss(-0.9, -0.45, y);
  return v;
};
// photo: the texture's own tone, cleaned up: a floor of light so nothing reads as a hole
const photo = (p) => {
  const [x, y] = p;
  let t = norm(p[3]);
  // (the shape's light: 0 to 1)
  let v = 0.26 + 0.74 * Math.pow(t, 0.95);
  // and the relief, lit from the front-left by the face's own shape
  v *= 0.45 + 0.55 * Math.pow(p[5], 1.2);
  v *= ss(1.23, 1.11, y) * 0.75 + 0.25;
  v *= 0.35 + 0.65 * ss(-0.9, -0.45, y);
  return v;
};
for (const p of pts) p[3] = SCULPT ? sculpt(p) : PHOTO ? photo(p) : p[3] > 1 ? 0.95 : 0.04 + 0.62 * norm(p[3]);
const q = new Int16Array(pts.length * 4);
pts.forEach(([x, y, z, l], i) => { q[i * 4] = Math.round(x * 8000); q[i * 4 + 1] = Math.round(y * 8000); q[i * 4 + 2] = Math.round(z * 8000); q[i * 4 + 3] = Math.round(Math.min(1, l) * 32767); });
writeFileSync(join(ROOT, "public", "xp", "face.bin"), Buffer.from(q.buffer, 0, pts.length * 8));

// a front view, to check the turn before looking at the site
const W = 600, H = 700, img = Buffer.alloc(W * H * 3, 10);
for (const [x, y, , l] of pts) {
  const px = Math.round(W / 2 + x * 150), py = Math.round(330 - y * 150);
  if (px < 0 || py < 0 || px >= W || py >= H) continue;
  const k = (py * W + px) * 3, c = 60 + 195 * l;
  img[k] = c * 0.5; img[k + 1] = c * 0.8; img[k + 2] = c;
}
await sharp(img, { raw: { width: W, height: H, channels: 3 } }).png().toFile(join(ROOT, "shots", "face-scan-preview.png"));
console.log(`${pts.length} points from ${front.length} of ${kept.length} triangles${sampler ? " with texture" : " (no texture found)"} -> public/xp/face.bin`);
