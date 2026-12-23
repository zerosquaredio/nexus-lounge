# The hub's own areas: a design

Status: the owner's vision (2026-12-23). The entryway tried on a local hub
(§6), not on the live one; the rest not built.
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

**For the live hub:**

- The chess table and its two chairs go to the Workshop for now (the
  owner's), and the Garden's and the Cellar's ways are to leave the
  entryway.
- **Boards and their live objects always stand in the entryway today**
  (`live.ts`), whatever place their doors are in: a setting for where they
  stand is needed before the white room can be empty.
- Not yet: a soft shadow under things at Low; the door's leaves opening.
