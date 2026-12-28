// Turns a frontal photo (head and shoulders against a plain wall) into the hologram's points:
// public/xp/face.bin (per point int16 x, y, z, each * 8000, then uint8 the brightness * 255 and int8 the turn that
// hides it, or 127 for the shirt, whose brightness is only its shading: the site makes it white or black by its theme).
//
// The person is cut from the wall and covered with a grid of points (scattered a little by --jitter), like a
// halftone print: each point as bright (and in the hologram as large) as the photo is light there, so the grid reads
// as a picture (the photo's light evened out between the left and the right of the face first). Their depth comes from a 3D scan of the head when one is given
// (OBJ, as KIRI Engine or Polycam export it), set over the photo; else from the outline, rounded like a cushion.
//
//   node scripts/face-from-photo.mjs photo.jpg [--grid 5] [--depth depth.bin | --scan head.obj --rotate-y deg --align cx,cy,sx,sy]
//        [--face x,y,rx,ry] [--nose x,y] [--chin row] [--crop top,bottom] [--height 3.12] [--fade 0]
//        [--mask person.png] [--save-mask out.png] [--facing 0.55] [--jitter 0] [--center x,z] [--shell head.obj] [--jaw 0]
//
// --grid      the spacing of the points, in photo pixels (default 5)
// --depth     a depth map of the photo (scripts/depth-from-photo.mjs) that gives the depth and the outline;
//             --depth-scale turns its 0..1 into photo pixels (default 500)
// --scan      or a 3D scan that gives the depth
// --rotate-y  turns the scan (degrees, about the middle of its bounds) until the face looks straight ahead
// --align     where the turned scan sits on the photo: photo pixel = (cx + sx * x, cy - sy * y) for a scan point
//             (x, y); find it from landmarks (the pupils and the cheeks for sx, the eyes, mouth and chin for cy, sy)

// --face   the face on the photo, an ellipse in pixels (centre, half width, half height) (default 679,1278,182,210)
// --nose   the tip of the nose, in pixels (default 679,1235)
// --chin   the photo row of the chin: above it the head is rounded deeply, below it the shirt only a little,
//          and below it fewer points go (default 1460)
// --crop   the photo rows kept: from above the hair to the chest (default 800,1960)
// --height how tall the kept rows stand in the hologram, from the top of the hair (default 3.12)
// --fade   rows at the bottom over which the points fade out, for a photo cut at the chest (default 0; not with --collar)
// --mask   the person's outline as an image the size of the photo (white is the person), in place of finding it
//          on the wall; --save-mask writes the outline found
// --jitter how far each point strays from its place on the grid, as a share of a cell (0 keeps the halftone
//          grid; about 0.9 scatters the points evenly with no rows or columns showing)
// --center the scan's own middle (x, z), so an edited head stays where it was (default: the middle of its bounds)
// --shell  a whole head, placed as --scan is (the same file may serve both: scripts/blender/head.py builds it, its
//          outline fitted to the photo's): its sides, where the photo ends, go to public/xp/face-back.bin, each
//          point with the direction its surface faces (--shell-density: how many, against the photo's own, default 0.8)
// --facing how much dimmer the surfaces turning away from the viewer are (default 0.55; lower for a scan's
//          real depth, which turns much more of the face away than the cushion does)
// --jaw    how much wider and squarer the hologram's jaw is than the photo's (0.1: a tenth at its corners; default 0);
//          the scan given must already have it (JAW in scripts/blender/head.py)
// --shirt  how many of its points the shirt keeps (default 0.25; above 1 it gets that many times more; needs --jitter)
// --detail how hard the fine light and dark is drawn, against the photo's (default 1)
// --cloth  the photo the shirt's folds are taken from, when the one given has a plain one, and --cloth-at x,y: where its
//          corner lies on it (default 0,0)
// --collar y: ends the bust in a straight line just under the shirt's collar, at that row of the photo
// --hair   how much lighter dark hair is drawn than the photo has it, 0 to 1 (default 0)
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const photo = args.find((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--")));
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1].split(",").map(Number) : d; };
if (!photo) { console.error("usage: node scripts/face-from-photo.mjs photo.jpg [--grid 5]"); process.exit(1); }
const [GRID] = opt("grid", [5]);
const [TOP, BOTTOM] = opt("crop", [800, 1960]);
const [FX, FY, FRX, FRY] = opt("face", [679, 1278, 182, 210]);
const [NX, NY] = opt("nose", [679, 1235]);
const [CHIN] = opt("chin", [1460]);
const [HEIGHT] = opt("height", [3.12]);
const [FADE] = opt("fade", [0]);
const arg = (k) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : null; };
const MASK = arg("mask"), SAVE_MASK = arg("save-mask");
const [FACING] = opt("facing", [0.55]);
const [JITTER] = opt("jitter", [0]);
const scanAt = args.indexOf("--scan"), SCAN = scanAt >= 0 ? args[scanAt + 1] : null;
const [ROT] = opt("rotate-y", [0]);
const [JAW] = opt("jaw", [0]);
const [SHIRT] = opt("shirt", [0.25]), [DETAIL] = opt("detail", [1]), [HAIR_LIFT] = opt("hair", [0]);
const COLLAR = opt("collar", null), CLOTH = arg("cloth"), [CLX, CLY] = opt("cloth-at", [0, 0]);
const ALIGN = opt("align", null), CENTER = opt("center", null), SHELL = arg("shell");
if (COLLAR && !(COLLAR[0] > TOP && COLLAR[0] <= BOTTOM)) { console.error("--collar must be a row inside --crop"); process.exit(1); }
if (COLLAR && FADE) { console.error("--collar ends the bust in a line: it does not go with --fade"); process.exit(1); }
if (args.includes("--shirt") && !JITTER) { console.error("--shirt needs --jitter"); process.exit(1); }
if (SCAN && !ALIGN) { console.error("--scan needs --align cx,cy,sx,sy"); process.exit(1); }
// a depth map of the photo itself (from a depth-estimation model, as written by scripts/depth-from-photo.mjs):
// uint32 width, height, left, top, cropWidth, cropHeight, then float32 per pixel, 0 far .. 1 near
const depthAt = args.indexOf("--depth"), DMAP = depthAt >= 0 ? (() => {
  const b = readFileSync(args[depthAt + 1]);
  const [w, h, left, top, cw, ch] = new Uint32Array(b.buffer.slice(b.byteOffset, b.byteOffset + 24));
  return { w, h, left, top, cw, ch, d: new Float32Array(b.buffer.slice(b.byteOffset + 24, b.byteOffset + 24 + w * h * 4)) };
})() : null;
const [DSCALE] = opt("depth-scale", [500]);
const near = (x, y) => {
  if (!DMAP) return 0;
  const u = Math.round(((x - DMAP.left) / DMAP.cw) * (DMAP.w - 1)), v = Math.round(((y - DMAP.top) / DMAP.ch) * (DMAP.h - 1));
  return u < 0 || v < 0 || u >= DMAP.w || v >= DMAP.h ? 0 : DMAP.d[v * DMAP.w + u];
};
/** an OBJ's points (x, y, z, and how light the surface is there, when the file says) and its faces, as triangles */
const readObj = (file) => {
  const V = [], F = [];
  for (const l of readFileSync(file, "utf8").split("\n")) {
    const p = l.trim().split(/\s+/);
    if (p[0] === "v") V.push(p.slice(1).map(Number));
    else if (p[0] === "f") { const f = p.slice(1).map((t) => +t.split("/")[0] - 1); for (let i = 1; i < f.length - 1; i++) F.push([f[0], f[i], f[i + 1]]); }
  }
  return { V, F };
};
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---------- the person, apart from the wall: the wall is smooth and grey, so it is flooded from the top and the
// sides until an edge stops it (the bottom edge is the shirt, so no flood starts there) ----------
const meta = await sharp(photo).metadata();
const W = meta.width, H = meta.height;
const { data: px, info } = await sharp(photo).removeAlpha().blur(1.6).raw().toBuffer({ resolveWithObject: true });
const C = info.channels;
const L = (k) => (px[k * C] + px[k * C + 1] + px[k * C + 2]) / 3;
const sat = (k) => Math.max(px[k * C], px[k * C + 1], px[k * C + 2]) - Math.min(px[k * C], px[k * C + 1], px[k * C + 2]);
const grad = (k) => Math.hypot(L(k + 1) - L(k - 1), L(k + W) - L(k - W)) / 2;
const collar = CHIN + 30;
const bg = new Uint8Array(W * H), q = [];
for (let x = 1; x < W - 1; x++) q.push(W + x);
for (let y = 1; y < H - 1; y++) q.push(y * W + 1, y * W + W - 2);
while (!MASK && q.length) {
  const k = q.pop(); if (bg[k]) continue;
  const x = k % W, y = (k / W) | 0;
  if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) continue;
  // above the collar any light grey is wall (shadows on it included); below it the shirt is the same grey, so
  // only smoothness tells the wall apart there
  if (sat(k) > 22 || (y < collar ? L(k) < 110 : grad(k) > 1.1)) continue;
  bg[k] = 1; q.push(k - 1, k + 1, k - W, k + W);
}
let fg = new Uint8Array(W * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = y * W + x; fg[k] = bg[k] || x < 4 || x >= W - 4 || y < 4 ? 0 : 1; }
// with a depth map, the person is simply what stands well in front of the wall (cleaner than the flood, which
// cannot tell the white shirt from the wall)
if (DMAP) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = y * W + x; fg[k] = x < 4 || x >= W - 4 || y < DMAP.top || y >= DMAP.top + DMAP.ch ? 0 : near(x, y) > 0.42 ? 1 : 0; }
if (MASK) {
  // transparent pixels count as background, whatever colour they carry
  const { data: mk } = await sharp(MASK).flatten({ background: "#000000" }).greyscale().resize(W, H, { fit: "fill" }).extractChannel(0).raw().toBuffer({ resolveWithObject: true });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = y * W + x; fg[k] = x > 0 && x < W - 1 && mk[k] > 127 ? 1 : 0; }
}
// opened (a found outline only; a given mask is kept exact): pulled in by 9 px (thin bridges to bits of wall
// break), the one big piece kept, then let out by 6
const grow = (val, times) => { for (let it = 0; it < times; it++) { const n = fg.slice(); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const k = y * W + x; if (fg[k] !== val && (fg[k - 1] === val || fg[k + 1] === val || fg[k - W] === val || fg[k + W] === val)) n[k] = val; } fg = n; } };
if (!MASK) {
grow(0, 9);
{
  const lab = new Int32Array(W * H).fill(-1); let best = -1, bestN = 0;
  for (let s = 0; s < W * H; s++) if (fg[s] && lab[s] < 0) {
    let n = 0; const st = [s]; lab[s] = s;
    while (st.length) { const k = st.pop(); n++; for (const j of [k - 1, k + 1, k - W, k + W]) if (j >= 0 && j < W * H && fg[j] && lab[j] < 0) { lab[j] = s; st.push(j); } }
    if (n > bestN) { bestN = n; best = s; }
  }
  for (let k = 0; k < W * H; k++) fg[k] = lab[k] === best ? 1 : 0;
}
grow(1, 6);
}
if (SAVE_MASK) await sharp(Buffer.from(fg.map((v) => v * 255)), { raw: { width: W, height: H, channels: 1 } }).png().toFile(SAVE_MASK);

