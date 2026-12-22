# Blender: "Cabeca" from the .blend of scripts/blender/head.py, written as the OBJ that scripts/face-from-photo.mjs
# reads (--scan and --shell take the same file), its modifiers applied. Each vertex carries, after its position, the
# scan's own light and dark there (the colour attribute "tom").
#
#   blender -b head.blend --python-exit-code 1 --python scripts/blender/export-head.py -- head.obj
#
# In the photo's axes: x right, y up, z towards the viewer (Blender's x, z, -y).
import bpy, sys

out = sys.argv[sys.argv.index("--") + 1]
ob = bpy.data.objects["Cabeca"]
me = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
tom = me.color_attributes.get("tom")
with open(out, "w", encoding="utf-8", newline="\n") as f:
    f.write("# the head, from Blender (scripts/blender/export-head.py): x right, y up, z towards the viewer\n")
    for i, v in enumerate(me.vertices):
        x, y, z = ob.matrix_world @ v.co
        f.write("v %.5f %.5f %.5f" % (x, z, -y) + (" %.3f" % max(0, tom.data[i].color[0]) if tom else "") + "\n")
    for p in me.polygons: f.write("f " + " ".join(str(i + 1) for i in p.vertices) + "\n")
print("gravado", out, len(me.vertices), "vertices")
