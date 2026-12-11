// The board's modelled parts (the memory module and its slot, three kinds of building), made in Blender by
// scripts/blender/board-models.py. The file is a plain GLB: each object's triangles, one group per named
// material, with no textures or transforms (the page draws every material name with its own toon material).
// Reading only that keeps the loader to these few lines instead of the full glTF loader.
import { BufferAttribute, BufferGeometry } from "three";

export interface Model { geo: BufferGeometry; mats: string[] }
export type Models = Map<string, Model>;

const SIZE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const TYPE: Record<number, Float32ArrayConstructor | Uint16ArrayConstructor | Uint32ArrayConstructor | Uint8ArrayConstructor> =
  { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5121: Uint8Array };

export async function loadModels(url: string): Promise<Models> {
  const buf = await fetch(url).then((r) => { if (!r.ok) throw new Error(url); return r.arrayBuffer(); });
  const dv = new DataView(buf);
  const jsonLen = dv.getUint32(12, true);
  const gl = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  const bin = 20 + jsonLen + 8;
  const read = (i: number) => {
    const a = gl.accessors[i], v = gl.bufferViews[a.bufferView], T = TYPE[a.componentType];
    const at = bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return new T(buf.slice(at, at + a.count * SIZE[a.type] * T.BYTES_PER_ELEMENT));
  };
  const out: Models = new Map();
  for (const node of gl.nodes) {
    if (node.mesh === undefined) continue;
    const pos: number[] = [], nor: number[] = [], idx: number[] = [], mats: string[] = [];
    const geo = new BufferGeometry();
    for (const p of gl.meshes[node.mesh].primitives) {
      const base = pos.length / 3, start = idx.length;
      // (copied in loops: spreading a large buffer into push() can pass the engine's argument limit)
      for (const v of read(p.attributes.POSITION)) pos.push(v);
      for (const v of read(p.attributes.NORMAL)) nor.push(v);
      for (const k of read(p.indices)) idx.push(base + k);
      const name = gl.materials?.[p.material]?.name ?? "";
      if (!mats.includes(name)) mats.push(name);
      geo.addGroup(start, idx.length - start, mats.indexOf(name));
    }
    geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    out.set(node.name, { geo, mats });
  }
  return out;
}

/** the materials for a model, in its own order, each picked by name */
export const matsFor = <M>(m: Model, pick: Record<string, M>): M[] => m.mats.map((n) => pick[n]);
