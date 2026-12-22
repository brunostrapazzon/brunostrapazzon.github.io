// A generic motherboard, seen as a city. From above it is one board with a plated edge, sitting on the floor
// of the case: the CPU socket with its power stage, four memory slots, the rear I/O, expansion slots, the
// chipset, M.2, power and SATA connectors. Lower down, the same board reads as a quiet city: its wide traces
// are avenues on a 12-unit grid that go around those large parts, and its chips are low buildings with a few
// lit windows, each block wired inside with its own copper. The story's landmarks sit in the blocks: one
// district per project, three processors (how I work), the timeline's milestones where the streets meet the
// timeline avenue, and the CPU itself, where the face comes back together. Arcs of light, quadratic Bézier
// curves, link the landmarks above the roofs. A fixed seed keeps the board the same on every visit.
// The board is not there at first: it forms where the hologram's points land (see build.ts).
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CircleGeometry, Color, DataTexture, DoubleSide, Group,
  InstancedMesh, LineBasicMaterial, LineDashedMaterial, LineSegments, Mesh, MeshBasicMaterial, MeshToonMaterial,
  NearestFilter, Object3D, PlaneGeometry, QuadraticBezierCurve3, RedFormat, ShadowMaterial, SphereGeometry, Vector2, Vector3,
} from "three";
import { buildFlat } from "../objects";
import { buildGround } from "./ground";
import { DAY, addWindows, buildRoads, buildTraffic, onStreet, streetPlan, type Area } from "./city";
import { themeTree } from "./theme";
import { buildParts } from "./parts";
import { buildSilk } from "./silk";
import { BUILD, makeBuildable } from "./build";
import { matsFor, type Models } from "./models";

export const BOARD_Y = -11;
/** the board's outline (x0..x1, z0..z1): wider than deep, like a board lying in a case */
export const BOARD: Area = { x0: -75, x1: 75, z0: -84, z1: 36 };
const W = BOARD.x1 - BOARD.x0, D = BOARD.z1 - BOARD.z0;
const CX = (BOARD.x0 + BOARD.x1) / 2, CZ = (BOARD.z0 + BOARD.z1) / 2;
const TOP = BOARD_Y + 0.3;              // ground level

/** a project's district: `href` when it has a page (the district can be opened), `stop` when the opening stops at it */
export interface District { slug: string; title: string; color: string; kind: string; x: number; z: number; href?: string; stop?: boolean }
export interface Landmarks {
  principles: { label: string; color: string }[];
  path: { label: string; color: string }[];
  core: string;
}
/** Where the story's landmarks sit (x, z): block centres sit between avenues at x = 6 + 12k and z = 12k. */
export const ZONES = {
  principles: [[-12, -30], [0, -30], [12, -30]] as [number, number][],
  busZ: -48,                               // the timeline avenue
  path: [-30, -18, -6, 6, 18, 30],         // where the streets that meet it end
  pathZ: -51.7,
  core: [0, -66] as [number, number],
};
/** The large parts' areas, which the streets go around (edges on street lines: x = 6 + 12k, z = 12k). */
export const AREAS: Record<string, Area> = {
  cpu: { x0: -42, x1: 42, z0: BOARD.z0, z1: -48 },      // the socket, its power stage and the milestones
  memory: { x0: 42, x1: 66, z0: BOARD.z0, z1: -48 },
  io: { x0: BOARD.x0, x1: -42, z0: BOARD.z0, z1: -72 },
  pcie: { x0: -66, x1: -6, z0: 12, z1: BOARD.z1 },
  chipset: { x0: 18, x1: 54, z0: 12, z1: BOARD.z1 },
  power: { x0: 66, x1: BOARD.x1, z0: -36, z1: -12 },
};

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
function ramp() {
  const t = new DataTexture(new Uint8Array([90, 170, 255]), 3, 1, RedFormat);
  t.minFilter = t.magFilter = NearestFilter;
  t.needsUpdate = true;
  return t;
}

interface Chip { x: number; z: number; w: number; d: number; h: number; ring?: string; obj?: string; slug?: string }
interface Trace { pts: Vector3[]; len: number[]; total: number }

