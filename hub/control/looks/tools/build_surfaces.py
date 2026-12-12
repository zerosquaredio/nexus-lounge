"""Floors and walls for the hub's library, from ambientCG's CC0 textures.

    python build_surfaces.py ZIPS LIBRARY

ZIPS holds ambientCG's downloads as they come (ID_1K-JPG.zip, from
https://ambientcg.com/get?file=ID_1K-JPG.zip); LIBRARY is
hub/control/looks/library. Each chosen texture's colour map is made 512
pixels a side (a JPEG, its metadata left out) as NAME-N.jpg, and its name
and variant put in library.json (names made here replaced, the rest kept),
with its words, its map colour (the picture's average), how many metres
one copy covers as it repeats, and its credit.

Only the colour map is kept for now: the hub's 3D view shades floors and
walls by its own light. Normal and roughness maps would come with H35's
levels (build_looks_content.md decision 8).
"""

import io
import json
import os
import sys
import zipfile

from PIL import Image

CC0 = {"licence": "CC0-1.0", "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/"}

# name: (about, suits, [(ambientCG id, words, metres one copy covers)])
SURFACES = {
    "wood": ("wooden boards, on a floor", ["floor"], [
        ("WoodFloor051", "warm oak strips", 2),
        ("WoodFloor040", "pale pine boards", 1),
        ("WoodFloor043", "dark, worn boards", 1),
        ("WoodFloor070", "parquet", 1),
    ]),
    "tiles": ("tiles, on a floor or a wall", ["floor", "wall"], [
        ("Tiles141", "small white tiles", 1),
        ("Tiles143", "sandy stone tiles", 1.2),
        ("Tiles140", "dark stone tiles", 1.2),
    ]),
    "carpet": ("carpet", ["floor"], [
        ("Carpet012", "navy carpet", 1),
        ("Fabric026", "red carpet", 1),
    ]),
    "concrete": ("concrete, on a floor or a wall", ["floor", "wall"], [
        ("Concrete034", "smooth pale concrete", 2),
        ("Concrete049", "rough grey concrete", 2),
    ]),
    "marble": ("marble, on a floor or a wall", ["floor", "wall"], [
        ("Marble012", "white marble", 2),
        ("Marble016", "black marble", 2),
    ]),
    "cobbles": ("cobblestones, on a floor", ["floor"], [
        ("PavingStones138", "mossy cobbles", 1),
    ]),
    "grating": ("steel grating, on a floor or a wall", ["floor", "wall"], [
        ("MetalPlates017A", "steel grating with round holes", 1),
    ]),
    "plaster": ("plaster, on a wall", ["wall"], [
        ("Plaster001", "smooth white plaster", 2),
        ("Plaster007", "rough, weathered plaster", 2),
        ("PaintedPlaster017", "pale painted plaster", 2),
    ]),
    "brick": ("brick and stone, on a wall", ["wall"], [
        ("Bricks105", "yellow brick", 2),
        ("Bricks113A", "grey stone blocks", 1),
    ]),
    "planks": ("wooden boards, on a wall", ["wall"], [
        ("Planks040", "pale wooden boards", 2),
    ]),
    "wallpaper": ("wallpaper", ["wall"], [
        ("Wallpaper002C", "green mottled wallpaper", 1),
    ]),
}

SIDE = 512


def colour_map(zips, asset):
    with zipfile.ZipFile(os.path.join(zips, f"{asset}_1K-JPG.zip")) as z:
        name = next(n for n in z.namelist() if n.endswith("_Color.jpg"))
        return Image.open(io.BytesIO(z.read(name))).convert("RGB")


def main(zips, library):
    path = os.path.join(library, "library.json")
    with open(path, encoding="utf-8") as f:
        lib = json.load(f)
    names = [n for n in lib["names"] if n["name"] not in SURFACES]
    for name, (about, suits, variants) in SURFACES.items():
        entry = {"name": name, "about": about, "suits": suits, "variants": []}
        for k, (asset, words, metres) in enumerate(variants, 1):
            im = colour_map(zips, asset).resize((SIDE, SIDE), Image.LANCZOS)
            out = f"{name}-{k}.jpg"
            im.save(os.path.join(library, out), "JPEG", quality=82, optimize=True)
            r, g, b = im.resize((1, 1), Image.LANCZOS).getpixel((0, 0))
            entry["variants"].append({
                "file": out,
                "words": words,
                "colour": f"#{r:02x}{g:02x}{b:02x}",
                "metres": metres,
                "credit": {"text": f"{asset}, ambientCG", "url": f"https://ambientcg.com/a/{asset}", **CC0},
            })
        names.append(entry)
    lib["names"] = names
    lib["about"] = (
        "The hub's starter library (build_looks_content.md steps b and c): made by build_starter.py "
        "from CC0 packs by Kenney, and build_surfaces.py from ambientCG's CC0 textures; "
        "import with hubctl library import."
    )
    with open(path, "w", encoding="utf-8") as f:
        json.dump(lib, f, indent=2, ensure_ascii=False)
        f.write("\n")
    print(f"{sum(len(v[2]) for v in SURFACES.values())} floors and walls, {len(SURFACES)} names")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
