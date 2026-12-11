# merge_anims.py CHARACTER.glb OUT.glb ANIMS.glb:Clip=name[,Clip=name...] ...
# Copies the named clips from animation GLBs into a character GLB, matching
# the bones by node name; each clip renamed (Idle_A=idle). Nothing else changes.
import json, struct, sys

def read(path):
    b = open(path, 'rb').read()
    magic, _, _ = struct.unpack_from('<III', b, 0)
    assert magic == 0x46546C67, f'{path}: not a GLB'
    off = 12
    j = binc = None
    while off < len(b):
        clen, ctype = struct.unpack_from('<II', b, off)
        data = b[off + 8: off + 8 + clen]
        if ctype == 0x4E4F534A: j = json.loads(data)
        elif ctype == 0x004E4942: binc = bytearray(data)
        off += 8 + clen
    return j, binc

def write(path, j, binc):
    while len(binc) % 4: binc.append(0)
    j['buffers'][0]['byteLength'] = len(binc)
    js = json.dumps(j, separators=(',', ':')).encode()
    while len(js) % 4: js += b' '
    out = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(binc))
    out += struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(binc), 0x004E4942) + bytes(binc)
    open(path, 'wb').write(out)

REST = {'translation': [0, 0, 0], 'rotation': [0, 0, 0, 1], 'scale': [1, 1, 1]}
def still(aj, abin, ai, node, path):
    a = aj['accessors'][ai]
    if a.get('componentType') != 5126 or path not in REST: return False
    n = {'VEC3': 3, 'VEC4': 4}.get(a['type'])
    if not n: return False
    v = aj['bufferViews'][a['bufferView']]
    base = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = v.get('byteStride', 4 * n)
    rest = node.get(path, REST[path])
    for k in range(a['count']):
        vals = struct.unpack_from('<' + 'f' * n, abin, base + k * stride)
        if any(abs(x - y) > 1e-4 for x, y in zip(vals, rest)):
            return False
    return True
if __name__ == '__main__':
    kept_still = [0]
    char_path, out_path, *specs = sys.argv[1:]
    cj, cbin = read(char_path)
    names = {n.get('name'): i for i, n in enumerate(cj['nodes'])}
    cj.setdefault('animations', [])
    for spec in specs:
        apath, clips = spec.rsplit(':', 1)
        aj, abin = read(apath)
        want = dict(c.split('=') for c in clips.split(','))
        views = {}
        def view(vi):
            if vi in views: return views[vi]
            v = aj['bufferViews'][vi]
            while len(cbin) % 4: cbin.append(0)
            start = len(cbin)
            cbin.extend(abin[v.get('byteOffset', 0): v.get('byteOffset', 0) + v['byteLength']])
            nv = {k: v[k] for k in ('byteLength', 'byteStride') if k in v}
            nv['buffer'] = 0
            nv['byteOffset'] = start
            cj['bufferViews'].append(nv)
            views[vi] = len(cj['bufferViews']) - 1
            return views[vi]
        accs = {}
        def accessor(ai):
            if ai in accs: return accs[ai]
            a = dict(aj['accessors'][ai])
            a['bufferView'] = view(a['bufferView'])
            cj['accessors'].append(a)
            accs[ai] = len(cj['accessors']) - 1
            return accs[ai]
        for anim in aj.get('animations', []):
            if anim.get('name') not in want: continue
            samplers, channels, missing = [], [], set()
            for ch in anim['channels']:
                node_name = aj['nodes'][ch['target']['node']].get('name')
                if node_name not in names:
                    missing.add(node_name); continue
                s = anim['samplers'][ch['sampler']]
                # a track that never leaves the bone's resting pose: left out
                if still(aj, abin, s['output'], cj['nodes'][names[node_name]], ch['target']['path']):
                    kept_still[0] += 1; continue
                samplers.append({'input': accessor(s['input']), 'output': accessor(s['output']), 'interpolation': s.get('interpolation', 'LINEAR')})
                channels.append({'sampler': len(samplers) - 1, 'target': {'node': names[node_name], 'path': ch['target']['path']}})
            cj['animations'].append({'name': want[anim['name']], 'samplers': samplers, 'channels': channels})
            print(f"  {anim['name']} -> {want[anim['name']]}: {len(channels)} channels ({kept_still[0]} still left out so far)" + (f", {len(missing)} bones not in the character" if missing else ''))
    write(out_path, cj, cbin)
