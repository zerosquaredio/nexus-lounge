#  The globe's pictures (H50): NASA's Blue Marble and the Earth at night,
#  each at 2048 and 4096 pixels across, as JPEGs.
#  python -I make_globe.py DAY.jpg NIGHT.jpg looks/globe
#  DAY: Wikimedia Commons' "Whole world - land and oceans.jpg" (8192 x 4096)
#  NIGHT: Commons' "The earth at night.jpg" (13500 x 6750); both NASA, public domain
import sys
from PIL import Image
Image.MAX_IMAGE_PIXELS = 200_000_000
day, night, out = sys.argv[1], sys.argv[2], sys.argv[3]
for src, name in ((day, 'earth-day'), (night, 'earth-night')):
    im = Image.open(src).convert('RGB')
    for w in (2048, 4096):
        im.resize((w, w // 2), Image.LANCZOS).save(f'{out}/{name}-{w // 1024}k.jpg', quality=85, optimize=True, progressive=True)
