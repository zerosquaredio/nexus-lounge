# The hub's own areas: a design

Status: the owner's vision (2026-12-23). The white entryway (§6) and dynamic
places (§7) are live (2116a848); no place on the live hub is dynamic yet.
The parts it stands on (a sphere room, gates with frames, see-through
gates, Earth Orbit) are live.

## 1. The owner's vision

1. **The entryway:** a spherical room with a see-through floor, so the
   white is seamless, with no corners. People appear facing the chairs and
   the TV in the middle. The only way out is behind them: a door, probably
   white.
2. **The outdoor space it leads to:** retro 1950s, perhaps Fallout in
   style, but unfinished: half of it dissolving back into green wire
   frame, as if partly rendered. A couple of buildings, maybe a
   playground. In one corner a large 50s science-fiction rocket on fins,
   with a ramp or stairs up to a portal, to Earth Orbit or to another space
   room that leads there.
3. **Night City** (name open), through another gate from the outdoor
   space: a large cyberpunk city scene, with food stalls we have, and
   doors to shops and rooms: the futuristic room, the Blade Runner style
   apartment, maybe an arcade, and more later.
4. **Also from the outdoor space:** the doors to the Workshop and the
   Garden.

```
Entryway -- white door -- The 50s lot -+- rocket -- (space room) -- Earth Orbit
                                       +- gate -- Night City -+- apartment
                                       |                      +- arcade, shops, stalls
                                       +- Workshop
                                       +- Garden
```

## 2. What exists, and what's needed

