# split_screen.py IN OUT MATERIAL U0 V0 U1 V1 [mirror]
#
# Gives a model a live screen (web/space_screens.js): the triangles of
# MATERIAL whose pictures lie inside the rectangle U0 V0 U1 V1 (glTF's
# texture coordinates, v down) become a part of their own, its material
# named "screen", their coordinates stretched to fill the whole picture.
# The screen keeps the material's own look, each of its pictures cut to
# that rectangle: its colour and glow (the still picture, where nothing is
# drawn live) and its gloss (how shiny, its bumps, any clear coat or glass
# it has), so the room's reflections still play across it. Everything else
# in the file is kept as it was. Needs Pillow.
# "mirror" where the model's picture runs right to left across its screen
# (text drawn live reads backwards without it): the coordinates flipped,
# and the still picture with them, so it looks as it did.
#
#   python -I split_screen.py sci-fi-tablet.glb out.glb Ekran 0.6547 0.4192 0.8738 0.8248 mirror
import io, json, struct, sys
from PIL import Image

Eps = 1e-3


def read(path):
    b = open(path, 'rb').read()
    magic, _, _ = struct.unpack_from('<III', b, 0)
    assert magic == 0x46546C67, 'not a GLB'
    jlen, _ = struct.unpack_from('<II', b, 12)
    j = json.loads(b[20:20 + jlen])
    blen, _ = struct.unpack_from('<II', b, 20 + jlen)
    assert len(j['buffers']) == 1 and 'uri' not in j['buffers'][0], 'one embedded buffer only'
    return j, bytearray(b[28 + jlen:28 + jlen + blen])


def write(path, j, bin_):
    while len(bin_) % 4:
        bin_ += b'\0'
    j['buffers'][0]['byteLength'] = len(bin_)
    js = json.dumps(j, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    out = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(bin_))
    out += struct.pack('<II', len(js), 0x4E4F534A) + js
    out += struct.pack('<II', len(bin_), 0x004E4942) + bytes(bin_)
    open(path, 'wb').write(out)


Sizes = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
Formats = {5121: 'B', 5123: 'H', 5125: 'I', 5126: 'f'}


def accessor(j, bin_, i):
    a = j['accessors'][i]
    bv = j['bufferViews'][a['bufferView']]
    n, f = Sizes[a['type']], Formats[a['componentType']]
    stride = bv.get('byteStride') or struct.calcsize('<%d%s' % (n, f))
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    rows = [struct.unpack_from('<%d%s' % (n, f), bin_, off + k * stride) for k in range(a['count'])]
    return [r[0] for r in rows] if n == 1 else rows


def add(j, bin_, data, target=None):
    while len(bin_) % 4:
        bin_ += b'\0'
    view = {'buffer': 0, 'byteOffset': len(bin_), 'byteLength': len(data)}
    if target:
        view['target'] = target
    bin_ += data
    j['bufferViews'].append(view)
    return len(j['bufferViews']) - 1


def add_indices(j, bin_, idx):
    v = add(j, bin_, struct.pack('<%dI' % len(idx), *idx), 34963)
    j['accessors'].append({'bufferView': v, 'componentType': 5125, 'count': len(idx), 'type': 'SCALAR'})
    return len(j['accessors']) - 1


def add_uvs(j, bin_, uvs):
    flat = [x for uv in uvs for x in uv]
    v = add(j, bin_, struct.pack('<%df' % len(flat), *flat), 34962)
    j['accessors'].append({'bufferView': v, 'componentType': 5126, 'count': len(uvs), 'type': 'VEC2',
                           'min': [0, 0], 'max': [1, 1]})
    return len(j['accessors']) - 1


