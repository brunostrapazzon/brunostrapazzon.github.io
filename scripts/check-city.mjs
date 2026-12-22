// Checks the board's floor plan (src/scripts/xp/plan.ts) without drawing it: node scripts/check-city.mjs
import {
  BOARD, CAP, CHOKES, CHOKE_STEP, COOLER, DIMMS, HOLES, LOT, MILESTONE, PARTS, PRINCIPLE, SATA, SMD, STREETS, ZONES, planCity, rowRect,
} from "../src/scripts/xp/plan.ts";

const lots = [[-8, 32], [-8, 0], [8, -16], [8, 16], [8, 32], [-8, -16], [-8, 16], [8, 0]]; // as in src/data/districts.ts
const problems = [];
const check = (ok, what) => { if (!ok) problems.push(what); };

// from no project at all to every lot taken
for (let n = 0; n <= lots.length; n++) {
  const { buildings, caps, smd, wires, vacant } = planCity(lots.slice(0, n).map(([x, z], i) => ({ slug: `p${i}`, x, z })), lots);
  const at = (name, [x, z], w, d = w) => ({ name, x, z, w, d });
  const solids = [
    ...Object.entries(PARTS).map(([name, r]) => ({ name, ...r })),
    ...DIMMS.map((r, i) => ({ name: `memory ${i}`, ...r })), ...SATA.map((r, i) => ({ name: `sata ${i}`, ...r })),
    ...HOLES.map((p) => at("hole", p, 2.7)), ...COOLER.map((p) => at("cooler hole", p, 1.9)),
    ...CHOKES.map((r) => ({ name: "chokes", ...rowRect(r, CHOKE_STEP, 0.82) })),
    ...lots.map((p, i) => at(`lot ${i}`, p, LOT)), ...ZONES.principles.map((p, i) => at(`principle ${i}`, p, PRINCIPLE)),
    ...ZONES.path.map((x, i) => at(`milestone ${i}`, [x, ZONES.pathZ], MILESTONE)),
    ...buildings.map((r, i) => ({ name: `building ${i}`, ...r })),
    ...caps.map((r, i) => ({ name: `capacitors ${i}`, ...rowRect(r, CAP.step, CAP.r * 2) })),
    ...smd.map((r, i) => ({ name: `small parts ${i}`, ...rowRect(r, SMD.step, SMD.len) })),
  ];
  const roads = STREETS.map((s, i) => {
    const mid = (s.from + s.to) / 2, len = Math.abs(s.to - s.from);
    return s.along === "x" ? at(`street ${i}`, [mid, s.at], len, s.half * 2) : at(`street ${i}`, [s.at, mid], s.half * 2, len);
  });
  const apart = (a, b, gap) => Math.abs(a.x - b.x) >= (a.w + b.w) / 2 + gap - 1e-6 || Math.abs(a.z - b.z) >= (a.d + b.d) / 2 + gap - 1e-6;
  const tag = (o) => `${o.name} (${o.x}, ${o.z})`;

  // ---------- parts ----------
  solids.forEach((a, i) => {
    check(a.x - a.w / 2 >= BOARD.x0 && a.x + a.w / 2 <= BOARD.x1 && a.z - a.d / 2 >= BOARD.z0 && a.z + a.d / 2 <= BOARD.z1, `${n}: ${tag(a)} hangs over the edge`);
    for (const b of solids.slice(i + 1)) check(apart(a, b, 0.2), `${n}: ${tag(a)} touches ${tag(b)}`);
    for (const r of roads) check(apart(a, r, 0.2), `${n}: ${tag(a)} is on ${r.name}`);
  });

  // ---------- wires ----------
  const segs = wires.flatMap((w, i) => w.pts.slice(1).map((q, k) => ({ i, a: w.pts[k], b: q })));
  const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const toSeg = (p, a, b) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz);
  };
  const cross = (s, t) => side(s.a, s.b, t.a) * side(s.a, s.b, t.b) < 0 && side(t.a, t.b, s.a) * side(t.a, t.b, s.b) < 0;
  const gap = (s, t) => (cross(s, t) ? 0 : Math.min(toSeg(s.a, t.a, t.b), toSeg(s.b, t.a, t.b), toSeg(t.a, s.a, s.b), toSeg(t.b, s.a, s.b)));
  segs.forEach((s, i) => {
    for (const t of segs.slice(i + 1)) if (t.i !== s.i) check(gap(s, t) > 0.15, `${n}: wires ${s.i} and ${t.i} meet near (${s.a})`);
    for (const r of solids) {
      const x0 = r.x - r.w / 2, x1 = r.x + r.w / 2, z0 = r.z - r.d / 2, z1 = r.z + r.d / 2;
      const sides = [[[x0, z0], [x1, z0]], [[x1, z0], [x1, z1]], [[x1, z1], [x0, z1]], [[x0, z1], [x0, z0]]];
      const inside = s.a[0] > x0 && s.a[0] < x1 && s.a[1] > z0 && s.a[1] < z1;
      check(!inside && sides.every(([a, b]) => gap(s, { a, b }) > 0.04), `${n}: wire ${s.i} runs into ${tag(r)} near (${s.a})`);
    }
    const dx = Math.abs(s.a[0] - s.b[0]), dz = Math.abs(s.a[1] - s.b[1]);
    check(dx < 1e-6 || dz < 1e-6 || Math.abs(dx - dz) < 1e-6, `${n}: wire ${s.i} turns by something other than 45 degrees`);
  });

  // ---------- symmetry ----------
  const mirrored = (list, key, what) => { const all = new Set(list.map((o) => key(o, 1))); for (const o of list) check(all.has(key(o, -1)), `${n}: ${what} has no mirror: ${key(o, 1)}`); };
  const r3 = (v) => String(Math.round(v * 1000) / 1000 + 0);
  mirrored(STREETS.filter((s) => s.along === "z"), (s, k) => [r3(s.at * k), s.from, s.to, s.half].join(), "street");
  for (const s of STREETS.filter((x) => x.along === "x")) check(s.from === -s.to, `street z ${s.at} is not centred`);
  mirrored(HOLES, ([x, z], k) => [r3(x * k), z].join(), "hole");
  mirrored(ZONES.path, (x, k) => r3(x * k), "milestone");
  mirrored(ZONES.principles, ([x, z], k) => [r3(x * k), z].join(), "principle");
  mirrored(lots, ([x, z], k) => [r3(x * k), z].join(), "lot");
  mirrored(buildings.filter((b) => b.z > ZONES.busZ && Math.abs(b.x) < 48), (b, k) => [r3(b.x * k), b.z, b.w, b.d, b.h].join(), "building");
  check(vacant.length === lots.length - n, `${n}: ${vacant.length} empty lots`);
  if (n === 6) console.log(`${solids.length} parts, ${wires.length} wires, ${segs.length} stretches`);
}
console.log(problems.length ? `${problems.length} problems\n${problems.slice(0, 40).join("\n")}` : "the plan is clean");
process.exit(problems.length ? 1 : 0);
