# A first scripted rig for a bare humanoid model (a first try, 2026-12-12):
# a 17-bone skeleton placed by measuring the mesh, bound by Blender's heat
# weights (with a fallback where those fail, and any piece above the neck
# given wholly to the head), and three clips, idle, walk and wave, with the
# arms let down from a T- or A-pose. Tried on Khronos's CesiumMan and our
# starter knight, both with their own rigs taken off.
#
#   blender -b --python looks/tools/rig_humanoid.py -- <in.glb> <out.glb> <shots prefix>
#
# The model stands on the floor, faces the front (glTF's +Z) and has its
# arms out to the sides. It writes the rigged GLB and four still pictures
# (the walk from the side and the front, the wave and the idle) to check by
# eye; look at the clips moving in looks/tools/cut_preview.ts.
import bpy, sys, math
from mathutils import Vector, Quaternion, Matrix

argv = sys.argv[sys.argv.index('--') + 1:]
src, out, shots = argv[0], argv[1], argv[2]
#  optional: a rigged model whose joints to place ours at, instead of measuring
like = argv[argv.index('--like') + 1] if '--like' in argv else None
bpy.ops.wm.read_factory_settings(use_empty=True)
ref_joints = None
if like:
    bpy.ops.import_scene.gltf(filepath=like)
    ref = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
    ref_joints = {b.name: (ref.matrix_world @ b.head_local, ref.matrix_world @ b.tail_local) for b in ref.data.bones}
    for o in list(bpy.context.scene.objects):
        bpy.data.objects.remove(o)
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)
bpy.ops.import_scene.gltf(filepath=src)

meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH' and len(o.data.polygons) > 0]
for o in list(bpy.context.scene.objects):
    if o not in meshes:
        bpy.data.objects.remove(o)
# points over the surfaces, not just the corners: a low-poly mesh's corners
# lie far apart, and slicing them finds gaps that aren't there
import random
random.seed(1)
pts = []
for o in meshes:
    mw = o.matrix_world
    vs = [mw @ v.co for v in o.data.vertices]
    for poly in o.data.polygons:
        ids = list(poly.vertices)
        for k in range(1, len(ids) - 1):
            a, b, c = vs[ids[0]], vs[ids[k]], vs[ids[k + 1]]
            area = (b - a).cross(c - a).length / 2
            n = 1 + int(area * 4000 / max(1e-9, 1))
            n = min(n, 60)
            for _ in range(n):
                u, w = random.random(), random.random()
                if u + w > 1:
                    u, w = 1 - u, 1 - w
                pts.append(a + (b - a) * u + (c - a) * w)
minz = min(p.z for p in pts); maxz = max(p.z for p in pts)
H = maxz - minz
maxX = max(abs(p.x) for p in pts)
cx = sum(p.x for p in pts) / len(pts)
cy = sum(p.y for p in pts) / len(pts)

def slice_pts(z0, z1, maxabs=None):
    return [p for p in pts if z0 <= p.z < z1 and (maxabs is None or abs(p.x - cx) <= maxabs)]

def clusters(xs, gap):
    xs = sorted(xs)
    out = [[xs[0]]] if xs else []
    for x in xs[1:]:
        if x - out[-1][-1] > gap:
            out.append([x])
        else:
            out[-1].append(x)
    return out

N = 80
dz = H / N
inner = 0.35 * maxX  # legs and torso; arms reach further out

# the crotch: going up from the feet, the first height with body at the
# middle line, in front (a cape or tail behind doesn't count)
crotch = minz + 0.45 * H
mid = 0.02 * maxX
for i in range(int(N * 0.08), N):
    z0 = minz + i * dz
    if any(abs(p.x - cx) < mid and p.y <= cy for p in slice_pts(z0, z0 + dz)):
        crotch = z0
        break

