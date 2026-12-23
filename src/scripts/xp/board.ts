// A generic motherboard, seen as a city. From above it is one board with a plated edge, standing like an ATX board
// on the floor of the case: the CPU socket with its power stage, four memory slots, the rear I/O, expansion slots,
// the chipset, M.2, power and SATA connectors. Lower down, the same board reads as a quiet city: a straight avenue
// runs from the front edge up to the processor, with the projects' lots on both sides, and its chips are low
// buildings with a few lit windows. The story's landmarks: one district per project, three processors (how I work),
// the timeline's milestones, and the CPU itself, where the face comes back together. Every wire runs in a bundle of
// parallel ones and none crosses another; each project has its own way to the processor, which lights up when the
// camera stops there. Where everything goes is in plan.ts; this only draws it.
// The board is not there at first: it forms where the hologram's points land (see build.ts).
import {
  BoxGeometry, BufferAttribute, BufferGeometry, CircleGeometry, Color, DataTexture, DoubleSide, Group, InstancedMesh, LineDashedMaterial,
  LineSegments, MathUtils, Matrix4, Mesh, MeshBasicMaterial, MeshToonMaterial, NearestFilter, Object3D, PlaneGeometry, RedFormat, ShadowMaterial, SphereGeometry,
  Vector2, Vector3,
} from "three";
import { buildFlat } from "../objects";
import { buildGround, softShade } from "./ground";
import { DAY, addWindows, buildRoads, buildTraffic, streetSegs } from "./city";
import { BOARD, CORE, LOT, MILESTONE, PRINCIPLE, STREETS, ZONES, planCity, type Building } from "./plan";
import { slots } from "../../data/slots";
import { lightOf, themeTree } from "./theme";
import { buildParts } from "./parts";
import { buildSilk } from "./silk";
import { FAR_LINE, HORIZON_LINE, LINE, outlined } from "./outline";
import { BUILD, makeBuildable } from "./build";
import { matsFor, type Models } from "./models";

export const BOARD_Y = -11;
const W = BOARD.x1 - BOARD.x0, D = BOARD.z1 - BOARD.z0;
const CX = (BOARD.x0 + BOARD.x1) / 2, CZ = (BOARD.z0 + BOARD.z1) / 2;
const TOP = BOARD_Y + 0.3;              // ground level
/** how far before a project, along the avenue, the camera stops to look at it */
export const STAND = 11;

/** a project's district: `href` when it has a page (the district can be opened), `stop` when the opening stops at it */
export interface District { slug: string; title: string; color: string; kind: string; x: number; z: number; href?: string; stop?: boolean }
export interface Landmarks {
  principles: { label: string; color: string }[];
  path: { label: string; color: string }[];
  core: string;
}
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

interface Chip extends Building { ring?: string; obj?: string; slug?: string }
interface Trace { pts: Vector3[]; len: number[]; total: number; slug?: string }

export interface Board {
  group: Group;
  /** the districts' chips and objects, for picking with the pointer (those with a page) */
  picks: { slug: string; href?: string; target: Object3D }[];
  /** n positions along the wires all over the board, where the face's points land */
  sample(n: number): Float32Array;
  /** light the timeline avenue and its milestones up to milestone k (fractional) */
  setPath(k: number): void;
  /** brighten one processor (index) or none (-1) */
  setFocus(i: number, amount: number): void;
  /** keep the board's own shaders in step with the scene's fog */
  setFog(density: number): void;
  setFogColor(c: Color): void;
  /** how brightly a district shows (1: as it is): its ring, and on the dark board its object too */
  light(slug: string, k: number): void;
  /** the projects' objects as the camera goes up: larger, and leaning back to face it, so they still read from there */
  setAloft(size: number, tilt: number): void;
  /** turn a project's object from the avenue, where it looks by itself, to `eye` (`k`: how far, 0..1) */
  face(slug: string, eye: Vector3, k: number): void;
  /** the opening's last view (0..1): the lots still empty are outlined in light, and each project's way to the
   *  processor is drawn broad enough to be seen from up there; `beat`: a slow pulse */
  setFinale(k: number, beat: number): void;
  /** light a project's way to the processor (0..1) */
  setRoute(slug: string, k: number): void;
  /** the dark board or the light one (the projects' own objects and colours stay as they are) */
  setTheme(light: boolean): void;
  tick(dt: number, t: number): void;
}

