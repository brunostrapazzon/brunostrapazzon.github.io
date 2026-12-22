# Blender: the head of the hologram, rebuilt from a phone scan as one clean, closed mesh.
# A scan (KIRI Engine, Polycam) comes with a good face but no crown, a fringe thrown forward like a peak over a hollow
# forehead, a ragged neck and triangles of every size. Here it is turned to face the camera, cut at the neck, its
# forehead and crown remade as one smooth dome from the brows up, rebuilt as one closed surface, its hair evened out, and its outline fitted to the photo's, so the sides and the back of the head meet the photo with
# no step. Then it is retopologised into even quads, with the fine relief and the colours baked into two textures.
#
#   blender -b --factory-startup --python scripts/blender/head.py -- scan.obj mask.png out.blend [yaw] [voxel]
#
# In the .blend: "Cabeca", the head to edit (even quads, vertex groups for the face, the hair and the neck, and the
# scan's light and dark in the colour attribute "tom"), ready to render with its camera and lights. Then
# scripts/blender/export-head.py writes it as the OBJ that scripts/face-from-photo.mjs reads (--scan and --shell).
#
# Worked in the photo's axes (x right, y up, z towards the viewer); in Blender: x, -z, y.
import bpy, bmesh, math, os, sys
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

args = sys.argv[sys.argv.index("--") + 1:]
SCAN, MASK, OUT = args[:3]
YAW = math.radians(float(args[3]) if len(args) > 3 else -26)
# where the head sits on the photo, as in face-from-photo.mjs: pixel = (CX + SX * (x - MX), CY - SY * y)
CX, CY, SX, SY, MX = 834.0, 1469.3, 1712, 1820, 0.081835
VOXEL = float(args[4]) if len(args) > 4 else 0.0014      # how fine the rebuilt surface is (0.003 for a quick look)
FACES, NECK = 20000, 0.41
EYES = (CY - 418) / SY                                               # the height of the eyes on the photo