// ---------- the jaw ----------
// Everything is worked out on the photo as it is; only the finished points move, and a scan, whose jaw is already the
// wider one, is first brought back over the photo. The same curve as jaw() in scripts/blender/head.py, in half widths
// of the face: a from its middle, b up from the chin.
const jawShift = (x, y) => {
  const a = Math.abs(x - FX) / FRX, b = (CHIN - y) / FRX;
  const tall = ss(0.85, 0.5, b) * ss(-0.2, 0.1, b);                // from under the mouth to under the chin
  const out = ss(0.25, 0.64 - 0.18 * ss(0.6, 0.1, b), a);          // the mouth and the middle of the chin stay
  const corner = 0.3 + 0.78 * b;                                   // the jaw's own edge: past it, the neck follows less
  return (x - FX) * JAW * tall * out * (1 - 0.6 * ss(corner + 0.03, corner + 0.28, a));
};
const toJaw = (x, y) => x + jawShift(x, y);
const fromJaw = (x, y) => { let q = x; for (let i = 0; JAW && i < 12; i++) q = x - jawShift(q, y); return q; };

// ---------- depth: the outline rounded like a cushion, the face forward, the nose more ----------
const D = new Float32Array(W * H);
for (let k = 0; k < W * H; k++) D[k] = fg[k] ? 1e6 : 0;
for (let y = 1; y < H; y++) for (let x = 1; x < W - 1; x++) { const k = y * W + x; if (D[k]) D[k] = Math.min(D[k], D[k - 1] + 1, D[k - W] + 1, D[k - W - 1] + 1.414, D[k - W + 1] + 1.414); }
for (let y = H - 2; y >= 0; y--) for (let x = W - 2; x >= 1; x--) { const k = y * W + x; if (D[k]) D[k] = Math.min(D[k], D[k + 1] + 1, D[k + W] + 1, D[k + W + 1] + 1.414, D[k + W - 1] + 1.414); }
const cushion = (x, y) => {
  const cap = 260 - 140 * ss(CHIN - 30, CHIN + 90, y);           // the head is round, the shirt much flatter
  const t = Math.min(D[y * W + x], cap) / cap;
  return cap * Math.sqrt(1 - (1 - t) * (1 - t)) * 0.9;            // a quarter circle from the edge to the cap
};
// without a scan: the face a little further forward than the cheeks and the hair, the nose more
const shaped = (x, y) => {
  const e2 = ((x - FX) / FRX) ** 2 + ((y - FY) / FRY) ** 2;
  const dome = 70 * Math.max(0, 1 - e2) ** 1.5;
  const n = ss(NY - 140, NY, y) * (1 - ss(NY, NY + 25, y));
  const nose = 75 * n * Math.exp(-(((x - NX) / (22 + 14 * n)) ** 2));
  return cushion(x, y) + dome + nose;
};
// with a scan: its surface drawn into the photo's pixels (the nearest wins), trusted over the head and the
// neck; the cushion takes over towards the outline and on the shoulders, where scan and photo part
const Z = new Float32Array(W * H).fill(-1e9);
// how the scan was placed (its middle and its turn), kept for the whole head of --shell
let PLACE = null;
if (SCAN) {
  const [cx, cy, sx, sy] = ALIGN;
  const { V, F } = readObj(SCAN);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of V) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]); }
  const [mx, mz] = CENTER ?? [(x0 + x1) / 2, (z0 + z1) / 2], c = Math.cos((ROT * Math.PI) / 180), sn = Math.sin((ROT * Math.PI) / 180);
  for (const p of V) { const X = p[0] - mx, Zz = p[2] - mz; p[0] = X * c + Zz * sn; p[2] = -X * sn + Zz * c; }
  PLACE = { mx, mz, c, sn };
  for (const f of F) {
    const [A, B, Cc] = f.map((i) => [fromJaw(cx + sx * V[i][0], cy - sy * V[i][1]), cy - sy * V[i][1], V[i][2] * sx]);
    const d = (B[1] - Cc[1]) * (A[0] - Cc[0]) + (Cc[0] - B[0]) * (A[1] - Cc[1]); if (!d) continue;
    const xa = Math.max(0, Math.floor(Math.min(A[0], B[0], Cc[0]))), xb = Math.min(W - 1, Math.ceil(Math.max(A[0], B[0], Cc[0])));
    const ya = Math.max(0, Math.floor(Math.min(A[1], B[1], Cc[1]))), yb = Math.min(H - 1, Math.ceil(Math.max(A[1], B[1], Cc[1])));
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
      const l1 = ((B[1] - Cc[1]) * (x - Cc[0]) + (Cc[0] - B[0]) * (y - Cc[1])) / d, l2 = ((Cc[1] - A[1]) * (x - Cc[0]) + (A[0] - Cc[0]) * (y - Cc[1])) / d, l3 = 1 - l1 - l2;
      if (l1 < 0 || l2 < 0 || l3 < 0) continue;
      const z = l1 * A[2] + l2 * B[2] + l3 * Cc[2], k = y * W + x;
      if (z > Z[k]) Z[k] = z;
    }
  }
}
// a whole head fitted to the photo's outline reaches it all round, but for a few pixels (loose hair): those take the
// depth of the head's own edge next to them
if (SHELL) for (let it = 0; it < 40; it++) {
  const add = [];
  for (let y = TOP; y < Math.min(BOTTOM, CHIN + 100); y++) for (let x = 1; x < W - 1; x++) {
    const k = y * W + x; if (!fg[k] || Z[k] > -1e8) continue;
    let s = 0, n = 0; for (const j of [k - 1, k + 1, k - W, k + W]) if (Z[j] > -1e8) { s += Z[j]; n++; }
    if (n) add.push([k, s / n]);
  }
  if (!add.length) break;
  for (const [k, z] of add) Z[k] = z;
}
// The ears lie well behind the cheeks' edge, and seen from the front the two meet in one line: past the first drop on a
// row, from the brows to under the lobes, the person is a layer of its own, so nothing below eases one into the other
const LAYER = new Uint8Array(W * H);
if (SHELL) for (let y = Math.round(FY - FRY * 0.42); y < FY + FRY * 0.3; y++) for (const way of [-1, 1]) {
  let far = 0;
  for (let x = Math.round(FX + way * FRX * 0.8); x > 1 && x < W - 1 && fg[y * W + x]; x += way) {
    const k = y * W + x;
    if (!far && Z[k - 3 * way] - Z[k] > 22 && Z[k] > -1e8) far = 1;
    LAYER[k] = far;
  }
}
// how much the scan is trusted: the head and neck, fading towards the outline; a fitted whole head, all of it, down to
// the neck, so its sides (--shell) go on from the photo's edge at the same depth
const trust = (x, y) => {
  if (SHELL) return 1 - ss(CHIN - 10, CHIN + 80, y);
  const e = Math.hypot((x - FX) / (FRX * 1.3), (y - (FY - 40)) / (FRY * 1.45));
  return (1 - ss(0.75, 1.15, e)) * ss(4, 40, D[y * W + x]);
};
let off = 0;
if (SCAN) {
  // the scan's depth matched to the cushion's where the two meet, so there is no step between them
  let so = 0, sw = 0;
  for (let y = 0; y < H; y += 3) for (let x = 0; x < W; x += 3) {
    const k = y * W + x; if (!fg[k] || Z[k] < -1e8) continue;
    const w = trust(x, y); if (w <= 0.2 || w >= 0.7) continue;
    so += cushion(x, y) - Z[k]; sw++;
  }
  off = sw ? so / sw : 0;
}
const depth = (x, y) => {
  if (DMAP) return near(x, y) * DSCALE;
  const k = y * W + x;
  if (!SCAN || Z[k] < -1e8) return SCAN ? cushion(x, y) : shaped(x, y);
  const w = trust(x, y);
  return cushion(x, y) * (1 - w) + (Z[k] + off) * w;
};

