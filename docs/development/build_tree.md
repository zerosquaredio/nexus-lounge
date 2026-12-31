# Build: things under things

A design, agreed with the owner 2026-12-30. Built so far: step 1, and
of step 2 its first three pieces (§6). It's the second step of the plan's "One tree of what's in a place" (H56).

| Step | What | Status |
|---|---|---|
| 1 | The tree shown: place, things, parts | Live, 2026-12-30 |
| 2 | Things under things (this page) | Its three questions answered by the owner, 2026-12-30 (§7); §6's four pieces live that day; the fifth on the test hub, 2026-12-31 |
| 3 | A model's part taken out to be a thing of its own | Later |

## 1. What it's for

A lamp stands on a desk. Move the desk today and the lamp stays where it was.
With this, the lamp is *under* the desk: it goes where the desk goes, turns with it,
is copied and removed with it, and one Undo puts it all back.

Several things can also be put under an **empty** one, as Resonite's Insert Parent
does: a market stall and its lamps, say, kept as one thing with one name.

## 2. How it behaves

| When you | What happens |
|---|---|
| Move, turn or lean the top one | All that's under it goes along, as if it were one piece |
| Make it larger or smaller | All under it too, and how far they stand from it |
| Copy it | All of it is copied, the copies under each other as the first ones are |
| Remove it | All of it goes. **Remove, but keep what's on it** leaves the rest standing where it is |
| Move something under it | Only that moves; it's still under the same one |
| Put a thing under another, or take it out | It stays where it stands, turned as it was |
| Click one in the place | The one clicked is selected; **Up** goes to what it's under |

**Ways to do it:**

- in the tree: drag one onto another (page); **Put under…**, then point at the
  other one (page, phone and headset); **Take out**;
- **Group**, for several selected: an empty one is made with all of them under it;
- typed: `/put lamp under desk`, `/take lamp out`.

**Limits:** 40 things in all under one (as a group has now), 8 levels deep, all in
the same place, and nothing under itself. Each still counts toward what a place
may hold. Doors, gates and named spots stay out of it.

## 3. Picking things up in play

Outside build mode a thing may be picked up if its builder says so. Proposed:

- one that may be picked up **itself** comes off what it's under: a cup from a tray.
  **Send home**, and the room's reset, put it back under it. Its place under the tray
  is its home and stays written down while it's away; where it is meanwhile is kept
  apart, as carried and dropped things are now (`world_loose`). If the tray has moved,
  home is where the tray is now;
- one that may not is part of the whole: grab the lamp and, if the desk may be
  picked up, the desk comes with it;
- a whole that's thrown flies and lands as one, by the box round all of it.

## 4. How it's kept

**Proposed: each thing keeps both.** What it's under and where it stands from that
(`under: { id, at, facing, tilt }`), and, as now, where it stands in the place.
The first is the one that counts; the hub works out the second from it whenever
something above it changes, and writes it down.

Why not only the first, as Resonite does:

- everything that asks where a thing is (both views, walls, falling and throwing,
  the text view, boards' doors) goes on as it is, with nothing to work out;
- nothing kept now needs changing, and no new table: a thing with no `under` is
  what it is today;
- going back to the hub's older code would be safe: it would ignore `under`, and
  everything would stand where it stood.

What it costs: moving the top one writes a record for each thing under it, up to
40. A group's move does that already, as one change with one Undo.

Keeping how it stands from the one above, and working the rest out from that each
time, means turning a desk round and round never slowly shifts the lamp on it.

**Leaning.** What's under a leaning thing leans with it, which may need more than the
90 degrees to the side we allow. The hub would keep up to 180; the panel's own
limit stays.

**Sent to views:** `under`, with each thing, so that the tree shows it, and so that a
view draws all of a thing carried or dragged as one, not each a moment
late. A change of the space protocol (1.68): older views ignore it.

## 5. What has to be careful

- **Undo and Redo:** one step for all of it, as for groups: every thing back where
  it was, under what it was under, or none of it.
- **Undo that lasts.** Today's Undo has two gaps that matter more when one press
  can remove 40 things. It's kept in the hub's memory, so a restart (each update is
  one) empties it; and it's refused once anyone else has changed anything in the
  place. So a removed whole is also kept on disk, as **Recently removed** in the
  place: its builders can put it back after a restart, or after others' changes,
  since putting back what's gone overwrites nobody's work. Proposed: the last 20
  per place, for 30 days.
- **Asking first:** removing one with others under it says how many go.
- **Resizing without gaps.** One multiplier for all: each one's size, and how far it
  stands from the one above. Three things would open gaps, or push things into
  each other:
  - *Rounding.* Sizes and places are kept to the centimetre. A 2 cm button on a
    model made ten times smaller, then larger again, would come back wrong. What's
    under another keeps its size and place from it unrounded.
  - *Limits.* A thing's longest side can't be under 2 cm (a thin one's others may
    be, in a whole made smaller), nor any larger than its place. If one of
    them would pass a limit, the whole resize stops there, rather than that one
    staying behind while the rest go on.
  - *Stretching* one way only (wider, not taller) would skew what leans or is turned
    under it. The whole is resized evenly; a stretch changes the top one alone.
  An avatar standing under something keeps its height, which is its owner's to say,
  and moves with the rest.
- **Drafts and published versions:** they keep whole records, so `under` comes along.
  Going back to an older version may leave a thing under one that's gone: it's then
  under nothing, where it stands.
- **Who may change it:** as now, this place's builders. Another's avatar may be put
  under something, but is still copied only where they allow it.
- **Through a gate, carried:** all of it changes place together, or none if the
  other place hasn't room.
- **A terminal, its screen and its server:** copied together, they're joined to each
  other's copies, as in a group now.
- **What falls:** a thing under another doesn't fall when the furniture beneath is
  moved: it's held.
- **Room settings by file** (`hubctl world apply`): `under`, by the other's name.

## 6. In order

1. **Live 2026-12-30** ([building_under.ts](../../hub/control/src/building_under.ts),
   [building_removed.ts](../../hub/control/src/building_removed.ts); space 1.68). The hub: `under`, moving, turning, leaning, resizing, copying, removing, undo,
   Recently removed, and the typed ways; tests of each, and of loops.
2. **Live 2026-12-30** ([map_under.js](../../hub/control/web/pages/map_under.js); space
   1.69). The tree on the page and in a headset: dragging, **Put under…**, **Take out**,
   **Group**, the empty one (seen only while building).
3. **Live 2026-12-30** ([stands.js](../../hub/control/web/stands.js); view API
   1.21). Dragged, turned, raised, leaned and carried as one in the 3D view, in a headset
   and on the flat map.
4. **Live 2026-12-30** ([building_wholes.ts](../../hub/control/src/building_wholes.ts),
   [space_rides.js](../../hub/control/web/space_rides.js); space 1.70, view API 1.22).
   Play: picked up, sent home, thrown, through gates.

Of piece 1, as built: typed `/put LAMP under DESK`, `/put LAMP out` (or `/take LAMP
out`), `/remove DESK but keep what's on it`, `/removed` and `/restore NAME`. What was
taken away is kept in a table of its own (`world_removed`), which older hub code
leaves alone, so the schema's number stays 58. Joined things made in a draft (a
terminal and its screen, too) now stay joined once it's published. 
Of piece 2, as built:

- **Group** is the `group` edit's `join`: an empty thing at the middle of those
  selected, 20 cm across, which they're all put under; typed, `/group as NAME: THING,
  THING`. The hub sends it only to those in build mode, so no other view has
  to know to leave it out. Given a look or a shape, it's a thing like any other.
- **Remove**, where others are under what's removed, asks first, saying how many go;
  it can also take only that one away (for an empty one, **Ungroup**).
- **Removed**, in the building bar, lists what was taken away lately; in a headset it's
  **Bring back…** on the wheel of things to add.
- The Resize tool, and Larger and Smaller in a headset, now ask for *so many times
  larger*, so nothing is rounded apart.
- In a headset, turning and putting on the floor moved to the build wheel's **More**
  (the hand holding a thing does both), to keep **Put away** on the first wheel.
- Dragging in the tree is for a mouse; by touch, **Put under…**. Checked in Chrome
  and an emulated headset, not yet in Firefox or on the Quest.

Of piece 3, as built:

- The hub's reckoning of where a thing under another stands is now in `stands.js`,
  used by the hub and by the view as it drags, so what's drawn on the way is what the
  hub answers. (It rounds a lean to the whole degree.)
- Several selected are turned about the middle of all of them and of what's under
  them, as the hub does it.
- Others in the place still see it moved once it's let go, as with any built thing.
- Stretching one way in Shape leaves what's under it alone, so nothing moves on the way.
- Put right on the way: the first press on a view partly scrolled off the page made
  the page jump, and the drag end elsewhere; and a thing drawn anew while carried
  faced the wrong way until turned.

Of piece 4, as built:

- Play keeps only where the top one is (`world_loose`, as before). Where the rest are
  is worked out from that whenever it's asked, so a reset, a restart or a gate can't
  take a whole apart. One taken off by itself has a row of its own till it's home.
- What may not be picked up itself brings the nearest above it that may; with none
  that may, it stays.
- All or none: where one on it has its own word about being carried (a cup that may
  not leave), or the place beyond hasn't room for all of them, the whole stays.
- Thrown, it's one body, the hull of all of it, and lies as that falls. The hub sends
  the flight of the top one alone; views draw the rest from it, frame by frame (`rides`).
- A group's empty thing is sent to everyone once it may be carried, or is away; its
  mark is drawn only while building.
- Checked in Chrome with the mouse and a finger, in an emulated headset, in an
  avatar's hand, on the flat map, and as someone else in the place sees it. Not yet on
  the Quest or in Firefox. With 1,500 things built, working it out takes some 3 ms.
- **Not done:** a tray made larger in play doesn't make what's on it larger; a cup put
  down on a tray by hand, not sent home, only stands there, and falls when the tray
  goes; moving something on a tray that's away, in build mode, sends the tray home first.

**Later:** what hangs between the building camera and what it circles (an arcade's
screen, seen from behind, can fill the view) faded out; kits made of a whole, a whole exported as one file for Blender, a whole
saved to one's node and brought out elsewhere (Resonite's inventory), parts given
names of one's own (many models' parts are called things like `polySurface97`), and step 3.

Piece 5, as built (2026-12-31, on the test hub): **what a thing is put on, it goes under**
(`src/building_rests.ts`).

- **When:** a builder makes, moves or copies something, alone or with others. Not when it's
  only turned or resized, nor in play. It's part of the same step, so one Undo takes both back.
- **On what:** its foot within 6 cm of a top under its middle. The top is that of the
  model's own shape where the hub has read it (a chair's seat, not its back), else of its
  size box. Not a sign, a light, a tool, an avatar or a partition; nothing lower than 15 cm (a rug)
  or wider than 3 m both ways (a stage); nor something it's half as long again as.
- **Put elsewhere,** it comes out from under what it stood on. One put under something by
  hand, without standing on it, stays under it; so does one in a group, unless what it's
  put on is in that group too.
- **Taken out by hand,** it's left out (`apart` in its data) until it has stood elsewhere.
- **In the 3D view,** something carried, or raised by its arrow, is set down on a top within
  15 cm beneath or above it (6 cm by a hand in VR); Alt leaves it exactly where it is. The
  grid's steps of 25 cm would leave it hanging over most tables.

## 7. Decided (the owner, 2026-12-30)

1. **Removing the top one removes all of it**, with keeping the rest as the other
   choice: yes, so long as it can surely be undone (§5, "Undo that lasts").
2. **A cup that may be picked up comes off its tray:** yes. A thing whose reset place is
   on another belongs under that one (§3).
3. **Making the top one larger makes all of it larger:** yes, keeping its proportions
   (§5, "Resizing without gaps").