# each arm: from the hand (the farthest point out) inward along the arm,
# slab by slab, following its middle, until its thickness jumps where it
# meets the body: that's the shoulder
side = {}
for sgn, name in ((1, 'L'), (-1, 'R')):
    tip = max(pts, key=lambda p: sgn * (p.x - cx))
    reach = sgn * (tip.x - cx)
    step = reach / 40
    mid_z, thick, shoulder = tip.z, None, None
    path = []
    for k in range(1, 40):
        x0 = reach - k * step
        slab = [p for p in pts if x0 - step / 2 <= sgn * (p.x - cx) < x0 + step / 2 and abs(p.z - mid_z) < 0.25 * H]
        if not slab:
            continue
        # the piece of this slab joined to the arm: near the last middle
        zs = sorted(p.z for p in slab)
        groups = clusters(zs, 0.03 * H)
        g = min(groups, key=lambda g: abs(sum(g) / len(g) - mid_z))
        t = g[-1] - g[0]
        if thick is not None and k > 6 and t > 2.2 * thick:
            shoulder = Vector((cx + sgn * x0, cy, mid_z))
            break
        mid_z = sum(g) / len(g)
        thick = t if thick is None else 0.7 * thick + 0.3 * t
        path.append(Vector((cx + sgn * x0, cy, mid_z)))
    if shoulder is None:
        shoulder = Vector((cx + sgn * 0.25 * reach, cy, mid_z))
    side[name] = {'tip': tip, 'shoulder': shoulder}
arm_top = max(side['L']['shoulder'].z, side['R']['shoulder'].z) + 0.03 * H
print('ARMS', [(n, tuple(round(c, 3) for c in side[n]['shoulder']), tuple(round(c, 3) for c in side[n]['tip'])) for n in side])

# the torso's half-width at the chest (between the crotch and the arms)
chest_z = crotch + 0.6 * (arm_top - crotch)
torso = slice_pts(chest_z - dz, chest_z + dz, inner)
half = max(abs(p.x - cx) for p in torso) if torso else 0.12 * maxX
# the neck: the narrowest slice between the arms' top and the top
neck_z, narrow = arm_top, 1e9
for i in range(N):
    z = minz + i * dz
    if arm_top <= z <= arm_top + 0.6 * (maxz - arm_top):
        s = slice_pts(z, z + dz)
        if s:
            w = max(p.x for p in s) - min(p.x for p in s)
            if w < narrow:
                narrow, neck_z = w, z
if neck_z <= arm_top + 0.01 * H:
    neck_z = arm_top + 0.03 * H
shoulder_z = arm_top - 0.04 * H

# leg centres, from a slice part way down the thighs
thigh = slice_pts(crotch - 0.12 * H, crotch - 0.10 * H, inner)
leg_x = {'L': cx + 0.5 * half, 'R': cx - 0.5 * half}
cs = clusters([p.x for p in thigh], 0.02 * maxX + 1e-6) if thigh else []
if len(cs) >= 2:
    cs.sort(key=len, reverse=True)
    a, b = sorted([sum(c) / len(c) for c in cs[:2]])
    leg_x = {'L': b, 'R': a}

hips = Vector((cx, cy, crotch + 0.03 * H))
neck = Vector((cx, cy, neck_z))
head_top = Vector((cx, cy, maxz))
chest = hips.lerp(neck, 0.55)

arm = bpy.data.armatures.new('rig')
rig = bpy.data.objects.new('rig', arm)
bpy.context.scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
eb = arm.edit_bones

def bone(name, head, tail, parent=None, connect=False):
    b = eb.new(name)
    b.head, b.tail = head, tail
    b.roll = 0
    if parent:
        b.parent = eb[parent]
        b.use_connect = connect
    return b