def cropped(j, bin_, texture, rect, mirror, normal=False):
    # a texture's picture, cut to |rect|, as a new texture; a normal map
    # mirrored has its across (red) turned round too, so its bumps still
    # face the way they did
    tex = j['textures'][texture]
    img = j['images'][tex['source']]
    bv = j['bufferViews'][img['bufferView']]
    raw = bytes(bin_[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']])
    im = Image.open(io.BytesIO(raw)).convert('RGB')
    w, h = im.size
    u0, v0, u1, v1 = rect
    part = im.crop((round(u0 * w), round(v0 * h), round(u1 * w), round(v1 * h)))
    if mirror:
        part = part.transpose(Image.FLIP_LEFT_RIGHT)
        if normal:
            r, g, b = part.split()
            part = Image.merge('RGB', (r.point(lambda x: 255 - x), g, b))
    out = io.BytesIO()
    part.save(out, 'PNG' if normal else 'JPEG', **({} if normal else {'quality': 92}))
    mime = 'image/png' if normal else 'image/jpeg'
    view = add(j, bin_, out.getvalue())
    j['images'].append({'bufferView': view, 'mimeType': mime, 'name': 'screen'})
    j['textures'].append({'source': len(j['images']) - 1, **({'sampler': tex['sampler']} if 'sampler' in tex else {})})
    return len(j['textures']) - 1


def main(src, dst, name, u0, v0, u1, v1, mirror=None):
    u0, v0, u1, v1 = map(float, (u0, v0, u1, v1))
    assert mirror in (None, 'mirror'), 'the last word may only be mirror'
    mirror = bool(mirror)
    j, bin_ = read(src)
    mats = [k for k, m in enumerate(j['materials']) if m.get('name') == name]
    assert mats, f'no material named {name}'
    old = j['materials'][mats[0]]
    pbr = old.get('pbrMetallicRoughness', {})
    # the screen's material: the old one's, each of its pictures cut to the
    # rectangle, so it keeps its colour, glow and gloss (how shiny, its
    # bumps, and any clear coat or glass it says it has)
    rect = (u0, v0, u1, v1)
    def recut(ref, normal=False):
        out = dict(ref, index=cropped(j, bin_, ref['index'], rect, mirror, normal))
        out.pop('texCoord', None)
        return out
    mat = json.loads(json.dumps(old))
    mat['name'] = 'screen'
    p = mat.setdefault('pbrMetallicRoughness', {})
    for key in ('baseColorTexture', 'metallicRoughnessTexture'):
        if key in p:
            p[key] = recut(p[key])
    if 'emissiveTexture' in mat:
        mat['emissiveTexture'] = recut(mat['emissiveTexture'])
        mat.setdefault('emissiveFactor', [1, 1, 1])
    if 'normalTexture' in mat:
        mat['normalTexture'] = recut(mat['normalTexture'], True)
    mat.pop('occlusionTexture', None)
    for ext in mat.get('extensions', {}).values():
        for key, ref in list(ext.items()):
            if key.endswith('Texture') and isinstance(ref, dict) and 'index' in ref:
                ext[key] = recut(ref, 'Normal' in key)
    j['materials'].append(mat)
    screen = len(j['materials']) - 1

    inside = lambda uv: u0 - Eps <= uv[0] <= u1 + Eps and v0 - Eps <= uv[1] <= v1 + Eps
    moved = 0
    for mesh in j['meshes']:
        keep = []
        for p in mesh['primitives']:
            keep.append(p)
            if p.get('material') not in mats or 'TEXCOORD_0' not in p['attributes']:
                continue
            uv = accessor(j, bin_, p['attributes']['TEXCOORD_0'])
            idx = accessor(j, bin_, p['indices'])
            tris = [idx[k:k + 3] for k in range(0, len(idx), 3)]
            ins = [t for t in tris if all(inside(uv[i]) for i in t)]
            if not ins:
                continue
            rest = [i for t in tris if not all(inside(uv[k]) for k in t) for i in t]
            moved += len(ins)
            across = lambda a: min(1, max(0, (a - u0) / (u1 - u0)))
            fill = [(1 - across(a) if mirror else across(a), min(1, max(0, (b - v0) / (v1 - v0)))) for a, b in uv]
            # (its tangents left for the viewer to work out, as they turn
            # with the coordinates)
            attrs = {k: v for k, v in p['attributes'].items() if k != 'TANGENT'}
            attrs['TEXCOORD_0'] = add_uvs(j, bin_, fill)
            keep.append({'attributes': attrs, 'indices': add_indices(j, bin_, [i for t in ins for i in t]),
                         'material': screen, **({'mode': p['mode']} if 'mode' in p else {})})
            if rest:
                p['indices'] = add_indices(j, bin_, rest)
            else:
                keep.remove(p)
        mesh['primitives'] = keep
    assert moved, 'no triangles inside the rectangle'
    write(dst, j, bin_)
    print(f'{dst}: {moved} triangles made the screen')


if __name__ == '__main__':
    if len(sys.argv) not in (8, 9):
        sys.exit('split_screen.py IN OUT MATERIAL U0 V0 U1 V1 [mirror]')
    main(*sys.argv[1:])
