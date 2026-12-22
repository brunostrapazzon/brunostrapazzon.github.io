// The motherboard's own parts. The large ones sit in the areas the streets go around: the CPU socket with
// its retention frame and lever, the power stage around it (finned heatsinks over rows of chokes), four memory
// slots with two modules standing in them, the rear I/O shroud with its ports past the board's edge, three
// expansion slots and the coin battery, the chipset heatsink and two M.2 slots, the 24-pin power connector and
// the SATA ports. Smaller ones fill the city: chokes and capacitors behind the three processors, crystals,
// mounting holes, rows of capacitors and hundreds of surface-mount parts. Each kind is one instanced draw.
import {
  BoxGeometry, BufferGeometry, CanvasTexture, CircleGeometry, Color, CylinderGeometry, Group, InstancedMesh, Matrix4,
  MeshBasicMaterial, MeshToonMaterial, Quaternion, RingGeometry, SRGBColorSpace, Vector3, type Material, type Texture,
} from "three";
import { matsFor, type Models } from "./models";

/** Claims a free rectangle (centre x, z; size w, d) on the board, or says it is taken. */
export type Reserve = (x: number, z: number, w: number, d: number, pad?: number) => boolean;
/** The board's outline. */
interface Bounds { x0: number; x1: number; z0: number; z1: number }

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
  top: number; toon: Texture; r: () => number; lite: boolean; reserve: Reserve; bounds: Bounds;
  /** takes ground without asking: for the large parts, laid out around the landmarks by hand */
  claim: (x: number, z: number, w: number, d: number) => void;
  /** prints a label on the board, its middle at (x, y, z) */
  silk: (text: string, size: number, x: number, y: number, z: number, turn?: number) => void;
  /** the modelled parts (see models.ts) */
  models: Models;
}) {
  const { top, toon, r, lite, reserve, claim, bounds, silk, models } = o;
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
  const dark = toonMat("#0e121d"), slotDark = toonMat("#242c44"), latch = toonMat("#7a849f");
  const silver = toonMat("#848da5"), moduleBoard = toonMat("#1f4296"), memChip = toonMat("#090c14");
  // the module's heat spreader: brushed aluminium, with a dark raised panel on each face
  const spreader = toonMat("#56617f"), accent = toonMat("#0f1422"), dimmLatch = toonMat("#4d5672");
  const smdBody = toonMat("#151a27"), smdEnd = toonMat("#a6aec2");
  const glow = new MeshBasicMaterial({ color: new Color("#5b78ff").multiplyScalar(1.35), toneMapped: false });
  const metal = toonMat("#6f7891"), sink = toonMat("#27304a"), fin = toonMat("#3a4566"), plate = toonMat("#1a2034");
  const shroudTop = toonMat("", canvasTex(256, 64, (g) => {
    g.fillStyle = "#161c2d"; g.fillRect(0, 0, 256, 64);
    g.strokeStyle = "#26304a"; g.lineWidth = 6;
    for (let x = -64; x < 256; x += 28) { g.beginPath(); g.moveTo(x, 64); g.lineTo(x + 40, 0); g.stroke(); }
  }));
  const pinsTop = (cols: number, rows: number) => toonMat("", canvasTex(cols * 16, rows * 16, (g) => {
    g.fillStyle = "#1b2030"; g.fillRect(0, 0, cols * 16, rows * 16);
    g.fillStyle = "#06080e";
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) g.fillRect(i * 16 + 3, j * 16 + 3, 10, 10);
  }));
  const m2Top = toonMat("", canvasTex(256, 64, (g) => {
    g.fillStyle = "#2b3550"; g.fillRect(0, 0, 256, 64);
    g.fillStyle = "#3b4769";
    for (let x = 8; x < 256; x += 18) g.fillRect(x, 6, 8, 52);
  }));
  const ssd = toonMat("#142a5e"), sata = toonMat("#2a3657");
  const jack = ["#8bd450", "#ff7fb0", "#5aa0ff"].map((c) => toonMat(c));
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
  kind("crystal", box, silver);
  kind("smdEnd", box, smdEnd, false);
  kind("smdBody", box, smdBody, false);
  kind("holeRing", flat(new RingGeometry(0.42, 0.78, 36)), silver, false);
  kind("metal", box, metal);
  kind("plate", box, plate, false);
  kind("sink", box, sink);
  kind("fin", box, fin);
  kind("shroud", box, [dark, shroudTop]);
  kind("port", box, silver);
  kind("atx", box, [dark, pinsTop(12, 2)]);
  kind("eps", box, [dark, pinsTop(4, 2)]);
  kind("m2", box, [sink, m2Top]);
  kind("ssd", box, ssd);
  kind("sata", box, sata);
  jack.forEach((m, i) => kind(`jack${i}`, cyl, m));
  kind("holeDrill", flat(new CircleGeometry(0.42, 28)), drill, false);
  const q = new Quaternion(), up = new Vector3(0, 1, 0);
  const put = (name: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0) =>
    kinds.get(name)!.list.push(new Matrix4().compose(new Vector3(x, y, z), q.setFromAxisAngle(up, ry), new Vector3(sx, sy, sz)));
  const label = (text: string, size: number, x: number, z: number, turn = 0) => silk(text, size, x, top + 0.022, z, turn);

  // ---------- parts ----------
  const cap = (x: number, z: number, rad: number, h: number) => {
    put("cap", x, top + h / 2, z, rad, h, rad, r() * Math.PI * 2);
    put("capSilk", x, top + 0.02, z, rad, 1, rad);
  };
  /** a row of capacitors, claimed as one rectangle */
  const capRow = (x: number, z: number, n: number, rad: number, h: number, alongX: boolean) => {
    const step = rad * 2 + 0.16, len = step * n;
    if (!reserve(x, z, alongX ? len : rad * 2.4, alongX ? rad * 2.4 : len, 0.3)) return false;
    for (let i = 0; i < n; i++) {
      const f = -len / 2 + step * (i + 0.5);
      cap(alongX ? x + f : x, alongX ? z : z + f, rad, h);
    }
    return true;
  };

  /** a finned heatsink: a block with thin plates on top, running along x or z */
  const heatsink = (x: number, z: number, w: number, d: number, h: number, finsAlongZ: boolean) => {
    put("sink", x, top + h / 2, z, w, h, d);
    const n = Math.floor((finsAlongZ ? w : d) / 0.8);
    for (let i = 0; i < n; i++) {
      const f = -((n - 1) * 0.8) / 2 + i * 0.8;
      if (finsAlongZ) put("fin", x + f, top + h + 0.4, z, 0.2, 0.8, d - 0.2);
      else put("fin", x, top + h + 0.4, z + f, w - 0.2, 0.8, 0.2);
    }
  };
  const hole = (x: number, z: number) => {
    if (!reserve(x, z, 2.7, 2.7, 0.2)) return;
    put("holeRing", x, top + 0.015, z, 1.6, 1, 1.6);
    put("holeDrill", x, top + 0.017, z, 1.6, 1, 1.6);
  };

  // ---------- the CPU socket around the core chip, and its power stage ----------
  {
    const [cx, cz] = [0, -66];
    put("plate", cx, top + 0.011, cz, 19.2, 0.012, 19.2);
    // the retention frame, and the lever along its east side
    for (const [dx, dz, w, d] of [[0, -8.9, 19.2, 1.4], [0, 8.9, 19.2, 1.4], [-8.9, 0, 1.4, 16.4], [8.9, 0, 1.4, 16.4]]) put("metal", cx + dx, top + 0.25, cz + dz, w, 0.5, d);
    put("metal", cx + 10.4, top + 0.3, cz, 0.3, 0.3, 17);
    put("metal", cx + 10.4, top + 0.3, cz + 8.6, 1.2, 0.3, 0.3);
    claim(cx, cz, 22, 20);
    // the cooler's four mounting holes
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      put("holeRing", cx + sx * 12.5, top + 0.015, cz + sz * 12.5, 1.2, 1, 1.2);
      put("holeDrill", cx + sx * 12.5, top + 0.017, cz + sz * 12.5, 1.2, 1, 1.2);
    }
    // power stage: an L of finned heatsinks with a row of chokes in front of each
    heatsink(cx, cz - 15.5, 34, 3.6, 1.0, true);
    heatsink(cx - 16.6, cz - 2.35, 3.6, 22.7, 1.0, false);
    claim(cx - 1, cz - 14, 38, 9);
    claim(cx - 15, cz - 2.35, 8, 23);
    for (let i = 0; i < 15; i++) put("choke", cx - 8.4 + i * 1.2, top + 0.28, cz - 11.6, 0.82, 0.55, 0.82);
    for (let i = 0; i < 13; i++) put("choke", cx - 12.3, top + 0.28, cz - 7.2 + i * 1.2, 0.82, 0.55, 0.82);
    // capacitors down the east side, and the CPU's own power connector up in the corner
    for (let i = 0; i < 12; i++) cap(cx + 13, cz - 6.6 + i * 1.2, 0.42, 1.0);
    claim(cx + 13, cz, 1.4, 15);
    if (reserve(-30, -80.6, 4.6, 2.4, 0.3)) { put("eps", -30, top + 0.9, -80.6, 4.6, 1.8, 2.4); label("CPU_PWR", 0.6, -30, -78.4); }
  }

  // ---------- four memory slots to the right of the socket, two of them holding a module ----------
  // (both modelled: the slot with its groove and latches, 30 long; the module with its heat spreader and the
  // light bar along its top, standing in the groove)
  {
    const z = -66, len = 30;
    ["DIMM_A1", "DIMM_A2", "DIMM_B1", "DIMM_B2"].forEach((name, i) => {
      const x = 47.25 + i * 4.5;
      put("dimmSlot", x, top, z, 1, 1, 1);
      label(name, 0.7, x, z - len / 2 - 2.4);
      if (i % 2 === 1) put("dimm", x, top + 0.8, z, 1, 1, 1);
    });
    claim(54, z, 18, 33);
  }

  // ---------- the rear I/O: a shroud in the corner, its ports past the board's edge ----------
  {
    const x = -59, z = -79.2;
    put("shroud", x, top + 1.8, z, 28, 3.6, 8.4);
    put("glow", x, top + 3.55, z + 4.2, 28, 0.08, 0.14);
    const ez = bounds.z0 - 1.2;
    for (const [px, w, h] of [[-70.6, 2.6, 2.8], [-66.6, 2.4, 2.4], [-62.8, 2.4, 2.4], [-58.8, 3.0, 1.4], [-54.8, 2.4, 2.4], [-50.8, 2.4, 2.4]]) put("port", px, top + h / 2, ez, w, h, 3.6);
    jack.forEach((_, i) => put(`jack${i}`, -46.8, top + 0.45 + i * 0.9, ez + 0.3, 0.4, 0.8, 0.4));
    claim(x, z, 30, 10);
  }

  // ---------- expansion slots and the coin battery, low on the board ----------
  {
    const slot = (z: number, x0: number, x1: number, shield: boolean, name: string) => {
      const x = (x0 + x1) / 2, len = x1 - x0;
      if (shield) put("armor", x, top + 0.55, z, len + 0.2, 1.1, 2.2);
      put("slot", x, top + (shield ? 0.6 : 0.45), z, len, shield ? 1.1 : 0.9, 1.6);
      put("latch", x1 + 0.6, top + 0.6, z, 1.0, 1.2, 2.2);
      label(name, 0.7, x0 + 3, z - 2);
    };
    slot(18, -61, -17, true, "PCIEX16_1");
    slot(24, -61, -53, false, "PCIEX1_1");
    slot(30, -61, -17, false, "PCIEX16_2");
    claim(-38, 24, 50, 16);
    put("holder", -11.5, top + 0.12, 24, 2.7, 0.24, 2.7);
    put("battery", -11.5, top + 0.4, 24, 2.3, 0.34, 2.3);
    label("BAT1", 0.7, -11.5, 27.8);
    claim(-11.5, 24, 6, 6);
  }

  // ---------- the chipset's heatsink and two M.2 slots ----------
  {
    heatsink(44, 24, 12, 12, 1.2, true);
    put("glow", 44, top + 1.25, 30.1, 12, 0.06, 0.12);
    label("PCH", 0.8, 44, 31.6);
    claim(44, 24, 13, 13);
    put("m2", 28, top + 0.35, 18.5, 14, 0.7, 3.2);
    label("M2_1", 0.6, 22.6, 16.2);
    put("ssd", 28, top + 0.12, 29.5, 14, 0.14, 3.2);
    for (const k of [-1, 1]) put("memChip", 28 + k * 3.2, top + 0.28, 29.5, 3.6, 0.2, 2.4);
    put("metal", 21.4, top + 0.3, 29.5, 0.5, 0.5, 0.5);
    label("M2_2", 0.6, 22.6, 27.2);
    claim(28, 24, 15, 16);
  }

  // ---------- power and storage connectors on the right edge ----------
  if (reserve(71.2, -24, 3.4, 14, 0.3)) { put("atx", 71.2, top + 0.9, -24, 3.4, 1.8, 14); label("ATX_PWR", 0.6, 68.4, -24, Math.PI / 2); }
  const sataZ = [15.2, 18.8, 27.2, 30.8];
  sataZ.forEach((z) => { if (reserve(71.5, z, 2.6, 1.4, 0.2)) put("sata", 71.5, top + 0.6, z, 2.6, 1.2, 1.4); });
  label("SATA", 0.6, 71.5, 22.6);

  // the power stage of the three processors: chokes and capacitors in the blocks just behind them
  for (const bx of [-12, 0, 12]) {
    for (let i = 0; i < 6; i++) { const x = bx - 2.75 + i * 1.1; if (reserve(x, -39.9, 0.82, 0.82, 0.12)) put("choke", x, top + 0.28, -39.9, 0.82, 0.55, 0.82); }
    capRow(bx, -42.4, 7, 0.36, 0.95, true);
  }
  // two crystals
  for (const [x, z, n] of [[38.6, -20, "Y1"], [38.6, -15.6, "Y2"]] as [number, number, string][]) {
    if (reserve(x, z, 1.0, 0.4, 0.2)) { put("crystal", x, top + 0.32, z, 0.95, 0.62, 0.34); label(n, 0.26, x, z + 0.55); }
  }
  // the board's mounting holes
  for (const [x, z] of [[71, -79], [-71, 32], [71, 33.4], [-36, -30], [36, -30], [-60, -66]] as [number, number][]) hole(x, z);

  // more capacitors in small rows across the city
  const W = bounds.x1 - bounds.x0 - 6, D = bounds.z1 - bounds.z0 - 6;
  for (let i = 0, made = 0; i < 400 && made < (lite ? 14 : 34); i++) {
    const rad = [0.26, 0.32, 0.4][Math.floor(r() * 3)];
    const x = Math.round((bounds.x0 + 3 + r() * W) * 2) / 2, z = Math.round((bounds.z0 + 3 + r() * D) * 2) / 2;
    if (capRow(x, z, 2 + Math.floor(r() * 4), rad, rad * (2.1 + r() * 0.9), r() < 0.5)) made++;
  }

  const finish = () => {
    for (const k of kinds.values()) {
      if (!k.list.length) continue;
      const m = new InstancedMesh(k.geo, k.mat, k.list.length);
      k.list.forEach((mx, i) => m.setMatrixAt(i, mx));
      m.castShadow = k.shadow;
      m.receiveShadow = true;
      group.add(m);
    }
  };

  return {
    group,
    /** tiny resistors and capacitors in short rows, placed last so they fill the gaps between buildings */
    finish() {
      for (let i = 0, made = 0; i < 6000 && made < (lite ? 260 : 760);) {
        i++;
        const n = 2 + Math.floor(r() * 5), alongX = r() < 0.5, step = 0.34;
        const x = Math.round((bounds.x0 + 2 + r() * (bounds.x1 - bounds.x0 - 4)) * 4) / 4, z = Math.round((bounds.z0 + 2 + r() * (bounds.z1 - bounds.z0 - 4)) * 4) / 4;
        if (!reserve(x, z, alongX ? n * step : 0.3, alongX ? 0.3 : n * step, 0.18)) continue;
        for (let k = 0; k < n; k++) {
          const f = -(n * step) / 2 + step * (k + 0.5);
          const px = alongX ? x + f : x, pz = alongX ? z : z + f, ry = alongX ? Math.PI / 2 : 0;
          put("smdEnd", px, top + 0.035, pz, 0.26, 0.07, 0.13, ry);
          put("smdBody", px, top + 0.045, pz, 0.15, 0.09, 0.135, ry);
          made++;
        }
      }
      finish();
    },
  };
}
