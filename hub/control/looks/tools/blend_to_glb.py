# A .blend avatar exported to a binary glTF, ready for make_vrm.ts (H43):
# its pictures relinked to files given (a .blend from elsewhere often names
# textures on its maker's machine), its empty divider shape keys
# ("---.ARKit----") left out, shape keys exported sparse (as the hub's
# checker takes them) without their normals, no animations.
#
#   blender -b --disable-autoexec <in.blend> --python looks/tools/blend_to_glb.py -- <config.json> <out.glb>
#
# config: { "textures": { "<part of an image's name>": "<file path>", ... },
#           "dropKeys": "<a regular expression of shape keys to leave out>",
#           "keepKeys": [ "<shape key>", ... ] }
# keepKeys, if given, leaves out every other shape key: those nothing in the
# hub drives (an avatar's body-shape toggles, say), each a row of every
# vertex the viewer would keep.
# Run with --disable-autoexec: a .blend can carry scripts, and none of an
# outside file's should run.
import bpy, sys, json, re, os

argv = sys.argv[sys.argv.index('--') + 1:]
config = json.load(open(argv[0], encoding='utf-8'))
out = os.path.abspath(argv[1])

# pictures: each image whose name holds one of the given parts, pointed at
# that file (the first part that matches, in the order given)
for im in bpy.data.images:
    for part, path in config.get('textures', {}).items():
        if part.lower() in im.name.lower():
            im.filepath = os.path.abspath(path)
            im.reload()
            print('IMAGE', im.name, '->', os.path.basename(path))
            break

drop = re.compile(config.get('dropKeys', r'^$'))
keep = set(config['keepKeys']) if 'keepKeys' in config else None
for o in bpy.data.objects:
    if o.type == 'MESH' and o.data.shape_keys:
        for k in list(o.data.shape_keys.key_blocks):
            if k.name != 'Basis' and (drop.search(k.name) or (keep is not None and k.name not in keep)):
                o.shape_key_remove(k)
        print('KEYS', o.name, len(o.data.shape_keys.key_blocks) - 1)

bpy.ops.export_scene.gltf(
    filepath=out,
    export_format='GLB',
    export_yup=True,
    export_apply=False,
    export_animations=False,
    export_skins=True,
    export_morph=True,
    export_morph_normal=False,
    export_morph_tangent=False,
    export_try_sparse_sk=True,
    export_image_format='AUTO',
)
print('EXPORTED', out, os.path.getsize(out))
