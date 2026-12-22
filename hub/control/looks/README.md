# The hub's starter looks

Models a hub can use from its first day, all **CC0** (free to use, change
and share; credit given anyway). See
`docs/development/build_looks_content.md` §4 and §7.

| Folder | What | From |
|---|---|---|
| `library/` | The library of named looks: 38 names, 93 variants of models (seats, lamps, tables, plants, trees, rocks, food, ten animated pets…), and 11 names, 22 variants of floors and walls (wood, tiles, carpet, concrete, marble, cobbles, grating, plaster, brick, planks, wallpaper); `library.json` listing each with its words, map colour, a picture's metres, and its credit | Kenney: Furniture Kit, Nature Kit, Food Kit, Cube Pets; ambientCG's textures |
| `figures/` | Twelve figures people may choose, each with its walk, run and idle animations; `figures.json` their titles and credits | KayKit Adventurers with KayKit Character Animations (Kay Lousberg); Kenney Mini Characters |

Each pack's licence file is kept beside its files (`LICENSE-*.txt`).

## Using them

On the server the deploy puts them in `/srv/hub/control/looks/`:

    sudo hubctl library import /srv/hub/control/looks/library/library.json
    sudo hubctl look set thing:seat /srv/hub/control/looks/library/armchair-1.glb
    sudo hubctl look set thing:light /srv/hub/control/looks/library/floor-lamp-1.glb
    sudo hubctl look offer /srv/hub/control/looks/figures/knight.glb --title Knight

The first, box-made starter looks (door, portal, a board's stand, a
pedestal, a mob, three figures) stay in `hub/looks/`, made by
`test/starter_looks.ts`.

## Making them again

`tools/` holds the scripts that made them from the packs as downloaded
(the zips unpacked side by side): `build_starter.py UNPACKED REPO` does it
all. Along the way, `embed.py` puts a model's pictures inside it and keeps
only its true roots in its scene; `merge_anims.py` copies chosen clips from
KayKit's animation files into a character, matching bones by name and
leaving out tracks that never move (the hub takes at most 64 a clip);
`keep_anims.py` keeps 16 of a model's clips (the hub's limit), renamed;
`glbinfo.py` says what a model holds. Every file was checked by the hub's
own model checker before it was kept.

`build_surfaces.py ZIPS LIBRARY` makes the floors and walls from
ambientCG's downloads as they come (`ID_1K-JPG.zip`, from
`https://ambientcg.com/get?file=ID_1K-JPG.zip`): each one's colour map,
512 pixels a side, and its entry in `library.json` (the names it makes
replaced, the rest kept). The textures it takes, their words and their
metres are listed at its top.

## The globe and the stars

`globe/` holds what the 3D view draws a globe (H50) and a place's
`/sky stars` with: the Earth by day, NASA's Blue Marble (2002, from
Wikimedia Commons' "Whole world - land and oceans"), and at night, NASA's
Earth at night (Suomi NPP, 2012, Commons' "The earth at night"), each at
2048 and 4096 pixels across; and `stars.json`, the Yale Bright Star
Catalogue's 5,080 stars to magnitude 6 (Hoffleit and Warren, 1991). All
public domain, NASA's credited anyway. Served at `/web/globe/<name>`.
`places.json` says what lies under each half degree of latitude and
longitude ("the North Pacific", "Japan"), for where a satellite or the
sun is over: made by `tools/make_places.py` from Natural Earth's
countries (1:110m) and seas (1:50m), public domain, Natural Earth
credited anyway. `tools/make_globe.py`, `tools/make_stars.py` and
`tools/make_places.py` make them again from the downloads.