def ss(a, b, t):
    t = np.clip((t - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)
def coords(me):
    a = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", a); return a.reshape(-1, 3)
def set_coords(me, a): me.vertices.foreach_set("co", a.ravel()); me.update()
def to_blender(p): return np.stack([p[:, 0], -p[:, 2], p[:, 1]], 1)
def to_photo(b): return np.stack([b[:, 0], b[:, 2], -b[:, 1]], 1)
def only(ob):
    bpy.ops.object.select_all(action="DESELECT"); ob.select_set(True); bpy.context.view_layer.objects.active = ob
def edges_of(me):
    e = np.empty(len(me.edges) * 2, np.int64); me.edges.foreach_get("vertices", e); return e.reshape(-1, 2)
def relax(p, edges, w, times):
    """each point moved to the middle of its neighbours, as much as w says; every other pass gives back the volume"""
    n = len(p); deg = np.bincount(edges.ravel(), minlength=n)[:, None]
    for i in range(times * 2):
        s = np.stack([np.bincount(edges[:, 0], p[edges[:, 1], k], n) + np.bincount(edges[:, 1], p[edges[:, 0], k], n) for k in range(3)], 1)
        p = p + (s / np.maximum(deg, 1) - p) * w[:, None] * (0.6 if i % 2 == 0 else -0.612)
    return p

def hull(p):
    p = sorted(map(tuple, p)); half = []
    for run in (p, p[::-1]):
        h = []
        for q in run:
            while len(h) > 1 and (h[-1][0] - h[-2][0]) * (q[1] - h[-2][1]) - (h[-1][1] - h[-2][1]) * (q[0] - h[-2][0]) <= 0: h.pop()
            h.append(q)
        half += h[:-1]
    return np.array(half)

# ---------- the photo's outline (white is the person), and how high its hair reaches ----------
def outline(path):
    m = bpy.data.images.load(os.path.abspath(path)); mw, mh = m.size
    p = np.empty(mw * mh * 4, np.float32); m.pixels.foreach_get(p); bpy.data.images.remove(m)
    p = p.reshape(mh, mw, 4)[::-1]; return p[:, :, 0] * p[:, :, 3] > 0.5   # (transparent is background, whatever its colour)
bpy.ops.wm.read_factory_settings(use_empty=True)
mp = outline(MASK); mh, mw = mp.shape
CROWN = (CY - (20 + np.argmax(mp[20:, 700:900].any(1)))) / SY        # (the first rows may carry a stray band)

# ---------- the scan: turned to the camera, the head and neck cut out ----------
bpy.ops.wm.obj_import(filepath=SCAN)
scan = bpy.context.selected_objects[0]; only(scan)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
me = scan.data
V = coords(me); top = V[:, 2].max()
mid = np.median(V[V[:, 2] > top - 0.3][:, :2], 0)
R = np.array([[math.cos(YAW), -math.sin(YAW)], [math.sin(YAW), math.cos(YAW)]])
V[:, :2] = (V[:, :2] - mid) @ R.T + mid
set_coords(me, V)
# the scan's own surface and colours, kept to colour the new one
image = next(i for i in bpy.data.images if i.size[0] > 0)
W, H = image.size
px = np.empty(W * H * 4, np.float32); image.pixels.foreach_get(px); px = px.reshape(H, W, 4)[:, :, :3]
me.calc_loop_triangles()
tri_loops = np.empty(len(me.loop_triangles) * 3, np.int64); me.loop_triangles.foreach_get("loops", tri_loops); tri_loops = tri_loops.reshape(-1, 3)
tri_verts = np.empty(len(me.loop_triangles) * 3, np.int64); me.loop_triangles.foreach_get("vertices", tri_verts); tri_verts = tri_verts.reshape(-1, 3)
uv = np.empty(len(me.loops) * 2); me.uv_layers[0].data.foreach_get("uv", uv); uv = uv.reshape(-1, 2)
# (without the flat lid the scanner closes the cut top with: it carries no colour of the head)
keep = V[tri_verts][:, :, 2].min(1) < top - 0.006
tri_verts, tri_loops = tri_verts[keep], tri_loops[keep]
print("TOP", round(top, 4), "CROWN", round(CROWN, 4))
scan_bvh = BVHTree.FromPolygons(V.tolist(), tri_verts.tolist())

bm = bmesh.new(); bm.from_mesh(me)
bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, top - NECK), plane_no=(0, 0, -1), clear_outer=True)
# and the forehead cut across, just above the brows: the scan ends there, and the dome goes on from it
rim_z = EYES + 0.05
bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, rim_z), plane_no=(0, 0, 1), clear_outer=True)
seen, best = set(), []
for v in bm.verts:                       # the largest piece: scans float bits around the head
    if v in seen: continue
    part, todo = [], [v]; seen.add(v)
    while todo:
        u = todo.pop(); part.append(u)
        for e in u.link_edges:
            w = e.other_vert(u)
            if w not in seen: seen.add(w); todo.append(w)
    if len(part) > len(best): best = part
best = set(best)
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v not in best], context="VERTS")
bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
bmesh.ops.triangulate(bm, faces=bm.faces[:])

# ---------- the forehead and the crown: one dome ----------
# From the side it goes straight up from the cut and then rounds over; from the front it is as wide, at every height,
# as the hair on the photo, and even on both sides. Its sections keep the outline of the cut.
band = np.array([v.co[:] for v in bm.verts]); band = band[np.abs(band[:, 2] - rim_z + 0.004) < 0.006]
rc = (band.min(0) + band.max(0))[:2] / 2
# (the outline without its hollows, the temples', so the dome has none either)
N = 128
# (and round at the back, where the scan is flat: on the skull's own curve there, a superellipse)
AX, AZ, EX = (band[:, 0].max() - band[:, 0].min()) / 2 * 0.97, band[:, 1].max() + 0.004 - 0.975, 2.25
a = np.linspace(0, math.pi, 60)
skull = np.c_[rc[0] + AX * np.sign(np.cos(a)) * np.abs(np.cos(a)) ** (2 / EX), 0.975 + AZ * np.sin(a) ** (2 / EX)]
ringed = hull(np.r_[band[:, :2], skull]) - rc; nxt = np.roll(ringed, -1, 0) - ringed
def reach_of(a):                                                      # where a ray from the middle leaves the hull
    d = np.array([math.cos(a), math.sin(a)]); den = d[0] * nxt[:, 1] - d[1] * nxt[:, 0]
    den = np.where(np.abs(den) < 1e-12, 1e-12, den)
    t = (ringed[:, 0] * nxt[:, 1] - ringed[:, 1] * nxt[:, 0]) / den; u = (ringed[:, 0] * d[1] - ringed[:, 1] * d[0]) / den
    return t[(t > 0) & (u > -1e-6) & (u < 1 + 1e-6)].max()
