# One model's clip put onto another model's skeleton, bone by bone: each
# frame, how each of the source's bones has turned from its rest pose (in
# the world's axes) is given to the matching bone of the target, and the
# hips' movement too. For skeletons of the same mesh in the same rest pose
# (a model rigged by rig_humanoid.py, and its own original rig), or of
# figures of much the same build.
#
#   blender -b --python looks/tools/retarget.py -- <source.glb> <target.glb> <out.glb> <clip> [<clip> ...]
#
# The target's own clips of the same names are replaced; its others kept.
# The bones are matched by MAP below (target: source), for a source rigged
# as KayKit's figures are; another source needs its own map.
import bpy, sys
from mathutils import Matrix, Quaternion, Vector

argv = sys.argv[sys.argv.index('--') + 1:]
source_path, target_path, out_path, clips = argv[0], argv[1], argv[2], argv[3:]

MAP = {
    'hips': 'hips',
    'spine': 'spine',
    'chest': 'chest',
    'head': 'head',
    'upper_arm.L': 'upperarm.l', 'forearm.L': 'lowerarm.l', 'hand.L': 'hand.l',
    'upper_arm.R': 'upperarm.r', 'forearm.R': 'lowerarm.r', 'hand.R': 'hand.r',
    'thigh.L': 'upperleg.l', 'shin.L': 'lowerleg.l', 'foot.L': 'foot.l',
    'thigh.R': 'upperleg.r', 'shin.R': 'lowerleg.r', 'foot.R': 'foot.r',
}

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def load(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    return new, next(o for o in new if o.type == 'ARMATURE')


src_objects, src = load(source_path)
src_actions = {a.name: a for a in bpy.data.actions}
dst_objects, dst = load(target_path)
dst_actions = {a.name: a for a in bpy.data.actions if a not in src_actions.values()}

# a bone's parents first, so each is placed after the one it hangs from
order = []
def walk(b):
    order.append(b.name)
    for c in b.children:
        walk(c)
for b in dst.data.bones:
    if not b.parent:
        walk(b)

rest_world = {}
for arm in (src, dst):
    for b in arm.data.bones:
        rest_world[(arm.name, b.name)] = (arm.matrix_world @ b.matrix_local)

dst.animation_data_create()
src.animation_data_create()
for name in clips:
    act = src_actions[name]
    src.animation_data.action = act
    # the target's own clip of this name, gone
    for tr in list(dst.animation_data.nla_tracks):
        if tr.name == name:
            dst.animation_data.nla_tracks.remove(tr)
    if name in dst_actions:
        bpy.data.actions.remove(dst_actions[name])
    out = bpy.data.actions.new(name)
    dst.animation_data.action = out
    first, last = (int(round(f)) for f in act.frame_range)
    for f in range(first, last + 1):
        scene.frame_set(f)
        for pb in dst.pose.bones:
            pb.rotation_mode = 'QUATERNION'
            pb.rotation_quaternion = Quaternion()
            pb.location = (0, 0, 0)
        bpy.context.view_layer.update()
        for bname in order:
            pb = dst.pose.bones[bname]
            sname = MAP.get(bname)
            if not sname:
                continue
            spb = src.pose.bones[sname]
            posed = src.matrix_world @ spb.matrix
            rest = rest_world[(src.name, sname)]
            turn = posed.to_quaternion() @ rest.to_quaternion().inverted()
            mine = rest_world[(dst.name, bname)]
            rot = (turn @ mine.to_quaternion()).to_matrix().to_4x4()
            if 'hips' == bname:
                head = mine.translation + (posed.translation - rest.translation)
            else:
                head = dst.matrix_world @ pb.head  # where its parent now holds it
            pb.matrix = dst.matrix_world.inverted() @ (Matrix.Translation(head) @ rot)
            if 'hips' != bname:
                pb.location = (0, 0, 0)
            bpy.context.view_layer.update()
        for pb in dst.pose.bones:
            pb.keyframe_insert('rotation_quaternion', frame=f - first + 1)
            if 'hips' == pb.name:
                pb.keyframe_insert('location', frame=f - first + 1)
    dst.animation_data.action = None
    track = dst.animation_data.nla_tracks.new()
    track.name = name
    track.strips.new(name, 1, out)
    print('RETARGETED', name, last - first + 1, 'frames')

# only the target goes out
src.animation_data.action = None
for o in src_objects:
    bpy.data.objects.remove(o)
for a in src_actions.values():
    bpy.data.actions.remove(a)
bpy.ops.export_scene.gltf(filepath=out_path, export_format='GLB', export_animations=True, export_animation_mode='ACTIONS', export_skins=True)
print('EXPORTED', out_path)
