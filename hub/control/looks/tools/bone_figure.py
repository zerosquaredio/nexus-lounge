# blender -b --factory-startup --disable-autoexec --python bone_figure.py -- CLIP.fbx OUT.glb CLIPNAME
#
# For a clip library with no bodies (Broken Sky's creature motion, say): its
# other clips go on after by merge_anims.py, matching bones by name.
# A skeleton's own stand-in body: on every bone a diamond (as Blender draws
# bones) from its head to its tail, wholly fixed to that bone, so any clip on
# the skeleton plays visibly. Exported with the file's one clip, named.
import bpy, bmesh, sys
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=a[0])
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
for o in [o for o in bpy.data.objects if o.type == 'MESH']:
    bpy.data.objects.remove(o)
lens = [(c.head_local - b.head_local).length for b in arm.data.bones for c in b.children if (c.head_local - b.head_local).length > 0] or [b.length for b in arm.data.bones]
typical = sorted(lens)[len(lens) // 2] if lens else 1.0
mesh = bpy.data.meshes.new('figure')
fig = bpy.data.objects.new('figure', mesh)
bpy.context.scene.collection.objects.link(fig)
fig.matrix_world = arm.matrix_world.copy()
bm = bmesh.new()
groups = []
def is_root(b):
    # the bone that only carries the motion: no parent, named so, or lying
    # flat from the origin
    return b.parent is None and (len(b.children) > 0) and ('root' in b.name.lower() or b.head_local.length < 1e-4)
for b in arm.data.bones:
    if is_root(b):
        continue
    head = b.head_local
    kids = [c for c in b.children if (c.head_local - head).length > 1e-5]
    if kids:
        tail = sum((c.head_local for c in kids), Vector()) / len(kids)
    else:
        tail = b.tail_local
    axis = tail - head
    L = axis.length
    if L < 1e-6:
        continue
    w = max(min(L * 0.18, typical * 0.35), typical * 0.05)
    d = axis.normalized()
    x = (b.matrix_local.to_3x3() @ Vector((1, 0, 0))).normalized()
    z = d.cross(x).normalized()
    mid = head + axis * 0.2
    ring = [mid + x * w, mid + z * w, mid - x * w, mid - z * w]
    vs = [bm.verts.new(p) for p in [head, tail] + ring]
    h, t, r = vs[0], vs[1], vs[2:]
    for i in range(4):
        bm.faces.new((h, r[(i + 1) % 4], r[i]))
        bm.faces.new((t, r[i], r[(i + 1) % 4]))
    groups.append((b.name, vs))
bm.verts.index_update()
groups = [(n, [v.index for v in vs]) for n, vs in groups]
bm.to_mesh(mesh)
bm.free()
for name, idx in groups:
    g = fig.vertex_groups.get(name) or fig.vertex_groups.new(name=name)
    g.add(idx, 1.0, 'REPLACE')
for b in arm.data.bones:
    b.use_deform = True
fig.parent = arm
fig.parent_type = 'OBJECT'
fig.matrix_parent_inverse = arm.matrix_world.inverted()
fig.modifiers.new('Armature', 'ARMATURE').object = arm
mat = bpy.data.materials.new('figure')
mat.diffuse_color = (0.75, 0.78, 0.85, 1)
mesh.materials.append(mat)
for act in bpy.data.actions:
    act.name = a[2]
print('BONES', len(arm.data.bones), 'FIGURE', len(groups), 'ACTIONS', [x.name for x in bpy.data.actions])
bpy.context.view_layer.update()
bpy.ops.export_scene.gltf(filepath=a[1], export_format='GLB', export_animations=True, export_animation_mode='ACTIONS', export_skins=True)
