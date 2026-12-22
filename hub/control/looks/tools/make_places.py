#  What lies under each half degree of latitude and longitude, for "the ISS
#  is over the North Pacific" (hub_development_plan.md H50 step 3): made
#  from Natural Earth's countries (1:110m) and seas (1:50m), both public
#  domain, into looks/globe/places.json (about 50 KB), read by the hub
#  (orbits.ts) and the views (web/sat_facts.js).
#
#  From https://github.com/nvkelso/natural-earth-vector, geojson/:
#  ne_110m_admin_0_countries.geojson and ne_50m_geography_marine_polys.geojson
#
#  python -I make_places.py COUNTRIES.geojson MARINE.geojson ../globe/places.json
import json, sys
from collections import deque
countries = json.load(open(sys.argv[1], encoding='utf-8'))
marine = json.load(open(sys.argv[2], encoding='utf-8'))
The = {'United States', 'United Kingdom', 'Netherlands', 'Philippines', 'Bahamas', 'Democratic Republic of the Congo', 'Republic of the Congo',
       'Central African Republic', 'Czech Republic', 'Czechia', 'Dominican Republic', 'Gambia', 'Solomon Islands', 'Falkland Islands', 'Falkland Islands / Malvinas', 'United Arab Emirates',
       'French Southern and Antarctic Lands'}
def polys(geom):
    if geom['type'] == 'Polygon':
        return [geom['coordinates']]
    if geom['type'] == 'MultiPolygon':
        return geom['coordinates']
    return []
def shapes(features, name_of):
    out = []
    for f in features:
        name = name_of(f['properties'])
        if not name:
            continue
        for p in polys(f['geometry']):
            xs = [c[0] for c in p[0]]; ys = [c[1] for c in p[0]]
            out.append((name, p, (min(xs), min(ys), max(xs), max(ys))))
    return out
def inside(x, y, ring):
    n = len(ring); c = False; j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]; xj, yj = ring[j][0], ring[j][1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c
def hit(x, y, sh):
    for name, p, (a, b, c, d) in sh:
        if a <= x <= c and b <= y <= d and inside(x, y, p[0]) and not any(inside(x, y, h) for h in p[1:]):
            return name
    return None
#  Natural Earth's everyday English names, a few shortened
Short = {"People's Republic of China": 'China', 'United States of America': 'United States', 'Turkish Republic of Northern Cyprus': 'Northern Cyprus',
         'The Bahamas': 'Bahamas', 'The Gambia': 'Gambia'}
def country(pr):
    n = pr.get('NAME_EN') or pr.get('NAME')
    n = Short.get(n, n)
    return ('the ' + n) if n in The else n
def sea(pr):
    if pr.get('featurecla') in ('river', 'reef'):
        return None
    n = pr.get('name_en') or pr.get('name')
    #  (one name's accent lost in the source)
    return n.replace('R\ufffdo', 'Río') if n else n
land = shapes(countries['features'], country)
seas = shapes(marine['features'], sea)
K = 2  # cells a degree
H, W = 180 * K, 360 * K
grid = [[None] * W for _ in range(H)]
water = [[False] * W for _ in range(H)]
for r in range(H):
    lat = 90 - (r + 0.5) / K
    for c in range(W):
        lon = -180 + (c + 0.5) / K
        n = hit(lon, lat, land)
        if n:
            grid[r][c] = n
            continue
        water[r][c] = True
        s = hit(lon, lat, seas)
        if s:
            grid[r][c] = s
# sea cells no outline covers: the nearest named sea's
q = deque((r, c) for r in range(H) for c in range(W) if water[r][c] and grid[r][c])
while q:
    r, c = q.popleft()
    for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        rr, cc = r + dr, (c + dc) % W
        if 0 <= rr < H and water[rr][cc] and not grid[rr][cc]:
            grid[rr][cc] = grid[r][c]
            q.append((rr, cc))
# words: the Pacific and the Atlantic by hemisphere, "the" before seas
def words(name, lat):
    if name in ('Pacific Ocean', 'Atlantic Ocean'):
        return ('the North ' if lat >= 0 else 'the South ') + name.split()[0]
    if name.endswith(('Ocean', 'Sea', 'Channel', 'Strait', 'Passage', 'Bight', 'Sound', 'Inlet')) or name.startswith(('Gulf', 'Bay', 'Strait', 'Sea of', 'Gulf of')) or name.endswith(('Gulf', 'Bay')):
        return name if name.startswith('the ') else 'the ' + name
    return name
names = []; index = {}
rows = []
for r in range(H):
    lat = 90 - (r + 0.5) / K
    runs = []; last = None; n = 0
    for c in range(W):
        w = words(grid[r][c], lat) if grid[r][c] else 'the open sea'
        if w not in index:
            index[w] = len(names); names.append(w)
        i = index[w]
        if i == last:
            n += 1
        else:
            if last is not None:
                runs.append(f'{last}:{n}')
            last, n = i, 1
    runs.append(f'{last}:{n}')
    rows.append(' '.join(runs))
out = {'perDegree': K, 'about': f'What lies under each 1/{K} of a degree of latitude and longitude: {H} rows from 90N to 90S, each runs of name:cells from 180W east. From Natural Earth (public domain), countries at 1:110m and seas at 1:50m.',
       'names': names, 'rows': rows}
json.dump(out, open(sys.argv[3], 'w', encoding='utf-8', newline='\n'), ensure_ascii=False, separators=(',', ':'))
print(len(names), 'names')
