# Build: things under things

A design for the owner to look over (2026-12-30). Nothing in it is built but
step 1. It's the second step of the plan's "One tree of what's in a place" (H56).

| Step | What | Status |
|---|---|---|
| 1 | The tree shown: place, things, parts | On the test hub, 2026-12-30 |
| 2 | Things under things (this page) | Proposed |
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
  **Send home**, and the room's reset, put it back under it;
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

- **Undo and Redo:** one step for all of it, as for groups.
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

1. The hub: `under`, moving, turning, leaning, resizing, copying, removing, undo, and
   the typed ways; tests of each, and of loops.
2. The tree on the page and in a headset: dragging, **Put under…**, **Take out**,
   **Group**, the empty one (seen only while building).
3. Dragged and carried as one in the views.
4. Play: picked up, sent home, thrown, through gates.

Each could go live by itself; until 4, a thing under another is picked up by itself
if it may be, and the rest stays.

**Later:** kits made of a whole, a whole exported as one file for Blender, a whole
saved to one's node and brought out elsewhere (Resonite's inventory), parts given
names of one's own (many models' parts are called things like `polySurface97`), and step 3.

## 7. To decide

1. **Removing the top one removes all of it**, with keeping the rest as the other choice?
   Proposed yes, as Resonite's Destroy does.
2. **A cup that may be picked up comes off its tray**, rather than taking the tray along?
   Proposed yes.
3. **Making the top one larger makes all of it larger?** Proposed yes, as Resonite does.
