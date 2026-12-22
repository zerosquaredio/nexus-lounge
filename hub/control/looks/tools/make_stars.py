#  The stars (H50): the Yale Bright Star Catalogue (5th revised edition,
#  public domain) to magnitude 6, four numbers a star.
#  python -I make_stars.py ybsc5.gz looks/globe/stars.json
#  ybsc5.gz from http://tdc-www.harvard.edu/catalogs/ybsc5.gz
import gzip, json, sys
src, out = sys.argv[1], sys.argv[2]
stars = []
for raw in gzip.open(src, 'rt', encoding='latin-1'):
    line = raw.rstrip('\n').ljust(197)
    try:
        rah, ram, ras = int(line[75:77]), int(line[77:79]), float(line[79:83])
        sign = -1 if line[83] == '-' else 1
        ded, dem, des = int(line[84:86]), int(line[86:88]), int(line[88:90])
        mag = float(line[102:107])
    except ValueError:
        continue
    bv = line[109:114].strip()
    bv = float(bv) if bv else 0.6
    if mag > 6.0:
        continue
    ra = (rah + ram / 60 + ras / 3600) * 15
    dec = sign * (ded + dem / 60 + des / 3600)
    stars += [round(ra, 2), round(dec, 2), round(mag, 1), round(bv, 2)]
doc = {"about": "Yale Bright Star Catalogue, 5th revised edition (Hoffleit and Warren 1991, public domain), stars to magnitude 6: right ascension and declination (J2000, degrees), visual magnitude, B-V colour index, four numbers a star", "stars": stars}
open(out, 'w').write(json.dumps(doc, separators=(',', ':')))
print(len(stars) // 4, 'stars')
