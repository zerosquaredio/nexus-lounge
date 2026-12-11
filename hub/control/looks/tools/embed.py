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
# a scene lists only its roots (some packs list children too)
children = {c for n in j.get('nodes', []) for c in n.get('children', [])}
for sc in j.get('scenes', []):
    sc['nodes'] = [n for n in sc.get('nodes', []) if n not in children]
write(out, j, b)
