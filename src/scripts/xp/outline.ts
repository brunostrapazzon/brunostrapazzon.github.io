// The drawn line round the board's buildings and parts, as the projects' own objects have one: each shape once more,
// a little wider, inside out. One material for all of them, so the theme sets its colour in one place.
import { BackSide, InstancedMesh, MeshBasicMaterial, Object3D } from "three";

export const LINE = new MeshBasicMaterial({ side: BackSide });
const tmp = new Object3D();

/** the outline of an instanced mesh, `by` wide in the board's units (`k`: 2 for shapes 1 across, 1 for those 1 in radius) */
export function outlined(mesh: InstancedMesh, by = 0.045, k = 2) {
  const line = new InstancedMesh(mesh.geometry, LINE, mesh.count);
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, tmp.matrix);
    tmp.matrix.decompose(tmp.position, tmp.quaternion, tmp.scale);
    // (and lower than the shape, standing on the same ground, or it would show through the roof)
    tmp.position.y -= tmp.scale.y * 0.06;
    tmp.scale.set(tmp.scale.x + by * k, tmp.scale.y * 0.88, tmp.scale.z + by * k);
    tmp.updateMatrix();
    line.setMatrixAt(i, tmp.matrix);
  }
  line.userData.keepTheme = true;
  return line;
}