rim = np.array([reach_of(a) for a in np.linspace(0, 2 * math.pi, N, endpoint=False)])
k = np.exp(-0.5 * (np.arange(-12, 13) / 5) ** 2); k /= k.sum()
rim = np.convolve(np.concatenate([rim[-12:], rim, rim[:12]]), k, "valid")
rows, cols = np.nonzero(mp[20:int(CY - SY * rim_z) + 60]); rows += 20
hair_hull = hull(np.c_[cols, rows][(cols > 500) & (cols < 1100)]); hair_next = np.roll(hair_hull, -1, 0)
def wide_at(z):                                                       # how wide the hair is at a height
    y = CY - SY * z
    on = [a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) for a, b in zip(hair_hull, hair_next) if (a[1] - y) * (b[1] - y) <= 0 and a[1] != b[1]]
    return (max(on) - min(on)) / SX
cut_at = np.array([(rim[i] * math.cos(2 * math.pi * i / N), rim[i] * math.sin(2 * math.pi * i / N)) for i in range(N)])
x0, x1 = rc[0] + cut_at[:, 0].min(), rc[0] + cut_at[:, 0].max()
rings = [(rc + cut_at * k, rim_z - d) for k, d in ((0.80, 0.05), (0.97, 0.012))]
for t in np.linspace(0, math.pi / 2, 40)[:-1]:
    z = rim_z + (CROWN - 0.001 - rim_z) * math.sin(t)
    k = 1 + (wide_at(z) / (x1 - x0) - 1) * ss(rim_z, rim_z + 0.03, z) # (from the cut's own width to the photo's)
    rings.append((np.c_[rc[0] + cut_at[:, 0] * k, rc[1] + cut_at[:, 1] * math.cos(t) ** 0.8], z))
loops = [[bm.verts.new((*q, z)) for q in p] for p, z in rings]
for a, b in zip(loops, loops[1:]):
    for i in range(N): bm.faces.new((a[i], a[(i + 1) % N], b[(i + 1) % N], b[i]))
bm.faces.new(loops[0][::-1])
tip = bm.verts.new((*rings[-1][0].mean(0), CROWN))
for i in range(N): bm.faces.new((loops[-1][i], loops[-1][(i + 1) % N], tip))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])

# ---------- one closed surface ----------
hi_me = bpy.data.meshes.new("alta"); bm.to_mesh(hi_me); bm.free()
hi = bpy.data.objects.new("alta", hi_me); bpy.context.scene.collection.objects.link(hi); only(hi)
hi_me.remesh_voxel_size = VOXEL; hi_me.remesh_voxel_adaptivity = 0
bpy.ops.object.voxel_remesh()
bm = bmesh.new(); bm.from_mesh(hi_me)     # (anything the rebuild left inside is dropped)
seen, best = set(), []
for v in bm.verts:
    if v in seen: continue
    part, todo = [], [v]; seen.add(v)
    while todo:
        u = todo.pop(); part.append(u)
        for e in u.link_edges:
            w = e.other_vert(u)
            if w not in seen: seen.add(w); todo.append(w)
    if len(part) > len(best): best = part
best = set(best); bmesh.ops.delete(bm, geom=[v for v in bm.verts if v not in best], context="VERTS")
bm.to_mesh(hi_me); bm.free()
P0 = to_photo(coords(hi_me)); E = edges_of(hi_me)
print("ALTA", len(P0), "verts")