export function buildBoard(districts: District[], marks: Landmarks, models: Models, opts: { lite?: boolean; quiet?: string } = {}): Board {
  const lite = !!opts.lite;   // phones: fewer parts, same board
  // (`quiet`: a project whose name is not printed on the board, because the page over it already says it large)
  const r = rng(20231001);
  const group = new Group();
  const toon = ramp();
  const silk = buildSilk();
  const streets = streetSegs(TOP + 0.016);
  const plan = planCity(districts, slots);

  // ---------- chips: the landmarks first, then the blocks' buildings ----------
  const hrefOf = new Map(districts.map((d) => [d.slug, d.href]));
  const square = (x: number, z: number, size: number, h: number): Building => ({ x, z, w: size, d: size, h });
  const chips: Chip[] = [
    ...districts.map((d) => ({ ...square(d.x, d.z, LOT, 0.9), ring: d.color, obj: d.kind, slug: d.slug })),
    ...marks.principles.map((p, i) => ({ ...square(...ZONES.principles[i], PRINCIPLE, 1.5), ring: p.color })),
    ...ZONES.path.map((x, i) => ({ ...square(x, ZONES.pathZ, MILESTONE, 0.9), ring: marks.path[i]?.color ?? "#ffffff" })),
    { ...square(...ZONES.core, CORE, 1.1), ring: "#9fb4ff" },
    ...plan.buildings,
  ];
  group.add(buildParts({ top: TOP, toon, models, silk: silk.add, caps: plan.caps, smd: plan.smd }));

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
    if (text) silk.add(text, size, x, TOP + 0.022, z + half + size * 0.9);
  };
  districts.forEach((d, i) => yard(d.x, d.z, 3.1, d.slug === opts.quiet ? "" : `U${i + 1}  ${d.title.toUpperCase()}`, 0.62));
  marks.principles.forEach((p, i) => yard(ZONES.principles[i][0], ZONES.principles[i][1], 3.5, `CPU${i}  ${p.label.toUpperCase()}`, 0.55));
  ZONES.path.forEach((x, i) => silk.add((marks.path[i]?.label ?? "").toUpperCase(), 0.5, x, TOP + 0.022, ZONES.pathZ + 1.85));
  yard(ZONES.core[0], ZONES.core[1], 5.4, marks.core.toUpperCase(), 0.8);
  // the lots still empty: a project's outline and an empty socket, waiting for the next one
  plan.vacant.forEach(([x, z]) => yard(x, z, 3.1, "", 0.62));
  const yards = new BufferGeometry();
  yards.setAttribute("position", new BufferAttribute(new Float32Array(yardPos), 3));
  yards.setAttribute("lineDistance", new BufferAttribute(new Float32Array(yardLen), 1));
  group.add(new LineSegments(yards, dashed), silk.mesh());
  // round each empty lot, broad dashes of light that come up at the end of the opening (see setFinale)
  const vacantMat = new MeshBasicMaterial({ color: "#a9c4ff", transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
  const dashes: [number, number, number, number][] = [];
  for (const [x, z] of plan.vacant) for (const s of [-1, 1]) for (let i = 0; i < 5; i++) dashes.push([x + (i - 2) * 1.4, z + s * 3.1, 0.95, 0.6], [x + s * 3.1, z + (i - 2) * 1.4, 0.6, 0.95]);
  const vacancy = new InstancedMesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), vacantMat, dashes.length);
  dashes.forEach(([x, z, w, d], i) => vacancy.setMatrixAt(i, new Matrix4().makeScale(w, 1, d).setPosition(x, TOP + 0.03, z)));
  vacancy.userData.keepTheme = true;
  vacancy.visible = false;
  group.add(vacancy);

  // ---------- streets and the light that runs along them ----------
  const roads = buildRoads(streets);
  group.add(roads.mesh);
  const traffic = buildTraffic(streets, lite ? 60 : 130, r);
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
  // the landmarks' rings, in their own colours, each as bright as asked (see lightRing), and the roof inside them
  const ringed = chips.filter((c) => c.ring);
  const rings = new InstancedMesh(box, new MeshBasicMaterial({ toneMapped: false }), ringed.length);
  const ringCol = ringed.map((c) => new Color(c.ring)), ringK = ringed.map(() => 0), roofs = new InstancedMesh(box, new MeshToonMaterial({ color: "#222a3f", gradientMap: toon }), ringed.length);
  const lightRing = (i: number, k: number) => {
    if (ringK[i] === k) return;
    ringK[i] = k;
    // (one that goes quiet darkens at night; by day it pales, or it would draw the eye instead)
    if (DAY.value && k < 1) tint.copy(PALE).lerp(ringCol[i], k); else tint.copy(ringCol[i]).multiplyScalar(k);
    rings.setColorAt(i, tint);
    rings.instanceColor!.needsUpdate = true;
  };
  const tint = new Color();
  // (the three processors are quiet hardware until the story comes to them)
  const PALE = new Color("#a9b5d2");
  const restOf = (i: number) => (i >= districts.length && i < districts.length + ZONES.principles.length ? 0.1 : 1);
  ringed.forEach((c, i) => {
    tmp.position.set(c.x, TOP + c.h + 0.02, c.z); tmp.scale.set(c.w * 0.86, 0.04, c.d * 0.86); tmp.updateMatrix();
    rings.setMatrixAt(i, tmp.matrix);
    tmp.position.y += 0.02; tmp.scale.set(c.w * 0.78, 0.06, c.d * 0.78); tmp.updateMatrix();
    roofs.setMatrixAt(i, tmp.matrix);
    lightRing(i, restOf(i));
  });
  // (their colours are the projects' and the principles': they stay in both themes)
  rings.userData.keepTheme = true;
  group.add(rings, roofs);
  const objs: Object3D[] = [], OBJ = 1.25;
  let objK = 1, lean = 0;
  const picks: Board["picks"] = [];
  const lit = new Map<string, (k: number) => void>();
  // the empty lots' sockets: a low frame round a field of contacts, and the pins of a chip that is not there yet
  const frames: [number, number, number, number][] = [], F = LOT / 2;
  for (const [x, z] of plan.vacant) for (const s of [-1, 1]) frames.push([x, z + s * (F - 0.2), LOT, 0.4], [x + s * (F - 0.2), z, 0.4, LOT - 0.8]);
  const frame = new InstancedMesh(box, trim, frames.length);
  frames.forEach(([x, z, w, d], i) => { tmp.position.set(x, TOP + 0.16, z); tmp.scale.set(w, 0.32, d); tmp.updateMatrix(); frame.setMatrixAt(i, tmp.matrix); });
  frame.castShadow = frame.receiveShadow = true;
  group.add(frame, outlined(frame));
  for (const [x, z] of plan.vacant) for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) if (Math.max(Math.abs(i - 3.5), Math.abs(j - 3.5)) > 1.5) pins.push([x + (i - 3.5) * 0.45, z + (j - 3.5) * 0.45, 0.18, 0.18]);
  for (const [x, z] of plan.vacant) for (let i = 0; i < 10; i++) for (const s of [-1, 1]) pins.push([x - LOT / 2 + (i + 0.5) * (LOT / 10), z + s * (LOT / 2 + 0.12), 0.14, 0.26]);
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
      }
    }
    if (c.slug) {
      // an invisible box over the whole district makes it easy to point at
      const hit = new Mesh(new BoxGeometry(c.w + 1, 4, c.d + 1), new MeshBasicMaterial({ visible: false }));
      hit.position.set(c.x, TOP + 2, c.z);
      group.add(hit);
      picks.push({ slug: c.slug, href: hrefOf.get(c.slug), target: hit });
    }
    if (c.obj) {
      const obj = buildFlat(c.obj, c.ring!);
      // (on its own page the camera looks down on it: a little smaller and higher, or its foot would touch the roof's edge)
      const own = c.slug === opts.quiet;
      obj.userData.size = own ? OBJ * 0.88 : OBJ;
      obj.position.set(c.x, TOP + c.h + (own ? 2.4 : 2.15), c.z);
      obj.rotation.order = "YXZ";
      obj.userData.home = obj.position.clone();
      obj.userData.keepTheme = true;
      // it faces the camera where it stops for it, on the avenue (see experience.ts)
      obj.rotation.y = obj.userData.turn = Math.atan2(-c.x, STAND);
      obj.userData.phase = r() * 6;
      obj.userData.slug = c.slug;
      group.add(obj);
      objs.push(obj);
      const solid = (obj.children[0] as Mesh<BufferGeometry, MeshToonMaterial>).material, ring = ringed.indexOf(c);
      // (its line is its own: it fades with it)
      const line = obj.children[1] as Mesh<BufferGeometry, MeshBasicMaterial>, ink = line.material.color.clone();
      line.material = line.material.clone();
      const rim = obj.children[2] as Mesh<BufferGeometry, MeshBasicMaterial>, pearl = rim.material.color.clone();
      if (c.slug) lit.set(c.slug, (k) => {
        const on = Math.min(1, k), pale = DAY.value ? 1 - on : 0;
        lightRing(ring, k);
        solid.color.setScalar(on);
        rim.material.color.copy(pearl).multiplyScalar(on);
        solid.emissive.copy(PALE).multiplyScalar(pale * 0.8);
        line.material.color.copy(ink).lerp(PALE, pale * 0.8);
      });
    }
  });
  for (const [kind, { mesh }] of bodies) group.add(mesh, outlined(mesh, 0.055, kind === "bld_chip" ? { as: box } : { rise: -0.12 }));
  // a soft dark foot round every chip, so it stands on the board (the sun's shadow falls on one side only)
  const footMat = new MeshBasicMaterial({ color: "#050814", map: softShade(), transparent: true, opacity: 0.6, depthWrite: false });
  const feet = new InstancedMesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), footMat, chips.length);
  chips.forEach((c, i) => { tmp.position.set(c.x, TOP + 0.005, c.z); tmp.scale.set(c.w * 1.18 + 0.7, 1, c.d * 1.18 + 0.7); tmp.updateMatrix(); feet.setMatrixAt(i, tmp.matrix); });
  feet.userData.keepTheme = true;
  feet.userData.buildGlow = 0;
  group.add(feet);
  // and on each project's roof, right under its object, a flat round one: the object floats over it
  const under = new InstancedMesh(new CircleGeometry(1, 32).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: "#050814", transparent: true, opacity: 0.24, depthWrite: false }), objs.length);
  objs.forEach((o, i) => { tmp.position.set(o.position.x, TOP + 0.99, o.position.z); tmp.scale.set(0.95, 1, 0.62); tmp.updateMatrix(); under.setMatrixAt(i, tmp.matrix); });
  under.userData.keepTheme = true;
  group.add(under);
  const pinMesh = new InstancedMesh(box, new MeshToonMaterial({ color: "#4a5470", gradientMap: toon }), pins.length);
  pins.forEach(([x, z, w, d], i) => { tmp.position.set(x, TOP + 0.05, z); tmp.scale.set(w, 0.1, d); tmp.updateMatrix(); pinMesh.setMatrixAt(i, tmp.matrix); });
  group.add(pinMesh);

  // heat-sink fins on the three processors
  const fins = new InstancedMesh(box, new MeshToonMaterial({ color: "#2c3550", gradientMap: toon }), 3 * 9);
  ZONES.principles.forEach(([x, z], p) => {
    for (let i = 0; i < 9; i++) { tmp.position.set(x - 2 + i * 0.5, TOP + 1.5 + 0.55, z); tmp.scale.set(0.12, 1.1, 3.4); tmp.updateMatrix(); fins.setMatrixAt(p * 9 + i, tmp.matrix); }
  });
  fins.castShadow = true;
  group.add(fins, outlined(fins, 0.05));

  // ---------- wires ----------
  const traces: Trace[] = plan.wires.map(({ pts: xz, slug }) => {
    const pts = xz.map(([x, z]) => new Vector3(x, TOP + 0.012, z)), len = [0];
    for (let k = 1; k < pts.length; k++) len.push(len[k - 1] + pts[k].distanceTo(pts[k - 1]));
    return { pts, len, total: len[len.length - 1], slug };
  });
  /** flat copper along the wires, in one mesh */
  const copper = (list: Trace[], mat: MeshBasicMaterial, w = 0.05) => {
    const pos: number[] = [];
    for (const t of list) for (let k = 1; k < t.pts.length; k++) {
      const p = t.pts[k - 1], q = t.pts[k];
      const dir = new Vector3().subVectors(q, p).normalize();
      const n = new Vector3(-dir.z, 0, dir.x).multiplyScalar(w), ext = dir.clone().multiplyScalar(w * 0.6);
      const a0 = p.clone().sub(ext).add(n), a1 = p.clone().sub(ext).sub(n), b0 = q.clone().add(ext).add(n), b1 = q.clone().add(ext).sub(n);
      for (const v of [a0, a1, b0, a1, b1, b0]) pos.push(v.x, v.y, v.z);
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
    return new Mesh(g, mat);
  };
  const COPPER = new Color("#2a47b4"), copperNow = COPPER.clone();
  group.add(copper(traces.filter((t) => !t.slug), new MeshBasicMaterial({ color: COPPER, side: DoubleSide })));
  // each project's way to the processor is a mesh of its own, for it takes the project's colour when it lights up
  const routes = new Map(districts.map((d) => {
    // (a pale colour is drawn darker, or it would flare: all the ways glow alike)
    const tone = new Color(d.color), glow = Math.min(1, 0.3 / (0.2126 * tone.r + 0.7152 * tone.g + 0.0722 * tone.b));
    const mesh = copper(traces.filter((t) => t.slug === d.slug), new MeshBasicMaterial({ color: COPPER, side: DoubleSide }));
    mesh.userData.keepTheme = true;
    group.add(mesh);
    tone.multiplyScalar(glow);
    // (a blue one is told from the copper around it by being paler, and by day more of a cyan)
    const blue = tone.b > 2 * Math.max(tone.r, tone.g), day = blue ? new Color("#0590e0") : tone.clone();
    if (blue) tone.lerp(new Color("#8fd0ff"), 0.6);
    // the same way as one broad line, over its three wires, for the opening's last view (see setFinale)
    const broad = copper(traces.filter((t) => t.slug === d.slug).slice(1, 2), new MeshBasicMaterial({ side: DoubleSide, transparent: true, opacity: 0, depthWrite: false }), 0.34);
    broad.position.y = 0.002;
    broad.visible = false;
    broad.userData.keepTheme = true;
    group.add(broad);
    return [d.slug, { mesh, broad, tone, day, k: 0 }];
  }));
  // (flat discs, just over the copper)
  const vias = new InstancedMesh(new CircleGeometry(0.11, 10).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: "#5b78ff" }), traces.length * 2);
  tmp.scale.setScalar(1);
  traces.forEach((t, i) => [t.pts[0], t.pts[t.pts.length - 1]].forEach((p, j) => { tmp.position.set(p.x, p.y + 0.012, p.z); tmp.updateMatrix(); vias.setMatrixAt(i * 2 + j, tmp.matrix); }));
  vias.userData.keepTheme = true;
  group.add(vias);

  // ---------- packets on the wires ----------
  const N = lite ? 120 : 260;
  const packets = new InstancedMesh(new SphereGeometry(0.07, 6, 4), new MeshBasicMaterial({ color: "#cfe0ff", toneMapped: false }), N);
  const pk = Array.from({ length: N }, () => ({ tr: Math.floor(r() * traces.length), t: r(), v: 1.2 + r() * 2.2, dir: r() < 0.5 ? 1 : -1 }));
  // (they only move: each frame writes their places straight into the matrices)
  for (let i = 0; i < N; i++) packets.setMatrixAt(i, tmp.matrix.identity());
  packets.frustumCulled = false;
  packets.userData.keepTheme = true;
  group.add(packets);
  const onStreet = (x: number, z: number) => STREETS.some((s) => {
    const [a, across] = s.along === "x" ? [x, z] : [z, x];
    return Math.abs(across - s.at) < s.half && a > Math.min(s.from, s.to) && a < Math.max(s.from, s.to);
  });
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

  const nd = districts.length, np = ZONES.principles.length;
  // the rings' order: districts first, then processors, then milestones, then the core
  return {
    group,
    picks,
    sample(n) {
      const out = new Float32Array(n * 3);
      // the streets' kerbs as well as the wires: together they reach all of the board
      const lines: Trace[] = [...traces, ...streets.flatMap((s) => [-1, 1].map((k) => {
        const side = s.along === "x" ? new Vector3(0, 0, k * s.half) : new Vector3(k * s.half, 0, 0);
        return { pts: [s.a.clone().add(side), s.b.clone().add(side)], len: [0, s.len], total: s.len };
      }))];
      // running totals of their lengths, to pick a point along all of them with a binary search
      const cum = new Float64Array(lines.length);
      lines.forEach((t, k) => { cum[k] = (k ? cum[k - 1] : 0) + t.total; });
      const total = cum[cum.length - 1];
      for (let i = 0; i < n; i++) {
        // denser towards the centre (fewer points the further out), so the front moves out at an even pace
        do {
          const s = r() * total;
          let lo = 0, hi = lines.length - 1;
          while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < s) lo = mid + 1; else hi = mid; }
          at(lines[lo], (s - (lo ? cum[lo - 1] : 0)) / lines[lo].total, v);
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
      // the timeline's kerbs light up to the last milestone reached
      const first = ZONES.path[0] - 8, last = -first;
      roads.uniforms.uBusX.value = k <= 0 ? -999 : first + (last - first) * Math.min(1, k / ZONES.path.length);
    },
    setFog(density) {
      ground.uniforms.uFog.value = density;
      roads.uniforms.uFog.value = density;
      HORIZON_LINE.opacity = 1 - MathUtils.smoothstep(density, 0.026, 0.05);
      HORIZON_LINE.visible = HORIZON_LINE.opacity > 0;
    },
    setFogColor(c) { ground.uniforms.uFogColor.value.copy(c); roads.uniforms.uFogColor.value.copy(c); },
    setTheme(light) {
      themeTree(group, light);
      ground.setTheme(light);
      roads.setTheme(light);
      traffic.setTheme(light);
      DAY.value = light ? 1 : 0;
      copperNow.copy(light ? lightOf(COPPER) : COPPER);
      for (const { mesh, broad, tone, day, k } of routes.values()) {
        mesh.material.color.lerpColors(copperNow, light ? day : tone, k);
        broad.material.color.copy(light ? day : tone);
      }
      // (what runs on the wires is light in the dark and blue by day: black dots would look like insects)
      packets.material.color.set(light ? "#5f7df0" : "#cfe0ff");
      // (by day the blocks' roofs are slate, as a chip is dark on its board; the landmarks' stay pale and stand out)
      bodyTop.color.set(light ? "#5d6985" : "#273259");
      LINE.color.set(light ? "#2c3652" : "#4c63bd");
      FAR_LINE.color.set(light ? "#0b1230" : "#4c63bd");
      HORIZON_LINE.color.set(light ? "#8791b0" : "#232f66");
      for (const o of objs) o.children[2].visible = !light;
      vacantMat.color.set(light ? "#2f50e8" : "#a9c4ff");
      // (what is lit is drawn again in the new theme's way)
      ringK.forEach((k, i) => { ringK[i] = -1; lightRing(i, k); });
      footMat.opacity = light ? 0.42 : 0.6;
      // shadows on a pale board are a soft grey, not a black
      shadeMat.opacity = light ? 0.3 : 0.55;
    },
    setAloft(k, tilt) { objK = k; lean = tilt; },
    face(slug, eye, k) {
      const o = objs.find((x) => x.userData.slug === slug);
      if (o) o.userData.toward = MathUtils.lerp(o.userData.turn, Math.atan2(eye.x - o.position.x, eye.z - o.position.z), k);
    },
    setFinale(k, beat) {
      vacantMat.opacity = k * beat;
      vacancy.visible = k > 0.01;
      for (const { broad } of routes.values()) { broad.material.opacity = k; broad.visible = k > 0.01; }
    },
    light(slug, k) { lit.get(slug)?.(k); },
    setRoute(slug, k) {
      const way = routes.get(slug);
      if (!way) return;
      way.k = k;
      way.mesh.material.color.lerpColors(copperNow, DAY.value ? way.day : way.tone, k);
    },
    setFocus(i, amount) {
      ZONES.principles.forEach((_, j) => lightRing(nd + j, j === i ? 1 + amount * 1.2 : restOf(nd + j)));
    },
    tick(dt, t) {
      traffic.tick(dt);
      // (a wire dives under a street, and what runs on it goes out of sight until the other side)
      const at4 = packets.instanceMatrix.array;
      for (let i = 0; i < N; i++) {
        const p = pk[i], tr = traces[p.tr];
        p.t += (p.dir * p.v * dt) / tr.total;
        if (p.t > 1 || p.t < 0) { p.tr = Math.floor(r() * traces.length); p.t = p.dir > 0 ? 0 : 1; }
        at(traces[p.tr], p.t, v);
        at4[i * 16 + 12] = v.x; at4[i * 16 + 13] = onStreet(v.x, v.z) ? TOP - 2 : v.y + 0.05; at4[i * 16 + 14] = v.z;
      }
      packets.instanceMatrix.needsUpdate = true;
      for (const o of objs) {
        o.rotation.y = ((o.userData.toward ?? o.userData.turn) + Math.sin(t * 0.5 + o.userData.phase) * 0.16) * (1 - lean / (Math.PI / 2));
        o.rotation.x = -lean;
        o.scale.setScalar(o.userData.size * objK);
        o.position.y = o.userData.home.y + (objK - 1) * OBJ + Math.sin(t * 1.1 + o.userData.phase) * 0.15;
      }
    },
  };
}
