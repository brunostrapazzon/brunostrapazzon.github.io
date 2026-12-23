// The board's modelled parts (the memory module and its slot, three kinds of building), made in Blender by
// scripts/blender/board-models.py. The file is a plain GLB: each object's triangles, one group per named
// material, with no textures or transforms (the page draws every material name with its own toon material).
// Reading only that keeps the loader to these few lines instead of the full glTF loader.
import { BufferAttribute, BufferGeometry } from "three";

export interface Model { geo: BufferGeometry; mats: string[] }
export type Models = Map<string, Model>;
/** one material's triangles in an object, as the file has them */
interface Part { pos: Float32Array; nor: Float32Array; idx: Uint16Array | Uint32Array; name: string }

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
    const mats: string[] = [], geo = new BufferGeometry();
    const parts = gl.meshes[node.mesh].primitives.map((p: { attributes: Record<string, number>; indices: number; material: number }) => (
      { pos: read(p.attributes.POSITION), nor: read(p.attributes.NORMAL), idx: read(p.indices), name: gl.materials?.[p.material]?.name ?? "" })) as Part[];
    const pos = new Float32Array(parts.reduce((s, p) => s + p.pos.length, 0)), nor = new Float32Array(pos.length);
    const idx = new Uint32Array(parts.reduce((s, p) => s + p.idx.length, 0));
    let v = 0, start = 0;
    for (const p of parts) {
      pos.set(p.pos, v); nor.set(p.nor, v);
      for (let k = 0; k < p.idx.length; k++) idx[start + k] = v / 3 + p.idx[k];
      if (!mats.includes(p.name)) mats.push(p.name);
      geo.addGroup(start, p.idx.length, mats.indexOf(p.name));
      v += p.pos.length; start += p.idx.length;
    }
    geo.setAttribute("position", new BufferAttribute(pos, 3));
    geo.setAttribute("normal", new BufferAttribute(nor, 3));
    geo.setIndex(new BufferAttribute(v / 3 < 65536 ? new Uint16Array(idx) : idx, 1));
    geo.computeBoundingSphere();
    out.set(node.name, { geo, mats });
  }
  return out;
}

/** the materials for a model, in its own order, each picked by name */
export const matsFor = <M>(m: Model, pick: Record<string, M>): M[] => m.mats.map((n) => pick[n]);
