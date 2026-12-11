# Build: places, stage 3 (physics modes and gates)

Status: planned 2026-12-06; decisions 1 to 10 accepted by the owner,
with 11 (keys and controllers), 12 (height) and 13 (any devices, bound
to one set of actions) added at their direction. **Built** the same day
(steps 1 to 8; below, "As built"); **deployed** 2026-12-06 (hub
`63d774d`, schema 30), with The Void and a gate to it from the Garden,
and the dog's new program; **walked through** 2026-12-07, with seven
fixes deployed the same night (below, "Walkthrough"). Stage 3
of [build_places.md](build_places.md) §6.6, with the fixed walk-through
portals of §6.5. Hub plan H23.

Stages 1 and 2 gave every place a frame in metres and everyone in it a
position, moved by walks: a straight line from `from` to `at`, from
`since`, at `speed`. This stage gives places a **physics mode** and
things that **fly**: throws and jumps, worked out by formula (level 1,
§6.3), so every view draws the same path and the hub knows where each
comes to rest without a loop running. And it gives places **gates**:
walk-through openings joined in pairs, the first of §6.5's portals.

## What there is to build on

- **Positions and walks** (`space.ts`, `world.ts`): `Point` has a `y`,
  always 0; `Standing` is a walk; `whereNow` interpolates it; `later`
  timers end walks and take people through doors (`go`), with an identity
  check standing in for cancelling.
- **The live model** sends each zone's `layout`, and people's and mobs'
  `at`, `from`, `speed` and `since`. Viewers ask to `go`, `walk` and
  `approach`; mobs' programs ask `{to, pace}`.
- **Nothing flies yet.** The pet's fetch keeps its ball in its own state,
  a spot it picks; the dog runs there and back.
- **The map doesn't agree with itself in time:** it glides each thing
  from where it last drew it to its new `at`, ignoring `from` and
  `since`, so two viewers can draw a walk differently.
- **"Portal" is taken:** a place's `portals` are text-world portals,
  which open a board's terminal (`portal:<name>`), used in some ten
  files.

## 1. Decisions

1. **Two modes now, the third later.** `gravity` (the default, what every
   place is today) and `weightless`, as §6.2 has them. `surfaces` (several
   floors, each with its own down) waits for the 3D view, where it can be
   seen and tried; the settings refuse it until then.

   ```json
   "physics": { "mode": "gravity", "g": 9.8, "bounce": 0.3, "bounces": 2 }
   "physics": { "mode": "weightless", "damping": 0.8 }
   ```

   Set per place by the hub's admin in `space.places`. Boards' rooms are
   `gravity` until their records can say otherwise (a later step, with a
   ceiling the hub sets, as for everything boards ask for).
2. **Level 1 on the hub, and the zone says so.** Every place runs at
   level 1, "calculated": positions, and flights by formula. The zone in
   the live model gains `physics: { mode, level: 1, host: "hub", ... }`
   with the mode's numbers, so a view can draw any flight itself. A hub
   setting, `space.maxLevel` (1, the most this hub runs), is there for
   levels 2 and 3 later. Things flying meet nothing at level 1: they pass
   through people, each other and walls, and the views draw them so.
3. **A flight is stored as where it started, its velocity and when** (a
   new shape beside a walk): `{ from, velocity, since }`, under the place's
   mode. The hub works out, once, where it comes to rest and when (an arc
   and its bounces under gravity; a glide to a stop, `speed / damping`
   away, when weightless), and sets a timer for that moment, as walks
   have. Every view draws the path from the same formula, so they agree.
   The **bounds** hold at every level: a flight that would leave the place
   stops at its edge, falling to the floor there.
4. **What flies, first:**
   - **People jump:** a short arc up and back down where they stood
     (gravity), or a push that drifts them to a stop (weightless: a jump
     is a push in the direction they face, or toward a spot they name).
     From the map (a key or a button) and the text views (`/jump`,
     `/jump north`). Rate-limited.
   - **Thrown things: a ball, the first real one.** The hub keeps
     **things**: an object of the hub's own, with a look (a ball, for now)
     and a position, which flies and comes to rest. The pet's ball becomes
     one: its `throw` action asks the hub to throw a ball from the
     thrower, and the hub tells the pet's program where it landed (in
     what the program sees), so the dog runs to where every viewer saw it
     land. A thing at rest stays a minute, or until picked up (the pet
     picks it up), then goes. Carrying things for people (build_mobs.md
     §8) comes later; this stage doesn't let people pick up or throw
     anything but through objects' actions.