// ---------- tone and edges ----------
// grey, with the local contrast raised; then the light evened out: the side of the face nearer the window is lit
// more than the other, so each pixel is scaled towards the light halfway between its own side and the same place
// on the other side (both measured broadly, over the person only)
// (a one-channel raw image comes back from sharp in three channels unless only the first is taken)
const { data: grey } = await sharp(photo).removeAlpha().greyscale().clahe({ width: 48, height: 48, maxSlope: 3 }).extractChannel(0).raw().toBuffer({ resolveWithObject: true });
const masked = Buffer.alloc(W * H), cover = Buffer.alloc(W * H);
for (let k = 0; k < W * H; k++) { masked[k] = fg[k] ? grey[k] : 0; cover[k] = fg[k] ? 255 : 0; }
const wide = async (b) => (await sharp(b, { raw: { width: W, height: H, channels: 1 } }).blur(45).extractChannel(0).raw().toBuffer());
const [mBlur, cBlur] = await Promise.all([wide(masked), wide(cover)]);
const light = (x, y) => { const k = y * W + Math.min(W - 1, Math.max(0, x)); return cBlur[k] > 8 ? (255 * mBlur[k]) / cBlur[k] : 0; };
const tone = new Uint8Array(W * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const k = y * W + x; if (!fg[k]) continue;
  const here = light(x, y), there = light(Math.round(2 * FX - x), y);
  const f = here > 1 && there > 1 ? Math.min(2, Math.max(0.5, (here + there) / (2 * here))) : 1;
  tone[k] = Math.min(255, Math.round(grey[k] * f));
}
const { data: soft } = await sharp(photo).removeAlpha().greyscale().blur(1.2).raw().toBuffer({ resolveWithObject: true });
const edge = new Float32Array(W * H);
let eMax = 0;
for (let y = TOP; y < BOTTOM; y++) for (let x = 1; x < W - 1; x++) {
  const k = y * W + x; if (!fg[k]) continue;
  const gx = soft[k + 1 - W] + 2 * soft[k + 1] + soft[k + 1 + W] - soft[k - 1 - W] - 2 * soft[k - 1] - soft[k - 1 + W];
  const gy = soft[k + W - 1] + 2 * soft[k + W] + soft[k + W + 1] - soft[k - W - 1] - 2 * soft[k - W] - soft[k - W + 1];
  edge[k] = Math.hypot(gx, gy); if (edge[k] > eMax) eMax = edge[k];
}
// edges count from a quarter of the strongest up (skin texture and hair strands stay out)
for (let k = 0; k < W * H; k++) edge[k] = ss(0.12, 0.45, edge[k] / eMax);

// the depth as a field over the person, smoothed (no step where the scan and the cushion meet, no sharp drop at
// the sides of the face) and eased a little towards its middle, so the head turns without tearing
const DEP = new Float32Array(W * H), HAS = new Float32Array(W * H);
for (let y = TOP; y < BOTTOM; y++) for (let x = 0; x < W; x++) { const k = y * W + x; if (fg[k]) { DEP[k] = depth(x, y); HAS[k] = 1; } }
const boxBlur = (a, r) => {
  const t = new Float32Array(W * H), o = new Float32Array(W * H);
  for (let y = TOP; y < BOTTOM; y++) { let acc = 0; const row = y * W;
    for (let x = -r; x < W; x++) { if (x + r < W) acc += a[row + x + r]; if (x - r - 1 >= 0) acc -= a[row + x - r - 1]; if (x >= 0) t[row + x] = acc; } }
  for (let x = 0; x < W; x++) { let acc = 0;
    for (let y = TOP - r; y < BOTTOM; y++) { if (y + r < BOTTOM && y + r >= TOP) acc += t[(y + r) * W + x]; if (y - r - 1 >= TOP) acc -= t[(y - r - 1) * W + x]; if (y >= TOP) o[y * W + x] = acc; } }
  return o;
};
// (each layer by itself)
const FIELD = [0, 1].map((l) => {
  let z = DEP.map((v, k) => (LAYER[k] === l ? v : 0)), h = HAS.map((v, k) => (LAYER[k] === l ? v : 0));
  for (let it = 0; it < 2; it++) { z = boxBlur(z, 7); h = boxBlur(h, 7); }
  return { z, h };
});
const [{ z: dz, h: dh }] = FIELD;
let dMean = 0, dN = 0;
for (let y = TOP; y < CHIN; y += 4) for (let x = 0; x < W; x += 4) { const k = y * W + x; if (fg[k] && !LAYER[k]) { dMean += dz[k] / dh[k]; dN++; } }
dMean /= Math.max(1, dN);
/** the depth at a pixel, in its own layer or in the one given (which goes on a little past its edge) */
const smooth = (x, y, layer = LAYER[y * W + x]) => { const k = y * W + x, { z, h } = FIELD[layer]; return dMean + 0.75 * ((h[k] > 0.001 ? z[k] / h[k] : DEP[k]) - dMean); };