bone('hips', hips, hips.lerp(chest, 0.5))
bone('spine', hips.lerp(chest, 0.5), chest, 'hips', True)
bone('chest', chest, neck, 'spine', True)
bone('neck', neck, neck.lerp(head_top, 0.25), 'chest', True)
bone('head', neck.lerp(head_top, 0.25), head_top, 'neck', True)
for n, sgn in (('L', 1), ('R', -1)):
    sh = side[n]['shoulder']
    tip = side[n]['tip']
    wrist = sh.lerp(Vector((tip.x, cy, tip.z)), 0.82)
    elbow = sh.lerp(wrist, 0.5)
    bone('upper_arm.' + n, sh, elbow, 'chest')
    bone('forearm.' + n, elbow, wrist, 'upper_arm.' + n, True)
    bone('hand.' + n, wrist, Vector((tip.x, cy, tip.z)), 'forearm.' + n, True)
    top = Vector((leg_x[n], cy, crotch))
    ankle = Vector((leg_x[n], cy, minz + 0.06 * H))
    knee = top.lerp(ankle, 0.5) + Vector((0, -0.01 * H, 0))
    feet = [p for p in pts if p.z < minz + 0.05 * H and sgn * (p.x - cx) > 0]
    toe_y = min(p.y for p in feet) if feet else cy - 0.08 * H
    bone('thigh.' + n, top, knee, 'hips')
    bone('shin.' + n, knee, ankle, 'thigh.' + n, True)
    bone('foot.' + n, ankle, Vector((leg_x[n], toe_y, minz + 0.01 * H)), 'shin.' + n, True)
# joints placed as the reference's (bones named as KayKit's figures are)
if ref_joints:
    r = lambda name, end: ref_joints[name][end]
    PLACE = {
        'hips': (r('hips', 0), r('hips', 1)), 'spine': (r('spine', 0), r('spine', 1)), 'chest': (r('chest', 0), r('chest', 1)),
        'neck': (r('chest', 1), r('head', 0)), 'head': (r('head', 0), r('head', 1)),
    }
    for n, l in (('L', 'l'), ('R', 'r')):
        PLACE.update({
            'upper_arm.' + n: (r('upperarm.' + l, 0), r('upperarm.' + l, 1)), 'forearm.' + n: (r('lowerarm.' + l, 0), r('lowerarm.' + l, 1)),
            'hand.' + n: (r('wrist.' + l, 0), r('hand.' + l, 1)),
            'thigh.' + n: (r('upperleg.' + l, 0), r('upperleg.' + l, 1)), 'shin.' + n: (r('lowerleg.' + l, 0), r('lowerleg.' + l, 1)),
            'foot.' + n: (r('foot.' + l, 0), r('toes.' + l, 1)),
        })
    for name in ['hips', 'spine', 'chest', 'neck', 'head'] + [k for k in PLACE if '.' in k]:
        eb[name].use_connect = False
    for name, (h, t) in PLACE.items():
        eb[name].head, eb[name].tail = h, t
        eb[name].roll = 0
    neck_z = PLACE['neck'][0].z
bpy.ops.object.mode_set(mode='OBJECT')
print('JOINTS crotch %.3f arms-top %.3f neck %.3f half %.3f legs %.3f %.3f H %.3f' % (crotch - minz, arm_top - minz, neck_z - minz, half, leg_x['L'] - cx, leg_x['R'] - cx, H))

# bound by Blender's heat weights; any vertex left without a weight goes
# to its nearest bone
# The glTF import splits a mesh along its texture seams, leaving islands
# that only touch; weighted apart, they part when bones move. So vertices in
# the same place are made one first (Blender keeps the texture coordinates
# on each face's corners, so the seams stay, and the export splits them again)
merged_verts = 0
for o in meshes:
    before = len(o.data.vertices)
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=1e-5 * H)
    bpy.ops.object.mode_set(mode='OBJECT')
    merged_verts += before - len(o.data.vertices)
print('MERGED', merged_verts)

bpy.ops.object.select_all(action='DESELECT')
for o in meshes:
    o.select_set(True)
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.parent_set(type='ARMATURE_AUTO')

def seg_dist(p, a, b):
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-12)))
    return (p - (a + ab * t)).length

