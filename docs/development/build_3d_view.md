# Build: the first 3D view (Doom-style)

Status: drafted 2026-12-07; decisions 1 to 10 accepted by the owner the
same day. **Built** the same day (below, "As built"); deployed the same day
(`f5fd5c0`) and **walked through** (below, "After the first try").
Hub plan H32.
The first of the 3D views in [One World at Every Level](https://github.com/zerosquaredio/cyberspace-framework/blob/main/docs/world.md)
§2.2: the **Doom-style** preset, simple 3D raised from each place's plan,
people as sprites facing the viewer. world.md §9 put building and the
baker first; the owner has brought this forward (2026-12-07), so it
draws what the hub already has and leaves building to later.

**Words** (the owner's, 2026-12-07): a **view** is a way of drawing the
world: the **text view** (the MUD, the board's door, the chat's `/look`),
the **2D view** (the map) and the **3D view** (this), with the technical
view (the netmap) to come. How the hub's pages look (colours, fonts, art
as pictures, ANSI or text) is a person's **page theme**, never a "view"
to people, though the code and the record (`asset.view`) keep the old
name.

## What there is to build on

- **The live model has the whole scene** ([live_model.md](live_model.md)):
  each zone's size, height and physics; its layout's spots (doors,
  boards, portals); its gates (wall, place along it, width, height);
  everyone in the world, where they stand (`at`, with height), walking
  (`from`, `since`, `speed`), flying (`flight`) and facing; mobs; things
  (the ball); boards with their emblems; people with their pictures and
  portraits; live objects with their values.
- **Working out where things are now, by time,** is written once in the
  map's script (`posAt`, build_places_physics.md decision 5), the hub's
  own formulas in a page.
- **Moving** is the live stream's messages: `head` (a way, a vector),
  `stop`, `jump`, `walk` (to a spot), `approach`, `go`; the Controls
  (keys and controllers, decision 13) on the profile.
- **three.js is in the repo** (build_3d_slice.md decision 1): a pinned
  release, served by the hub from its own address, no CDN, no build step;
  the model page's narrow permissions show how a page may run it.
- **Models are checked and served** (H25): glTF files by hash, within the
  model budget, with their preview pictures.

## 1. Decisions for the owner

| # | Question | Recommended |
|---|---|---|
| 1 | **Where the view lives** | A **2D / 3D** switch on the map's pane in `/space` (and on `/space/map`), the 2D view (the map) the default. Choosing 3D stops the map's stream and starts the 3D view's in the same place, beside the chat; the choice is remembered in the browser. The 3D view loads three.js only when chosen. Leaving 3D brings the map back |
| 2 | **The camera** | **Behind and above oneself** (third person), so one sees one's own icon and what is around it, turned with the mouse (drag), the arrow keys' left and right or a controller's right stick. A **first-person** toggle (eye height, Doom's view). Someone not in the world gets a camera that orbits the place, as the model viewer's does |
| 3 | **Moving in 3D** | Relative to the camera: forward is where the camera looks, not north. The page turns the camera's way into the `head` vector it sends, so the **hub doesn't change**: the map keeps north-up keys. Click (tap) the floor to walk there, a person to walk up to them, a door, gate or portal to go through: the same messages as the map's clicks. *Clicks since 2026-12-08: go and use ([facing.md](facing.md))* |
| 4 | **The room** | The place's floor as a **neon grid** (the grid style, world.md §8.1), its walls as low translucent panes with the grid on them, open above (the Void's height shown by a faint top grid), so the camera never hides behind a wall. Doors as lit frames in the wall with the way's name; gates as glowing rings at their height and width, so where to stand shows; portals as pillars of light with their title |
| 5 | **Boards and objects** | A board as a **box** where the map draws it, its emblem on the front (the emblem picture the map already uses), its name above, its people standing in a row in front. A live object as a **small screen** on a post beside its board, its value drawn on it (as the map's badge) |
| 6 | **People** | **Sprites facing the viewer** (Doom's way): one's picture or portrait, round, on a simple glowing post at standing height, the name above it, a dot of colour for those with no picture. One's own in the accent colour. Height off the floor as it is, with a shadow below. Full avatars (the `avatar` slot) come with H22's later parts |
| 7 | **Mobs and things** | A mob as a **cube** of its colour with its name, or its **model** when its record names a checked one (build_mobs.md §4, the "3D" stage); the ball as a sphere, flying by the same formulas |
| 8 | **Budget** | The 3D Light budget (world.md §2.2): no shadows from lights, one light, the grid as lines; target 60 frames a second on the owner's phone, 30 on an older one; the frame rate shown in a corner, as the model page shows it. Fewer than 50 people in a place for now; more is a later trial |
| 9 | **Permissions** | The 3D pane's page runs the hub's own view script and its three.js, nothing else: the model page's policy (script from the hub alone, no WebAssembly, no workers), plus the live stream and the hub's pictures. Nothing from another address |
| 10 | **Accessibility and motion** | Paused camera motion for those who ask their device for less motion (no camera swing, no bobbing); the map and the place list stay a click away, and the list of who is where stays under the view. The 3D view is never the only way to do anything |

## 2. What's added

- **`web/space_3d.js`**, the view, an ES module using three.js, served
  as the viewer's scripts are (model_files.ts, by a fixed list).
- **`web/space_time.js`**, where things are by time (`posAt` and the
  flight formulas), moved out of the map's script so the map and the 3D
  view use one copy: the map loads it as a script, the view imports it.
- **The switch** on the map's pane, and its permissions (decision 9).
- No change to the live model, the hub's rules or the database.

## 3. Steps

1. **Time in one place.** `space_time.js` from the map's script, the map
   using it, tested against the hub's own formulas (physics.test.ts's
   cases) so the views can't drift from the hub.
2. **The room.** The switch; the 3D pane with its policy; the floor,
   walls, doors, gates, portals and boards from the zone; the orbiting
   camera. Tried in a browser on a stand-in stream.
3. **Who is there.** People, mobs and things, moving by time; pictures,
   portraits and names; one's own marked. Live objects' screens.
4. **Moving.** The camera behind oneself and first person; keys and
   controllers relative to the camera; clicks and taps to walk, approach
   and go; the use button as on the map; the "you're by" line under the
   view, as the map's.
5. **Trial and deploy.** Frame rate on the owner's phone and an older
   one; the Void and the garden from two browsers; then the walkthrough.

## As built (2026-12-07)

- **One stream, the map's** (a departure from §2's `space_time.js`):
  the map's script shares its state and its own functions with the view
  through `window.hubMap` (`posAt`, `peopleAt`, `walkingHere`, `send`,
  `enterPortal`, `openBoard`, ...), so the two views can't disagree and
  the list and the "you're by" line stay under the 3D view. The map calls
  the view back after each drawing (`onDraw`).