5. **The map moves things by time.** Walks are drawn from `from`,
   `since` and `speed`, not from wherever the map last drew them, so two
   viewers agree, and flights by the same formula as the hub. Seen from
   above, an arc is a straight line with a shadow under the thing and
   the thing drawn larger as it rises; a weightless glide is a line that
   slows.
6. **Gates: walk-through openings, in pairs.** A new word, so text
   worlds' portals keep theirs. A gate is an opening on a place's wall or
   floor with a position, a facing and a width, joined to another gate in
   the same place or another. Set by the admin in `space.places`:

   ```json
   "gates": [
     { "name": "ring", "title": "a shimmering ring", "at": [12, -5], "facing": "west",
       "width": 2, "to": { "place": "garden", "gate": "ring" } }
   ]
   ```

   Both ends are named, and each must name the other. **Going through a
   gate is leaving by an exit** (§6.5, 1): who may enter the far place,
   blocks, mobs' three yeses and the rate limits all apply, and a gate is
   never a way into a place someone is kept out of. Gates count as ways
   between places for the check that every place can be reached. Spots:
   `gate:<name>`.
7. **Crossing.** Walking into a gate (`/go ring`, or a click on it on the
   map, which walks there and through, as a door does) brings someone out
   of the other gate, a step in front of it, facing out. **A flight that
   meets an opening goes through:** the moment it meets is exact by
   formula, its velocity turned by the two gates' facings, and it goes on
   in the far place under that place's mode (§6.5, 2–4). So a ball thrown
   through the ring lands in the garden, and the pet goes after it by the
   same gate, if it may.
8. **Seeing through, and placing gates in play, come later** (§6.5, 5
   and 6): gates are walk-through only, drawn as a surface, and fixed by
   the admin.