export interface Board {
  group: Group;
  /** the districts' chips and objects, for picking with the pointer (those with a page) and for lighting up */
  picks: { slug: string; href?: string; target: Object3D; light(k: number): void }[];
  /** n positions along the wires all over the board, where the face's points land */
  sample(n: number): Float32Array;
  /** light the timeline avenue and its milestones up to milestone k (fractional) */
  setPath(k: number): void;
  /** brighten one processor (index) or none (-1) */
  setFocus(i: number, amount: number): void;
  /** keep the board's own shaders in step with the scene's fog */
  setFog(density: number): void;
  setFogColor(c: Color): void;
  /** how much the arcs of light show (0..1): they read from above, and only get in the way from low down */
  setArcs(k: number): void;
  /** the dark board or the light one (the projects' own objects and colours stay as they are) */
  setTheme(light: boolean): void;
  tick(dt: number, t: number): void;
}

export function buildBoard(districts: District[], marks: Landmarks, models: Models, opts: { lite?: boolean } = {}): Board {
  const lite = !!opts.lite;   // phones: fewer parts, same board
  const r = rng(20231001);
  const group = new Group();
  const toon = ramp();
  const silk = buildSilk();
  const streets = streetPlan(BOARD, TOP + 0.016, ZONES.busZ, Object.values(AREAS));

  // ---------- chips: landmarks first, then buildings in every block, clear of the streets ----------
  const chips: Chip[] = [];
  // the motherboard's own parts (capacitors, slots, the battery) claim ground too
  const claimed: { x: number; z: number; w: number; d: number }[] = [];
  const clear = (o: { x: number; z: number; w: number; d: number }, c: Chip, pad: number) =>
    Math.abs(o.x - c.x) > (o.w + c.w) / 2 + pad || Math.abs(o.z - c.z) > (o.d + c.d) / 2 + pad;
  const free = (c: Chip, pad: number) => chips.every((o) => clear(o, c, pad)) && claimed.every((o) => clear(o, c, pad));
  for (const d of districts) chips.push({ x: d.x, z: d.z, w: 4.6, d: 4.6, h: 0.9, ring: d.color, obj: d.kind, slug: d.slug });
  const hrefOf = new Map(districts.map((d) => [d.slug, d.href]));
  marks.principles.forEach((p, i) => { const [x, z] = ZONES.principles[i]; chips.push({ x, z, w: 5.6, d: 5.6, h: 1.5, ring: p.color }); });
  ZONES.path.forEach((x, i) => chips.push({ x, z: ZONES.pathZ, w: 2.6, d: 2.6, h: 0.9, ring: marks.path[i]?.color ?? "#ffffff" }));
  chips.push({ x: ZONES.core[0], z: ZONES.core[1], w: 9, d: 9, h: 1.1, ring: "#9fb4ff" });
  const landmarks = chips.length;
  // keep the core's silkscreen name clear of buildings
  claimed.push({ x: ZONES.core[0], z: ZONES.core[1] + 6.1, w: 11, d: 1.4 });
  const parts = buildParts({
    top: TOP, toon, r, lite, bounds: BOARD, models, silk: silk.add,
    claim: (x, z, w, d) => { claimed.push({ x, z, w, d }); },
    reserve: (x, z, w, d, pad = 0.3) => {
      if (x - w / 2 < BOARD.x0 + 1 || x + w / 2 > BOARD.x1 - 1 || z - d / 2 < BOARD.z0 + 1 || z + d / 2 > BOARD.z1 - 1) return false;
      if (onStreet(streets, x, z, w, d, 0.6) || !free({ x, z, w, d, h: 0 }, pad)) return false;
      claimed.push({ x, z, w, d });
      return true;
    },
  });
  // the large parts' areas keep their open ground: no buildings there
  const inArea = (c: Chip) => Object.values(AREAS).some((a) => c.x + c.w / 2 > a.x0 && c.x - c.w / 2 < a.x1 && c.z + c.d / 2 > a.z0 && c.z - c.d / 2 < a.z1);
  let tries = 0;
  while (chips.length < landmarks + (lite ? 160 : 340) && tries++ < 40000) {
    const big = r() < 0.24;
    const c: Chip = {
      x: Math.round((BOARD.x0 + 2 + r() * (W - 4)) * 2) / 2, z: Math.round((BOARD.z0 + 2 + r() * (D - 4)) * 2) / 2,
      w: big ? 2 + r() * 2.8 : 0.8 + r() * 1.4, d: big ? 2 + r() * 2.8 : 0.6 + r() * 1.2, h: 0,
    };
    // chips, not towers: mostly low, a few taller ones
    c.h = big ? 0.5 + r() * (r() < 0.12 ? 2.6 : 1.4) : 0.2 + r() * 0.5;
    if (!inArea(c) && !onStreet(streets, c.x, c.z, c.w, c.d) && free(c, 1.0)) chips.push(c);
  }
  parts.finish();
  group.add(parts.group);

  // ---------- the ground, the shadow catcher, and the silkscreen ----------
  const ground = buildGround(TOP, new Vector2(CX, CZ), new Vector2(W / 2, D / 2));
  group.add(ground.mesh);
  const shadeMat = new ShadowMaterial({ opacity: 0.55 });
  const shade = new Mesh(new PlaneGeometry(W, D), shadeMat);
  shade.rotation.x = -Math.PI / 2;
  shade.position.set(CX, TOP + 0.008, CZ);
  shade.receiveShadow = true;
  shade.userData.buildGlow = 0;
  group.add(shade);
  const dashed = new LineDashedMaterial({ color: "#bcc6ea", dashSize: 0.35, gapSize: 0.28, transparent: true, opacity: 0.35 });
  const yardPos: number[] = [], yardLen: number[] = [];
  const yard = (x: number, z: number, half: number, text: string, size: number) => {
    // the four sides, the dashes running on from one to the next
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b], i, c) => {
      const [a2, b2] = c[(i + 1) % 4];
      yardPos.push(x + a * half, TOP + 0.02, z + b * half, x + a2 * half, TOP + 0.02, z + b2 * half);
      yardLen.push(i * half * 2, (i + 1) * half * 2);
    });
    silk.add(text, size, x, TOP + 0.022, z + half + size * 0.9);
  };
  districts.forEach((d, i) => yard(d.x, d.z, 3.1, `U${i + 1}  ${d.title.toUpperCase()}`, 0.62));
  marks.principles.forEach((p, i) => yard(ZONES.principles[i][0], ZONES.principles[i][1], 3.7, `CPU${i}  ${p.label.toUpperCase()}`, 0.55));
  ZONES.path.forEach((x, i) => silk.add((marks.path[i]?.label ?? "").toUpperCase(), 0.5, x, TOP + 0.022, ZONES.pathZ + 2.2));
  yard(ZONES.core[0], ZONES.core[1], 5.4, marks.core.toUpperCase(), 0.8);
  const yards = new BufferGeometry();
  yards.setAttribute("position", new BufferAttribute(new Float32Array(yardPos), 3));
  yards.setAttribute("lineDistance", new BufferAttribute(new Float32Array(yardLen), 1));
  group.add(new LineSegments(yards, dashed), silk.mesh());

  // ---------- streets and the light that runs along them ----------
  const roads = buildRoads(streets);
  group.add(roads.mesh);
  const traffic = buildTraffic(streets, lite ? 90 : 220, r);
  group.add(traffic.mesh);

  // ---------- buildings (one instanced draw per kind), pins, landmark rings and objects ----------
  // three kinds, modelled (see models.ts), by height: low chips with a parapet round the roof, stepped blocks,
  // and tiered towers for the few tallest; the landmarks are chips, their rings on the parapet
  const body = new MeshToonMaterial({ color: "#161c2c", gradientMap: toon });
  addWindows(body, TOP);
  const bodyTop = new MeshToonMaterial({ color: "#222a3f", gradientMap: toon });
  const trim = new MeshToonMaterial({ color: "#3b4873", gradientMap: toon });
  const box = new BoxGeometry(1, 1, 1);
  const kindOf = (c: Chip) => (c.ring || c.h < 0.75 ? "bld_chip" : c.h < 1.5 ? "bld_setback" : "bld_tower");
  const bodies = new Map(["bld_chip", "bld_setback", "bld_tower"].map((k) => {
    const m = models.get(k)!;
    const mesh = new InstancedMesh(m.geo, matsFor(m, { body, roof: bodyTop, trim }), chips.filter((c) => kindOf(c) === k).length);
    mesh.castShadow = mesh.receiveShadow = true;
    return [k, { mesh, n: 0 }];
  }));
  const tmp = new Object3D();
  const pins: [number, number, number, number][] = [];
  const pinOuts: Vector3[] = [];
  // the landmarks' rings, in their own colours, each as bright as asked (see lightRing), and the roof inside them
  const ringed = chips.filter((c) => c.ring);
  const rings = new InstancedMesh(box, new MeshBasicMaterial({ toneMapped: false }), ringed.length);
  const ringCol = ringed.map((c) => new Color(c.ring)), ringK = ringed.map(() => 0), roofs = new InstancedMesh(box, bodyTop, ringed.length);
  const lightRing = (i: number, k: number) => {
    if (ringK[i] === k) return;
    ringK[i] = k;
    rings.setColorAt(i, tint.copy(ringCol[i]).multiplyScalar(k));
    rings.instanceColor!.needsUpdate = true;
  };
  const tint = new Color();
  ringed.forEach((c, i) => {
    tmp.position.set(c.x, TOP + c.h + 0.02, c.z); tmp.scale.set(c.w * 0.86, 0.04, c.d * 0.86); tmp.updateMatrix();
    rings.setMatrixAt(i, tmp.matrix);
    tmp.position.y += 0.02; tmp.scale.set(c.w * 0.78, 0.06, c.d * 0.78); tmp.updateMatrix();
    roofs.setMatrixAt(i, tmp.matrix);
    lightRing(i, 1);
  });
  // (their colours are the projects' and the principles': they stay in both themes)
  rings.userData.keepTheme = true;
  group.add(rings, roofs);
  const objs: Object3D[] = [];
  const picks: Board["picks"] = [];
  chips.forEach((c) => {
    tmp.position.set(c.x, TOP + c.h / 2, c.z); tmp.scale.set(c.w, c.h, c.d); tmp.updateMatrix();
    const b = bodies.get(kindOf(c))!;
    b.mesh.setMatrixAt(b.n++, tmp.matrix);
    const along = c.w >= c.d, len = along ? c.w : c.d;
    const n = Math.max(2, Math.floor(len / 0.45));
    for (let i = 0; i < n; i++) {
      const f = -len / 2 + (i + 0.5) * (len / n);
      for (const s of [-1, 1]) {
        const off = (along ? c.d : c.w) / 2 + 0.12;
        const px = along ? c.x + f : c.x + s * off, pz = along ? c.z + s * off : c.z + f;
        pins.push([px, pz, along ? 0.14 : 0.26, along ? 0.26 : 0.14]);
        if (r() < 0.22 || c.ring) pinOuts.push(new Vector3(px + (along ? 0 : s * 0.2), TOP + 0.012, pz + (along ? s * 0.2 : 0)));
      }
    }
    if (c.slug) {
      // an invisible box over the whole district makes it easy to point at
      const hit = new Mesh(new BoxGeometry(c.w + 1, 4, c.d + 1), new MeshBasicMaterial({ visible: false })), ring = ringed.indexOf(c);
      hit.position.set(c.x, TOP + 2, c.z);
      group.add(hit);
      picks.push({ slug: c.slug, href: hrefOf.get(c.slug), target: hit, light: (k) => lightRing(ring, k) });
    }
    if (c.obj) {
      const obj = buildFlat(c.obj, c.ring!);
      obj.scale.multiplyScalar(1.25);
      obj.position.set(c.x, TOP + c.h + 1.5, c.z);
      obj.userData.home = obj.position.clone();
      obj.userData.keepTheme = true;
      obj.userData.spin = r() * 6;
      group.add(obj);
      objs.push(obj);
    }
  });
  for (const b of bodies.values()) group.add(b.mesh);
  const pinMesh = new InstancedMesh(box, new MeshToonMaterial({ color: "#4a5470", gradientMap: toon }), pins.length);
  pins.forEach(([x, z, w, d], i) => { tmp.position.set(x, TOP + 0.05, z); tmp.scale.set(w, 0.1, d); tmp.updateMatrix(); pinMesh.setMatrixAt(i, tmp.matrix); });
  group.add(pinMesh);

  // heat-sink fins on the three processors
  const fins = new InstancedMesh(box, new MeshToonMaterial({ color: "#2c3550", gradientMap: toon }), 3 * 9);
  ZONES.principles.forEach(([x, z], p) => {
    for (let i = 0; i < 9; i++) { tmp.position.set(x - 2 + i * 0.5, TOP + 1.5 + 0.55, z); tmp.scale.set(0.12, 1.1, 3.4); tmp.updateMatrix(); fins.setMatrixAt(p * 9 + i, tmp.matrix); }
  });
  fins.castShadow = true;
  group.add(fins);

  // ---------- wires: each block is wired inside, so copper never crosses an avenue ----------
  const traces: Trace[] = [];
  const addTrace = (pts: Vector3[]) => {
    const len = [0];
    for (let k = 1; k < pts.length; k++) len.push(len[k - 1] + pts[k].distanceTo(pts[k - 1]));
    traces.push({ pts, len, total: len[len.length - 1] });
  };
  const route = (a: Vector3, b: Vector3) => {
    const dx = b.x - a.x, dz = b.z - a.z;
    const ch = Math.min(Math.abs(dx), Math.abs(dz), 1.2) * (r() < 0.5 ? 1 : 0.6);
    const pts = [a.clone()];
    if (r() < 0.5) pts.push(new Vector3(b.x - Math.sign(dx) * ch, a.y, a.z), new Vector3(b.x, a.y, a.z + Math.sign(dz) * ch));
    else pts.push(new Vector3(a.x, a.y, b.z - Math.sign(dz) * ch), new Vector3(a.x + Math.sign(dx) * ch, a.y, b.z));
    pts.push(b.clone());
    addTrace(pts);
  };
  const blockOf = (p: Vector3) => `${Math.floor((p.x - 6) / 12)},${Math.floor(p.z / 12)}`;
  const blocks = new Map<string, Vector3[]>();
  for (const p of pinOuts) { const k = blockOf(p); (blocks.get(k) ?? blocks.set(k, []).get(k)!).push(p); }
  const blockList = [...blocks.values()].filter((b) => b.length > 1);
  for (let i = 0; i < (lite ? 520 : 1100); i++) {
    const list = blockList[Math.floor(r() * blockList.length)];
    const a = list[Math.floor(r() * list.length)], b = list[Math.floor(r() * list.length)];
    if (a.distanceTo(b) < 2) continue;
    route(a, b);
  }
  // short wires from the timeline avenue's curb to each milestone
  const by = TOP + 0.014;
  ZONES.path.forEach((x) => addTrace([new Vector3(x, by, ZONES.busZ - 1.15), new Vector3(x, by, ZONES.pathZ + 1.3)]));

  const pos: number[] = [], col: number[] = [];
  const base = new Color("#2b48b8"), hot = new Color("#4d72ff");
  for (const t of traces) {
    const w = 0.05 + r() * 0.04;
    const c = r() < 0.3 ? hot : base;
    for (let k = 1; k < t.pts.length; k++) {
      const p = t.pts[k - 1], q = t.pts[k];
      const dir = new Vector3().subVectors(q, p).normalize();
      const n = new Vector3(-dir.z, 0, dir.x).multiplyScalar(w), ext = dir.clone().multiplyScalar(w);
      const a0 = p.clone().sub(ext).add(n), a1 = p.clone().sub(ext).sub(n), b0 = q.clone().add(ext).add(n), b1 = q.clone().add(ext).sub(n);
      for (const v of [a0, a1, b0, a1, b1, b0]) { pos.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b); }
    }
  }
  const tg = new BufferGeometry();
  tg.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  tg.setAttribute("color", new BufferAttribute(new Float32Array(col), 3));
  const traceMesh = new Mesh(tg, new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }));
  traceMesh.receiveShadow = true;
  group.add(traceMesh);
  // (flat discs, just over the copper)
  const vias = new InstancedMesh(new CircleGeometry(0.11, 10).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: "#5b78ff" }), traces.length * 2);
  tmp.scale.setScalar(1);
  traces.forEach((t, i) => [t.pts[0], t.pts[t.pts.length - 1]].forEach((p, j) => { tmp.position.set(p.x, p.y + 0.012, p.z); tmp.updateMatrix(); vias.setMatrixAt(i * 2 + j, tmp.matrix); }));
  group.add(vias);

  // ---------- arcs of light between the landmarks: B(t) = (1-t)²P0 + 2(1-t)t·P1 + t²P2 ----------
  const anchors: Vector3[] = [
    ...districts.map((d) => new Vector3(d.x, TOP + 1, d.z)),
    ...ZONES.principles.map(([x, z]) => new Vector3(x, TOP + 1.6, z)),
    ...ZONES.path.map((x) => new Vector3(x, TOP + 1, ZONES.pathZ)),
  ];
  const nd = districts.length, np = ZONES.principles.length, nb = ZONES.path.length;
  const pairs: [number, number][] = [];
  for (let i = 0; i < nd; i++) pairs.push([i, nd + (i % np)]);
  for (let i = 0; i < np; i++) pairs.push([nd + i, nd + np + Math.min(nb - 1, i * 2 + 1)]);
  // nothing lands on the core: the face rebuilds there, close to the camera
  pairs.push([nd + np, nd + np + nb - 1]);
  const curves = pairs.map(([a, b], k) => {
    const A = anchors[a], Bp = anchors[b];
    const mid = A.clone().lerp(Bp, 0.5); mid.y += 5 + A.distanceTo(Bp) * 0.28;
    // and a little to one side, alternately: an arc standing straight up would be seen edge-on from a camera
    // in its plane (the board's centre line), as a hard vertical line across the screen
    const side = new Vector3(-(Bp.z - A.z), 0, Bp.x - A.x).normalize().multiplyScalar(A.distanceTo(Bp) * 0.22 * (k % 2 ? 1 : -1));
    mid.add(side);
    return new QuadraticBezierCurve3(A, mid, Bp);
  });
  const arcMat = new LineBasicMaterial({ color: "#7f9aff", transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false });
  let arcBase = 0.5, arcK = 1;
  const arcs = new LineSegments(new BufferGeometry().setFromPoints(curves.flatMap((c) => {
    const p = c.getPoints(64);
    return p.slice(1).flatMap((q, i) => [p[i], q]);
  })), arcMat);
  group.add(arcs);
  const NA = curves.length * 4;
  const arcDots = new InstancedMesh(new SphereGeometry(0.06, 6, 4), new MeshBasicMaterial({ color: "#cfdcff", toneMapped: false }), NA);
  const ad = Array.from({ length: NA }, (_, i) => ({ c: i % curves.length, t: r(), v: 0.08 + r() * 0.08 }));
  group.add(arcDots);

  // ---------- packets on the wires ----------
  const N = lite ? 200 : 420;
  const packets = new InstancedMesh(new SphereGeometry(0.07, 6, 4), new MeshBasicMaterial({ color: "#cfe0ff", toneMapped: false }), N);
  const pk = Array.from({ length: N }, () => ({ tr: Math.floor(r() * traces.length), t: r(), v: 1.2 + r() * 2.2, dir: r() < 0.5 ? 1 : -1 }));
  // (they only move: each frame writes their places straight into the matrices)
  for (let i = 0; i < N; i++) packets.setMatrixAt(i, tmp.matrix.identity());
  packets.frustumCulled = arcDots.frustumCulled = false;
  group.add(packets);
  const at = (tr: Trace, u: number, out: Vector3) => {
    const s = u * tr.total;
    let k = 1;
    while (k < tr.len.length - 1 && tr.len[k] < s) k++;
    const f = (s - tr.len[k - 1]) / (tr.len[k] - tr.len[k - 1] || 1);
    return out.lerpVectors(tr.pts[k - 1], tr.pts[k], f);
  };
  const v = new Vector3();

  // the board forms behind the hologram's points: every material follows the same front
  BUILD.uBuildY.value = TOP;
  makeBuildable(group);

  // nothing on the board moves but the projects' objects: the rest is placed once
  group.updateMatrixWorld(true);
  group.traverse((o) => { o.matrixAutoUpdate = objs.includes(o); });

  // the rings' order: districts first, then processors, then milestones, then the core
  return {
    group,
    picks,
    sample(n) {
      const out = new Float32Array(n * 3);
      // running totals of the wires' lengths, to pick a point along all of them with a binary search
      const cum = new Float64Array(traces.length);
      traces.forEach((t, k) => { cum[k] = (k ? cum[k - 1] : 0) + t.total; });
      const total = cum[cum.length - 1];
      for (let i = 0; i < n; i++) {
        // denser towards the centre (fewer points the further out), so the front moves out at an even pace
        do {
          const s = r() * total;
          let lo = 0, hi = traces.length - 1;
          while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < s) lo = mid + 1; else hi = mid; }
          at(traces[lo], (s - (lo ? cum[lo - 1] : 0)) / traces[lo].total, v);
        } while (r() > 9 / Math.max(9, Math.abs(v.x), Math.abs(v.z)));
        out[i * 3] = v.x + (r() - 0.5) * 0.04; out[i * 3 + 1] = v.y + 0.02; out[i * 3 + 2] = v.z + (r() - 0.5) * 0.04;
      }
      return out;
    },
    setPath(k) {
      ZONES.path.forEach((_, i) => {
        const on = Math.min(1, Math.max(0, k - i));
        lightRing(nd + np + i, 0.18 + on * 1.4);
      });
      // the avenue's curbs light up to the last milestone reached
      const first = ZONES.path[0] - 8, last = ZONES.path[ZONES.path.length - 1];
      roads.uniforms.uBusX.value = k <= 0 ? -999 : first + (last + 8 - first) * Math.min(1, k / ZONES.path.length);
    },
    setFog(density) { ground.uniforms.uFog.value = density; roads.uniforms.uFog.value = density; },
    setFogColor(c) { ground.uniforms.uFogColor.value.copy(c); roads.uniforms.uFogColor.value.copy(c); },
    setTheme(light) {
      themeTree(group, light);
      ground.setTheme(light);
      roads.setTheme(light);
      traffic.setTheme(light);
      DAY.value = light ? 1 : 0;
      // shadows on a pale board are a soft grey, not a black
      shadeMat.opacity = light ? 0.3 : 0.55;
      arcBase = light ? 0.75 : 0.5;
      arcMat.opacity = arcBase * arcK;
    },
    setArcs(k) {
      arcK = k;
      arcMat.opacity = arcBase * k;
      const on = k > 0.01;
      arcDots.visible = arcs.visible = on;
    },
    setFocus(i, amount) {
      ZONES.principles.forEach((_, j) => lightRing(nd + j, j === i ? 1 + amount * 1.2 : 1));
    },
    tick(dt, t) {
      traffic.tick(dt);
      const at4 = packets.instanceMatrix.array;
      for (let i = 0; i < N; i++) {
        const p = pk[i], tr = traces[p.tr];
        p.t += (p.dir * p.v * dt) / tr.total;
        if (p.t > 1 || p.t < 0) { p.tr = Math.floor(r() * traces.length); p.t = p.dir > 0 ? 0 : 1; }
        at(traces[p.tr], p.t, v);
        at4[i * 16 + 12] = v.x; at4[i * 16 + 13] = v.y + 0.05; at4[i * 16 + 14] = v.z;
      }
      packets.instanceMatrix.needsUpdate = true;
      // (the arcs show only from above)
      if (arcDots.visible) for (let i = 0; i < NA; i++) {
        const a = ad[i];
        a.t = (a.t + a.v * dt) % 1;
        curves[a.c].getPoint(a.t, v);
        tmp.position.copy(v); tmp.scale.setScalar(0.5 + Math.sin(a.t * Math.PI) * 0.5); tmp.updateMatrix();
        arcDots.setMatrixAt(i, tmp.matrix);
      }
      arcDots.instanceMatrix.needsUpdate = arcDots.visible;
      for (const o of objs) {
        o.rotation.y = t * 0.4 + o.userData.spin;
        o.position.y = o.userData.home.y + Math.sin(t * 1.1 + o.userData.spin) * 0.15;
      }
    },
  };
}