lid_z = top - 0.014                                                  # (above it the scan is cut flat)
# ---------- colour: from the scan; the crown takes the hair mirrored from just under it ----------
def colour(p, crown_z):
    out = np.empty((len(p), 3)); b = to_blender(p)
    over = b[:, 2] - crown_z
    for i in range(len(b)):
        q = b[i]
        if over[i] > 0:
            # as far down the side as the point is up the dome, straight under the rim
            d = q[:2] - rc; r = math.hypot(*d) or 1e-6
            # and turned about the crown, as hair grows in a whorl
            w = 2.2 * max(0, 1 - r / 0.11) ** 1.5; cw, sw = math.cos(w), math.sin(w)
            d = np.array([d[0] * cw - d[1] * sw, d[0] * sw + d[1] * cw])
            # (over the forehead the hair is short: less far down there, or it would take the skin)
            back = min(0.02 if d[1] < 0.15 * r else 0.07, over[i] + max(0, 0.11 - r) * 0.35)
            q = np.array([*(rc + d / r * 0.13), crown_z - back])
        hit, _, t, _ = scan_bvh.find_nearest(Vector(q))
        A, B, C = V[tri_verts[t]]; hit = np.array(hit)
        n = np.cross(B - A, C - A); nn = n @ n or 1e-12
        u = np.cross(C - B, hit - B) @ n / nn; v = np.cross(A - C, hit - C) @ n / nn
        t0, t1, t2 = uv[tri_loops[t]]; s = t0 * u + t1 * v + t2 * (1 - u - v)
        out[i] = px[min(H - 1, max(0, int(s[1] * H))), min(W - 1, max(0, int(s[0] * W)))]
    return out
COL = colour(P0, lid_z)
# (mirrored over a dome, one lock spreads into a wide stripe: the crown keeps only a hint of them)
lid = ss(lid_z - 0.012, lid_z + 0.012, P0[:, 1])[:, None]
COL += (np.median(COL[lid[:, 0] > 0.5], 0) - COL) * 0.7 * lid
grey = COL @ [0.3, 0.59, 0.11]
print("GREY", np.percentile(grey, [5, 20, 40, 60, 80, 95]).round(3))

# ---------- the hair evened out: the lumps of the capture go, the face stays as scanned ----------
def shrink(p, w, times):
    deg = np.bincount(E.ravel(), minlength=len(p))[:, None]
    for _ in range(times):
        s = np.stack([np.bincount(E[:, 0], p[E[:, 1], c], len(p)) + np.bincount(E[:, 1], p[E[:, 0], c], len(p)) for c in range(3)], 1)
        p = p + (s / deg - p) * w[:, None]
    return p
passes = (0.0013 / VOXEL) ** 2                                        # (the finer the surface, the more passes for the same reach)
x, y, z = P0.T
behind = ss(-0.95, -1.01, z) * ss(0.40, 0.46, y)                     # behind the ears, above the nape
above = ss(EYES + 0.075, EYES + 0.11, y)                             # from the hairline up
seam = np.exp(-(((y - rim_z) / 0.026) ** 2))
temple = ss(EYES - 0.002, EYES + 0.016, y) * ss(rim_z + 0.04, rim_z + 0.01, y) * ss(-0.868, -0.895, z)    # and the slit where the side hair hangs over the skin     # where the dome was joined on
P = relax(P0, E, np.clip(np.maximum.reduce([behind, above * 0.7, seam, temple]), 0, 1), int(90 * passes))
P = relax(P, E, np.full(len(P), 0.35), 2)

# the skull under the hair: a superellipsoid through the sides, the crown and the back of the head. The scan's flat
# back and corners are drawn onto it, the pull fading out towards the ears, the forehead and the nape
C = np.array([rc[0], EYES + 0.035, -0.975]); AY = CROWN - C[1]
d = P - C
r = (np.abs(d[:, 0] / AX) ** EX + np.abs(d[:, 1] / np.where(d[:, 1] > 0, AY, 0.175)) ** EX + np.abs(d[:, 2] / AZ) ** EX) ** (1 / EX)
pull = ss(-0.98, -1.07, P[:, 2]) * ss(0.41, 0.49, P[:, 1]) * ss(rim_z + 0.02, rim_z - 0.01, P[:, 1])
P += (C + d / np.maximum(r, 1e-6)[:, None] - P) * (0.85 * pull)[:, None]
P = shrink(P, 0.7 * np.clip(np.maximum.reduce([pull, seam, temple, above * 0.6]), 0, 1), int(110 * passes))
P = shrink(P, 0.9 * temple, int(320 * passes))