- **Steering by the camera** (decision 3): the map turns the way the keys
  and the left stick say by the view's yaw (`setYaw`) before sending
  `head` and `jump`; the hub is unchanged. The map's key handling is one
  function, put on the 3D canvas too (`keysOn`), the arrows left out
  there: they turn, as do dragging and a standard controller's right
  stick. V or the button toggles first person.
- **`web/space_3d.js`**, loaded by the map's script with `import()` only
  when 3D is chosen; the choice kept in the browser (`hub-world-view`).
  Served with the model viewer's files, by the same fixed list, whenever
  the space is on. It keeps to the viewer files' rules
  (viewer_files.test.ts): pictures through three.js's loader, nothing
  made from strings, no other address.
- **What it draws**: the floor grid, walls with their grid, the top of a
  place one may fly in; doors as frames on the nearest wall with their
  way and where it leads; gates as rings at their size; portals as
  pillars; boards as boxes facing the middle, emblem on the front, name
  above, their people (not those walking in the place) in a row before
  them and their objects' screens beside them; people as their round
  picture (or a dot) on a post with their name, oneself in the accent
  colour; mobs as cubes, the ball as a sphere, shadows under anything off
  the floor. Labels are drawn over everything, so names stay readable.
  The camera stays inside the walls, nearer where there isn't room.
- **Clicks and taps** that don't drag: the floor walks there, a person
  approaches, a door or gate goes through, a portal enters, a board
  opens, an object opens its panel. *Since 2026-12-08 ([facing.md](facing.md), "Go and
  use"): a quick click or tap goes (turns one to what it's on and walks
  there; through a door); a held click or finger, a right-click or E uses
  it (a board, a mob's panel, a portal, facing someone). One's facing is
  where the camera looks, and the camera turns with the hub's facing.*
- Tested: the switch and the scripts served (live.test.ts); the viewer
  files' rules. Tried in a browser on a stand-in page (a garden with a
  board, a portal, the ring, two people, the dog and the ball): drawn,
  turned, first person, and clicks on the floor, the ring, the board and
  the door sending the right messages; about 175 frames a second on this
  computer. Not yet: a phone, the real hub, the Void.

## After the first try (2026-12-07)

The owner's first try: it looks right, but from behind the camera was too
far to read things, and in first person one couldn't look up or down.
Changed:

- **Nearer, and as near as one likes:** the camera starts 3.5 m behind
  (was 6), and the wheel, - and + or the buttons take it from 1.5 to 12 m.
- **Looking up and down:** dragging up and down, Page Up and Page Down
  (Home looks level again), or a standard controller's right stick pushed
  up or down. In first person one looks that way; from behind the camera
  drops when looking up and rises when looking down, staying between the
  floor and the top. It's only looking: the hub's `head` stays flat, and
  up and down are still the up and down keys.
- **The stage and its buttons:** the view's buttons sit over it (Full
  screen, First person, - and +), each with a key: F full screen (Esc to
  leave), V first person; - and + are hidden in first person, where
  they do nothing. Full screen is the browser's own, or the view
  filling the window where the browser has none for part of a page (an
  iPhone); in full screen the "you're by" line is drawn over the view.
