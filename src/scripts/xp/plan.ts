// The board's floor plan: where every street, part, building and wire goes, in the board's own units, as plain
// numbers (scripts/check-city.mjs checks them without drawing anything: nothing overlaps, no two wires cross, no
// wire passes under a part, and the streets mirror each other). The scene only draws what is written here.
//
// It is laid out like a real motherboard standing up: the processor at the top with its power stage and its memory
// beside it, the ports on the left edge, the expansion slots and the chipset at the bottom. A straight avenue runs
// from the front edge up to the processor, and the projects sit along it, on both sides.

/** a rectangle on the board: its middle and its size */
export interface Rect { x: number; z: number; w: number; d: number }
export interface Building extends Rect { h: number }
/** a street along x or z, at `at`, from `from` to `to`; `half` is half its width */
export interface Street { along: "x" | "z"; at: number; from: number; to: number; half: number; bus?: boolean }
export type P = [number, number];
/** a wire's corners (x, z); `slug`: it belongs to that project's way to the processor */
export interface Wire { pts: P[]; slug?: string }
/** a row of `n` small parts */
export interface Row { x: number; z: number; n: number; alongX: boolean }

// ---------- the board ----------
/** its outline: taller than wide, close to an ATX board's 305 x 244 mm */
export const BOARD = { x0: -60, x1: 60, z0: -72, z1: 72 };
const SIDES = [-1, 1];
export const HOLES: P[] = [-67.5, 8, 67.5].flatMap((z) => SIDES.map((s): P => [s * 55.5, z]));

/** where the story's landmarks sit */
export const ZONES = {
  core: [0, -52] as P,
  principles: [[-11, -34], [0, -34], [11, -34]] as P[],
  busZ: -24,                               // the timeline avenue
  path: [-40, -24, -8, 8, 24, 40],         // its milestones
  pathZ: -27.6,
};

// ---------- streets ----------
const AVENUE = 1.6, STREET = 1, EDGE = 48;
export const STREETS: Street[] = [
  { along: "z", at: 0, from: BOARD.z1, to: ZONES.busZ, half: AVENUE },
  ...[-48, -32, -16, 16, 32, 48].map((at): Street => ({ along: "z", at, from: 40, to: ZONES.busZ, half: STREET })),
  { along: "x", at: ZONES.busZ, from: -54, to: 54, half: STREET, bus: true },
  ...[-8, 8, 24, 40].map((at): Street => ({ along: "x", at, from: -EDGE, to: EDGE, half: STREET })),
];

// ---------- the large parts ----------
export const PARTS = {
  cpu: { x: 0, z: -52, w: 22, d: 19.4 },
  coolN: { x: 0, z: -67.4, w: 30, d: 3.4 },
  coolW: { x: -21, z: -53, w: 3.4, d: 24 },
  eps: { x: -34, z: -67.5, w: 4.6, d: 2.4 },
  io: { x: -54.5, z: -48, w: 10, d: 30 },
  atx: { x: 57, z: -8, w: 3.4, d: 14 },
  pcie1: { x: -31.5, z: 48, w: 41.4, d: 2.4 },
  pcie2: { x: -47.4, z: 55.5, w: 9.4, d: 2.4 },
  pcie3: { x: -31.5, z: 63, w: 41.4, d: 2.4 },
  battery: { x: -24, z: 55.5, w: 5.6, d: 5.6 },
  m2a: { x: 19, z: 48, w: 14, d: 3.2 },
  m2b: { x: 19, z: 62, w: 14, d: 3.2 },
  chipset: { x: 41, z: 55, w: 14, d: 14 },
  headerL: { x: -14, z: 69, w: 8, d: 1.8 },
  headerR: { x: 14, z: 69, w: 8, d: 1.8 },
} satisfies Record<string, Rect>;
export const DIMMS: Rect[] = [33, 38, 43, 48].map((x) => ({ x, z: -50, w: 1.6, d: 32.6 }));
export const SATA: Rect[] = [50, 53.4, 56.8, 60.2].map((z) => ({ x: 58.4, z, w: 2.6, d: 1.4 }));
/** the cooler's four mounting holes, around the processor */
export const COOLER: P[] = SIDES.flatMap((a) => SIDES.map((b): P => [a * 12.5, ZONES.core[1] + b * 12.5]));
export const CHOKES: Row[] = [{ x: 0, z: -63.9, n: 12, alongX: true }, { x: -17, z: -53, n: 12, alongX: false }];
export const CHOKE_STEP = 1.8;

