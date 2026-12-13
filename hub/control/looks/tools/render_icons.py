# Icons for the 2D map (build_asset_levels.md step 5, looks step f): each
# model drawn small from the front, a little above and to its right, on a
# transparent background, as a PNG of SIZE pixels square.
#
#   blender -b --python looks/tools/render_icons.py -- <out dir> <size> [--lower BONE,BONE] <model.glb> ...
#
# --lower: an avatar made in a T-pose (H43) drawn with those bones (its
# upper arms) turned 70 degrees down about the front-to-back axis, as it
# stands in the world.
# Each icon is named as its model, .png for .glb. Flat studio light and the
# model's own colours (Blender's Workbench), with an outline, so a small
# icon still reads on the map's light and dark backgrounds.
import bpy, sys, math, os
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index('--') + 1:]
lower = []
if '--lower' in argv:
    at = argv.index('--lower')
    lower = argv[at + 1].split(',')
    del argv[at:at + 2]
out_dir, size, models = os.path.abspath(argv[0]), int(argv[1]), [os.path.abspath(m) for m in argv[2:]]
os.makedirs(out_dir, exist_ok=True)

for path in models:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    scene = bpy.context.scene
    # Workbench draws a material's active picture: make it the colour one
    # (the first the importer made), not whatever node was touched last
    for m in bpy.data.materials:
        if m.use_nodes:
            pictures = [n for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image]
            if pictures:
                m.node_tree.nodes.active = pictures[0]
    # arms down from a T-pose, each about its own joint, the way its side
    # hangs (Blender's front-to-back axis is y)
    for arm in [o for o in scene.objects if o.type == 'ARMATURE']:
        for name in lower:
            pb = arm.pose.bones.get(name)
            if pb:
                head = pb.head.copy()
                side = (arm.matrix_world @ head).x
                turn = Matrix.Rotation(math.radians(70 if side > 0 else -70), 4, 'Y')
                pb.matrix = Matrix.Translation(head) @ turn @ Matrix.Translation(-head) @ pb.matrix
                bpy.context.view_layer.update()
    # only what the file's scene shows (Blender keeps helpers, such as the
    # KayKit figures' sphere, in a hidden collection)
    meshes = [o for o in scene.objects if o.type == 'MESH' and len(o.data.polygons) > 0 and o.visible_get()]
    # the rest pose: no clip playing
    for o in scene.objects:
        if o.animation_data:
            o.animation_data.action = None
    pts = [o.matrix_world @ v.co for o in meshes for v in o.data.vertices]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    centre = (lo + hi) / 2
    radius = max((p - centre).length for p in pts) or 1
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'TEXTURE'
    scene.display.shading.show_object_outline = True
    scene.display.shading.object_outline_color = (0.1, 0.1, 0.12)
    scene.display.render_aa = '16'
    scene.render.film_transparent = True
    scene.render.resolution_x = scene.render.resolution_y = size
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = radius * 2.05
    # from the front (glTF's +Z is Blender's -Y), 30 degrees round to its
    # right and 25 up
    az, el = math.radians(30), math.radians(25)
    d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
    cam.location = centre + d * radius * 4
    cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    cam.data.clip_end = radius * 10
    scene.render.filepath = os.path.join(out_dir, os.path.splitext(os.path.basename(path))[0] + '.png')
    bpy.ops.render.render(write_still=True)
    print('ICON', scene.render.filepath)
