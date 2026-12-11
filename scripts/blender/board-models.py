# The board's modelled parts, written to public/xp/board-models.glb: a memory module with its heat spreader
# and light bar, the DIMM slot with its latches, and three kinds of building (a chip with a parapet, a
# stepped block and a tiered tower). Run headless:
#   blender -b --factory-startup --python scripts/blender/board-models.py -- public/xp/board-models.glb
# Units are the board's. Blender is Z-up and the export turns it Y-up: Blender's X stays x, its Z becomes y,
# its Y becomes -z. The module and the slot run along Blender's Y (the board's z), their origin on the
# board's surface; the buildings are unit blocks centred on the origin (scaled per building in the page).
# Materials are named only: the page draws each name with its own toon material.
import sys
import bpy
import bmesh
from mathutils import Matrix, Vector

out = sys.argv[sys.argv.index("--") + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)

mats = {}
def mat(name):
    if name not in mats:
        mats[name] = bpy.data.materials.new(name)
    return mats[name]

class Part:
    """one exported object, built face by face, each face with a named material"""
    def __init__(self, name, names):
        self.name, self.names, self.bm = name, names, bmesh.new()

    def box(self, x0, x1, y0, y1, z0, z1, m):
        r = bmesh.ops.create_cube(self.bm, size=1.0, matrix=Matrix.LocRotScale(
            Vector(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)), None, Vector((x1 - x0, y1 - y0, z1 - z0))))
        faces = {f for v in r["verts"] for f in v.link_faces}
        for f in faces: f.material_index = self.names.index(m)
        return faces

    def prism_yz(self, pts, x0, x1, m, side=None):
        """a polygon drawn in the YZ plane, extruded from x0 to x1 (its rim faces take `side` when given)"""
        vs = [self.bm.verts.new((x0, y, z)) for y, z in pts]
        f = self.bm.faces.new(vs)
        if f.normal.x > 0: f.normal_flip()
        f.material_index = self.names.index(m)
        ext = bmesh.ops.extrude_face_region(self.bm, geom=[f])
        nv = [g for g in ext["geom"] if isinstance(g, bmesh.types.BMVert)]
        bmesh.ops.translate(self.bm, verts=nv, vec=(x1 - x0, 0, 0))
        for g in ext["geom"]:
            if isinstance(g, bmesh.types.BMFace):
                g.material_index = self.names.index(m if abs(g.normal.x) > 0.5 or side is None else side)
        return f

    def prism_xy(self, pts, z0, z1, m, side=None):
        """a polygon drawn in the XY plane (seen from above), extruded up from z0 to z1"""
        vs = [self.bm.verts.new((x, y, z0)) for x, y in pts]
        f = self.bm.faces.new(vs)
        if f.normal.z > 0: f.normal_flip()
        f.material_index = self.names.index(side or m)
        ext = bmesh.ops.extrude_face_region(self.bm, geom=[f])
        nv = [g for g in ext["geom"] if isinstance(g, bmesh.types.BMVert)]
        bmesh.ops.translate(self.bm, verts=nv, vec=(0, 0, z1 - z0))
        for g in ext["geom"]:
            if isinstance(g, bmesh.types.BMFace):
                g.material_index = self.names.index(m if abs(g.normal.z) > 0.5 else (side or m))

    def done(self, bevel=0.0):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        for n in self.names: me.materials.append(mat(n))
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        if bevel:
            b = ob.modifiers.new("bevel", "BEVEL")
            b.width, b.segments, b.limit_method = bevel, 1, "ANGLE"
        return ob

# ---------- the memory module: PCB, two heat spreaders with a raised crest, a light bar between them ----------
L = 14.0                        # half its length
m = Part("ram_module", ["pcb", "spreader", "accent", "glow"])
m.box(-0.06, 0.06, -L + 0.1, L - 0.1, -0.5, 3.95, "pcb")
# the spreader's outline, seen from the side: chamfered ends and a raised crest along the middle
outline = [(-L + 0.2, 0.32), (L - 0.2, 0.32), (L - 0.2, 3.7), (L - 0.65, 4.15), (7.3, 4.15), (6.95, 4.5),
           (-6.95, 4.5), (-7.3, 4.15), (-L + 0.65, 4.15), (-L + 0.2, 3.7)]
# the raised panel on its face: a long hexagon
panel = [(-12.0, 1.95), (-11.0, 0.95), (11.0, 0.95), (12.0, 1.95), (11.0, 2.95), (-11.0, 2.95)]
for s in (-1, 1):
    m.prism_yz(outline, s * 0.08, s * 0.22, "spreader")
    m.prism_yz(panel, s * 0.22, s * 0.27, "accent", side="spreader")
    # three thin ribs above the panel, the crest's grip lines
    for i, z in enumerate((3.25, 3.48, 3.71)):
        h = 6.4 - i * 0.9
        m.box(min(s * 0.22, s * 0.25), max(s * 0.22, s * 0.25), -h, h, z, z + 0.08, "spreader")