# heat weighting fails on some meshes (open or overlapping parts); those
# vertices are shared between their two nearest bones, by distance
fixed = 0
for o in meshes:
    for v in o.data.vertices:
        if sum(g.weight for g in v.groups) < 1e-4:
            p = o.matrix_world @ v.co
            near = sorted(((seg_dist(p, rig.matrix_world @ b.head_local, rig.matrix_world @ b.tail_local), b.name) for b in arm.bones))[:2]
            (d1, n1), (d2, n2) = near
            w1 = 1.0 if d2 > 2.5 * d1 + 1e-9 else d2 / (d1 + d2)
            for name, w in ((n1, w1), (n2, 1 - w1)):
                if w > 0.01:
                    vg = o.vertex_groups.get(name) or o.vertex_groups.new(name=name)
                    vg.add([v.index], w, 'REPLACE')
            fixed += 1
print('UNWEIGHTED-FIXED', fixed)

# a separate piece whose middle is above the neck (a helmet, a hat, hair,
# glasses) goes wholly with the head, as it would by hand: else a raised
# arm takes the parts of it nearest
headed = 0
for o in meshes:
    me = o.data
    parent = list(range(len(me.vertices)))
    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    for e in me.edges:
        a, b = find(e.vertices[0]), find(e.vertices[1])
        if a != b:
            parent[a] = b
    parts = {}
    for v in me.vertices:
        parts.setdefault(find(v.index), []).append(v.index)
    for ids in parts.values():
        mid_z = sum((o.matrix_world @ me.vertices[i].co).z for i in ids) / len(ids)
        if mid_z > neck_z:
            for g in o.vertex_groups:
                g.remove(ids)
            hg = o.vertex_groups.get('head') or o.vertex_groups.new(name='head')
            hg.add(ids, 1.0, 'REPLACE')
            headed += len(ids)
print('HEAD-PIECES', headed)

# nothing above the hip joints follows the thighs: a stride would bend the
# belt and the body with it. Their share there goes to the hips
for o in meshes:
    for n in ('L', 'R'):
        tg = o.vertex_groups.get('thigh.' + n)
        if not tg:
            continue
        top = (rig.matrix_world @ arm.bones['thigh.' + n].head_local).z
        hg = o.vertex_groups.get('hips') or o.vertex_groups.new(name='hips')
        for v in o.data.vertices:
            if (o.matrix_world @ v.co).z > top:
                for g in v.groups:
                    if g.group == tg.index and g.weight > 0:
                        hg.add([v.index], g.weight, 'ADD')
                        tg.remove([v.index])
                        break

# weights smoothed a little across neighbours, so a bend shares out over
# the skin around a joint instead of pulling at one ring of it
for o in meshes:
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
    bpy.ops.object.vertex_group_smooth(group_select_mode='ALL', factor=0.5, repeat=3)
    bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
    bpy.ops.object.mode_set(mode='OBJECT')

# ---- the clips ----
pb = rig.pose.bones
rest = {b.name: (rig.matrix_world.to_quaternion() @ b.matrix_local.to_quaternion()) for b in arm.bones}

def local(name, world_q):
    # a rotation about the bone's head in world axes, as the bone's own
    r = rest[name]
    return r.inverted() @ world_q @ r

def turn(axis, deg):
    return Quaternion(Vector(axis), math.radians(deg))

# arms hanging: from where they point to down and a little out
hang = {}
for n, sgn in (('L', 1), ('R', -1)):
    b = arm.bones['upper_arm.' + n]
    d = ((rig.matrix_world @ b.tail_local) - (rig.matrix_world @ b.head_local)).normalized()
    hang[n] = d.rotation_difference(Vector((sgn * 0.18, 0, -1)).normalized())

