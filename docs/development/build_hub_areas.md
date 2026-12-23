# The hub's own areas: a design

Status: the owner's vision (2026-12-23), under discussion; nothing built.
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
| White sphere | `/shape here sphere` (under gravity, a glass floor across its middle), `/sky white`, `/tint off`, `/grid off` | tried together; a soft shadow under things, so they don't seem to float |
| Facing the TV on arrival | through a gate one faces into the room | a place's start: a spot and a facing for people who come in by no gate |
| White door | doors on the owner's node; a gate's `frame` | one in the hub's library (CC0 or CC BY) |
| Half-rendered look | Nothing in the world view | an effect by place: past a line, things are drawn as green wire, with a ragged, slowly moving edge |
| 50s buildings, playground, rocket | None gathered | a search (CC0, CC BY; nothing of Fallout's own) |
| Portal up a ramp | gates sit in a place's walls | a gate that stands free, on a thing or at a height; walking up a ramp |
| City | Dragon Gate Inn, Vaporwave Tokyo, Lucky Cat Chop House, the apartment (all CC BY 4.0, on the owner's node) | a street and filler buildings within Low's 300,000 triangles; the chosen models in the hub's library |
| Earth Orbit | live | its gate moved from the Workshop |

## 3. To decide

- **Where the boards' doors go** (test, test2, shadow), and the live
  objects and the greeter: all stand in the entryway today, and new boards'
  doors appear there. With one exit they need another home. Proposed: the
  50s lot, a street where each board is a building or a door.
- **A quick way on** for people who come back often.
- **The Cellar and the Void:** where they hang, or whether they go.
- **Names** for the outdoor space and the city ("Night City" is the name
  used in Cyberpunk's games).

## 4. Order proposed

1. The entryway, with a start spot and facing, and the white door.
2. The outdoor space, plain: its models, its doors, the boards' doors.
3. The half-rendered effect.
4. The rocket and its portal.
5. The city, one street first; then its rooms one at a time.
