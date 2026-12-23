// The board's silkscreen: every label printed into one texture and drawn as one mesh, whatever their number.
import { BufferAttribute, BufferGeometry, CanvasTexture, Mesh, MeshBasicMaterial, SRGBColorSpace } from "three";

interface Label { text: string; size: number; x: number; y: number; z: number; turn: number }
/** the letters' height in the texture, a label's height with its margins, and the gap that keeps labels apart when
 *  the texture is shrunk */
const PX = 96, LINE = Math.ceil(PX * 1.35), GAP = 8, WIDTH = 2048;

export function buildSilk() {
  const labels: Label[] = [];
  return {
    /** a label lying on the board, its middle at (x, y, z), `size` tall, turned by `turn` */
    add(text: string, size: number, x: number, y: number, z: number, turn = 0) { labels.push({ text, size, x, y, z, turn }); },
    /** all the labels added so far, as one mesh */
    mesh() {
      const cv = document.createElement("canvas"), g = cv.getContext("2d")!;
      const font = `700 ${PX}px ui-monospace, Consolas, monospace`;
      g.font = font;
      // laid out in rows, left to right
      let left = 0, line = 0;
      const placed = labels.map((l) => {
        const w = Math.min(WIDTH, Math.ceil(g.measureText(l.text).width + PX * 0.6));
        if (left + w > WIDTH) { left = 0; line++; }
        const at = { l, w, left, top: line * (LINE + GAP) };
        left += w + GAP;
        return at;
      });
      cv.width = WIDTH; cv.height = (line + 1) * (LINE + GAP);
      // (sizing the canvas cleared its settings)
      g.font = font; g.fillStyle = "rgba(205,214,240,0.62)"; g.textBaseline = "middle"; g.textAlign = "center";
      const pos: number[] = [], uv: number[] = [];
      for (const { l, w, left, top } of placed) {
        g.fillText(l.text, left + w / 2, top + LINE / 2, w);
        const hw = (l.size * w) / LINE / 2, hh = l.size / 2, c = Math.cos(l.turn), s = Math.sin(l.turn);
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
          pos.push(l.x + a * hw * c - b * hh * s, l.y, l.z - (a * hw * s + b * hh * c));
          uv.push((left + ((a + 1) / 2) * w) / WIDTH, 1 - (top + ((1 - b) / 2) * LINE) / cv.height);
        }
      }
      const tex = new CanvasTexture(cv);
      tex.colorSpace = SRGBColorSpace;
      tex.anisotropy = 8;
      const geo = new BufferGeometry();
      geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
      geo.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
      return new Mesh(geo, new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    },
  };
}