# the light bar: a diffuser filling the gap between the spreaders, standing above their shoulders (the crest
# hides it from the side in the middle, where it shows only from above)
m.box(-0.08, 0.08, -L + 0.7, L - 0.7, 3.6, 4.32, "glow")
m.done(bevel=0.025)

# ---------- the DIMM slot: two walls and a floor around the groove, a key, closed ends, a latch at each end ----------
SL = 15.0
s = Part("ram_slot", ["slot", "latch"])
s.box(0.13, 0.75, -SL + 0.6, SL - 0.6, 0.0, 0.8, "slot")
s.box(-0.75, -0.13, -SL + 0.6, SL - 0.6, 0.0, 0.8, "slot")
s.box(-0.13, 0.13, -SL + 0.6, SL - 0.6, 0.0, 0.3, "slot")
s.box(-0.13, 0.13, 1.6, 2.0, 0.3, 0.62, "slot")                        # the key that matches the module's notch
for e in (-1, 1):
    s.box(-0.75, 0.75, min(e * (SL - 0.6), e * SL), max(e * (SL - 0.6), e * SL), 0.0, 0.8, "slot")
    # the latch, seen from the side: a foot, then an arm leaning outward with a tab at its top
    foot = [(SL, 0.0), (SL + 1.15, 0.0), (SL + 1.15, 0.8), (SL, 0.8)]
    arm = [(SL - 0.05, 0.8), (SL + 0.55, 0.8), (SL + 1.25, 1.75), (SL + 1.0, 1.95), (SL + 0.25, 1.35), (SL - 0.05, 1.35)]
    for poly in (foot, arm):
        pts = [(e * y, z) for y, z in poly]
        if e < 0: pts.reverse()
        s.prism_yz(pts, -0.62, 0.62, "latch")
s.done(bevel=0.02)

# ---------- buildings: unit blocks, from z -0.5 (ground) to 0.5 (roof), 1 x 1 ----------
def tier(p, h0, h1, half, rim=0.05, lip=0.035):
    """one storey block: walls, a roof a little below a parapet, and the parapet's rim"""
    p.box(-half, half, -half, half, h0, h1 - lip, "body")
    p.box(-half + rim, half - rim, -half + rim, half - rim, h1 - lip, h1 - lip * 0.6, "roof")
    for a0, a1, b0, b1 in ((-half, half, -half, -half + rim), (-half, half, half - rim, half),
                           (-half, -half + rim, -half + rim, half - rim), (half - rim, half, -half + rim, half - rim)):
        p.box(a0, a1, b0, b1, h1 - lip, h1, "trim")

def plinth(p, half=0.5):
    """a lighter band round the foot of the walls, standing a little proud of them"""
    p.box(-half - 0.015, half + 0.015, -half - 0.015, half + 0.015, -0.5, -0.45, "trim")

b = Part("bld_chip", ["body", "roof", "trim"])
tier(b, -0.5, 0.5, 0.5)
plinth(b)
b.box(0.18, 0.34, 0.18, 0.34, 0.47, 0.52, "trim")                     # the pin-1 mark, as a rooftop unit
b.box(-0.34, 0.06, -0.34, -0.22, 0.47, 0.51, "trim")                  # a vent along one side
b.done()

b = Part("bld_setback", ["body", "roof", "trim"])
tier(b, -0.5, 0.08, 0.5)
plinth(b)
tier(b, 0.08, 0.5, 0.36, rim=0.045)
b.box(-0.44, -0.39, -0.12, 0.12, 0.045, 0.13, "trim")                 # a unit on the lower roof, by the wall
b.box(0.05, 0.22, 0.05, 0.22, 0.465, 0.53, "trim")                    # and one on the top
b.done()

b = Part("bld_tower", ["body", "roof", "trim"])
tier(b, -0.5, -0.2, 0.5)
plinth(b)
tier(b, -0.2, 0.22, 0.37, rim=0.04)
tier(b, 0.22, 0.5, 0.24, rim=0.035)
b.box(-0.025, 0.025, -0.025, 0.025, 0.5, 0.62, "trim")                # a mast
b.done()

bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_apply=True, export_texcoords=False,
                          export_normals=True, export_yup=True, export_materials="EXPORT", export_cameras=False,
                          export_lights=False)
for ob in bpy.context.scene.objects:
    me = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    print(ob.name, len(me.vertices), "verts", len(me.polygons), "faces")