9. **Each view at its level of detail** (§6.5, 7):
   - **text:** "A shimmering ring hangs on the west wall; through it you
     can see the garden." in `/look`, and `/go ring`; a ball's flight told
     as "Ana throws a ball. It lands by the fountain.";
   - **the 2D map:** each gate as a short bar on its wall or floor, with
     a line to its partner when both are in the place, or a label ("to
     the garden") when not; flights drawn as in decision 5;
   - **the door** (the fork's MUD view): as text.
10. **After a restart,** anything in flight is where it would have come to
    rest (the hub keeps flights as their formula and puts them at rest on
    loading); people's positions are kept as before, in memory only.
11. **Moving with keys or a game controller, by default** (the owner's
    direction, 2026-12-06). A walk can be a **heading** as well as a spot:
    "moving this way, at this speed, from this moment", until a stop, a
    change, or the place's bounds. A key pressed sends one heading, one
    released a stop; holding sends nothing more. A controller's stick is
    rounded to set directions and a few speeds, so it can't flood the hub;
    the hub takes at most about ten changes a second from a person, and
    holds to the speed limit and the bounds. Every view draws a heading
    from the same start and time, as decision 5 has. One's own avatar
    moves at once and is corrected by the hub's echo. People **face**
    where they last moved. *Since 2026-12-08 ([facing.md](facing.md)): keys move one
    without turning one; one turns by looking (3D), Q and R, or the right
    stick, and faces what one walks up to.* **Walking into a door or a gate takes one
    through**, as in a game, so keys alone go anywhere. Controllers are
    read with the browser's Gamepad API (no permission asked).
    - **On the map:** keys move one while the map has focus (never while
      typing in the chat); **shift-click** walks (or flies) to a spot, as a
      plain click does now; a plain click focuses the map and still opens
      people and objects. On a phone, with neither keys nor Shift, a tap
      still walks; an on-screen stick later. *Replaced 2026-12-08 ([facing.md](facing.md),
      "Go and use"): a quick click or tap walks to what it's on, a held
      click or finger, right-click or E uses it; no shift-click.*
    - **Controls**, a section of View settings: the bindings of decision
      13, kept on the hub's profile with the other view settings, so they
      follow one to another device.
    - The text views keep `/go`, `/approach`, `/walk` and `/jump`.
    - At level 1, walking meets nothing either: keys can take one through
      a room's inner walls until level 2 has walls. The bounds, and the
      checks on who may enter a place, hold always.
12. **Height: up and down, and an altimeter.** Each place has a height
    (`size` gains `y`, 10 m by default), and the bounds hold above and
    below.
    - **Weightless:** up and down are moves like any other (Space and C,
      or a controller's shoulder buttons), a heading in three directions.
    - **Gravity:** jumps only, unless the place says `"fly": true`; then
      people rise and sink as in weightless, and fall back to the floor
      when they stop flying. Off by default.
    - **The altimeter,** beside the map: a tall gauge the place's height,
      floor and ceiling marked; one's own height a pointer with its metres
      ("3.2 m"), live through a jump or a climb; everyone else in the place
      a dot at their height in their colour, named on hover or focus, and
      shown on the map when chosen. So one sees who is above one, which a
      map from above can't.
    - **On the map,** anyone or anything off the floor has a shadow under
      it, drawn larger the higher it is, with "+3 m" beside it.
    - **In text,** height where it matters: "Ana floats 4 m above you" in
      `/look`, "You rise to 6 m" when one moves.
    - Later, perhaps: a side view in place of the gauge, a slice of the
      room seen from the side with everyone at their height.
13. **Any devices, bound to one set of actions** (the owner's direction,
    2026-12-06): keyboard and mouse, a game controller (Xbox, PlayStation
    and the like), or a keyboard with a joystick and throttle, as in a
    flight simulator, several at once.
    - **The actions:** move forward, back, left and right; up and down;
      turn; run; jump; use (or go through); aim. Each may be bound to any
      key, mouse button or movement, or any controller or joystick button
      or axis.
    - **Analog stays analog:** a stick's or a throttle's deflection is
      the speed, rounded to a few steps and within the hub's limit. Each
      axis can be inverted, given a dead zone, and its sensitivity set.
    - **Presets**, each a starting point to change:
      1. **Keyboard and mouse:** WASD and the arrows move, Space up or
         jump, C down, E use; the mouse points the way one faces and aims
         on the map (a throw goes that way), and looks round in a 3D view
         later (with the pointer locked); shift-click still walks or flies
         to a spot.
      2. **Game controller:** the left stick moves, the right turns and
         aims, the triggers or shoulder buttons go up and down, the face
         buttons jump and use. The buttons are shown as the controller
         labels them (A, B, X, Y on an Xbox pad; ✕ ○ □ △ on a PlayStation
         one), known from the controller's name.
      3. **Flight stick and keyboard:** the stick's pitch and roll fly
         forward, back and sideways, its twist turns, the throttle sets
         the speed; the keyboard keeps up and down, jump and use. For
         weightless places and those that let one fly.
    - **Assigning by doing:** browsers (the Gamepad API) give a known
      layout for Xbox and PlayStation controllers, but flight sticks,
      throttles and other joysticks only as numbered buttons and axes. So
      the Controls page asks: "move the axis you want for pitch", "press
      the button for jump". It works the same for any device.
    - **Kept on the profile,** one setup for each kind of device, the right
      one taken up when it's plugged in. On a phone, a tap still walks; an
      on-screen stick later.

## 2. Steps

1. **The physics settings and the zone:** `physics` parsed in `placesOf`
   (modes, numbers within ranges, `surfaces` refused for now),
   `space.maxLevel`, the zone's `physics` in the live model and
   live_model.md. Tests: defaults, ranges, refusals.
2. **Flights** (`physics.ts`, new): the formulas for each mode (position
   at a time, rest point and time, the moment a path meets a segment for
   gates, bounces, bounds), pure and tested on their own against worked
   examples.
3. **Jumps** in `world.ts` and the live stream (`jump`), with limits;
   `/jump` on the chat page and in the door. Tests.
4. **Things and throws:** the hub's things (a thing entity in the live
   model, its look, its rest and its going), the `throw` an object's
   program may ask for, and the pet's program changed to use it. Tests,
   with the pet's fetch.
5. **Headings and height** (decisions 11 and 12): headings in `world.ts`
   and the live stream (`head`, `stop`), with the hub's limits; facing;
   through doors and gates by walking into them; `size.y`, `fly`, up and
   down. Tests.
6. **The map by time, and the controls:** walks, headings and flights
   drawn from `since`; the shadow and the size for height; the altimeter;
   the actions and their bindings (decision 13) from keys, the mouse and
   the Gamepad API while the map has focus, with the three presets and
   assigning by doing; shift-click to walk; Controls in View settings,
   kept on the profile. A check in a browser that two windows agree, and
   with a controller and a joystick.
7. **Gates:** settings and checks, the layout's spots, crossing for
   people (`go`), for mobs, and for flights; `/look` and the map; tests,
   with a gate kept out of by a block.
8. **Docs:** build_places.md (stage 3 as built), live_model.md,
   build_mobs.md (the throw), running_a_hub.md (physics and gates in the
   settings), the profile's Controls.
9. **Deploy and walk through:** a weightless place and a gate to it from
   the garden on the public hub; move with keys and a controller, and rise
   in the weightless place, watching the altimeter; jump in each; throw
   the pet's ball
   through the gate and watch the dog fetch it, from two browsers; a
   blocked account turned away at the gate.

## As built (2026-12-06)

- **Steps 1 and 2** (`physics.ts`): `physicsOf` checks a place's
  `physics`; `flight` works a flight out once into pieces (arcs, bounces,
  a fall by a wall, the ceiling, a damped glide to a stop or a bound),
  which `positionAt`, and the map, evaluate. Places have `physics` and
  `height`; zones send them (`zonePhysics`).
- **Step 3, jumps:** a person's standing may be a flight; `jump`, landing
  without a bounce; the live `jump`; `/jump` on the chat page. *Not yet in
  the door* (the fork's MUD view): its `/jump` waits for the fork's next
  change.
- **Step 4, things:** in the world (`throwThing`, `takeThing`), a ball
  thrown from a hand, its speed found so it rests where aimed; the mob's
  `throw` ask with `fetch`; the pet (`programs/pet`, build
  `1eca6c91…`) asks for it. Things are kept in memory: a restart lets them
  go (decision 10's "at rest" for things in flight is moot: they go within
  a minute anyway).
- **Step 5, headings:** a heading is a walk whose end is where its way
  meets the bounds; `head`, `stop`, the throttle; `mayFly`; a fall when
  flying stops; `facing`; through doors and gates by walking into them.
- **Step 6, the map:** drawn by time from the hub's clock (`now`); flights,
  balls, shadows, sizes and "+3 m" for height; the altimeter; the
  controls (keys, the Gamepad API, presets, dead zones); shift-click;
  `/me/controls` with assigning by doing (`controls.ts`,
  `controls_page.ts`), kept on the profile (registry **schema 30**,
  `profile.controls`). *A departure from decision 13:* the mouse doesn't
  yet aim or set the way one faces on the map: nothing there uses facing
  apart from jumps, which take the way one is moving. It comes with the 3D
  view, with turning.
- **Step 7, gates** (`world.ts`): settings by wall and `at` (*a departure
  from decision 6's `at: [x, z]` and `facing`*: a gate names its wall, so
  it can't face the wrong way); `throughGate` maps a crossing as a
  doorway; people, mobs and thrown things go through; the zone's `gates`,
  the map's bars, `/look`'s lines.
- Tests: `physics.test.ts` (settings, flights, jumps, things, headings,
  gates), `controls.test.ts`, and additions to `places_live.test.ts`,
  `mobs.test.ts` (the pet's real ball) and `site.test.ts` (the Controls
  routes). Tried in a browser: the map by time with a weightless place, a
  flight and a ball; keys and a stand-in controller; the Controls page
  with a stand-in flight stick; a gate on the map.

## Walkthrough (2026-12-07, done)

The owner, on the public hub, as charleylucas (Chrome) and zerosquaredio
(Firefox), with keys and a game controller. Found and fixed, each
deployed the same night:

1. **Steering stalled every 20 seconds or so,** in every place, with keys
   or a controller but not shift-clicks: the hub took 20 messages a minute
   from a viewer, set before steering, and a few seconds of steering used
   them up, the stop included. Moves now have their own allowance (20 a
   second, 600 a minute), and the map sends at most one change in 80 ms
   (`f3df3f1`).
2. **A controller's use button didn't go through the ring:** the map's use
   action knew doors and portals, not gates (`b189221`), and what one
   stands by was worked out without gates, so stopping in front of one
   never made one by it (`b80fed1`).
3. **Where to stand wasn't shown** (the owner's suggestion): a line under
   the map says what one is by and how to go through it, or that one is
   above a gate's opening; the altimeter draws each gate's opening, and
   its label says how high (`b80fed1`, `8d8dc54`).
4. **One stick moved both accounts:** browsers show a controller to every
   visible page, so two windows side by side both moved. Controllers now
   count only in the window with focus (`a06fcd2`).
5. **The Controls page's script never ran:** it was sent with the plain
   pages' policy, which allows no script (its browser trial was a stand-in
   page without the hub's headers). It has its own policy now (`bd16be7`),
   after a save or reset too (`28660ca`).

All working after the fixes: walking and running with keys and a
controller; shift-click walks; two accounts moving independently;
through the ring both ways; rising, sinking and the altimeter; jumping;
the ball seen from two browsers; and the Controls page, saving and
resetting.

## 3. Later

- **Flying like Descent** (the owner's reference, 2026-12-06: the general
  mechanic of free flight, not that game): in a weightless place, six
  directions of movement relative to where one faces (forward and back,
  slide left, right, up and down), turning, tilting and rolling, one's own
  up the way one's feet point; with the 3D view. The flight stick's preset
  fits it as it is (the stick tilts and turns, its twist rolls, the
  throttle the speed), with tilt and roll added to decision 13's actions.
  Sooner, a small step: **drifting** when one lets go in a weightless
  place, gliding to a stop by its damping as a thrown thing does, rather
  than stopping at once.

- `surfaces`, with the 3D view; boards' rooms choosing their mode.
  **What the owner means** (2026-12-10): one room with several floors at
  angles to each other (two at 90°, say), where one walks from one onto
  the other and is turned to its down. **In text, all from where one
  stands** (the sketch, accepted 2026-12-10):
  - **Each surface is named,** as a feature is ("the floor", "the east
    wall", "the ceiling deck"); being on one is like being in part of
    the room.
  - **`look`** gives one's own surface in full and the others briefly,
    by their direction from one: "You stand on the east wall; your down
    is east. Around you: a pew, a lamp. Ahead of you, the floor rises
    like a wall, with a table on it. Above you, across the room: the
    west wall."
  - **Crossing:** walking to the edge, or `/go floor`: "You step over the
    edge onto the floor; the room turns around you." Facing and what one
    holds carry over.
  - **Things keep to their surface** ("the lamp is on the floor"); a
    thrown thing falls toward the down of the surface it's over, and
    text says where it lands.
  - **One place:** one chat and one room, whichever surface one's on.
  - **The 2D map** shows one's own surface with its neighbours folded out
    along its edges (a box unfolded), "you are on: east wall", and a
    switch to view another.
  - **Underneath:** a place's named surfaces, each an area and a down;
    and a **full orientation** for people, mobs and things, not only a
    facing. That's the tilt of build_building.md §8.3, so they come
    together. Mobs leaving the floor (floating and moving in 3D in
    weightless places, spawns with a height) come with mobs' physics.
- See-through gates, with the 3D view; gates placed in play, with groups'
  permissions in places (§6.5, 6).
- People carrying and throwing things of their own (build_mobs.md §8):
  planned in build_building.md §10 (2026-12-11).
- Level 2 (walls), then level 3 (things colliding), §6.6 stages 4 and 5:
  with an existing engine, **Rapier** (Jolt second), and levels set by
  what each hub can do and its load (the owner's, 2026-12-11;
  build_places.md §6.3, "The engine, and degrading").
- **test2's dog in the Void** (offered 2026-12-07, small, test2's
  config): its program roams the garden and entry only, so it doesn't
  follow a ball through the ring. Adding the Void to its places would
  let it fetch there, weightless.
- **Stepping out of the world when the map is hidden** (offered
  2026-12-07, from the walkthrough): someone walking in the world and
  also on a board is drawn where they walk until they press Leave the
  chat. The map's page knows when its tab is hidden, and could step them
  out after a while (say 10 minutes), so a forgotten tab doesn't keep
  them walking while they're really on the board; Join brings them back.