// ---------- the blocks of the city: a few kinds, mirrored on the avenue ----------
// written for the right-hand side, from the block's middle: u away from the avenue, v down the board
type Item = [u: number, v: number, w: number, d: number, h: number];
interface Block { bld: Item[]; caps: [number, number, number][]; smd: [number, number, number][]; wires: { pts: P[]; n: number; gap: number }[] }
// beside the projects: low, so the icons stand out. Its middle takes the project's wires, its far side passes two on
const NEAR: Block[] = [{
  bld: [[-3.4, 0, 4, 5.8, 0.6], [2.8, -3.6, 3.8, 3.2, 0.5], [2.8, 3.6, 3.8, 3.2, 0.5]],
  caps: [[2.8, 0, 4]], smd: [[-3.4, -5, 7], [-3.4, 5, 7]],
  wires: SIDES.map((s) => ({ pts: [[-1, s * 2.2], [-0.9, s * 2.2], [0.5, s * 3.6], [0.6, s * 3.6]] as P[], n: 3, gap: 0.3 })),
}, {
  bld: [[-3.4, 0, 3.6, 9, 0.55], [2.8, -3.6, 3.8, 3.6, 0.7], [2.8, 0, 3.8, 1.4, 0.3], [2.8, 3.6, 3.8, 3.6, 0.7]],
  caps: [], smd: [[-3.4, -5.7, 6], [-3.4, 5.7, 6], [2.8, -6.1, 6], [2.8, 6.1, 6]],
  wires: [-3.6, 0, 3.6].map((v) => ({ pts: [[-1.3, v], [0.6, v]] as P[], n: 3, gap: 0.36 })),
}];
// towards the board's edges: taller
const FAR: Block[] = [{
  bld: [[-2.9, 0, 3.6, 9, 1.1], [2.9, 0, 3.6, 9, 1.35]],
  caps: [[-2.9, -5.7, 4], [2.9, -5.7, 4], [-2.9, 5.7, 4], [2.9, 5.7, 4]], smd: [],
  wires: [{ pts: [[-0.8, 0], [0.8, 0]], n: 7, gap: 1.2 }],
}, {
  bld: [[-2.9, -3.6, 3.8, 3.8, 1.3], [-2.9, 3.6, 3.8, 3.8, 1.3], [2.9, -3.6, 3.8, 3.8, 2.2], [2.9, 3.6, 3.8, 3.8, 2.2]],
  caps: [[0, 0, 3]], smd: [],
  wires: [...SIDES.map((s) => ({ pts: [[-0.7, s * 3.6], [0.7, s * 3.6]] as P[], n: 4, gap: 0.5 })),
    ...SIDES.map((s) => ({ pts: [[s * 2.9, -1.4], [s * 2.9, 1.4]] as P[], n: 4, gap: 0.4 }))],
}];
const ROWS = [-16, 0, 16, 32];

/** `n` parallel wires, `gap` apart, along the line through `mid`: their corners are mitred, so they never meet */
function bundle(mid: P[], n: number, gap: number, slug?: string): Wire[] {
  const dir = mid.slice(1).map(([x, z], i): P => { const dx = x - mid[i][0], dz = z - mid[i][1], l = Math.hypot(dx, dz); return [dx / l, dz / l]; });
  return Array.from({ length: n }, (_, k) => {
    const off = (k - (n - 1) / 2) * gap;
    const pts = mid.map(([x, z], i): P => {
      const a = dir[Math.max(0, i - 1)], b = dir[Math.min(dir.length - 1, i)];
      // the bisector of the two sides' normals, as long as keeps both sides `off` away
      const nx = -(a[1] + b[1]), nz = a[0] + b[0], s = (2 * off) / (nx * nx + nz * nz);
      return [x + nx * s, z + nz * s];
    });
    return { pts, ...(slug ? { slug } : {}) };
  });
}

