# blender -b --factory-startup --disable-autoexec --python rig_to.py -- MESH.glb SKELETON.glb OUT.glb SCALE [MOVES.json]
#
# SCALE: the mesh's units to the skeleton's (100: a mesh in metres onto a
# skeleton in centimetres, as Broken Sky's). First used for the robot dog onto
# Broken Sky's farm dog (media_sources.md); check the joints against the mesh
# first (a side and a front view of both) and give MOVES for those that miss
# A mesh with no bones given a skeleton and its clips: the skeleton's joints
# moved to the mesh's (MOVES: bone -> [dx, dy, dz] in the skeleton's units),
# each bone keeping its rest angle so the clips still fit; each vertex weighted
# to the nearest bone segments (head to its children's heads), not by bone heat
import bpy, sys, json, math
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]
mesh_in, skel_in, out, scale = a[0], a[1], a[2], float(a[3])
moves = json.load(open(a[4])) if len(a) > 4 else {}
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=skel_in)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
for o in [o for o in bpy.data.objects if o.type == 'MESH']:
    bpy.data.objects.remove(o)
actions = [x.name for x in bpy.data.actions]
# the mesh, into the skeleton's space
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=mesh_in)
parts = [o for o in bpy.data.objects if o not in before and o.type == 'MESH']
bpy.ops.object.select_all(action='DESELECT')
for o in parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.name = 'body'
inv = arm.matrix_world.inverted()
body.matrix_world = arm.matrix_world @ (inv @ body.matrix_world)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for v in body.data.vertices:
    v.co = inv @ (v.co * scale)
# the joints moved, each bone's angle kept
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
eb = arm.data.edit_bones
for name, d in moves.items():
    b = eb.get(name)
    if not b: print('no bone', name); continue
    roll = b.roll; delta = Vector(d)
    b.head = b.head + delta; b.tail = b.tail + delta; b.roll = roll
bpy.ops.object.mode_set(mode='OBJECT')
# segments: head to the mean of its children's heads (or a short way along itself)
skip = {'root', 'Saddle'}
segs = []
for b in arm.data.bones:
    if b.name in skip: continue
    h = b.head_local
    kids = [c.head_local for c in b.children if c.name not in skip and (c.head_local - h).length > 1e-4]
    t = sum(kids, Vector()) / len(kids) if kids else h + (b.tail_local - h).normalized() * 6.0
    segs.append((b.name, h, t))
def dist(p, h, t):
    ab = t - h; L = ab.length_squared
    k = 0 if L == 0 else max(0, min(1, (p - h).dot(ab) / L))
    return (p - (h + ab * k)).length
groups = {n: body.vertex_groups.new(name=n) for n, _, _ in segs}
for v in body.data.vertices:
    ds = sorted(((dist(v.co, h, t), n) for n, h, t in segs))[:2]
    ws = [1 / (d ** 4 + 1e-6) for d, _ in ds]; s = sum(ws)
    for (d, n), w in zip(ds, ws):
        groups[n].add([v.index], w / s, 'REPLACE')
body.parent = arm
body.matrix_parent_inverse = arm.matrix_world.inverted()
body.modifiers.new('Armature', 'ARMATURE').object = arm
for b in arm.data.bones: b.use_deform = b.name not in skip
print('ACTIONS', actions, 'SEGMENTS', len(segs), 'VERTS', len(body.data.vertices))
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_animations=True, export_animation_mode='ACTIONS', export_skins=True)