// ---------- the shirt: what has no colour of its own (the skin has), up from the photo's foot ----------
let cloth = new Uint8Array(W * H);
{
  const st = [], base = BOTTOM - 1;
  for (let x = 0; x < W; x++) st.push(base * W + x);
  while (st.length) {
    const k = st.pop(), y = (k / W) | 0;
    if (cloth[k] || !fg[k] || y < CHIN - 12 || y > base || sat(k) > 30) continue;
    cloth[k] = 1;
    st.push(k - W, k + W);
    if (k % W > 0) st.push(k - 1);
    if (k % W < W - 1) st.push(k + 1);
  }
}
// (its edge at the neck smoothed: the chain and the hairs there leave notches)
{
  const R = 7, near = new Uint8Array(W * H);
  for (let y = CHIN - 40; y < BOTTOM - R; y++) for (let x = R; x < W - R; x++) {
    const k = y * W + x; if (!fg[k]) continue;
    let a = 0, n = 0;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const j = k + dy * W + dx; if (fg[j]) { n++; a += cloth[j]; } }
    near[k] = a * 2 > n ? 1 : 0;
  }
  cloth = near;
}
// how far each place of it is from the neck, for the collar
const fromNeck = new Float32Array(W * H).fill(1e6);
for (let y = CHIN - 60; y < BOTTOM; y++) for (let x = 1; x < W - 1; x++) { const k = y * W + x; fromNeck[k] = fg[k] && !cloth[k] ? 0 : Math.min(1e6, fromNeck[k - 1] + 1, fromNeck[k - W] + 1, fromNeck[k - W - 1] + 1.414, fromNeck[k - W + 1] + 1.414); }
for (let y = BOTTOM - 2; y >= CHIN - 60; y--) for (let x = W - 2; x >= 1; x--) { const k = y * W + x; fromNeck[k] = Math.min(fromNeck[k], fromNeck[k + 1] + 1, fromNeck[k + W] + 1, fromNeck[k + W + 1] + 1.414, fromNeck[k + W - 1] + 1.414); }

// its folds and the collar's ribs, -1 to 1: how much lighter or darker the cloth is than around it, from the photo that has
// them (fading out towards that photo's edges, and going on down from its last row)
const folds = new Float32Array(W * H);
if (CLOTH) {
  const { data: c, info: ci } = await sharp(CLOTH).removeAlpha().greyscale().extractChannel(0).raw().toBuffer({ resolveWithObject: true });
  const w = ci.width, h = ci.height, on = Buffer.alloc(w * h), lit = Buffer.alloc(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = (y + CLY) * W + x + CLX; if (cloth[k] && fromNeck[k] > 5 && D[k] > 5) { on[y * w + x] = 255; lit[y * w + x] = c[y * w + x]; }
  }
  const blur = async (b, s) => sharp(b, { raw: { width: w, height: h, channels: 1 } }).blur(s).extractChannel(0).raw().toBuffer();
  const [fine, fineOn, broad, broadOn] = await Promise.all([blur(lit, 2.2), blur(on, 2.2), blur(lit, 26), blur(on, 26)]);
  for (let y = CHIN - 60; y < BOTTOM; y++) for (let x = 0; x < W; x++) {
    if (!cloth[y * W + x]) continue;
    const u = x - CLX, v = Math.min(h - 1, y - CLY), j = v * w + u;
    if (u < 0 || u >= w || fineOn[j] < 60 || broadOn[j] < 30) continue;
    const a = fine[j] / fineOn[j], b = broad[j] / broadOn[j];
    folds[y * W + x] = Math.max(-1, Math.min(1, ((a - b) / b) * 14)) * ss(0, 150, Math.min(u, w - 1 - u));
  }
}

// ---------- the ears: skin beside the face, past the cheeks' edge ----------
// Little of an ear shows from the front, between the dark hair before it and the one behind: drawn as the rest of what
// is beside the face, it took their shade and was lost in them. It is told from them by its colour (hair is dark, the
// wall has none), keeps its own light and dark, and is brought to the light of the cheeks.
const EAR = new Uint8Array(W * H), earMean = [0, 0];
const warm = (k) => px[k * C] - px[k * C + 2];
const isEar = (x, y) => EAR[Math.round(y) * W + Math.round(x)] === 1;
if (SHELL) {
  const skin = new Uint8Array(W * H), R = 3, n = [0, 0];
  for (let k = 0; k < W * H; k++) skin[k] = LAYER[k] && L(k) > 66 && warm(k) > 26 ? 1 : 0;
  for (let y = TOP + R; y < CHIN; y++) for (let x = R; x < W - R; x++) {
    const k = y * W + x; if (!LAYER[k]) continue;
    let a = 0; for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) a += skin[k + dy * W + dx];
    // (the wall's own light at the outline is neither ear nor hair: 2, left out)
    EAR[k] = a > (2 * R + 1) ** 2 * 0.42 ? 1 : L(k) > 100 && warm(k) < 20 ? 2 : 0;
    if (EAR[k] === 1) { const s = x < FX ? 0 : 1; earMean[s] += soft[k]; n[s]++; }
  }
  for (const s of [0, 1]) earMean[s] /= Math.max(1, n[s]);
  console.log(`ears: ${n} photo pixels`);
}
/** how light an ear is at a place on the photo, 0..1: its folds drawn harder than they are there; 0 is its rim, which each
 *  theme draws its own way (toneOf in src/scripts/xp/hologram.ts) */
const earTone = (x, y, rim = true) => {
  const X = Math.round(x), Y = Math.round(y);
  if (rim) for (let i = 0; i < 8; i++) { const k = Math.round(Y + 4.5 * Math.sin((i * Math.PI) / 4)) * W + Math.round(X + 4.5 * Math.cos((i * Math.PI) / 4)); if (!fg[k] || EAR[k] === 2) return 0; }
  let a = 0, n = 0;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const k = (Y + dy) * W + X + dx; if (EAR[k] === 1) { a += soft[k]; n++; } }
  const lit = n ? (a / n - earMean[x < FX ? 0 : 1]) / 255 : 0;
  return Math.min(1, Math.max(0.08, 0.62 + 5 * lit));
};