/** Everything the blocks hold. `districts` are the projects, on their lots along the avenue; `lots` all of those. */
export function planCity(districts: { slug: string; x: number; z: number }[], lots: P[]) {
  const buildings: Building[] = [], caps: Row[] = [], smd: Row[] = [], wires: Wire[] = [];
  const mirror = (pts: P[], s: number): P[] => pts.map(([x, z]) => [s * x, z]);

  for (const s of SIDES) {
    ROWS.forEach((z, i) => {
      ([[24, NEAR], [40, FAR]] as [number, Block[]][]).forEach(([x, kinds]) => {
        const k = kinds[i % 2];
        for (const [u, v, w, d, h] of k.bld) buildings.push({ x: s * (x + u), z: z + v, w, d, h });
        for (const [u, v, n] of k.caps) caps.push({ x: s * (x + u), z: z + v, n, alongX: true });
        for (const [u, v, n] of k.smd) smd.push({ x: s * (x + u), z: z + v, n, alongX: true });
        for (const w of k.wires) wires.push(...bundle(mirror(w.pts.map(([u, v]): P => [x + u, z + v]), s), w.n, w.gap));
      });
      // from the lot by the avenue to the first block, and from that one to the next, under the streets
      wires.push(...bundle(mirror([[10.8, z], [i % 2 ? 18.5 : 18.3, z]], s), 3, 0.36));
      for (const v of [-3.6, 3.6]) wires.push(...bundle(mirror([[29, z + v], [34.9, z + v]], s), 3, 0.36));
      // the lot's own small parts
      // (the tall ones on the near corner only: behind the project's object, as the avenue sees it, everything is flat)
      caps.push({ x: s * 12.9, z: z + 3.8, n: 3, alongX: false });
      smd.push({ x: s * 12.9, z: z - 3.8, n: 7, alongX: false });
      for (const v of [-5.2, 5.4]) smd.push({ x: s * 8, z: z + v, n: 9, alongX: true });
    });
    // the edges, outside the streets
    for (const z of [22, 32]) buildings.push({ x: s * 56.5, z, w: 3.2, d: 5, h: 0.5 });
    smd.push({ x: s * 56.5, z: 27, n: 7, alongX: true }, { x: s * 56.5, z: 37, n: 7, alongX: true });
  }
  buildings.push({ x: -57, z: -8, w: 3.2, d: 9, h: 0.5 });

  // ---------- each project's way to the processor, along the avenue ----------
  // the project furthest from the processor takes the lane by the kerb and each next one the lane outside it, so the
  // ways join without crossing; past the timeline they pass between the three processors
  for (const s of SIDES) {
    districts.filter((d) => Math.sign(d.x) === s).sort((a, b) => b.z - a.z).forEach((d, i) => {
      // (the lanes turn as one bundle does: the one on the inside of the bend first)
      const lane = 2.2 + i * 0.8, out = lane + 2.05, z = d.z, turn = i * 0.8 * Math.tan(Math.PI / 8);
      const mid: P[] = [[5.45, z], [lane + 0.6, z], [lane, z - 0.6], [lane, turn - 28.2], [out, turn - 30.25], [out, -42.2]];
      wires.push(...bundle(mirror(mid, s), 3, 0.25, d.slug));
    });
  }

  // ---------- the processor's own ----------
  wires.push(
    ...bundle([[0, -37.2], [0, -42.2]], 5, 0.5),
    ...SIDES.flatMap((s) => bundle(mirror([[11, -37.2], [11, -37.6], [8.3, -40.3], [8.3, -42.2]], s), 3, 0.35)),
    // the memory's bus
    ...bundle([[11.4, -52], [31.9, -52]], 10, 0.85),
    // the chipset's link, up the board's right side
    ...bundle([[44, 47.6], [44, 46.5], [51.5, 39], [51.5, -29], [48, -32.5], [20.5, -32.5], [17, -36], [17, -40.9], [13.5, -44.4], [11.4, -44.4]], 4, 0.3),
    // the first slot's, up the left side to the network chip, and the two chips beside the ports
    ...bundle([[-44, 46.5], [-44, 46], [-51.5, 38.5], [-51.5, -27.5], [-48, -31], [-38, -31], [-36, -33], [-36, -38.6]], 4, 0.3),
    ...[-41, -55].flatMap((z) => bundle([[-38.4, z], [-49.3, z]], 6, 0.5)),
    // the chipset's drives
    ...SATA.map((p): Wire => ({ pts: [[48.2, p.z], [56.9, p.z]] })),
    ...bundle([[33.8, 50.4], [31, 50.4], [28.6, 48], [26.3, 48]], 4, 0.3),
    ...bundle([[33.8, 59.6], [31, 59.6], [28.6, 62], [26.3, 62]], 4, 0.3),
  );
  buildings.push(
    { x: -36, z: -41, w: 4, d: 4, h: 0.5 }, { x: -36, z: -55, w: 4, d: 4, h: 0.5 },
    { x: 25, z: -39, w: 4.4, d: 4.4, h: 0.5 }, { x: 24, z: -63, w: 4.4, d: 3.4, h: 0.5 },
  );
  caps.push(
    { x: 14, z: -60.2, n: 4, alongX: false }, { x: -29.5, z: -48, n: 5, alongX: false }, { x: -29.5, z: -58, n: 5, alongX: false },
    { x: 24, z: -59, n: 6, alongX: true }, { x: -29.5, z: -38, n: 5, alongX: false },
  );
  const taken = new Set(districts.map((d) => `${d.x},${d.z}`));
  return { buildings, caps, smd, wires, vacant: lots.filter(([x, z]) => !taken.has(`${x},${z}`)) };
}

// ---------- sizes of the small parts, shared by the drawing and the check ----------
export const CAP = { r: 0.36, h: 0.9, step: 0.9 };
export const SMD = { step: 0.34, len: 0.3 };
export const rowRect = (r: Row, step: number, across: number): Rect =>
  ({ x: r.x, z: r.z, w: r.alongX ? r.n * step : across, d: r.alongX ? across : r.n * step });
/** the landmarks' chips: half their size is what the wires keep away from */
export const LOT = 4.6, PRINCIPLE = 5.6, MILESTONE = 2.2, CORE = 9;
