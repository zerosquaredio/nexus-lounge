# keep_anims.py IN.glb OUT.glb clip=name,...: only those animations, renamed
# (and the data only they used, dropped by rewriting the buffer)
import json, os, struct, sys
sys.path.insert(0, os.path.dirname(__file__))
from merge_anims import read, write

src, out, spec = sys.argv[1:4]
want = dict(x.split('=') for x in spec.split(','))
j, b = read(src)
j['animations'] = [dict(a, name=want[a['name']]) for a in j.get('animations', []) if a.get('name') in want]
# accessors still used: by meshes, skins and the kept animations
used = set()
for m in j.get('meshes', []):
    for p in m['primitives']:
        used.update(p['attributes'].values())
        if 'indices' in p: used.add(p['indices'])
        for t in p.get('targets', []): used.update(t.values())
for s in j.get('skins', []):
    if 'inverseBindMatrices' in s: used.add(s['inverseBindMatrices'])
for a in j['animations']:
    for s in a['samplers']: used.update([s['input'], s['output']])
views_used = {j['accessors'][i]['bufferView'] for i in used if 'bufferView' in j['accessors'][i]}
views_used |= {im['bufferView'] for im in j.get('images', []) if 'bufferView' in im}
# a new buffer of the views still used, in order
nb = bytearray(); vmap = {}; views = []
for i, v in enumerate(j['bufferViews']):
    if i not in views_used: continue
    while len(nb) % 4: nb.append(0)
    start = len(nb)
    nb.extend(b[v.get('byteOffset', 0): v.get('byteOffset', 0) + v['byteLength']])
    nv = dict(v); nv['byteOffset'] = start; nv['buffer'] = 0
    vmap[i] = len(views); views.append(nv)
amap = {}; accs = []
for i, a in enumerate(j['accessors']):
    if i not in used: continue
    na = dict(a)
    if 'bufferView' in na: na['bufferView'] = vmap[na['bufferView']]
    amap[i] = len(accs); accs.append(na)
j['bufferViews'] = views; j['accessors'] = accs
for m in j.get('meshes', []):
    for p in m['primitives']:
        p['attributes'] = {k: amap[v] for k, v in p['attributes'].items()}
        if 'indices' in p: p['indices'] = amap[p['indices']]
        if 'targets' in p: p['targets'] = [{k: amap[v] for k, v in t.items()} for t in p['targets']]
for s in j.get('skins', []):
    if 'inverseBindMatrices' in s: s['inverseBindMatrices'] = amap[s['inverseBindMatrices']]
for a in j['animations']:
    for s in a['samplers']: s['input'] = amap[s['input']]; s['output'] = amap[s['output']]
for im in j.get('images', []):
    if 'bufferView' in im: im['bufferView'] = vmap[im['bufferView']]
write(out, j, nb)
