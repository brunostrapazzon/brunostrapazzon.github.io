// The motherboard's own parts, drawn where the plan puts them (plan.ts): the CPU socket with its retention frame
// and lever, the power stage around it (finned heatsinks over rows of chokes), four memory slots with two modules
// standing in them, the rear I/O shroud with its ports at the board's edge, three expansion slots and the coin
// battery, the chipset heatsink and two M.2 slots, the 24-pin power connector and the SATA ports; and the small
// ones of the city's blocks, capacitors and surface-mount parts in rows. Each kind is one instanced draw.
import {
  BoxGeometry, BufferGeometry, CanvasTexture, CircleGeometry, Color, CylinderGeometry, Group, InstancedMesh, Matrix4,
  MeshBasicMaterial, MeshToonMaterial, Quaternion, RingGeometry, SRGBColorSpace, Vector3, type Material, type Texture,
} from "three";
import { matsFor, type Models } from "./models";
import { FAR_LINE, HORIZON_LINE, outlined } from "./outline";
import { BOARD, CAP, CHOKES, CHOKE_STEP, COOLER, DIMMS, HOLES, PARTS, SATA, SMD, type Rect, type Row } from "./plan";

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): Texture {
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  draw(cv.getContext("2d")!);
  const t = new CanvasTexture(cv);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function buildParts(o: {
  top: number; toon: Texture;
  /** the blocks' rows of small parts */
  caps: Row[]; smd: Row[];
  /** prints a label on the board, its middle at (x, y, z) */
  silk: (text: string, size: number, x: number, y: number, z: number, turn?: number) => void;
  /** the modelled parts (see models.ts) */
  models: Models;
}) {
  const { top, toon, silk, models } = o;
  const group = new Group();
  const toonMat = (color: string, map?: Texture) => new MeshToonMaterial({ color: map ? "#ffffff" : color, gradientMap: toon, ...(map ? { map } : {}) });

  // ---------- materials ----------
  // the capacitor's sleeve, with the pale stripe that marks the negative lead
  const sleeve = toonMat("", canvasTex(128, 8, (g) => {
    g.fillStyle = "#1c2647"; g.fillRect(0, 0, 128, 8);
    g.fillStyle = "#8d98ba"; g.fillRect(0, 0, 20, 8);
  }));
  // its aluminium top with the scored cross
  const capTop = toonMat("", canvasTex(64, 64, (g) => {
    g.fillStyle = "#8e97ad"; g.fillRect(0, 0, 64, 64);
    g.strokeStyle = "#596279"; g.lineWidth = 4;
    g.beginPath(); g.moveTo(32, 10); g.lineTo(32, 54); g.moveTo(10, 32); g.lineTo(54, 32); g.stroke();
  }));
  const chokeSide = toonMat("#2a3249");
  const chokeTop = toonMat("", canvasTex(64, 64, (g) => {
    g.fillStyle = "#3a4463"; g.fillRect(0, 0, 64, 64);
    g.fillStyle = "rgba(220,228,250,0.75)"; g.font = "700 17px ui-monospace, Consolas, monospace";
    g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("R22", 32, 33);
  }));
  const batteryTop = toonMat("", canvasTex(128, 128, (g) => {
    g.fillStyle = "#7f889e"; g.fillRect(0, 0, 128, 128);
    g.fillStyle = "#454d63"; g.font = "700 22px ui-monospace, Consolas, monospace";
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("+", 64, 38); g.fillText("CR2032", 64, 70); g.fillText("3V", 64, 96);
  }));
  const dark = toonMat("#2e3a5a"), slotDark = toonMat("#414e70"), latch = toonMat("#7a849f");
  const silver = toonMat("#848da5"), moduleBoard = toonMat("#1f4296"), memChip = toonMat("#090c14");
  // the module's heat spreader: brushed aluminium, with a dark raised panel on each face
  const spreader = toonMat("#6b779a"), accent = toonMat("#0f1422"), dimmLatch = toonMat("#4d5672");
  const smdBody = toonMat("#151a27"), smdEnd = toonMat("#333d5c");
  const glow = new MeshBasicMaterial({ color: new Color("#5b78ff").multiplyScalar(1.35), toneMapped: false });
  const metal = toonMat("#6f7891"), sink = toonMat("#303b5a"), fin = toonMat("#46527a"), plate = toonMat("#1a2034");
  const shroudTop = toonMat("", canvasTex(256, 64, (g) => {
    g.fillStyle = "#27314c"; g.fillRect(0, 0, 256, 64);
    g.strokeStyle = "#36425f"; g.lineWidth = 6;
    for (let x = -64; x < 256; x += 28) { g.beginPath(); g.moveTo(x, 64); g.lineTo(x + 40, 0); g.stroke(); }
  }));
  const pinsTop = (cols: number, rows: number) => toonMat("", canvasTex(cols * 16, rows * 16, (g) => {
    g.fillStyle = "#303b5a"; g.fillRect(0, 0, cols * 16, rows * 16);
    g.fillStyle = "#0e1426";
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) g.fillRect(i * 16 + 3, j * 16 + 3, 10, 10);
  }));
  const m2Top = toonMat("", canvasTex(256, 64, (g) => {
    g.fillStyle = "#2b3550"; g.fillRect(0, 0, 256, 64);
    g.fillStyle = "#3b4769";
    for (let x = 8; x < 256; x += 18) g.fillRect(x, 6, 8, 52);
  }));
  const ssd = toonMat("#142a5e"), sata = toonMat("#2a3657");
  const silkLine = new MeshBasicMaterial({ color: "#c6cfee", transparent: true, opacity: 0.34, depthWrite: false });
  const drill = new MeshBasicMaterial({ color: "#020308" });

  // ---------- one list of matrices per kind ----------
  // (each group of a shape is a draw of its own: a box with a printed top is two, its sides and the top, not six, and
  // a cylinder two, its underside being never seen)
  const box = new BoxGeometry(1, 1, 1);
  {
    const i = [...box.index!.array], top = i.splice(12, 6);
    box.setIndex([...i, ...top]);
    box.clearGroups();
    box.addGroup(0, 30, 0); box.addGroup(30, 6, 1);
  }
  const cyl = new CylinderGeometry(1, 1, 1, 22, 1);
  cyl.groups.length = 2;
  const flat = (g: BufferGeometry) => g.rotateX(-Math.PI / 2);
  const kinds = new Map<string, { geo: BufferGeometry; mat: Material | Material[]; shadow: boolean; list: Matrix4[] }>();
  const kind = (name: string, geo: BufferGeometry, mat: Material | Material[], shadow = true) => kinds.set(name, { geo, mat, shadow, list: [] });
  kind("cap", cyl, [sleeve, capTop]);
  kind("capSilk", flat(new RingGeometry(1.12, 1.2, 28)), silkLine, false);
  kind("choke", box, [chokeSide, chokeTop]);
  kind("slot", box, slotDark);
  kind("latch", box, latch);
  const dimmSlot = models.get("ram_slot")!, dimm = models.get("ram_module")!;
  kind("dimmSlot", dimmSlot.geo, matsFor(dimmSlot, { slot: slotDark, latch: dimmLatch }));
  kind("dimm", dimm.geo, matsFor(dimm, { pcb: moduleBoard, spreader, accent, glow }));
  kind("memChip", box, memChip);
  kind("glow", box, glow, false);
  kind("armor", box, silver);
  kind("battery", cyl, [silver, batteryTop]);
  kind("holder", cyl, dark);
  kind("smdEnd", box, smdEnd, false);
  kind("smdBody", box, smdBody, false);
  kind("holeRing", flat(new RingGeometry(0.42, 0.78, 36)), silver, false);
  kind("metal", box, metal);
  kind("plate", box, plate, false);
  kind("sink", box, sink);
  kind("fin", box, fin);
  kind("shroud", box, [dark, shroudTop]);
  kind("port", box, silver);
  kind("atx", box, [dark, pinsTop(2, 12)]);
  kind("header", box, [dark, pinsTop(10, 2)]);
  kind("eps", box, [dark, pinsTop(4, 2)]);
  kind("m2", box, [sink, m2Top]);
  kind("ssd", box, ssd);
  kind("sata", box, sata);
  kind("holeDrill", flat(new CircleGeometry(0.42, 28)), drill, false);
  const q = new Quaternion(), up = new Vector3(0, 1, 0);
  const put = (name: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0) =>
    kinds.get(name)!.list.push(new Matrix4().compose(new Vector3(x, y, z), q.setFromAxisAngle(up, ry), new Vector3(sx, sy, sz)));
  const label = (text: string, size: number, x: number, z: number, turn = 0) => silk(text, size, x, top + 0.022, z, turn);

  // ---------- shapes made of several kinds ----------
  const cap = (x: number, z: number) => {
    // (each turned its own way, the same on every visit)
    put("cap", x, top + CAP.h / 2, z, CAP.r, CAP.h, CAP.r, (x * 7.3 + z * 3.1) % (Math.PI * 2));
    put("capSilk", x, top + 0.02, z, CAP.r, 1, CAP.r);
  };
  const along = (row: Row, step: number, each: (x: number, z: number) => void) => {
    for (let i = 0; i < row.n; i++) {
      const f = (i - (row.n - 1) / 2) * step;
      each(row.alongX ? row.x + f : row.x, row.alongX ? row.z : row.z + f);
    }
  };
  /** a finned heatsink: a block with thin plates on top, running along x or z */
  const heatsink = ({ x, z, w, d }: Rect, h: number, finsAlongZ: boolean) => {
    put("sink", x, top + h / 2, z, w, h, d);
    const n = Math.floor((finsAlongZ ? w : d) / 0.8);
    for (let i = 0; i < n; i++) {
      const f = -((n - 1) * 0.8) / 2 + i * 0.8;
      if (finsAlongZ) put("fin", x + f, top + h + 0.4, z, 0.2, 0.8, d - 0.2);
      else put("fin", x, top + h + 0.4, z + f, w - 0.2, 0.8, 0.2);
    }
  };
  const hole = (x: number, z: number, k: number) => {
    put("holeRing", x, top + 0.015, z, k, 1, k);
    put("holeDrill", x, top + 0.017, z, k, 1, k);
  };

  // ---------- the CPU socket around the core chip, and its power stage ----------
  {
    const { x: cx, z: cz } = PARTS.cpu;
    put("plate", cx, top + 0.011, cz, 19.2, 0.012, 19.2);
    // the retention frame, and the lever along its east side
    for (const [dx, dz, w, d] of [[0, -8.9, 19.2, 1.4], [0, 8.9, 19.2, 1.4], [-8.9, 0, 1.4, 16.4], [8.9, 0, 1.4, 16.4]]) put("metal", cx + dx, top + 0.25, cz + dz, w, 0.5, d);
    put("metal", cx + 10.4, top + 0.3, cz, 0.3, 0.3, 17);
    put("metal", cx + 10.4, top + 0.3, cz + 8.6, 1.2, 0.3, 0.3);
    for (const [x, z] of COOLER) hole(x, z, 1.2);
    // an L of finned heatsinks with a row of chokes in front of each
    heatsink(PARTS.coolN, 1.0, true);
    heatsink(PARTS.coolW, 1.0, false);
    for (const row of CHOKES) along(row, CHOKE_STEP, (x, z) => put("choke", x, top + 0.28, z, 0.82, 0.55, 0.82));
    const { x, z, w, d } = PARTS.eps;
    put("eps", x, top + 0.9, z, w, 1.8, d);
    label("CPU_PWR", 0.6, x, z + 2.2);
  }

  // ---------- four memory slots to the right of the socket, two of them holding a module ----------
  // (both modelled: the slot with its groove and latches, 30 long; the module with its heat spreader and the
  // light bar along its top, standing in the groove)
  DIMMS.forEach(({ x, z }, i) => {
    put("dimmSlot", x, top, z, 1, 1, 1);
    label(["DIMM_A1", "DIMM_A2", "DIMM_B1", "DIMM_B2"][i], 0.7, x, z - 17.4);
    if (i % 2 === 1) put("dimm", x, top + 0.8, z, 1, 1, 1);
  });

  // ---------- the rear I/O: a shroud on the left edge, its ports just past the board's ----------
  {
    const { x, z, w, d } = PARTS.io;
    // (its length runs down the board: the printed stripes keep running along it)
    put("shroud", x, top + 1.8, z, d, 3.6, w, Math.PI / 2);
    put("glow", x + w / 2, top + 3.55, z, 0.14, 0.08, d);
    // (network over USB, two USB stacks, the two video ports, and the audio block)
    for (const [dz, len, h] of [[-11.6, 3.4, 3], [-7, 2.6, 2.6], [-3.4, 2.6, 2.6], [0.6, 3, 1.3], [4.4, 2.4, 1.3], [10, 5, 2.8]]) put("port", BOARD.x0 + 0.8, top + h / 2, z + dz, 3.2, h, len);
    label("LAN", 0.6, -36, -44.2);
    label("USB", 0.6, -36, -51.6);
  }

  // ---------- expansion slots and the coin battery, low on the board ----------
  ([["pcie1", true, "PCIEX16_1"], ["pcie2", false, "PCIEX1_1"], ["pcie3", false, "PCIEX16_2"]] as const).forEach(([part, shield, name]) => {
    const { x: mid, z, w } = PARTS[part], x0 = mid - w / 2 + 0.1, len = w - 1.3, x = x0 + len / 2;
    if (shield) put("armor", x, top + 0.55, z, len + 0.2, 1.1, 2.2);
    put("slot", x, top + (shield ? 0.6 : 0.45), z, len, shield ? 1.1 : 0.9, 1.6);
    put("latch", x0 + len + 0.6, top + 0.6, z, 1.0, 1.2, 2.2);
    label(name, 0.7, x0 + 2.4, z - 2);
  });
  {
    const { x, z } = PARTS.battery;
    put("holder", x, top + 0.12, z, 2.7, 0.24, 2.7);
    put("battery", x, top + 0.4, z, 2.3, 0.34, 2.3);
    label("BAT1", 0.7, x, z + 3.6);
  }

  // ---------- the chipset's heatsink and two M.2 slots ----------
  {
    const { chipset, m2a, m2b } = PARTS;
    heatsink(chipset, 1.2, true);
    put("glow", chipset.x, top + 1.25, chipset.z + 7.05, chipset.w, 0.06, 0.12);
    label("PCH", 0.8, chipset.x, chipset.z + 8.6);
    put("m2", m2a.x, top + 0.35, m2a.z, m2a.w, 0.7, m2a.d);
    label("M2_1", 0.6, m2a.x - 5.4, m2a.z - 2.3);
    put("ssd", m2b.x, top + 0.12, m2b.z, m2b.w, 0.14, m2b.d);
    for (const k of [-1, 1]) put("memChip", m2b.x + k * 3.2, top + 0.28, m2b.z, 3.6, 0.2, 2.4);
    put("metal", m2b.x - 6.6, top + 0.3, m2b.z, 0.5, 0.5, 0.5);
    label("M2_2", 0.6, m2b.x - 5.4, m2b.z - 2.3);
  }

  // ---------- connectors on the edges ----------
  {
    const { atx, headerL, headerR } = PARTS;
    put("atx", atx.x, top + 0.9, atx.z, atx.w, 1.8, atx.d);
    label("ATX_PWR", 0.6, atx.x - 2.6, atx.z, Math.PI / 2);
    for (const { x, z, w, d } of [headerL, headerR]) put("header", x, top + 0.6, z, w, 1.2, d);
    label("F_USB", 0.6, headerL.x, headerL.z - 1.6);
    label("F_PANEL", 0.6, headerR.x, headerR.z - 1.6);
    for (const { x, z, w, d } of SATA) put("sata", x, top + 0.6, z, w, 1.2, d);
    label("SATA", 0.6, SATA[0].x, SATA[0].z - 1.6);
  }
  for (const [x, z] of HOLES) hole(x, z, 1.6);

  // ---------- the blocks' small parts ----------
  for (const row of o.caps) along(row, CAP.step, cap);
  for (const row of o.smd) along(row, SMD.step, (x, z) => {
    const ry = row.alongX ? Math.PI / 2 : 0;
    put("smdEnd", x, top + 0.035, z, 0.26, 0.07, 0.13, ry);
    put("smdBody", x, top + 0.045, z, 0.15, 0.09, 0.135, ry);
  });

  // by day these stay slate, as they are at night: a pale board needs its dark hardware to read as one
  const slate = new Set(["slot", "dimmSlot", "sink", "fin", "shroud", "atx", "header", "eps", "m2", "sata", "holder"]);
  // the ones with a drawn line round them
  const drawn = new Set(["cap", "slot", "dimmSlot", "dimm", "armor", "sink", "fin", "shroud", "port", "atx", "header", "eps", "m2", "sata", "holder", "metal"]);
  // (broader on the tallest, which are seen from the streets, over the roofs)
  const tall = new Map([["dimm", 0.24], ["dimmSlot", 0.12], ["sink", 0.16], ["fin", 0.09], ["shroud", 0.2], ["port", 0.12]]);
  for (const [name, k] of kinds) {
    if (!k.list.length) continue;
    const m = new InstancedMesh(k.geo, k.mat, k.list.length);
    k.list.forEach((mx, i) => m.setMatrixAt(i, mx));
    m.castShadow = k.shadow;
    m.receiveShadow = true;
    m.userData.keepTheme = slate.has(name);
    group.add(m);
    if (drawn.has(name)) group.add(outlined(m, tall.get(name), name === "shroud" ? { mat: HORIZON_LINE } : tall.has(name) ? { mat: FAR_LINE } : {}));
  }
  return group;
}