- **Clicks look past the way one came in:** just through a portal or
  gate, the camera is against the wall, inside the way one came; a click
  across the room hit that first and took one back. Now (the owner's way)
  a door, gate or portal that oneself or the camera is in, or within half
  a metre of, is passed over until both are out of it; so is oneself.
  Everything else stays clickable, and one still comes in facing the
  room.

The walkthrough (the owner, the same day): on a phone, about 60 frames a
second; the garden and the Void, keys and controller, first person,
clicks; watched from a second browser. All as it should be.

## 4. Later

- **The technical view** (world.md §2.2, the netmap): terminals, nodes
  and their links drawn as lines of data, with terminals in rooms
  (resource_node.md §1.2).
- **Avatars:** the `avatar` slot, models and sprites (H22).
- **Flying like Descent** in weightless places (build_places_physics.md
  §3), and see-through gates.
- **Floor plans with heights and walls** (world.md §2.1; places level 2),
  when building comes.
- **The 3D classes and VR** (WebXR), the baker's versions per level, and
  the grid style's voxels.
- **Sharp text for VR** ([resonite_review.md](resonite_review.md) §12):
  labels are canvas textures now, blurred up close and shimmering far
  off; signs, name tags, chat bubbles and in-world panels become MSDF
  text, from font atlases made ahead of time (msdfgen), drawn by a small
  shader, keeping the view's rule of no workers and no WebAssembly. ANSI
  art stays a texture with nearest-neighbour filtering, which keeps its
  pixels better.
- **Keep the view thin** (resonite_review.md §8, Renderite): the logic of
  clicks, turning and going is in the page today; as more views come, it
  moves out so each view only draws and sends, and a new view is easy
  to write.
- **The view reports how it's coping** (§8): its frame rate sent to the
  hub, or used by the view itself, to drop to a lighter level when it
  struggles (H35 decision 9).
- **The live stream as a published protocol for views** (§8): documented
  and versioned (H33), so others can write views (a native VR client, a
  Godot or Bevy one, a terminal one), as Renderide was written for
  Resonite's.
- **A view host** (hub plan H42, agreed 2026-12-10): views anyone makes,
  packaged and shared, run in a sandboxed frame on their own origin and
  given only what their viewer sees; this view moves onto the same host
  API. It comes before the engine is chosen, and a Bevy trial is a view
  in the host. Native code can't be sandboxed, so a native client runs
  only data views (style sheets, models, approved scripts), not others'
  full views; a desktop client starts as a shell around web views
  (started 2026-12-26: [build_client.md](build_client.md)).
- **A native client, if one is ever wanted** (§8): Resonite's renderer
  requirements and candidate write-ups (Renderite.Candidates) are ready
  research; Bevy (it also builds for the web) and Godot are the ones to
  read. The browser stays the path meanwhile; WebGPU is the thing to
  watch for 3D Standard and Full.
- **Splats** as backdrops (§10): read and converted on intake with
  PlayCanvas's maintained tools (never our own decoders), drawn by a
  three.js splat renderer chosen then; glTF's splat extension, once
  settled, as the one form we keep.
- **Full screen on a phone: a pull-tab** (the owner's; live 2026-12-27;
  `web/pages/map_drawer.js`). On a touch screen at most 60rem
  wide, full screen gives the view all of the screen (it had 47% upright and
  44% sideways at 430 by 932), and the page's own bar and text panel are moved
  into a drawer pulled out by a tab: at the bottom upright, on the right
  sideways. Its parts: Chat, Map (beside the 3D view), Here, Controls. The tab
  counts what's said while the chat is out of sight. To try on real phones: the
  keyboard over the chat, and the edges' own swipes.
- **The phone's drawer as its main layout** (the owner's, 2026-12-27; built, on
  the test hub only): the world opens so on a phone, with no full screen to ask
  for, the site's links at the end of Controls. One **Window** box for the whole
  panel, not one a tab: ticked, it stays open and the view has what's left.
  Later: the page added to a phone's home screen, so an iPhone's own bars go
  too; the same Window on a wide screen, in place of the HUD.
- **One's own back in small rooms**: with a wall behind, the camera comes so
  near that one's avatar fills the view, worst upright. Standing it farther off
  in a tall view was tried and dropped: it backs through doorways into walls.
  Better: the avatar faded, or the camera over a shoulder, when it's that near.

## 5. Open questions

- Whether boards' rooms should look different from the hub's own places
  in 3D before they have themes.
- How a person's picture is drawn when they are far away: a dot, or the
  picture shrinking.
- Whether names over heads should hide behind walls and boards, or always
  show.
- Whether the camera should swing round behind oneself on arriving in a
  place (facing into the room, away from the wall one came in by), or
  keep its turn as now, so the keys go on the same way; or swing only
  when the old way would face a wall. Through ways on opposite walls the
  two agree; through the garden's ring into the Void they don't, and the
  camera ends up beside one. The owner is trying it as it is (2026-12-07).
