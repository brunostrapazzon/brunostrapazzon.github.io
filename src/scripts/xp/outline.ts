// The drawn line round the board's buildings and parts, as the projects' own objects have one: each shape once more,
// a little larger all round, inside out. Three materials for all of them, so the theme sets their colour in one place.
import { BackSide, BufferGeometry, InstancedMesh, MeshBasicMaterial, Object3D, Vector3 } from "three";

export const LINE = new MeshBasicMaterial({ side: BackSide });
/** the tall hardware at the board's edges, seen from the streets through the haze: its line starts darker */
export const FAR_LINE = new MeshBasicMaterial({ side: BackSide });
/** and the ports' cover, the furthest of all: a thin line on the horizon, the same through the
 *  city's haze (board.setFog takes it away in a fog that hides the board) */
export const HORIZON_LINE = new MeshBasicMaterial({ side: BackSide, fog: false, transparent: true });
const tmp = new Object3D();

/** The outline of an instanced mesh, `by` wide in the board's units, standing on the same ground as the shape. A shape
 *  of stacked pieces needs care: raised, the underside of its upper piece would cover the roof below. So it gives a
 *  plain shape of the same size to outline instead (`as`), or an outline a little lower than itself (`rise` < 0). */
export function outlined(mesh: InstancedMesh, by = 0.055, { as = mesh.geometry, rise = by, mat = LINE }: { as?: BufferGeometry; rise?: number; mat?: MeshBasicMaterial } = {}) {
  const line = new InstancedMesh(as, mat, mesh.count);
  as.computeBoundingBox();
  const { min } = as.boundingBox!, size = as.boundingBox!.getSize(new Vector3());
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, tmp.matrix);
    tmp.matrix.decompose(tmp.position, tmp.quaternion, tmp.scale);
    const grow = rise / size.y;
    tmp.position.y -= grow * min.y;
    tmp.scale.set(tmp.scale.x + (2 * by) / size.x, tmp.scale.y + grow, tmp.scale.z + (2 * by) / size.z);
    tmp.updateMatrix();
    line.setMatrixAt(i, tmp.matrix);
  }
  line.userData.keepTheme = true;
  return line;
}
