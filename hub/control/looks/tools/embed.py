# embed.py IN.glb OUT.glb: a GLB's pictures kept beside it (Textures/x.png)
# put inside it, so it stands alone. Nothing else changes.
import json, os, struct, sys
sys.path.insert(0, os.path.dirname(__file__))
from merge_anims import read, write  # noqa: E402  (its functions only)

src, out = sys.argv[1:3]
j, b = read(src)
for img in j.get('images', []):
    uri = img.get('uri')
    if not uri or uri.startswith('data:'):
        continue
    data = open(os.path.join(os.path.dirname(src), uri), 'rb').read()
    while len(b) % 4: b.append(0)
    start = len(b)
    b.extend(data)
    j['bufferViews'].append({'buffer': 0, 'byteOffset': start, 'byteLength': len(data)})
    img['bufferView'] = len(j['bufferViews']) - 1
    img['mimeType'] = 'image/png' if uri.lower().endswith('.png') else 'image/jpeg'
    del img['uri']
# a scene lists only its roots: some packs list children too, and some
# (Kenney's Nature Kit) list only a child, under a root they don't list; so
# each node listed becomes its topmost parent, once
parent = {c: i for i, n in enumerate(j.get('nodes', [])) for c in n.get('children', [])}
def top(n):
    while n in parent:
        n = parent[n]
    return n
for sc in j.get('scenes', []):
    roots = []
    for n in sc.get('nodes', []):
        if top(n) not in roots:
            roots.append(top(n))
    sc['nodes'] = roots
write(out, j, b)