// ---------- the points: a grid, like a halftone print ----------
// Rows of points, every other row shifted by half a step; each point as bright (and, in the hologram, as large)
// as the photo is light around it, so the eye reads the grid as a picture. The shirt keeps fewer, or has a finer grid of its own (--shirt).
const pts = [];
// the collar's width, and the seam under it, in photo pixels
const BAND = 26, SEAM = 8;
const END = COLLAR ? COLLAR[0] : BOTTOM;
// the outermost pixels of the person carry the wall's light (a bright rim round the dark hair, loose sparks on the
// neck): a point there takes its tone from further in, straight away from the outline
const RIM = 14;
const inward = (x, y) => {
  let k = y * W + x;
  for (let it = 0; it < 2 * RIM && D[k] < RIM; it++) {
    let best = k;
    for (const j of [k - 1, k + 1, k - W, k + W, k - W - 1, k - W + 1, k + W - 1, k + W + 1]) if (j >= 0 && j < D.length && D[j] > D[best]) best = j;
    if (best === k) break;
    k = best;
  }
  return [k % W, (k / W) | 0];
};
const toneAt = (x, y, wide = 1) => {
  // the photo's tone averaged over the point's own cell (or over a broader place around it)
  let a = 0, n = 0; const r = Math.max(1, Math.round((GRID * wide) / 2));
  for (let dy = -r; dy <= r; dy += Math.max(1, r >> 1)) for (let dx = -r; dx <= r; dx += Math.max(1, r >> 1)) {
    const xx = Math.min(W - 1, Math.max(0, Math.round(x + dx))), yy = Math.min(H - 1, Math.max(0, Math.round(y + dy))), k = yy * W + xx;
    if (fg[k]) { a += tone[k]; n++; }
  }
  return n ? a / n / 255 : 0;
};
let seed = 7;
const rand = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296 - 0.5;
const SY = GRID * Math.sqrt(3) / 2;
// (a finer grid is laid after the head's, whose points stay as they are without it)
for (const only of SHIRT > 1 ? ["head", "shirt"] : [""]) {
  const fine = only === "shirt" ? 1 / Math.sqrt(SHIRT) : 1, STEP = GRID * fine, ROW = SY * fine;
  for (let row = 0; TOP + (row - JITTER / 2) * ROW < END; row++) {
    for (let col = 0; ; col++) {
      const x0 = col * STEP + (row % 2 ? STEP / 2 : 0);
      if (x0 >= W) break;
      // (both random draws always taken, so a point's offset does not depend on which points before it were kept)
      const jx = rand() * JITTER * STEP, jy = rand() * JITTER * ROW;
      const xf = Math.min(W - 1, Math.max(0, x0 + jx)), yf = Math.max(TOP, TOP + row * ROW + jy);
      if (yf >= END) continue;
      const x = Math.round(xf), y = Math.min(BOTTOM - 1, Math.round(yf));
      const k = y * W + x;
      if (!fg[k] || EAR[k] === 2) continue;
      const ear = EAR[k] === 1;
      // 0 on the head and neck, 1 on the shirt: below the neck, and beside it on the shoulders
      const body = Math.max(ss(CHIN + 20, CHIN + 160, y), ss(FRX * 0.6, FRX * 0.85, Math.abs(x - FX)) * ss(CHIN + 10, CHIN + 60, y), ss(FRX * 0.85, FRX * 1.1, Math.abs(x - FX)) * ss(CHIN - 40, CHIN, y));
      // the shirt keeps a share of its points: every other row and column, or (scattered) taken out of each
      // three neighbours in turn, so the ones left stay evenly spread
      const keep = ((((col - (row >> 1) - row) % 3) + 3) % 3 + rand() + 0.5) / 3;
      if (JITTER ? keep > 1 - (1 - SHIRT) * body : body > 0.5 && (row % 2 || col % 2)) continue;
      // (the ears are small: they have the finer grid too, for their folds)
      if (only && (only === "shirt") !== Boolean(cloth[k] || ear)) continue;
      // (the light and dark of the strands and the beard drawn a little harder than the photo has them)
      const [xi, yi] = inward(x, y), broad = toneAt(xi, yi, 5);
      // the hair, above the brows and beside the face: a little lighter, its strands a little harder still, or it would be
      // one dark patch of points; and no light from the wall through its loose ends
      const hair = Math.max(ss(FY - FRY * 0.55, FY - FRY * 0.8, y), ss(FRX * 0.9, FRX * 1.05, Math.abs(x - FX)) * ss(FY + FRY * 0.2, FY - FRY * 0.1, y)) * ss(0.5, 0.3, broad);
      let t = Math.min(1, Math.max(0, broad + HAIR_LIFT * hair + DETAIL * (1 + 0.5 * hair) * (toneAt(xi, yi) - broad)));
      if (hair > 0 || y < FY - FRY * 0.8) t = Math.min(t, 0.32 + 0.6 * ss(RIM, RIM * 4, D[k]));
      // a chain on the neck, or the light on the collar's edge, would shine alone on the dark ground
      const neck = ss(CHIN - 40, CHIN - 20, y);
      t = Math.min(t, 1 - neck * (1 - broad));
      const e = (D[k] < RIM ? 0 : edge[k]) * (1 - neck);
      // how squarely the surface faces the viewer: where it turns away (the sides of the face and head) the
      // points would bunch into a bright line as the head turns, so they are dimmer there
      const xa = Math.max(0, x - 4), xb = Math.min(W - 1, x + 4), ya = Math.max(TOP, y - 4), yb = Math.min(BOTTOM - 1, y + 4);
      const own = LAYER[k], gx = (smooth(xb, y, own) - smooth(xa, y, own)) / (xb - xa), gy = (smooth(x, yb, own) - smooth(x, ya, own)) / Math.max(1, yb - ya);
      const facing = 1 / Math.sqrt(1 + gx * gx + gy * gy);
      // (the shade between the cheek and the ear stays lighter than the hair, or it would be a dark groove as the head turns)
      // (and so does the cheek's own edge before the ear)
      const before = own ? 0.46 : 0.42 * ss(FRX * 0.7, FRX * 0.85, Math.abs(x - FX)) * ss(FY + FRY * 0.42, FY + FRY * 0.26, y);
      const floor = SHELL && !ear ? before * ss(FY - FRY * 0.2, FY - FRY * 0.02, y) : 0;
      const lum = ear ? earTone(x, y) : Math.max(floor, Math.min(1, 0.1 + 0.9 * t ** 1.1 + 0.15 * e) * (1 - 0.15 * body) * (1 - FACING + FACING * facing) * (FADE ? ss(BOTTOM, BOTTOM - FADE, y) : 1));
      // the shirt: its shading alone, lit like the face: lightest over the collarbones, falling away round the shoulders,
      // with the cloth's own folds; the collar a band round the neck with its seam's shadow under it
      const nk = fromNeck[k], round = (0.45 + 0.55 * ss(0, 70, D[k])) * (1 - 0.55 * ss(FRX * 0.6, FRX * 3.2, Math.abs(x - FX)));
      const shade = nk >= BAND && nk < BAND + SEAM ? 0 : Math.min(1, Math.max(0.08, (nk < BAND ? 0.7 : 0.58 + 0.16 * Math.exp(-(((nk - 85) / 45) ** 2))) * round + 0.3 * folds[k] * (0.35 + 0.65 * round)));
      if (!cloth[k] && !ear && lum < 0.02) continue;
      // the jaw's shadow on the neck: the face stands well in front just above
      const under = cloth[k] || y < CHIN - 60 ? 0 : ss(8, 60, smooth(x, Math.max(TOP, y - 34)) - smooth(x, y));
      // (and the neck lifted a little out of the photo's own shadow, which cut the head off from the shirt)
      const lift = 0.7 * ss(CHIN - 22, CHIN + 14, y);
      // the turn that takes the surface out of sight there, or its points would bunch into a line at the face's edge
      const away = (Math.atan2(-gx, 1) * 180) / Math.PI, turn = cloth[k] || ear || y < FY - FRY * 0.42 || Math.abs(away) < 62 ? 0 : Math.sign(away) * Math.max(8, 86 - Math.abs(away));
      // (at the jaw's outline the depth falls away to the wall's: those points would hang beside the face as it turns)
      const z = y > FY && y < CHIN - 40 && D[k] < RIM && !own ? Math.max(smooth(x, y), smooth(xi, yi) - 26) : smooth(x, y);
      pts.push([JITTER ? xf : x, JITTER ? yf : y, z, cloth[k] ? shade : lum * (1 - 0.3 * under) * (1 - lift) + 0.52 * lift, cloth[k], turn]);
    }
  }
}
if (!pts.length) { console.error("no points: check --crop, --chin and the mask"); process.exit(1); }
// ---------- --shell: the sides of the head ----------
// The photo covers only the front of the head. The whole head is placed exactly as the scan was, its depth taken
// through the same scale and easing as the front's, and its surface is covered with points wherever it goes on
// behind the photo's, evenly spaced from one another and from the photo's, so there is no seam. Each takes the light
// and dark of the scan there, brought to the photo's (the hair's to the hair's, the skin's to the skin's), and the
// direction its surface faces, so the hologram can hide the ones turned away from the camera. The very back of the
// head never comes into view (the head turns a little, never round), so it has no points.
const [SHELL_DENSITY] = opt("shell-density", [0.8]);
const BACK = -0.5;
const back = [];
if (SHELL) {
  if (!PLACE) { console.error("--shell needs --scan"); process.exit(1); }
  const [cx, cy, sx, sy] = ALIGN, { mx, mz, c, sn } = PLACE;
  const { V, F } = readObj(SHELL);
  // to the photo's pixels, depth in pixels too, eased like the front's (smooth())
  const P = V.map((p) => {
    const X = p[0] - mx, Zz = p[2] - mz;
    const x = X * c + Zz * sn, z = -X * sn + Zz * c;
    const px = fromJaw(cx + sx * x, cy - sy * p[1]), y = cy - sy * p[1], d = dMean + 0.75 * (z * sx + off - dMean);
    return [px, y, d];
  });
  const cross = ([i, j, k]) => {
    const A = P[i], B = P[j], C = P[k], u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    // outward for a closed surface wound counter-clockwise (y runs down here, so the turn is the other way round)
    return [u[2] * v[1] - u[1] * v[2], u[0] * v[2] - u[2] * v[0], u[1] * v[0] - u[0] * v[1]];
  };
  // the surface's direction at each vertex, the mean of its faces'
  const N = P.map(() => [0, 0, 0]);
  for (const f of F) { const n = cross(f); for (const i of f) for (let a = 0; a < 3; a++) N[i][a] += n[a]; }
  // what a value is around each vertex: the mean over its neighbours, taken again and again
  const links = P.map(() => new Set());
  for (const f of F) for (const i of f) for (const j of f) if (i !== j) links[i].add(j);
  const around = (a, times) => { for (; times > 0; times--) a = a.map((v, i) => { let s = v, n = 1; for (const j of links[i]) { s += a[j]; n++; } return s / n; }); return a; };
  // the surface's relief, -1 in a hollow to 1 on a ridge: how far a vertex stands out from the surface around it
  // (the ear is drawn by it, and the jaw's edge)
  const mid = [0, 1, 2].map((a) => around(P.map((p) => p[a]), 14));
  const relief = P.map((p, i) => { const l = Math.hypot(...N[i]) || 1; let d = 0; for (let a = 0; a < 3; a++) d += (p[a] - mid[a][i]) * N[i][a] / l; return Math.max(-1, Math.min(1, d / 5)); });
  // which side of the head a point is on: the surface's direction with the ear's own folds smoothed out, or the folds
  // of the far ear, which face forward, would show through the cheek as the head turns
  const side = [0, 1, 2].map((a) => around(N.map((n) => n[a] / (Math.hypot(...n) || 1)), 30));
  // the photo's tones: the hair's, from the front points above the brows; the skin's, from the cheeks
  const mean = (list, f) => { let a = 0, n = 0; for (const p of list) if (f(p)) { a += p[3]; n++; } return n ? a / n : 0.3; };
  const isHair = (p) => p[1] < FY - FRY * 0.85, isSkin = (p) => Math.abs(p[0] - FX) < FRX * 0.6 && Math.abs(p[1] - FY) < FRY * 0.3;
  const HAIR = mean(pts, isHair), SKIN = mean(pts, isSkin);
  // and the scan's own in the same places, when the file carries them (one number after each position)
  let own = V.every((p) => p.length === 4) ? V.map((p, i) => [P[i][0], P[i][1], P[i][2], p[3]]) : null;
  const hair = own ? mean(own, isHair) : 0, skin = own ? mean(own, (p) => isSkin(p) && p[2] > dMean) : 1;
  // (of no use unless they tell the hair from the skin)
  if (!(hair > 0.001 && skin > hair + 0.001)) own = null;
  // (against its surroundings, a tone tells one strand of hair from the next)
  const wide = own ? around(own.map((p) => p[3]), 10) : null;
  // the rows the ears are in
  const E0 = Math.round(FY - FRY * 0.42), E1 = Math.round(FY + FRY * 0.3);
  // many random places on the surface, then only those with room around them
  const cell = GRID * SY, R = 0.8 * Math.sqrt(((cell / SHELL_DENSITY) * 2) / Math.sqrt(3)), tries = 8;
  const spots = [];
  for (const f of F) {
    const [A, B, C] = f.map((i) => P[i]), area = Math.hypot(...cross(f)) / 2;
    let want = (area / cell) * SHELL_DENSITY * tries;
    while (want > 0) {
      if (want < 1 && rand() + 0.5 > want) break;
      want--;
      let a = rand() + 0.5, b = rand() + 0.5; if (a + b > 1) { a = 1 - a; b = 1 - b; }
      const at = (q) => q[0] * (1 - a - b) + q[1] * a + q[2] * b;
      const x = at([A[0], B[0], C[0]]), y = at([A[1], B[1], C[1]]), z = at([A[2], B[2], C[2]]);
      if (y >= Math.min(END, CHIN + 10)) continue;
      const n = [0, 1, 2].map((k) => at(f.map((i) => side[k][i]))), nl = Math.hypot(...n) || 1;
      if (n[2] / nl < BACK) continue;
      // where the photo draws the head, only what lies well behind its surface
      const xi = Math.round(x), yi = Math.round(y);
      if (xi >= 0 && xi < W && yi >= TOP && yi < BOTTOM && fg[yi * W + xi] && z > smooth(xi, yi) - GRID * 2.2) continue;
      // nor, below the eyes, what the face itself covers (under the jaw the points would bunch into a bright line)
      if (xi >= 0 && xi < W && yi > FY && yi < BOTTOM && D[yi * W + xi] > FRX * 0.3) continue;
      // nor what faces the viewer from deep inside (a fold at the nape): it would show through the face
      if (xi >= 0 && xi < W && yi >= TOP && yi < BOTTOM && fg[yi * W + xi] && n[2] > 0.1 * nl && z < smooth(xi, yi) - FRX) continue;
      // nor, by the ears, what the cheek hides from the front: those have their own rule, below (here they would show through it)
      if (y > E0 && y < E1 && Math.abs(x - FX) > FRX * 0.7 && xi >= 0 && xi < W && fg[yi * W + xi] && !LAYER[yi * W + xi] && z < smooth(xi, yi) - GRID * 3) continue;
      spots.push([x, y, z, own ? at(f.map((i) => V[i][3])) : null, ...n.map((v) => v / nl), rand(), at(f.map((i) => relief[i])), own ? at(f.map((i) => wide[i])) : 1]);
    }
  }
  spots.sort((a, b) => a[7] - b[7]);
  const grid = new Map(), at3 = (x, y, z) => `${x},${y},${z}`, g = (v) => Math.floor(v / R);
  const taken = (x, y, z) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++)
      for (const q of grid.get(at3(g(x) + i, g(y) + j, g(z) + k)) ?? []) if ((q[0] - x) ** 2 + (q[1] - y) ** 2 + (q[2] - z) ** 2 < R * R) return true;
    return false;
  };
  // seen from where the head turns to, folds and edges crowd their points into bright lines: there too each needs room
  const VIEWS = [-14, -8, 8, 14].map((a) => ({ c: Math.cos((a * Math.PI) / 180), s: Math.sin((a * Math.PI) / 180), cells: new Map() })), ROOM = GRID * 0.62;
  const crowded = (x, y, z, nx, nz) => {
    // (only where that side of the head is in sight: nearly edge on, a point would push all the others far away)
    const spots = VIEWS.filter((v) => (Math.abs(nx) < 0.2 || nx * v.s < 0) && nz * v.c - nx * v.s > 0.15).map((v) => ({ v, u: x * v.c + z * v.s }));
    const cellOf = (u, w) => Math.floor(u / ROOM) * 65536 + Math.floor(w / ROOM);
    for (const { v, u } of spots) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++)
      for (const q of v.cells.get(cellOf(u + i * ROOM, y + j * ROOM)) ?? []) if ((q[0] - u) ** 2 + (q[1] - y) ** 2 < ROOM * ROOM) return true;
    for (const { v, u } of spots) { const k = cellOf(u, y), l = v.cells.get(k); if (l) l.push([u, y]); else v.cells.set(k, [[u, y]]); }
    return false;
  };
  // and what the ear covers with the head turned to its side is left out, or the skull would show through the ear
  const DEEP = FRX * 0.09, front = VIEWS.map(() => new Map()), wayOf = (nx) => (nx < 0 ? 3 : 0);
  const spotOf = (v, x, y, z) => [Math.round((x * v.c + z * v.s) / GRID) * 65536 + Math.round(y / GRID), z * v.c - x * v.s];
  for (const [x, y, z, , nx, , nz] of spots) for (const i of [0, 3]) {
    const v = VIEWS[i]; if (nz * v.c - nx * v.s < 0.05) continue;
    const [k, d] = spotOf(v, x, y, z); if (d > (front[i].get(k) ?? -Infinity)) front[i].set(k, d);
  }
  for (const p of pts) if (p[1] < CHIN + 10) for (const i of [0, 3]) { const [k, d] = spotOf(VIEWS[i], p[0], p[1], p[2]); if (d > (front[i].get(k) ?? -Infinity)) front[i].set(k, d); }
  // (a steep surface, as the cheek's side is, runs far back within one cell: that is not something in front of it)
  const covered = (x, y, z, nx, nz) => {
    const i = wayOf(nx), v = VIEWS[i], [k, d] = spotOf(v, x, y, z), n = Math.max(0.05, nz * v.c - nx * v.s);
    return (front[i].get(k) ?? d) > d + DEEP + Math.min(FRX * 0.25, (GRID * Math.sqrt(1 - Math.min(1, n * n))) / n);
  };
  const place = (p) => { const k = at3(g(p[0]), g(p[1]), g(p[2])), l = grid.get(k); if (l) l.push(p); else grid.set(k, [p]); };
  for (const p of pts) if (p[1] < CHIN + 40) place(p);
  // the photo's own light where a point of the sides meets it (the nearest place of the person in its row), and how
  // far behind it the point lies: near the photo's edge the sides go on in its tone, with no pale patch at the ear
  const beside = (x, y, z) => {
    const yi = Math.round(y); let xi = Math.round(x);
    if (yi < TOP || yi >= BOTTOM) return null;
    for (let n = 0; n < 90 && !(xi >= 0 && xi < W && fg[yi * W + xi]); n++) xi += Math.sign(FX - xi);
    if (xi < 0 || xi >= W || !fg[yi * W + xi]) return null;
    return [0.1 + 0.9 * toneAt(...inward(xi, yi), 5) ** 1.1, Math.hypot(smooth(xi, yi) - z, x - xi)];
  };
  for (const [x, y, z, t, nx, ny, nz, , bump, mean] of spots) {
    if (taken(x, y, z) || covered(x, y, z, nx, nz)) continue;
    let lum, s;
    if (t !== null) {
      s = ss(hair + (skin - hair) * 0.15, hair + (skin - hair) * 0.45, t);
      const strand = Math.min(1.8, Math.max(0.3, (t / Math.max(mean, hair * 0.5)) ** 2));
      lum = HAIR * strand * (1 - s) + SKIN * 0.8 * Math.min(1.3, t / skin) * s;
    } else {
      // no tones in the file: hair down to the nape, then the skin of the neck, with some grain
      s = ss(FY + FRY * 0.55, FY + FRY * 0.95, y);
      lum = (HAIR * (1 - s) + SKIN * 0.8 * s) * (0.75 + 0.5 * (rand() + 0.5));
    }
    const near = beside(x, y, z);
    // (the scan's hair hangs down the nape, the photo's does not: from the lobes down it is the neck, in its own shade)
    const nape = (1 - s) * ss(FY + FRY * 0.2, FY + FRY * 0.36, y);
    lum += (SKIN * 0.5 - lum) * nape;
    if (crowded(x, y, z, nx, nz)) continue;
    if (near) lum += (near[0] - lum) * (1 - ss(0, FRX * 0.4, near[1]));
    // (the skin turning away is in shade, as the photo's own is)
    lum *= (1 + (bump < 0 ? 0.75 : 0.3) * bump) * (1 - FACING * s * (1 - Math.max(0, nz)));
    // (by the ears, below the hair, no darker than the shade between them and the cheeks)
    if (near) lum = Math.max(lum, 0.36 * ss(FY - FRY * 0.1, FY + FRY * 0.06, y) * (1 - ss(FRX * 0.35, FRX * 0.7, near[1])));
    const p = [x, y, z, Math.min(0.42 + 0.24 * Math.max(s, nape), lum), nx, -ny, nz];
    place(p);
    // (the direction in the hologram's axes: y up, z towards the viewer; the depth is already eased in P)
    back.push(p);
  }
  // ---------- the ears behind the cheeks' edge ----------
  // The ear goes on behind the cheek, and comes out from there as the head turns: skin that faces forward, which the rules
  // above leave out, so a gap opened between the two. The head is drawn turned to each side, and where its surface has
  // no point near the ear it gets one, that shows from the turn at which the cheek uncovers it.
  const WIDE = Math.round(FRX * 1.5), TURN = 16;
  /** the head seen turned: for each pixel of the ears' rows, how near its surface is, and which triangle it is there */
  const seen = (deg) => {
    const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180), w = WIDE * 2 + 1;
    const near = new Float32Array(w * (E1 - E0 + 1)).fill(-Infinity), tri = new Int32Array(near.length).fill(-1), at = new Float32Array(near.length * 2);
    const Q = P.map(([x, y, z]) => [(x - FX) * c + z * s + WIDE, y - E0, z * c - (x - FX) * s]);
    F.forEach(([i, j, k], f) => {
      const [A, B, C] = [Q[i], Q[j], Q[k]], den = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]);
      if (Math.abs(den) < 1e-9) return;
      for (let y = Math.max(0, Math.ceil(Math.min(A[1], B[1], C[1]))); y <= Math.min(E1 - E0, Math.max(A[1], B[1], C[1])); y++)
        for (let x = Math.max(0, Math.ceil(Math.min(A[0], B[0], C[0]))); x <= Math.min(w - 1, Math.max(A[0], B[0], C[0])); x++) {
          const a = ((B[1] - C[1]) * (x - C[0]) + (C[0] - B[0]) * (y - C[1])) / den, b = ((C[1] - A[1]) * (x - C[0]) + (A[0] - C[0]) * (y - C[1])) / den;
          if (a < 0 || b < 0 || a + b > 1) continue;
          const d = a * A[2] + b * B[2] + (1 - a - b) * C[2], n = y * w + x;
          if (d > near[n]) { near[n] = d; tri[n] = f; at[n * 2] = a; at[n * 2 + 1] = b; }
        }
    });
    return { c, s, w, near, tri, at };
  };
  let added = 0;
  for (const way of [1, -1]) {
    // (turned by more than 0 its left side comes forward)
    const v = seen(way * TURN), less = [0, 3, 6, 9, 12].map((d) => ({ d, ...seen(way * d) }));
    const cells = new Map(), R2 = (GRID * 0.8) ** 2, cell = (u, y) => Math.floor(u / GRID) * 65536 + Math.floor(y / GRID);
    const add = (u, y) => { const k = cell(u, y), l = cells.get(k); if (l) l.push([u, y]); else cells.set(k, [[u, y]]); };
    const room = (u, y) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const q of cells.get(cell(u + a * GRID, y + b * GRID)) ?? []) if ((q[0] - u) ** 2 + (q[1] - y) ** 2 < R2) return false; return true; };
    const turned = (x, z) => (x - FX) * v.c + z * v.s;
    // the ear's lowest row: under it is the neck, in the shade
    let lobe = E0; for (let y = E0; y <= E1; y++) for (let x = 0; x < W; x++) if (EAR[y * W + x] === 1 && (x - FX) * way < 0) lobe = y;
    for (const p of pts) if (p[1] > E0 - GRID && p[1] < E1 + GRID) add(turned(p[0], p[2]), p[1]);
    for (const p of back) if (p[1] > E0 - GRID && p[1] < E1 + GRID && p[6] * v.c - p[4] * v.s > 0.12) add(turned(p[0], p[2]), p[1]);
    for (let y = E0; y <= E1; y++) for (let i = 0; i < v.w; i++) {
      const n = (y - E0) * v.w + i, u = i - WIDE; if (v.tri[n] < 0 || !room(u, y)) continue;
      const f = F[v.tri[n]], a = v.at[n * 2], b = v.at[n * 2 + 1], mix = (g) => g(f[0]) * a + g(f[1]) * b + g(f[2]) * (1 - a - b);
      const x = mix((k) => P[k][0]), z = mix((k) => P[k][2]);
      // beside the face, on the side that comes forward
      if ((x - FX) * way > -FRX * 0.7) continue;
      // the least turn at which it is in sight
      const from = less.find((l) => { const X = Math.round((x - FX) * l.c + z * l.s) + WIDE; return X >= 0 && X < l.w && z * l.c - (x - FX) * l.s > l.near[(y - E0) * l.w + X] - GRID; })?.d ?? TURN;
      const t = own ? mix((k) => V[k][3]) : skin, s0 = own ? ss(hair + (skin - hair) * 0.15, hair + (skin - hair) * 0.45, t) : 1, s = Math.max(s0, ss(FY - FRY * 0.2, FY - FRY * 0.02, y));
      // (in the ears' own tones, 0..1, as they are the same skin)
      const lum = 0.1 * (1 - s) + (isEar(x, y) ? earTone(x, y, false) : 0.5) * (1 + 0.5 * mix((k) => relief[k])) * s;
      // (from the front they crowd together at the cheek's edge and would draw a line there: they show only as the head
      // turns, and all are whole by its furthest turn, about 14 degrees)
      const dir = ((83 + from / 4) * Math.PI) / 180;
      // (under the lobe, the neck: marked 2, and how far under it instead of its light, as each theme draws it its own way)
      const under = isEar(x, y) || !from ? 0 : ss(lobe - FRY * 0.12, lobe, y);
      // (between the ear and the cheek, marked 3, it is the cheek going on, in the cheek's own tones: in the ear's, brighter on
      // one ground and darker on the other, it drew a seam down the side of the face)
      const skinLit = Math.min(1, Math.max(0.1 + 0.36 * ss(FY - FRY * 0.2, FY - FRY * 0.02, y), lum));
      back.push([x, y, z, under > 0.3 ? under : isEar(x, y) ? skinLit : skinLit * 0.9, -way * Math.sin(dir), 0, Math.cos(dir), (under > 0.3 ? 2 : isEar(x, y) ? 1 : 3) / 127]);
      add(u, y); added++;
    }
  }
  console.log(`${added} points of the ears behind the cheeks`);
}