# ---------- the outline fitted to the photo's ----------
# Around the hair, seen from the front, the head reaches exactly as far as on the photo: each direction from the
# middle of the face is stretched or drawn in, the middle left alone, easing to nothing at the ears; the back of
# the crown, hidden behind the front, keeps its own roundness.
OX, OY, BINS = 800.0, 430.0, 180                                     # the middle of the face, between the eyes
A = np.linspace(-math.pi, math.pi, BINS, endpoint=False) + math.pi / BINS
photo_r = np.array([next((r for r in range(30, 700) if not mp[min(mh - 1, max(0, int(OY - r * math.sin(a)))), min(mw - 1, max(0, int(OX + r * math.cos(a))))]), 0) for a in A], float)
def ring(v, s):
    k = np.exp(-0.5 * (np.arange(-30, 31) / s) ** 2); k /= k.sum()
    return np.convolve(np.concatenate([v[-30:], v, v[:30]]), k, "valid")
up = np.sin(A); reach = ss(-0.12, 0.22, up)                          # the hair: from just above the ears round the top
photo_r = ring(photo_r, 3.0)
at = lambda v, a: np.interp(a, A, v, period=2 * math.pi)
for it in range(4):
    u, v = CX + SX * (P[:, 0] - MX) - OX, OY - (CY - SY * P[:, 1])
    a, r = np.arctan2(v, u), np.hypot(u, v)
    front = P[:, 2] > -0.95
    own = np.zeros(BINS); np.maximum.at(own, (((a + math.pi) / (2 * math.pi) * BINS).astype(int) % BINS)[front], r[front])
    own = ring(np.maximum(own, 1), 1.5)
    ratio = ring(1 + (photo_r / own - 1) * reach, 3.0)
    g = 1 + (at(ratio, a) - 1) * ss(0.4, 0.95, r / at(own, a)) * ss(-1.10, -0.88, P[:, 2])
    P[:, 0] = MX + (OX + u * g - CX) / SX
    P[:, 1] = (CY - (OY - v * g)) / SY
    print("OUTLINE fit", it, "ratio", ratio.min().round(3), ratio.max().round(3))
P = shrink(P, 0.6 * np.clip(np.maximum(pull, above), 0, 1), int(45 * passes))

# ---------- the hair: a little thickness from the hairline up, and its own light and dark pressed in as strands ----------
soft = relax(np.repeat(grey[:, None], 3, 1), E, np.ones(len(P)), 1)
wide = shrink(np.repeat(grey[:, None], 3, 1), np.ones(len(P)) * 0.9, int(30 * passes) + 2)[:, 0]
hair = ss(0.16, 0.09, wide) * ss(0.40, 0.44, P[:, 1])
set_coords(hi_me, to_blender(P))
nrm = np.empty(len(P) * 3); hi_me.vertices.foreach_get("normal", nrm)
thick = shrink(np.repeat(hair[:, None], 3, 1), np.ones(len(P)) * 0.9, int(20 * passes) + 2)[:, 0] * 0.0022
strands = np.clip((soft[:, 0] - wide) * 0.03, -0.0008, 0.0008) * hair * (1 - 0.85 * ss(top - 0.03, top, P[:, 1]))
P += to_photo(nrm.reshape(-1, 3)) * (thick + strands)[:, None]
set_coords(hi_me, to_blender(P))
cor_at = hi_me.color_attributes.new("cor", "FLOAT_COLOR", "POINT")
cor_at.data.foreach_set("color_srgb", np.c_[COL, np.ones(len(COL))].astype(np.float32).ravel())
for p in hi_me.polygons: p.use_smooth = True

# ---------- even quads ----------
low_me = hi_me.copy(); ob = bpy.data.objects.new("Cabeca", low_me); bpy.context.scene.collection.objects.link(ob); only(ob)
low_me.name = "Cabeca"
# (at ten times the size: the remesher takes edges under a tenth of a millimetre for broken ones)
set_coords(low_me, coords(low_me) * 10)
if "FINISHED" not in bpy.ops.object.quadriflow_remesh(target_faces=FACES, use_mesh_symmetry=False, use_preserve_sharp=False, use_preserve_boundary=False, seed=1):
    raise RuntimeError("quad remesh failed")