| Part | Have | Need |
|---|---|---|
| White sphere | `/shape here sphere` (under gravity, a glass floor across its middle), `/sky white`, `/tint off`, `/grid off` | **built** (§6): shadows on a glass floor |
| Facing the TV on arrival | through a gate one faces into the room | **built** (§6): `/start here` |
| White door | doors on the owner's node; a gate's `frame` | to add to the live library: Karan Sahu's Sci Fi Gate, CC BY 4.0, ready in `art-drafts/gate-frames/white-door.glb` |
| Half-rendered look | Nothing in the world view | an effect by place: past a line, things are drawn as green wire, with a ragged, slowly moving edge |
| 50s buildings, playground, rocket | None gathered | a search (CC0, CC BY; nothing of Fallout's own) |
| Portal up a ramp | gates sit in a place's walls | a gate that stands free, on a thing or at a height; walking up a ramp |
| City | Dragon Gate Inn, Vaporwave Tokyo, Lucky Cat Chop House, the apartment (all CC BY 4.0, on the owner's node) | a street and filler buildings within Low's 300,000 triangles; the chosen models in the hub's library |
| Earth Orbit | live | its gate moved from the Workshop |

## 3. To decide

- **Where the live objects and the greeter go:** they stand in the
  entryway today. Proposed: the greeter stays, the objects move to the lot.
- **A quick way on** for people who come back often.
- **Names** for the outdoor space and the city ("Night City" is the name
  used in Cyberpunk's games).

## 4. Decided (the owner, 2026-12-23)

- **The boards' doors move to the 50s lot,** new boards' too. Each is a
  door or a portal **dressed in the board's own ANSI art** (or art like
  it), the art seeming to **bleed out onto the wall around it**; when it
  opens, an ANSI portal picture shows inside. The hub already draws ANSI
  as pictures (`ansi_image.ts`) and a gate's fill takes a picture. Needed:
  the bleed (the art's characters thinning and scattering outwards over
  the wall, perhaps dripping slowly), the open picture (a swirl in block
  characters, moving), and a stand-in for a board that offers no art.
- **The Cellar and the Void stay.**
  - **The Void is reached by a thing, not a door:** a swirling crystal
    ball with a glimpse of the Void in it; used, it takes one there (after
    SteamVR's spheres with a scene inside, put over one's head to go). A
    new ability any builder's thing could have: *takes you to* a place.
    Needed: the setting, the same rules as a gate (who may enter), a way
    back (a twin ball in the Void), the move itself (the ball growing round
    one's view; a plain fade for those who want less motion), and words for
    text and the map. In VR later, by lifting it to one's face.
  - **The Cellar is reached by a way down:** a metal hatch or stairs in
    the ground of the lot. The same *takes you to*, on a hatch model that
    opens; stairs one walks down would need floors at more than one height.

## 5. Order proposed

1. The entryway, with a start spot and facing, and the white door.
2. The outdoor space, plain: its models, its doors, the boards' doors in
   their ANSI art; the crystal ball and the hatch.
3. The half-rendered effect.
4. The rocket and its portal.
5. The city, one street first; then its rooms one at a time.

## 6. The entryway, tried (2026-12-23)

On a local hub, at Medium and Low: a sphere 24 m across, `/sky white`,
`/grid off`, `/tint off`, and **no floor or wall picture** (a picture is lit
as a surface is, so it shaded to grey and showed a horizon). The radiola and
its two chairs in the middle, people arriving 5 m south facing them, the
white door behind them on the south wall. Built for it (space 1.42):

- **A place's start** (`start`: a spot and a facing; `/start here`, `/start
  none`, **People arrive here** in Floor & walls), used by whoever comes in
  by no door or gate; several side by side, then in rows behind.
- **A sphere's glass floor** shows shadows (Medium and High), and
  `/tint off` clears it too.
- **`fit_model.ts --glow`** on a material with no picture: the white door
  stays white in the shade.

**On the live hub (2026-12-23):** the white door leads to the Garden until
the outdoor space exists, and the Cellar is down from the Garden.

- The chess table and its two chairs are in the Workshop for now (the
  owner's).
- The boards stay in the white room for now (the owner's, 2026-12-23), to
  the left and right of the chairs, each fixed there (§7).
- Not yet: a soft shadow under things at Low; the door's leaves opening.

## 7. Dynamic places, and where boards stand (2026-12-23)

The owner's: "a way to designate rooms as dynamic, where things like BBS
and board doors could appear and be randomly placed until an admin has a
chance to move and fix them somewhere." **Built** (space 1.42):

- **A place's `dynamic`** (`/dynamic on`, **New boards appear here** in
  Floor & walls; the hub's admins). A board with no spot of its own stands
  there, scattered clear of doors, gates, built things, the arrival spot and
  the other boards. The spot is by chance but comes from the board's name,
  so it stays put until something is stood on it. With several dynamic
  places each board keeps to one; with none, the entryway, as ever.
- **A board fixed** (`/board NAME here`; `loose` lets it go): the place's
  `spots`, as `leaf:NAME`, in one place at a time (`World.standsIn`).
- **What goes with it:** its live objects. **The doors to a board's rooms
  and a MUD's entrance:** a new one opens on a wall of the place its board
  stands in, and then stays; `hubctl world door` moves it, as before.
- *Not yet:* dragging a board in build mode; a list for admins of what
  hasn't been fixed yet; other new things (gates, members' objects) turning
  up there; the ANSI doors (§4); a newcomer drawn as wire frame until its
  sysop finishes it.

## 8. The outdoor space's look (2026-12-23)

The owner's: **realistic, not cartoony**; it could be a small run-down,
derelict or post-apocalyptic town or neighbourhood. A first search for CC BY
models (rockets, buildings, playground, street) is shortlisted with pictures
outside the repo, in `art-drafts/lot-picks`; nothing downloaded or chosen
yet. To be built on a local hub first.

The rocket: the owner likes R2 (riveted steel) or R4 (the A5) best; both to be
tried on the local hub at full size.

### Built (2026-12-23), live the same evening

"The Old Street", 64 by 72 m: a road with a gas station, two derelict houses,
a trailer, a water tower, a motel sign, a playground and wrecked car, turning
to green wire at its north-west end, sky included. R2 is the portal rocket (its
hatch a gate, to the Earth room), the worn R4 lies crashed by the playground.
The white door in the south leads to the entryway. 39 things; all the
downloaded models CC BY 4.0, the ground's pictures CC0.

What it needed of the hub (space protocol 1.43):

- **A place's own model**, `/scene NAME`, or "Scene" in Floor & walls: the
  model stands in place of the room's floor, walls and ceiling. The city and
  the futuristic room can use it too.
- **Out of doors:** a scene whose extras say `outdoors` (`fit_model.ts
  --outdoors`) is lit by sun and sky, and by a brighter plain light at Low.
- **Whole frames:** a gate's frame whose opening says `whole` is drawn whole,
  not cut at the wall: the rocket stands both sides of it.
- The sky is unlit in the model, so High's glow leaves it alone.

The owner's (2026-12-23): **what a scan is missing is filled in with wire.**
The old farmhouse has its lost back wall and its first roofline drawn so. To
be used again wherever a scanned model has gaps in this place. (The farmhouse
itself gives way to a general store, below.)

Left, for later:

- Doors from the street to the Workshop and the city; a diner.
- A real ramp and gates that stand free of a wall.
- The 2D map names every tuft of grass; scenery could go unnamed there.
- The cellar hatch by the road is only scenery until things can take you
  somewhere.
- A lighter first visit: the street is about 70 MB of models at the higher
  details; smaller pictures, or the far things later.

**Live:** the entryway's white door leads to the street. The Garden, which
that door used to reach, has a white door of its own in the street's east
wall; the rocket leads to an airlock in Earth Orbit.

## 9. The city's first street: layouts offered (2026-12-25)

Four, to scale, drawn as a plan and a rough view each (kept outside the
repo, `art-drafts/city-layouts`); the owner to choose:

- **A, the Alley** (44 x 44 m): a lane 8 m wide that turns into a small
  court. The least in view at once. No room for the dragon gate, the inn or
  Vaporwave Tokyo.
- **B, the Long Street** (32 x 72 m): straight, 14 m wide, stalls down it,
  towers beyond its end. The most street in view at once.
- **C, the Night Market** (56 x 56 m): a square 40 m across, room for all
  we have and for a crowd. The most in view from its middle.
- **D, Round the Block** (60 x 60 m): a lane 9 m wide round one block with
  Vaporwave Tokyo in it; never all in view.

In all: arrival from the Old Street in the south, doors to the arcade, the
apartment and the futuristic room, and a way on to a next street later. Not
settled: Vaporwave Tokyo, the inn and the Lucky Cat are more stylised than
the realistic look asked for (§8), and Vaporwave Tokyo alone is 142,000
triangles as made, of the 300,000 Low allows a place. The arcade room is not
made yet.

**Chosen: B, the Long Street** (2026-12-25). The look, realistic or
stylised, is still to be settled; candidates for each, judged by their pages
and pictures only (nothing downloaded; boards in `art-drafts/city-layouts`):

Realistic:

| For | Model | Licence | Triangles |
|---|---|---|---|
| Dragon gate (ours) | [Cyberpunk Torii Gate](https://sketchfab.com/3d-models/cyberpunk-torii-gate-e566e56d4bf0450eba2e20d6a2a9fd3b) (Julio C.) | CC BY | 8,140 |
| Corner store | [Old Japanese Store](https://sketchfab.com/3d-models/old-japanese-store-d3442a89f7ff43ed9867d305b8951be0) (Frid.blend) | CC BY | 498 |
| Old store, four floors | [Old Japanese Store / Lowpoly](https://sketchfab.com/3d-models/old-japanese-store-lowpoly-baa1a12ed0984143adde52b5e165e288) (Frid.blend) | CC BY | 4,944 |
| Brick shop | [Japanese Shop 3](https://sketchfab.com/3d-models/japanese-shop-3-b8c9864f973a491fbfdc6dc0c96ed58e) (Christian Camelo) | CC BY | 892 |
| Small shop | [Asian Shop 1](https://sketchfab.com/3d-models/asian-shop-1-0e5f7674f7b048ca83f8a61d2857a621) (abhayexe) | CC BY | 4,316 |
| Apartment wall kit | [Modular Urban Apartments Facade](https://polyhaven.com/a/modular_urban_apartments_facade) (Poly Haven) | CC0 | 118,215 |
| Fire escape | [Modular Fire Escape](https://polyhaven.com/a/modular_fire_escape) (Poly Haven) | CC0 | 11,322 |
| Roller shutter | [Rollershutter Door](https://polyhaven.com/a/rollershutter_door) (Poly Haven) | CC0 | 1,104 |
| Towers beyond the end | [Asian Themed Low Poly Night City Buildings](https://sketchfab.com/3d-models/asian-themed-low-poly-night-city-buildings-9f0343aff4814b758dc6e905aba5b5e0) (99.Miles) | CC BY | 6,435 |
| Small shop, second kind | [Asian Shop 4](https://sketchfab.com/3d-models/asian-shop-4-faf3e64f0c1e4d53bf2e513c2113542e) (abhayexe) | CC BY | 4,531 |
| Drinks cart (ours) | [飲料攤販](https://sketchfab.com/3d-models/e9e13649d803481e8ab7e55982225c76) (T-C) | CC BY | 10,094 |
| Food stall | [Chinese Food Stall in London](https://sketchfab.com/3d-models/chinese-food-stall-in-london-4c860ac992c74547b3dbcb802b52ea98) (Pukka Films) | CC BY | 62,847 |
| Drinks machine | [Japanese Vending Machine (Game Ready)](https://sketchfab.com/3d-models/japanese-vending-machine-game-ready-ad6fbf4844504b4f8321a990fcc4d3bf) (erlangga da) | CC BY | 336 |
| Dumpster | [Dumpster (CyberPunk) Game Assets](https://sketchfab.com/3d-models/dumpster-cyberpunk-game-assets-b0d0304c927b450d904163fa43978519) (EXHALE) | CC BY | 2,628 |
| Poles and wires | [Japanese Traffic Assets](https://sketchfab.com/3d-models/japanese-traffic-assets-1a4833770ace4df6aecfdabb76e36d60) (Erik Kinč) | CC BY | 29,480 |
| Upright neon sign | [Game Ready Japanese Small Vertical Neon Sign](https://sketchfab.com/3d-models/game-ready-japanese-small-vertical-neon-sign-5849c107ecb7472bb1eef028f5b97f0d) (Alex Bes) | CC BY | 7,094 |
| Purple neon sign | [Japanese Neon Street Sign](https://sketchfab.com/3d-models/japanese-neon-street-sign-c91524e74c8c463ca3ddf71bc73911db) (McManus Media) | CC BY | 8,558 |
| Manga cafe sign | [Japanese sign board 003](https://sketchfab.com/3d-models/japanese-sign-board-003-66a9f233bbaa43e0a91f1eb9d8353356) (sa6) | CC BY | 596 |
| Paper lanterns | [Japanese paper lanterns collection](https://sketchfab.com/3d-models/japanese-paper-lanterns-collection-484f311e91514be482f36234aad3934c) (patrakeevasveta) | CC BY | 18,112 |
| Air conditioner | [Exterior Aircon Unit](https://polyhaven.com/a/exterior_aircon_unit) (Poly Haven) | CC0 | 18,986 |

Stylised:

| For | Model | Licence | Triangles |
|---|---|---|---|
| Dragon gate (ours) | [Cyberpunk Torii Gate](https://sketchfab.com/3d-models/cyberpunk-torii-gate-e566e56d4bf0450eba2e20d6a2a9fd3b) (Julio C.) | CC BY | 8,140 |
| Lucky Cat (ours) | [Sony Robot Challenge - Lucky Cat Chop House](https://sketchfab.com/3d-models/sony-robot-challenge-lucky-cat-chop-house-afe61cff49d94971a1f11811a4f15d73) (joshopel) | CC BY | 67,408 |
| Izakaya (pub) | [Izakaya - Low Poly Building](https://sketchfab.com/3d-models/izakaya-low-poly-building-3f43e5429171408e9bd19553ea813364) (BenMaher) | CC BY | 2,497 |
| Ramen shop | [Ramen Shop](https://sketchfab.com/3d-models/ramen-shop-c5ff897208c843378dc04a3406f88bd7) (hui.an.michelle.li) | CC BY | 2,456 |
| Noodle kiosk | [Cyberpunk Noodle Kiosk – Environment Prop](https://sketchfab.com/3d-models/cyberpunk-noodle-kiosk-environment-prop-443d2448daf441ffa7cfdcce8169610e) (Marina Belov) | CC BY | 207,473 |
| Old block of flats | [Old building / Cyberpuhk stylized](https://sketchfab.com/3d-models/old-building-cyberpuhk-stylized-60c1ef4fe0414fc08af6df5f90f03cac) (Artemis) | CC BY | 75,502 |
| Hong Kong flats | [Low Poly Hong Kong Inspired Apartment block](https://sketchfab.com/3d-models/low-poly-hong-kong-inspired-apartment-block-a84ee57a58c6446491c3c21194549fb0) (Dazariath) | CC BY | 8,256 |
| Tower with lit windows | [Cyberpunk skyscraper](https://sketchfab.com/3d-models/cyberpunk-skyscraper-e7c9ef989822425e9a0e09c37b79170f) (Artemis) | CC BY | 43,610 |
| Neon city beyond the end | [Cyberpunk City - #1](https://sketchfab.com/3d-models/cyberpunk-city-1-14d2eaa145ee42938e004115871adf6c) (John Doe) | CC BY | 64,216 |
| Neon alley, for a side lane | [Alley](https://sketchfab.com/3d-models/alley-2a1f3ab8aec249b5b7505b0f735b8cb8) (tl0615) | CC BY | 2,458 |
| Drinks cart (ours) | [飲料攤販](https://sketchfab.com/3d-models/e9e13649d803481e8ab7e55982225c76) (T-C) | CC BY | 10,094 |
| Ramen stall | [Japanese Ramen Stall](https://sketchfab.com/3d-models/japanese-ramen-stall-2e3ea2a141324c29be0a20d3bfe0c90d) (J. Beltran) | CC BY | 5,553 |
| Ramen machine | [Ramen Vending Machine](https://sketchfab.com/3d-models/ramen-vending-machine-3d3c8affeaa44620b7a04fa4a987ff99) (JustFaith) | CC BY | 53,215 |
| Drinks machine | [Cyberpunk Vending Machine (NEO-FIZZ 2000)](https://sketchfab.com/3d-models/cyberpunk-vending-machine-neo-fizz-2000-db0832d76c194237b08af63d810cb2f3) (te1ko) | CC BY | 4,526 |
| Neon station | [Cyberpunk station](https://sketchfab.com/3d-models/cyberpunk-station-36a716f3ce0c47f2a37a424789414b90) (Daniel.Orlando.Tapia) | CC BY | 275,800 |
| Neon sign set | [Neon Signs](https://sketchfab.com/3d-models/neon-signs-307e887d740649f88fbc77b061f3a742) (Shalmon) | CC BY | 355,584 |
| Moving neon sign | [Cyberpunk animated japanese LED neon sign](https://sketchfab.com/3d-models/cyberpunk-animated-japanese-led-neon-sign-fab087c62fc3459a8b7664757d980c28) (YD Visual) | CC BY | 328 |
| Diner sign | [Cyberpunk Diner Sign (Japanese)](https://sketchfab.com/3d-models/cyberpunk-diner-sign-japanese-6ffce0f168534501bdd9199847d57831) (LukeMarsh201) | CC BY | 2,974 |
| Sushi sign | [Neon Sushi Sign](https://sketchfab.com/3d-models/neon-sushi-sign-5b149cbbabaf4aefbbd06e4153aaf2f3) (Lilian Milam) | CC BY | 262 |
| Paper lantern | [Japanese paper lantern](https://sketchfab.com/3d-models/japanese-paper-lantern-4450069fee444ae0920aa5babd5d9239) (Abel Gamero) | CC BY | 1,312 |

Left out: Taiwan style Signboard and Hong Kong signs pack (real brands on
them), Hong Kong monster building pack (its pictures come from a CGTrader
model), HW 4 Cyberpunk Sci-fi Building (after another artist's concept),
Japanese Shop 2 (its picture is not the maker's). To check on download: brands
on the drinks machine and food stall, the poster in the traffic set, and each
sign of the neon set. The noodle kiosk, station and neon set need cutting down.

**Live** (2026-12-25), the owner's choice of look: a mix, realistic
buildings with the stylised board's neon. Its tools and
models are in `art-drafts/city` (`tools/make.sh` builds the street, about 12 s).

- The place is the road alone, 14 by 72 m; the buildings stand outside its
  walls, one model with the towers and the sky. Its light is worked out
  beforehand and kept in the model, so it looks much the same at each detail.
- The wet road is see-through where the puddles are, over a copy of the signs
  and shopfronts upside down. At Ultra it reflects the street itself instead
  (`hubWet`, [build_client.md](build_client.md)).
- **A small dragon gate** (the owner's; live 2026-12-27) in place of
  the airlock between this street and the Old Street, both sides: one side arch
  of the big gate, its outer post and half its roof on both sides
  (`art-drafts/city/tools/small_gate.py`), seen through.
- What's beyond a see-through gate is built only once one's view is within 14 m
  of it with its opening in sight (`space_gateways.js`), a soft haze till then:
  here it's 32 MB that most who arrive never need. Never at Low, which draws
  a haze anyway.
- Lucky Cat, a wok stall, two drinks carts and six machines stand in it as
  things. A door leads to the Old Street and back.
- Its credit names all 17 makers, with links. The library cut credits to 200
  characters: it now takes 3,000, and refuses a longer one rather than cut it.
- What it needed of the hub: `fit_model.ts --stay` (a place's model kept where
  it stands, without daylight), and the 3D view's sheet that catches shadows
  no longer hides see-through ground.
- Drawn on the owner's PC at 60 fps at each detail: Low about 530,000
  triangles and 250 calls, Medium 700,000 and 430, High 1.9 million and 1,080
  (each pass over the scene counted).

Left (it went live with these open, for the owner to walk through):

- Low's limit is 300,000 triangles a place: the street needs a lighter copy of
  its own. The hub's was refused (41,846 triangles, of 30,000 allowed a room).
- About 55 MB fetched on a first visit at Medium: smaller, or in parts. (Live
  2026-12-25: a third fewer triangles, its shopfronts thinned, and a
  Low copy of its own; `build_asset_levels.md`, *Whole places, lighter*.)
- The apartment's and the future room's doors, and the arcade, are only fronts.
- The dragon gate's posts can be walked through; the gate is part of the
  street's model.
- Coming out on the Old Street, the view starts with the door's frame in the way.
- A model without normals is black at High: work them out as it loads.
- `hubctl library import` puts a changed file right but keeps the old credit:
  the Lucky Cat's should say its cut-out figures were removed (CC BY asks for
  changes to be said). Let the import set the credit as well.

**Models' own ground** (live 2026-12-25, the owner's: one waded through the water
tower's slab, and a click on it did nothing). The 3D view finds, from a thing's
or a gate frame's shape, the level surfaces under 0.75 m wide enough to stand on
(`web/ground.js`, 1 to 14 ms a model, once). People are drawn on top of them and
a click there walks; a held or right click is still the thing's. The hub's word
of where people are stays flat. Things' hidden built-in shapes no longer catch
clicks. Later, with the hub knowing of it: higher floors and stairs; steps too
narrow to count now (the ruined house's); people seen through a gate stand on it too; clicks
past small plants.

**Solid walls and the alleys** (live 2026-12-25, the owner's: the two
dumpster alleys couldn't be walked into). A place lists its own `solids` (the
buildings, dumpsters, poles, the dragon gate's posts); a built thing is `solid`,
as a whole or in parts, which `looks/tools/solid_parts.ts` measures from its
model at body height. The hub stops people there, the page slides them along a
wall, the camera stays out of the tall ones and the map draws the place's. The
Long Street's place is now 30 m wide: its road, both alleys and the front of the
arcade. Space protocol 1.46.

- The Old Street's things made solid (live 2026-12-25): the houses,
  trailer, gas station, water tower's legs, rocket, poles, trees' trunks, car and
  barriers (`art-drafts/lot/tools/solids.py`). The half-drawn house is entered by
  its wire side; the playground, grass and cellar hatch stay as they were. The
  camera keeps out of wide solid things 3 m tall or more.
- The old farmhouse replaced (the owner's: poor close up; live
  2026-12-25) by a general store: "Abandoned Building Shop" by YadroGames, CC BY
  4.0, its sign repainted, its door opened, so one walks in to the counter. The
  farmhouse stays in the library. Later: something on its shelves, a keeper.
**Not sticking to them** (live 2026-12-25, the owner's: brushing a
solid thing stopped one dead). Keys: the page steers along a thing just before
one is at it, and sideways past its end or a post (`Slider`, `web/own_walk.js`).
Clicks: the shortest way round (`web/way_round.js`), sent to the hub a leg at a
time. The Neo-Fizz machines' front is the model's side: turned to suit, and
moved into the alleys, clear of the shops' doors.

- Clicks on people, things, doors and gates go round what's in the way too (on
  the live hub 2026-12-25).
- Later: thrown things stopped by solids; something to find in the alleys (a hidden
  door, stairs down to the Cellar).

- **The arcade** (the owner's idea, 2026-12-25; layout B picked): a
  large eight-sided room, a big screen high on each wall, a terminal like an
  arcade machine under each. At a terminal one plays a cyberpunk game full
  screen, and it is cast to that wall's screen for all to see; or casts one's
  desktop, a window or other content there. Standalone games about the room.
  Proposed: pictures carried by the voice server (LiveKit; its passes allow only
  the microphone today), games run as a view's package does (sandboxed, no
  network) and hand their frames to the page; first one screen, end to end. Agreed:
  each terminal has a game of its own; casting a desktop is for the owner and
  those they allow at first, games for everyone. To settle: turns at a terminal,
  moderators stopping a screen, how many screens move at once at each Detail
  and on the server's 500 Mbit/s. Layouts and picks: `art-drafts/arcade`. Games
  that ran cut off from the internet, all MIT: Neon Drift (gauravp-dev), HexGL
  (BKcore; its analytics to be taken out), Underrun (phoboslab). A light-cycle
  game and a hacking puzzle to be our own: those found carry a film's or a
  game's name.
- **The arcade, built on the test hub** (2026-12-25; space protocol 1.47):
  - *How it works.* A game is a folder in `hub/control/games` (or `games` beside the
    hub's database, for those its admin adds) with a `game.json`; it runs in a
    sandboxed frame with no network, in the player's own browser. A built thing's
    `arcade` fact names its game, `casts` the thing whose `screen` is `cast`. The
    player's page copies the game's picture and sends it through the voice server
    (room `screens-PLACE`, H.264, 1280×720 and 640×360 at 30 a second); each watcher
    fetches only what's in sight, at the size it's seen (Low 2 screens, Medium 4,
    High 8). One player a terminal; the place's owners and moderators can end a turn.
  - *Measured* (one fast computer, test hub): Neon Drift and HexGL at 174 frames a
    second while cast; about 0.5 Mbit/s for the small picture, 2.4 for the large.
    With the player's processor slowed 20 times, casting cost the game near half
    its rate, so a game under 50 a second is cast at 20, 12, then 6. Not measured:
    a real slow computer, more than two playing at once, over the internet.
  - *The room.* `art-drafts/arcade/tools` (room.py, machines.py, art.py, place.py):
    eight terminals in a ring, eight screens, 16 machines along the walls, five of
    them neon ones that play too. A place's start may say `up`, how far up one looks
    on arriving.
  - *The street door and a second game* (2026-12-25, on the test hub): a neon
    passage through the Long Street's ARCADE front to a door on its east wall.
    Underrun (Dominic Szablewski, MIT) ships with the hub beside Neon Drift; the
    terminals take turns between them. Two playing at once, a third watching:
    no slower for any of them on this PC.
  - *Live* (2026-12-26 UTC, hub b0e4542c), with the two games shared between the
    eight terminals; guides in `docs/user/the_common_space.md` and
    `docs/admin/voice_server.md`. Next: more games; more than two playing at once,
    and over the internet, still to be tried.
  - *Found on the way, and fixed* (not live yet): told to stop, the hub waited for
    every open connection to end, so a silent one held it until the system stopped
    it by force after 90 seconds. Now they're cut after a second (`src/stopping.ts`).
  - **HexGL can't go on the public hub yet:** its licence says MIT, but nine of its
    files still say CC BY-NC 3.0, and its README says a file's own notice wins. The
    author has been asked (its issue 76, open). Test hub only.
  - *Later:* casting a desktop or a window (the owner and those they allow, first);
    the game's sound at its screen (the wall is silent now); watching a wall screen
    full screen; a limit on a turn while others wait; the fortune teller, its ZOLTAR
    sign replaced; sitting on the bench.
  - *Kept separate for now* (the owner, 2026-12-25): each terminal runs its own
    game, and the work goes to the world's design. Later, if wanted: high scores
    shared in the room, and matches between terminals, the hub relaying the moves
    (our own light cycles, up to eight riders, would suit it).
  - *What it is in the world* (the owner, 2026-12-25): the hub uses one's
    cyberdeck to make the game for them, in their browser. Everyone carries a
    deck, node or none (resource_node.md), so everyone can play. Casting a
    desktop or a window goes the other way, something of one's own put up in the
    world, so it needs a node, besides being the owner or someone they allow.
    Proposed: while one plays, a cable from their deck to the terminal, and the
    floor line from it to its screen lit.
  - *The cable, built on the test hub* (2026-12-25; `web/space_cables.js`): the two
    settings below. A thing's `cable` fact (on, off, a colour, or auto; `/cable`, or
    its panel's Look), a person's `using` (told by their page: `space.using`) and
    `plug` (/me, beside their deck). Boards and portals always have one. Shown up
    to 7 m, in the 3D view; and the floor line from a terminal to its screen while
    it's played. Later: on the flat map and in words too.
  - *The cable as an object's setting* (the owner's idea, 2026-12-25): whether a
    wire shows from one's deck while one uses a thing. Proposed: on by default for
    what's electronic (game terminals, node and board terminals), off for the
    rest, set either way by its builder; seen without the Wires switch (that one shows
    data connections, and is off at first).
  - *Where one plugs in, as a person's setting* (the owner's idea, 2026-12-25):
    their deck, a hand, a data port at the side of the neck behind the ear, or at
    the back of the neck; perhaps other places (a wrist, a temple). Proposed: the
    deck by default, the hand for those who carry none, any of them to choose with
    a deck or without, or no cable at all; kept with one's deck choice, and seen
    by others. Placed by the figure's bones; one without them, from the middle of
    its body. Later: a small port drawn there, its look to choose.
- **The apartment** (live 2026-12-26): a main
  room of our own, 10 by 7.5 m, with a rain window over the city, a kitchen and bar,
  a lounge, a fish tank, a desk and shelves; a 3.2 m hallway from it to the owner's
  Neon Moon Bedroom (dylanheyes, CC BY 4.0), the moon seen down it from the lounge.
  One comes by a lift, from the Long Street's APARTMENTS front. The radio and the
  laptop there are the live ones. Its light is worked out beforehand and painted
  into its pictures (`art-drafts/apartment/tools`: concept.py the design, room.py
  the light, place.py the place and its things); the fan, the rain and the traffic
  move, 24 s round.
  The bedroom, 294,000 triangles alone, was thinned to 73,000; the whole is 117,000.
  - **A real aquarium** (the owner's choice; live 2026-12-27) in place of
    the flat picture of one: NeoT1's "Room aquarium" laid out along our 2.5 m tank,
    let 0.3 m back into the wall, 1.25 million triangles down to 248,000, with
    BlueMesh's betta and a school of Ra_in_coat's striped cichlids (all CC BY). Lit
    beforehand; twelve fish, bubbles and swaying plants on one skeleton, 24 s round
    (`art-drafts/apartment/tools/aquarium.py`, `aquarium_finish.py`; its light
    version for Low, `aquarium_low.py`).
  - Lesson: a thing is sized by its resting pose, so a skeleton's parts must rest
    inside the thing, or it's drawn small.
  - Later: a terrarium with a lizard or turtle (the owner's), from Nullified's
    "Complete aquarium with BackToNature bg" (CC BY): bark, root, stones, plants.
  APARTMENTS on the street has a lobby now, the lift at its end. For it the hub
  learned to read photos 4096 a side at full colour, and leaves large dark
  pictures as photos in its Low and Medium copies (compressed, they blotch);
  and its JPEG decoder takes under half the memory it did (vendor/jpeg-js). Later: the hallway's two shut doors could lead somewhere;
  the window seat and the bed can't be sat on.
  Seen once, not explained (2026-12-26, live): one's own avatar gone but for its
  deck on sitting on a bar stool; back after a reload. Not repeated on the test hub
  with the same avatar (each seat, Detail and way of sitting, by the lift, and
  the view's culling checked). If it's seen again: Detail, how long the page was
  open, whether standing brings it back, and the browser's console. The ready-made apartment model stays on the node.
- **The Futuristic Room moves to the street** (the owner's; live
  2026-12-26, and off the test board): the room the test board published (denis_cliofas, CC BY 4.0),
  its furniture and seats as they were, now a place of the hub's own. A board's
  door can't be given a spot in a hub place (the hub checks a place's `spots`
  against its own exits), and it would have needed the test board running.
  The FUTURE ROOM front has a passage now, SciFi Doorway (Philip Gilbert, CC BY
  4.0) at its end, its leaves parting; inside, the room's own yellow door, cut
  free and made to slide. Walls and furniture stop people.
  `art-drafts/future-room/tools`: make.sh the models, place.py the place and its things.
  Fixed on the way: someone still walking as they came through a door that turns
  them came out facing askew (the view turned bit by bit, and each step on the way
  told the hub to face half round); the view now turns at once in a new place.
  Later: at Low, dark rooms are very dark (the plain light only); a spot for a
  board's door in a hub place, for the boards' move to the Old Street.
- **Nightwire at an arcade terminal** (the owner's find, 2026-12-25; later, after
  the first games): github.com/Cyb3rRon1n/nightwire, MIT, a cyberpunk role-playing
  game for one or a group, run by an AI game master; slow and readable, so good to
  watch on a wall. Not a game that runs in the player's browser: it needs its
  own server and a language model, so it would run on the owner's computer
  behind the hub, not on the VPS. Before that: have the hub say who each player
  is (it has no sign-in of its own), leave out its optional picture maker (that
  model's licence forbids commercial use) and find out what made the pictures
  that come with it.
- **Zork I, II and III on the arcade's cabinets** (the owner's, 2026-12-27).
  Microsoft, Xbox and Activision put their source under MIT on 2025-11-20
  (github.com/historicalsource/zork1, zork2, zork3; LICENSE and `COMPILED/*.z3`,
  about 90 KB each, seen in all three). The licence is for the code: no box art,
  no logo, no trademark rights, so the names only say which game it is.
  *Live* (2026-12-27, on three retro machines). The original story files run unchanged on
  a small interpreter of our own (`story/zmachine.js`, version 3 only): ifvms.js
  makes code as it goes, which the games' sandbox forbids. Compared with ifvms.js
  over 700 random commands a game, word for word the same. Real text, so a phone
  can type to it and a screen reader read it. It goes on where the player left
  off, and SAVE keeps one place, both in their browser.
  - Later: the cabinet's own screen in the room showing the game live. The retro
    machines cast to no screen, so what's played there can't be watched.
- **Games as things people can share** (from the owner's question, 2026-12-27; now
  part of [build_arcade_parts.md](build_arcade_parts.md), the owner's of 2026-12-28). Today a terminal is an ordinary built thing whose `arcade`
  fact names a game folder on the hub; only the hub's admin can add a game. Later:
  a game folder in someone's node, shared like a model, that a terminal can name;
  copying the terminal would keep the name, and the folder could be copied node to
  node where its licence allows. The hub already knows each package by a hash of
  its files, and runs it sandboxed with no network, so where it came from would
  matter less. Needs: a control for it in the terminal's panel, size limits, and
  who may bring in code (the place's owner, or the hub's admin first).
- **A cabinet's game that lasts** (the owner's, 2026-12-27; agreed). Before, leaving
  the game, or a page slowed in the background for 45 seconds, ended the turn and
  the game. Asked for: a session kept until it's reset, it ends, or nobody has used it for
  a while, and players able to hand over the controls.
  - *Built, live 2026-12-28 UTC* (space 1.49, schema 56). **Step away** hides
    the frame and stops its frames, sound and clock (`games/hub_game.js`); the terminal
    is held, and after five minutes away anyone may take it, though the game stays
    until someone does. Five minutes of nothing done counts as stepping away.
    **Start over** begins it again. The lapse is now 150 seconds, since a page in
    the background may be let tick only once a minute.
  - *The room's own story, live 2026-12-28 UTC.* A game whose manifest
    says `turns`, at a terminal that casts, keeps its saves on the hub with the
    terminal (`Stories`, `/space/arcade/story`), so the next player goes on from
    them; one who types nothing for a minute may be followed. Zork I, II and III on the
    southwest, west and northwest terminals. Tried with two players and a watcher.
  - *Who typed each line, shown in the story: live 2026-12-28 UTC.* The
    hub signs them (`src/story_lines.ts`), not the player's page, and keeps accounts
    rather than names; a muted person's name isn't given to who muted them, but the
    picture on the wall is the same for all.
  - *The wall showing the story while nobody plays:* live 2026-12-28 UTC
    (build_arcade_parts.md, step 1), with the game server tower.
  - Later: larger text from a phone's cast.
  - *Or handing over the controls only:* the game stays on the first player's
    computer, the other's keys sent to it through the hub or the voice server and
    the picture sent back. Works with any game, two at once too; slower by the trip
    there and back, and it ends when the first player goes. Theirs to allow.
  - Games that never stop for want of a player would run on a computer that's
    always on (a node), a later step.
- **Watching a game full screen** (the owner's, 2026-12-27): from a wall
  screen's or a busy terminal's panel, in a browser or the client.
  - *First:* **Watch full screen**, with the picture sent now (1280 by 720, 30 a
    second, 2.5 Mbit/s), Escape to come back. *Built* (`web/arcade_watch.js`);
    tried with two browsers and a voice server on one computer: 24 to 27 pictures
    a second, the player's game as quick as before. *Live.*
  - *Then:* a finer picture beside it, 1920 by 1080 at 60 a second. *Live*
    (2026-12-28 UTC). The voice server has a size made only while someone
    fetches it, and 60 a second is the first thing given up when the player's game
    slows. Measured on one computer: 53 to 57 pictures a second, 8 Mbit/s, the game
    as quick as before (176 frames a second) with one or two watching; the voice
    server 4 to 6% of one core; wall viewers alone never have it sent. Not
    measured: a slow player's computer, over the internet, many watching.
  - Sound stays the player's alone unless they choose to share it.
- Later: the next street; moving signs; people and sounds; rain.

## 10. Things that take you somewhere (live 2026-12-26)

Any builder's thing can carry `takes` (space 1.48): `/takes THING to PLACE`,
`with a swirl` or `with a fade`, `/takes THING nowhere`; on the map its panel in
build mode, **Look**, **Takes people to**. Setting it needs build rights in both
places. Using it (E, the panel's **Go to** button, a click held on it, `/go THING`)
walks one up to it; one comes out beside whatever there leads back, else at the
place's start. The place's own rules on who may enter hold.

- **Crystal ball** (in the Workshop for now, the owner's, 2026-12-27; first
  past the barriers in the Old Street's unfinished end), to the
  Void; the **dusk ball** in the Void leads back. The ball grows over the view.
- **Cellar hatch**, by the white house: its lid opens as one comes near, on a lit
  shaft; a fade, then the Cellar, where a **ladder** leads back.
- Less motion asked for: always the fade.
- The Void becomes a sphere of stars, the Cellar a smaller brick room.
- `art-drafts/taken/tools`: make.sh the models, place.py the things.
- Fixed on the way: in first person, things that wake as one comes near never
  woke for oneself.

The Void's ring gate and the garden's way down to the Cellar stay: every hub
place must be reachable by doors, and these things don't count as doors.

Later: asking the far place's owners to approve one, as gates do; furnishing the
Cellar (its words promise old terminals along the walls; the owner to say); lifting the ball to one's face
in VR; kits whose things carry `takes`.
