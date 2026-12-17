# Blender: the back and the top of the head scan rounded into a skull.
# The KIRI scan has a good face but a flat back and a flat top (the hair defeats the capture). Here every vertex
# behind the face that lies inside a rounded skull (a superellipsoid fitted to the scan's own width, height and
# depth) is pushed out onto it, the push fading out towards the face and down the neck; then that region alone is
# smoothed. The face itself is not moved, so the photo still sits on it exactly as before.
#
#   D:\Blender\blender.exe -b --factory-startup --python scripts/blender/round-head.py -- head-front.obj head-full.obj
#
# Coordinates as in head-front.obj: x right, y up, z towards the viewer (read and written as they are, no axis
# conversion).
import bpy, bmesh, sys, math
from mathutils import Vector

src, out = sys.argv[sys.argv.index("--") + 1:][:2]

V, F = [], []
for line in open(src, encoding="utf-8"):
    p = line.split()
    if not p: continue
    if p[0] == "v": V.append(tuple(map(float, p[1:4])))
    elif p[0] == "f": F.append([int(t.split("/")[0]) - 1 for t in p[1:]])

me = bpy.data.meshes.new("head")
me.from_pydata(V, [], F)
me.validate()
ob = bpy.data.objects.new("head", me)
bpy.context.scene.collection.objects.link(ob)

# ---------- the skull: measured on the scan ----------
xs = [v[0] for v in V]; ys = [v[1] for v in V]; zs = [v[2] for v in V]
TOP = max(ys)
CX = (min(xs) + max(xs)) / 2
# at the level of the eyes and ears (about 0.16 under the top) the head is widest
band = [v for v in V if abs(v[1] - (TOP - 0.16)) < 0.01]
FRONT = max(v[2] for v in band); BACK = min(v[2] for v in band)
HALFW = (max(v[0] for v in band) - min(v[0] for v in band)) / 2
C = Vector((CX, TOP - 0.16, (FRONT + BACK) / 2))
# the skull: as wide as the head, its crown a little above the flat top, the back of the head a little beyond the
# flat back; a superellipsoid (exponent 2.3) is fuller than an ellipsoid, as a skull is
AX, AY, AZ, E = HALFW, (TOP + 0.018) - C.y, C.z - (BACK - 0.02), 2.3
NECK0, NECK1 = TOP - 0.33, TOP - 0.24   # under NECK0 the scan's neck stays as it is

def skull_r(d):
    """the superellipsoid's 'radius' of a point (1 on the surface, under 1 inside)"""
    return (abs(d.x / AX) ** E + abs(d.y / AY) ** E + abs(d.z / AZ) ** E) ** (1 / E)

def ss(a, b, t):
    t = min(1, max(0, (t - a) / (b - a)))
    return t * t * (3 - 2 * t)

bm = bmesh.new(); bm.from_mesh(me)
# the scan has no top at all (the capture never reached it): the highest open loop is closed with a cap, made
# fine enough to take the dome's shape when it is pushed out below
boundary = [e for e in bm.edges if e.is_boundary]
loops, seen = [], set()
for e0 in boundary:
    if e0 in seen: continue
    loop, todo = [], [e0]
    while todo:
        e = todo.pop()
        if e in seen: continue
        seen.add(e); loop.append(e)
        for v in e.verts:
            todo += [x for x in v.link_edges if x.is_boundary and x not in seen]
    loops.append(loop)
def mean_y(loop): return sum(v.co.y for e in loop for v in e.verts) / (2 * len(loop))
top_loop = max(loops, key=mean_y)
print("open loops", len(loops), "top loop edges", len(top_loop), "mean y", round(mean_y(top_loop), 4))
cap = bmesh.ops.holes_fill(bm, edges=top_loop, sides=0)["faces"]
cap = bmesh.ops.triangulate(bm, faces=cap)["faces"]
for _ in range(5):
    r = bmesh.ops.subdivide_edges(bm, edges=list({e for f in cap for e in f.edges}), cuts=1, use_grid_fill=True)
    cap = [f for f in r["geom"] if isinstance(f, bmesh.types.BMFace)] or cap
    cap = list({f for f in cap if f.is_valid})
bmesh.ops.beautify_fill(bm, faces=cap, edges=list({e for f in cap for e in f.edges}))
cap_verts = {v for f in bm.faces if f.is_valid for v in f.verts if v.co.y > TOP - 0.12} & {v for f in cap if f.is_valid for v in f.verts}
bm.verts.ensure_lookup_table()

vg = ob.vertex_groups.new(name="back")
moved, weights = 0, {}
for v in bm.verts:
    d = v.co - C
    # behind the face: full weight behind the ears, none from the forehead forwards
    w = ss(C.z + 0.11, C.z - 0.01, v.co.z) * ss(NECK0, NECK1, v.co.y)
    # the top: rounded from the crown back, the hair over the forehead kept; the new cap all the way
    w = max(w, ss(TOP - 0.09, TOP - 0.03, v.co.y) * ss(FRONT - 0.03, FRONT - 0.12, v.co.z))
    if v in cap_verts: w = 1.0
    weights[v.index] = w
    if w <= 0: continue
    r = skull_r(d)
    # inside the skull: pushed out onto it; outside it on the upper back (the corners left by the flat top and
    # the rim of the missing crown): pulled in onto it, so the top is a dome; the ears and the sides lower down
    # keep whatever sticks out
    if (r < 1 or v in cap_verts or v.co.y > C.y + 0.03) and r > 1e-6:
        v.co = v.co + (C + d / r - v.co) * w
        moved += 1
bm.to_mesh(me); bm.free()
for i, w in weights.items():
    if w > 0: vg.add([i], w, "REPLACE")

# the pushed region smoothed (the seams of the push and the lumps of the scanned hair), the face untouched
bpy.context.view_layer.objects.active = ob
ob.select_set(True)
m = ob.modifiers.new("smooth", "SMOOTH")
m.factor, m.iterations, m.vertex_group = 0.8, 18, "back"
bpy.ops.object.modifier_apply(modifier=m.name)

me = ob.data
with open(out, "w", encoding="utf-8") as f:
    f.write("# KIRI head scan with the back and top rounded into a skull in Blender (scripts/blender/round-head.py)\n")
    f.write("# x right, y up, z towards the viewer\n")
    for v in me.vertices: f.write("v %.5f %.5f %.5f\n" % tuple(v.co))
    for p in me.polygons: f.write("f " + " ".join(str(i + 1) for i in p.vertices) + "\n")
print("skull centre", tuple(round(c, 4) for c in C), "axes", round(AX, 4), round(AY, 4), round(AZ, 4))
print("moved", moved, "of", len(me.vertices), "->", out)