set_coords(ob.data, coords(ob.data) / 10)
mod = ob.modifiers.new("encaixe", "SHRINKWRAP"); mod.target = hi; mod.wrap_method = "NEAREST_SURFACEPOINT"
bpy.ops.object.modifier_apply(modifier=mod.name)
low_me = ob.data
for p in low_me.polygons: p.use_smooth = True
print("CABECA", len(low_me.vertices), "verts", len(low_me.polygons), "faces", "quads", sum(len(p.vertices) == 4 for p in low_me.polygons))

# ---------- unwrapped with one seam, down the back from the crown, and the neck's base apart ----------
bm = bmesh.new(); bm.from_mesh(low_me); bm.verts.ensure_lookup_table()
floor = min(v.co.z for v in bm.verts)
base = {f for f in bm.faces if f.normal.z < -0.8 and f.calc_center_median().z < floor + 0.006}
for e in bm.edges:
    if len(e.link_faces) == 2 and (e.link_faces[0] in base) != (e.link_faces[1] in base): e.seam = True
import heapq
start = max(bm.verts, key=lambda v: v.co.z)
dist, prev, heap = {start: 0.0}, {}, [(0.0, start.index)]
goal = None
while heap:
    d, i = heapq.heappop(heap); v = bm.verts[i]
    if d > dist[v]: continue
    if v.co.z < floor + 0.02 and v.co.y > rc[1] and any(e.seam for e in v.link_edges): goal = v; break
    for e in v.link_edges:
        o = e.other_vert(v)
        c = d + e.calc_length() * (1 + 60 * abs(o.co.x - rc[0]) + (40 if o.co.y < rc[1] else 0))
        if c < dist.get(o, 1e9): dist[o] = c; prev[o] = (v, e); heapq.heappush(heap, (c, o.index))
while goal in prev: goal, e = prev[goal]; e.seam = True
bm.to_mesh(low_me); bm.free()
bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.unwrap(method="ANGLE_BASED", margin=0.01)
bpy.ops.object.mode_set(mode="OBJECT")

# ---------- the fine relief and the colours, baked from the dense surface ----------
sc = bpy.context.scene
sc.render.engine = "CYCLES"; sc.cycles.samples = 1; sc.cycles.device = "CPU"
src = bpy.data.materials.new("alta"); src.use_nodes = True; nt = src.node_tree
nt.nodes.clear()
o_, em, ca = nt.nodes.new("ShaderNodeOutputMaterial"), nt.nodes.new("ShaderNodeEmission"), nt.nodes.new("ShaderNodeVertexColor")
ca.layer_name = "cor"; nt.links.new(ca.outputs[0], em.inputs[0]); nt.links.new(em.outputs[0], o_.inputs[0])
hi_me.materials.clear(); hi_me.materials.append(src)
mat = bpy.data.materials.new("Pele e cabelo"); mat.use_nodes = True; nt = mat.node_tree
bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
low_me.materials.clear(); low_me.materials.append(mat)
def bake(name, kind, space):
    img = bpy.data.images.new(name, 2048, 2048); img.colorspace_settings.name = space
    node = nt.nodes.new("ShaderNodeTexImage"); node.image = img; nt.nodes.active = node
    bpy.ops.object.select_all(action="DESELECT"); hi.select_set(True); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=0.004, max_ray_distance=0.012, margin=12)
    img.file_format = "JPEG" if kind == "EMIT" else "PNG"
    img.pack()
    return node
cor = bake("cabeca_cor", "EMIT", "sRGB"); cor.location = (-600, 300)
rel = bake("cabeca_relevo", "NORMAL", "Non-Color"); rel.location = (-900, -200)
nm = nt.nodes.new("ShaderNodeNormalMap"); nm.location = (-300, -200)
nt.links.new(cor.outputs[0], bsdf.inputs["Base Color"]); nt.links.new(rel.outputs[0], nm.inputs["Color"]); nt.links.new(nm.outputs[0], bsdf.inputs["Normal"])
bsdf.inputs["Roughness"].default_value = 0.72