// placed as the hologram expects: the head's top at 1.23, the crop --height tall, centred on the face, depth about
// the head's middle (the hologram takes 0.45 off z)
let yTop = Infinity; for (const p of pts) yTop = Math.min(yTop, p[1]);
const sc = HEIGHT / (BOTTOM - yTop);
console.log(`spacing ${(GRID * sc).toFixed(4)} (SPACING in src/scripts/xp/hologram.ts)`);
// The photo is flat, and the hologram's camera draws what is further back smaller: the jaw's sides lie behind the
// mouth, and came out up to 7% narrower than in the photo. Each point is moved out by as much, so that from the
// front the face is the photo's own (the camera's usual distance, in the model's units; the back of the head follows
// its sides).
const VIEW = 5.4, AXIS = 0.1;
const asSeen = (x, y, z) => { const k = 1 - Math.max(z, -0.7) / VIEW; return [x * k, AXIS + (y - AXIS) * k]; };
let zc = 0, zn = 0; for (const p of pts) if (p[1] < CHIN) { zc += p[2]; zn++; } zc /= Math.max(1, zn);
const placed = pts.map(([x, y, z]) => [...asSeen((toJaw(x, y) - FX) * sc, 1.23 - (y - yTop) * sc, (z - zc) * sc), (z - zc) * sc]);
// The points are drawn with nothing solid behind them, so as the head turns its far ear would show through the cheek.
// For each point, the least turn (degrees; more than 0: its left side comes forward) at which others lie well in front.
const hiddenAt = new Int8Array(pts.length), CELL = 0.025, AHEAD = 0.12;
for (const way of [1, -1]) for (let deg = 3; deg <= 24; deg += 3) {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((way * deg * Math.PI) / 180);
  const turned = placed.map(([x, y, z]) => { const d = z * c - x * s, k = VIEW / (VIEW - d); return [(x * c + z * s) * k, y * k, d]; });
  const cells = new Map(), key = (a, b) => a * 4096 + b, at = (v) => Math.floor(v / CELL) + 2048;
  for (const p of turned) { const k = key(at(p[0]), at(p[1])), l = cells.get(k); if (l) l.push(p); else cells.set(k, [p]); }
  turned.forEach(([x, y, d], i) => {
    // (down to the mouth: under the jaw the neck would come apart from it)
    if (hiddenAt[i] || pts[i][1] > FY + FRY * 0.65) return;
    let over = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++)
      for (const p of cells.get(key(at(x) + a, at(y) + b)) ?? []) if (p[2] > d + AHEAD && (p[0] - x) ** 2 + (p[1] - y) ** 2 < CELL * CELL) over++;
    if (over > 2) hiddenAt[i] = way * deg;
  });
}
pts.forEach((p, i) => { const t = Math.round(p[5]); if (t && (!hiddenAt[i] || Math.abs(t) < Math.abs(hiddenAt[i]))) hiddenAt[i] = t; });
// (an ear goes as one piece: its rim, the last the cheek covers, would stay behind alone as a line)
placed.forEach((_, i) => { if (isEar(pts[i][0], pts[i][1])) hiddenAt[i] = Math.max(-8, Math.min(8, hiddenAt[i] || Math.sign(pts[i][0] - FX) * 8)); });
console.log(`${hiddenAt.filter(Boolean).length} points go out of sight as the head turns`);
const qv = new DataView(new ArrayBuffer(pts.length * 8));
placed.forEach(([x, y, z], i) => {
  [x, y, z + 0.45].forEach((v, k) => qv.setInt16(i * 8 + k * 2, Math.round(v * 8000), true));
  qv.setUint8(i * 8 + 6, Math.round(pts[i][3] * 255));
  // (127: the shirt; from 100 on, an ear, 100 added to its turn)
  qv.setInt8(i * 8 + 7, pts[i][4] ? 127 : isEar(pts[i][0], pts[i][1]) ? hiddenAt[i] + (hiddenAt[i] < 0 ? -100 : 100) : hiddenAt[i]);
});
writeFileSync(join(ROOT, "public", "xp", "face.bin"), Buffer.from(qv.buffer));
console.log(`${pts.length} points -> public/xp/face.bin`);
if (SHELL) {
  // face-back.bin, 12 bytes a point: int16 x, y, z (as face.bin), int16 the brightness * 32767, then int8 the surface's direction
  // (x, y, z * 127) and a 1 for an ear's point behind the cheek, a 2 for one of the neck under the lobe, a 3 for one of the cheek before it
  const qb = new DataView(new ArrayBuffer(back.length * 12));
  back.forEach(([x, y, z, l, ...n], i) => {
    const [px, py] = asSeen((toJaw(x, y) - FX) * sc, 1.23 - (y - yTop) * sc, (z - zc) * sc);
    [px * 8000, py * 8000, ((z - zc) * sc + 0.45) * 8000, l * 32767].forEach((v, k) => qb.setInt16(i * 12 + k * 2, Math.round(v), true));
    n.forEach((v, k) => qb.setInt8(i * 12 + 8 + k, Math.round(v * 127)));
  });
  writeFileSync(join(ROOT, "public", "xp", "face-back.bin"), Buffer.from(qb.buffer));
  console.log(`${back.length} points -> public/xp/face-back.bin`);
}