def pose(frame, rots, hips_z=0.0):
    for b in pb:
        b.rotation_mode = 'QUATERNION'
        q = rots.get(b.name, Quaternion())
        b.rotation_quaternion = local(b.name, q)
        b.keyframe_insert('rotation_quaternion', frame=frame)
    pb['hips'].location = (0, 0, 0)
    pb['hips'].location = rest['hips'].inverted() @ Vector((0, 0, hips_z))
    pb['hips'].keyframe_insert('location', frame=frame)

X = (1, 0, 0)  # pitch: forward and back
Y = (0, 1, 0)

def arms(extra_l=None, extra_r=None):
    return {'upper_arm.L': (extra_l or Quaternion()) @ hang['L'], 'upper_arm.R': (extra_r or Quaternion()) @ hang['R']}

clips = []
rig.animation_data_create()

def clip(name, frames, fn):
    act = bpy.data.actions.new(name)
    rig.animation_data.action = act
    for f in frames:
        fn(f)
    track = rig.animation_data.nla_tracks.new()
    track.name = name
    track.strips.new(name, int(frames[0]), act)
    rig.animation_data.action = None
    clips.append(act)

fps = 24
bpy.context.scene.render.fps = fps

def idle(f):
    t = (f - 1) / 48 * 2 * math.pi
    r = arms(turn(X, 3 * math.sin(t)), turn(X, 3 * math.sin(t)))
    r['chest'] = turn(X, 2 * math.sin(t))
    r['head'] = turn(Y, 3 * math.sin(t / 2))
    pose(f, r)
clip('idle', range(1, 50, 4), idle)

def walk(f):
    t = (f - 1) / 24 * 2 * math.pi
    s = math.sin(t)
    r = arms(turn(X, -22 * s), turn(X, 22 * s))
    r['forearm.L'] = turn(X, -10 - 8 * max(0, -s))
    r['forearm.R'] = turn(X, -10 - 8 * max(0, s))
    r['thigh.L'] = turn(X, 25 * s)
    r['thigh.R'] = turn(X, -25 * s)
    r['shin.L'] = turn(X, -35 * max(0, -math.sin(t + 0.6)))
    r['shin.R'] = turn(X, -35 * max(0, math.sin(t + 0.6)))
    r['chest'] = turn((0, 0, 1), 5 * s)
    pose(f, r, hips_z=0.012 * H * abs(math.cos(t)))
clip('walk', range(1, 26, 2), walk)

def wave(f):
    t = (f - 1) / 48
    up = min(1.0, t * 4) if t < 0.75 else max(0.0, (1 - t) * 4)
    r = arms(None, turn(Y, 160 * up))
    r['forearm.R'] = turn(Y, (25 * math.sin(t * 4 * 2 * math.pi)) * up)
    r['head'] = turn(Y, -6 * up)
    pose(f, r)
clip('wave', range(1, 50, 3), wave)

# a still look at the walk's widest step and the wave's top, to check by eye
scene = bpy.context.scene
scene.render.engine = 'BLENDER_WORKBENCH'
scene.display.shading.color_type = 'TEXTURE'
scene.render.resolution_x = 400; scene.render.resolution_y = 400
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam); scene.camera = cam
centre = Vector((cx, cy, minz + H / 2))
for name, act, frame, d in [('walk_side', 'walk', 7, Vector((1, 0, 0))), ('walk_front', 'walk', 7, Vector((0, -1, 0))), ('wave_front', 'wave', 22, Vector((0, -1, 0))), ('idle_front', 'idle', 1, Vector((0, -1, 0)))]:
    for tr in rig.animation_data.nla_tracks:
        tr.mute = True
    rig.animation_data.action = bpy.data.actions[act]
    scene.frame_set(frame)
    cam.location = centre + d * H * 2.2
    cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = shots + '_' + name + '.png'
    bpy.ops.render.render(write_still=True)
rig.animation_data.action = None
for tr in rig.animation_data.nla_tracks:
    tr.mute = False

bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_animations=True, export_animation_mode='ACTIONS', export_skins=True)
print('EXPORTED', out)