# ---------- groups to edit by, and the scan's light and dark for the site's points ----------
Q = to_photo(coords(low_me))
tree = BVHTree.FromPolygons(to_blender(P).tolist(), [tuple(p.vertices) for p in hi_me.polygons])
near = np.array([hi_me.polygons[tree.find_nearest(Vector(b))[2]].vertices[0] for b in to_blender(Q)])
EL = edges_of(low_me)
tom = grey[near][:, None]; tom = relax(np.repeat(tom, 3, 1), EL, np.full(len(Q), 0.6), 1)[:, 0].clip(0, 1)
ca = low_me.color_attributes.new("tom", "FLOAT_COLOR", "POINT")
ca.data.foreach_set("color", np.c_[tom, tom, tom, np.ones(len(tom))].astype(np.float32).ravel())
hs = relax(np.repeat(hair[near][:, None], 3, 1), EL, np.full(len(Q), 0.9), 4)[:, 0]
neck = ss(0.425, 0.40, Q[:, 1])
for name, w in (("cabelo", np.clip(hs * np.maximum(ss(EYES + 0.03, EYES + 0.07, Q[:, 1]), ss(-0.90, -0.93, Q[:, 2])), 0, 1)), ("pescoco", neck),
                ("rosto", ss(-0.93, -0.89, Q[:, 2]) * (1 - neck) * ss(EYES + 0.10, EYES + 0.06, Q[:, 1]))):
    g = ob.vertex_groups.new(name=name)
    for i in np.nonzero(w > 0.01)[0]: g.add([int(i)], float(w[i]), "REPLACE")

# ---------- the file: one collection for the head, one for the studio ----------
for o in (hi, scan): bpy.data.objects.remove(o)
def coll(name):
    c = bpy.data.collections.new(name); sc.collection.children.link(c); return c
def put(o, c):
    for old in o.users_collection: old.objects.unlink(o)
    c.objects.link(o)
put(ob, coll("CABECA"))
sub = ob.modifiers.new("suavizar", "SUBSURF"); sub.levels = 0; sub.render_levels = 1
estudio = coll("ESTUDIO")
c = Vector(((Q[:, 0].min() + Q[:, 0].max()) / 2, -(Q[:, 2].min() + Q[:, 2].max()) / 2, (Q[:, 1].min() + Q[:, 1].max()) / 2))
cam = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera")); cam.data.lens = 85
cam.location = c + Vector((0.45, -1.35, 0.08)); cam.rotation_euler = (c - cam.location).to_track_quat("-Z", "Y").to_euler()
estudio.objects.link(cam); sc.camera = cam
for name, at_, size, power, tint in (("Luz_principal", (0.7, -0.9, 0.6), 0.5, 14, (1, 0.96, 0.9)), ("Luz_preenchimento", (-0.9, -0.7, 0.1), 0.8, 5, (0.8, 0.88, 1)), ("Luz_contorno", (-0.4, 0.9, 0.6), 0.4, 16, (0.55, 0.68, 1))):
    l = bpy.data.lights.new(name, "AREA"); l.size, l.energy, l.color = size, power, tint
    lo = bpy.data.objects.new(name, l); lo.location = c + Vector(at_); lo.rotation_euler = (c - lo.location).to_track_quat("-Z", "Y").to_euler(); estudio.objects.link(lo)
sc.world = bpy.data.worlds.new("Fundo"); sc.world.color = (0.012, 0.016, 0.03)
sc.render.engine = "BLENDER_EEVEE"; sc.render.resolution_x, sc.render.resolution_y = 1200, 1500
sc.unit_settings.system = "METRIC"
bpy.ops.outliner.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)
only(ob)
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(OUT), compress=True)
bm = bmesh.new(); bm.from_mesh(ob.data)
print("OK open edges", sum(e.is_boundary for e in bm.edges), "non-manifold", sum(not e.is_manifold for e in bm.edges), "zero faces", sum(f.calc_area() < 1e-10 for f in bm.faces),
      "size", round(os.path.getsize(OUT) / 1e6, 1), "MB")
