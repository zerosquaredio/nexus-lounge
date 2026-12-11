# glbinfo.py FILE...: a GLB's triangles, images, skins, nodes and animations
import json, struct, sys
def read(path):
    b = open(path, 'rb').read()
    magic, ver, length = struct.unpack_from('<III', b, 0)
    assert magic == 0x46546C67, 'not a GLB'
    clen, ctype = struct.unpack_from('<II', b, 12)
    j = json.loads(b[20:20+clen])
    return j, b
for p in sys.argv[1:]:
    j, b = read(p)
    acc = j.get('accessors', [])
    tris = 0
    for m in j.get('meshes', []):
        for pr in m.get('primitives', []):
            if 'indices' in pr: tris += acc[pr['indices']]['count'] // 3
            else: tris += acc[pr['attributes']['POSITION']]['count'] // 3
    imgs = [(i.get('mimeType'), j['bufferViews'][i['bufferView']]['byteLength'] if 'bufferView' in i else i.get('uri','')) for i in j.get('images', [])]
    anims = [a.get('name') for a in j.get('animations', [])]
    print(f"{p.split('/')[-1]}: {len(b)//1024} KB, {tris} tris, meshes {len(j.get('meshes',[]))}, nodes {len(j.get('nodes',[]))}, skins {len(j.get('skins',[]))}, images {imgs[:3]}{'…' if len(imgs)>3 else ''}, anims {len(anims)} {anims[:40]}")
