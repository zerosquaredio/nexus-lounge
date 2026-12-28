# Places and the MUD view (hub plan H23)

Status: Stage 1 built, deployed (2026-11-29; the hub has an entryway, a garden, a cellar and `#trade`) and walked through (2026-11-30: talk, `/look`, `/who`, moving, `/me`, `#trade`); stages 2 and 3 outlined; coordinates, physics, simulation levels and portals designed (§6); positions (§6.6 stage 1) built 2026-12-01; positions as the truth (stage 2) built 2026-12-02, but for heights; stage 3 (physics modes, flights, gates, keys and controllers, height) built 2026-12-06 ([build_places_physics.md](build_places_physics.md))
Last updated: 2026-12-01

The hub's common space grows from one room into places joined by exits,
each with its own talk, as [One World at Every Level](https://github.com/zerosquaredio/cyberspace-framework/blob/main/docs/world.md)
§3, §4 and §9 step 2 plan: the world's text level is a MUD, and the map,
the BBS door and later 3D views all draw the same places. This document
records the decisions and specifies stage 1; stages 2 and 3 are outlined
so stage 1 doesn't close them off.

## 1. Decisions (2026-11-29)

1. **Who builds places: in stages.** Stage 1, the hub's admin, in the
   hub's settings. Stage 2, boards add rooms to a hub as records from
   their own accounts; stage 3, boards bring whole MUDs. A board may do so
   only with a permission the hub gives it (§5).
2. **Boards propose, the hub places.** A board's record describes a room
   and the door into it; only the hub decides where that door appears in
   the hub's own spaces. New doors and portals appear in the **entryway**,
   the hub's first place; the hub's admins can move them to other places.
3. **Each place is its own map:** its own floor, with exits to other
   places. Today's map becomes the entryway, with the hub's boards around
   it as now.
4. **Talk is by place, plus global channels.** `say` is heard only in the
   place you are in, as in most MUDs. Global channels (trading, finding
   people to team up with) can be joined from anywhere; the hub's admin
   chooses which exist. Today's chat room becomes the entryway's own.
5. **Where people stand.** Someone arriving stands by the exit they came
   in by (at the entrance when they first arrive). Anyone can move within
   a place by naming what to stand near (`approach Ana`, `approach the
   chessboard`): one way of moving, the same from text, voice or a map, so
   audio-only people move the same way. People are objects in the model,
   so moving someone else is possible, but only for the hub's moderators
   (later, also a place's owner), and the person moved is always told.

## 2. Stage 1: the model

### 2.1 Places in the settings

```json
"space": {
  "places": [
    { "id": "entry", "title": "The Entryway",
      "description": "A wide hall. Doors to the boards line the walls.",
      "room": "#space",
      "exits": [{ "name": "north", "to": "garden", "back": "south" }] },
    { "id": "garden", "title": "The Garden", "description": "…",
      "exits": [] }
  ],
  "channels": [{ "room": "#trade", "title": "Trading" }]
}
```

- `id`: `[a-z0-9-]{1,24}`. The first place is the entryway, where
  everyone first arrives and where the boards are.
- `room`: the place's chat room. Optional: `#p-<id>` if not given; the
  entryway's defaults to `space.chat.room` (`#space`), so today's room
  carries on as the entryway's.
- `exits`: a `name` (a word or two, `north`, `the gate`), the place it
  leads `to`, and optionally `back`, the name of the exit it adds the
  other way, so a pair is written once. Every `to` must exist; every place
  must be reachable from the entryway.
- `title` ≤ 60 characters, `description` ≤ 1000, ≤ 12 exits a place,
  ≤ 50 places.
- `channels`: global channels, each a `room` and a `title`; ≤ 10. A room
  name is used once, among places and channels both.
- With no `places`, the hub has one: the entryway, titled "The Lounge",
  with today's room. So a hub that changes nothing looks as it does now.

### 2.2 In the live model

The live model's planned `zone` entity (live_model.md) is a place:

| `type` | Fields |
|---|---|
| `zone` | `name` (its id), `title`, `description`, `owner` (null: the hub's own), `open` (true), `exits` (`[{ name, to }]`, `to` a zone id), `room` (its chat room), `entry` (true for the entryway) |
| `room` | `name`, `title`: a global channel (as today's room was, now without presence) |

- **Where someone is** is a new presence `source`, `world`: one item per
  person in the world, `place` the zone they are in, and a new field,
  `near`: what they stand by: `exit:<name>`, an entity id (a person, a
  leaf, an object), or null (the entrance). A person in the world is in
  exactly one zone.
- **Who is together** (`groups`): one group per zone, of those in it.
- Leaves (the boards) are in the entryway: they gain `zone` (the
  entryway's id). Live objects gain their `zone` the same way, as the
  live model already plans.
- The version stays 1: these are new types, fields and sources, which a
  version 1 viewer ignores.

### 2.3 Being in the world, and moving

- **Being in the world is being in its talk,** as being in the room is
  today: someone is in the world while they have the hub's chat open, on
  the web or through a door (only those who may talk: signed in, or
  confirmed at their BBS). Others can watch the map and the door, without
  standing anywhere.
- They arrive in the entryway, at its entrance. The hub remembers where
  someone was for 10 minutes after they leave, so a dropped connection
  puts them back where they were.
- **Moving** is a message on the live stream, from the web or from a
  door (doors may now send on it, for members who may talk):

  ```json
  { "$type": "nexus.cyberspace.dev.space.go", "exit": "north" }
  { "$type": "nexus.cyberspace.dev.space.approach", "near": "person:did:plc:…" }
  ```

  `go` takes an exit of the place they are in; `approach`, anything in
  that place (a person in it, a leaf or object in it, an exit, or null for
  the entrance). Anything else is refused with a `notice`, a new message
  to that viewer alone: `{ "$type": "….space.notice", "text": "There's no
  exit called west." }`.
- **Moving someone else:** the hub's moderators, from the command line
  (`hubctl space move WHO [PLACE] [--near WHAT]`), in stage 1. The person
  gets a notice saying who moved them and where.
- Arriving by an exit puts them `near` that place's exit back, if there
  is one, otherwise at the entrance. Leaving a place, or the world, clears
  `near` on whoever stood near them.
- **Rate:** the live stream's 20 messages a minute covers moving.

### 2.4 Talk

- The hub's chat proxy keeps each connection in the rooms it may be in:
  its place's room, and the global channels it joined. When someone
  moves, the hub itself parts them from the old place's room and joins
  them to the new one (the client sees the usual JOIN and PART, and the
  live model's change); a client can't join another place's room.
- Global channels: the client joins and leaves them (`JOIN #trade`,
  `PART #trade`), any of those the settings list.
- The hub's bot joins every place's room and every channel, and holds
  operator in each, before anyone is let in (as for today's room).
- `/me` (an IRC action) is an emote, in a place's room or a channel.
- **Moderation:** a block from "the chat room" becomes a block from talk:
  every place's room and every channel. Since being in the world is being
  in its talk, a talk block also keeps someone from standing in it (they
  can still watch, and still appear at their boards); a space block keeps
  them out of everything, as now. Mutes are unchanged. A report carries
  the recent lines of the rooms the reporter was in, each line with its
  room.

## 3. Stage 1: the views

### 3.1 The map (hub page)

- Draws one place at a time: the one the viewer is in, or, for a viewer
  not in the world, the entryway, with the other places to choose from.
  The entryway has the boards around it, as now.
- Exits are doors on the edge, each named; clicking one is `go` (for
  someone in the world) or shows that place (for a watcher).
- People stand near what they're near; clicking a person, leaf, object
  or exit, for someone in the world, is `approach`.
- A list of places, with how many are in each, beside it; the text list
  below the map says the same.

### 3.2 The chat page (hub page)

- Shows the talk of the viewer's place and of the channels they joined,
  each line with where it was said (the place's talk unmarked; a
  channel's with its name).
- Commands: plain text is `say`; `/me`, `/look` (the place's title,
  description, exits and who is there) and `/look NAME`, `/go EXIT` (or
  the exit's name alone, as `/north`), `/approach NAME`, `/who` (everyone
  in the world, by place), `/channels`, `/join #room`, `/leave #room`,
  and `#room text` to talk on a channel.

### 3.3 The door (fork, F24)

The door of F19 becomes the MUD view, with the same commands as the chat
page:
- Arriving prints the place's title and description, its exits and who
  is there; moving prints the new place the same way.
- The upper part lists the people in this place and where they stand
  (near whom), then the other places with how many are in each, and the
  boards.
- Lines say who arrives and leaves, by which exit ("Ana arrives from the
  south."), and who approaches whom ("Ana walks up to you.").
- Emotes are shown (`* Ana waves`) and can be sent (`/me waves`).

## 4. Stage 1: done when

Two people in different places don't hear each other, one walks to the
other's place, and they do; one of them in a terminal (H23's own test),
plus: someone on a global channel hears both; a moderator moves someone
and they're told; a hub with no `places` looks and works as before.

## 5. Stages 2 and 3, in outline

**Stage 2: boards add rooms.**
- A record type for a place (development name
  `nexus.cyberspace.dev.world.place`): title, description, the exits
  within the board's own places, and the door into them (its name and
  look). Added to the boards' permission set, so no board reconnects
  (AT Protocol review §2.1).
- **A permission per board**, set at registration and changeable by the
  hub's admins: `none` (the default), `approve` (each door waits for an
  admin or the admins' group), or `free`. An admin can change any board's
  later; changing it to `none` closes its doors.
- A board's door first appears in the entryway; admins move it to
  another of the hub's places (`hubctl world door …`, and on an admin
  page). A board's places are its own: it is their `owner`, and its
  sysop (later, those it names) can move people within them and block
  people from them, like a moderator there.
- Rated as a listing is; a place is reportable, and blocked as art is.

**Stage 3: boards bring whole MUDs.**
- A portal in a hub place that leads into a world the board runs itself:
  the compute spec's zones run on leaves (compute §4.4). The hub shows the
  portal and hands the person over; what happens inside is the board's,
  drawn by the same views when it speaks the live model.
- The same permission as stage 2, with its own level.
- **Text-only worlds** (decided 2026-12-02): a world that doesn't speak
  the live model (a MUD as it is) can only be played in a terminal, so a
  view that draws places doesn't carry someone into it. Going through its
  portal opens the board's terminal instead: in a new browser tab from
  the 2D map or a 3D view on a screen, or on a screen inside the world in
  VR (typed on a keyboard, or by voice to text), or VR offers to leave
  for a browser window (details when VR is built). Text views (the chat
  page, the door) hand over to it as a door does now. Meanwhile, the
  person stands by the portal in the hub, shown as away in that world,
  as someone on a board is now. Each portal says which kind it leads to
  (`live` or `text`).
- **Text worlds built 2026-12-02, and walked through on test2 the same
  day** (its Reading Room's portal "The Old Terminal", from the map and
  `/enter`; live worlds, hosted by boards per
  §6.4, are a later stage). Every text leaf behaves the same: a BBS, a
  MUD, any world with a terminal. A board's room record may list up to
  five `portals` (`name`, `title`, `description`), laid out on its
  walls as doors are (`portal:<name>`, or where its `spots` say); the
  board's own leaf counts as one too. Going through one, from the map
  (a click) or the chat page (`/enter NAME`), opens the board's
  terminal in a new window, at its usual start, and walks someone in
  the world up to it, where they stand while away; the map shows them
  on the board too, as anyone who opened it from the hub's page. A
  portal shows as closed while its board is offline. The door (the
  fork's MUD view) hands over later. **Going straight into the world a
  portal names** (a MUD run as a door, say) comes later: a board would
  take a portal's target after sign-in, which needs the fork and
  enig-term. A MUD run as a door already knows who someone is: the
  board passes the signed-in user (signed in with their AT account) to
  the door, handle and all, so it needs no change to the MUD's own
  code. A MUD run on a headless leaf (resource_node.md) has no board in
  front of it, and would sign people in with AT itself.

## 6. Space: coordinates, physics and simulation (designed 2026-12-01)

Stage 1 says where someone is in words: a place, and what they stand
near. A 2D map and a 3D view need more: where exactly, and how things
move. This section adds that underneath, without changing what the text
views and permissions already use.

### 6.1 Decisions

1. **One true position, in the place's own frame.** Each place has a
   size and a frame in metres (x and z across, y up), and the hub keeps
   where everything in it is: people, boards, objects, mobs, exits. Metres,
   not pixels: no view's resolution is the truth. Each place has its own
   frame; exits join frames at their doorways, so there is no one
   coordinate system for the whole world. **The frame is Minecraft's**
   (decided 2026-12-01), so generated maps can follow its rules: the
   origin in the middle of the place, x east, z south, y up, a unit a
   metre (a block).
2. **Every view translates down; text moves translate up.** The 3D view
   uses positions as they are. The 2D map projects them onto its canvas,
   whatever the screen's size, and moves markers and labels apart only
   to draw them (never written back: two people may stand on the same
   spot). Text views keep using `near`. A text move becomes a position:
   `/approach dog` asks the hub for a free spot beside the dog.
3. **`near` is worked out from position,** with slack against
   flickering: by something within 2 m, no longer by it past 3 m (each a
   setting). Text views, the `near` and `here` action levels and mobs'
   programs keep working unchanged.
4. **Places without a 3D model still get positions.** The hub lays one
   out from the settings: a room of a set size, exits on its walls,
   boards along one side. The map and a later 3D view agree from the
   start; a 3D model later moves the anchors, nothing else.
5. **Heights.** Separate floors are separate places joined by stairs,
   as now. Height within a place is for small differences (a stage, a
   balcony), shown on the map as a layer or a marker.
6. **Positions are shown only to those who could see the person there
   anyway** (in that place, not muted, not blocked): coordinates tell no
   more than places do.
7. **Movement is sent as intentions,** not streams, below level 3
   (§6.3): where something is heading, from when, at what speed; each
   viewer animates it, as chess clocks count down in the viewer.
   **Everything that moves has a speed** (decided 2026-12-01): people
   walk at the hub's `space.walkSpeed`; a mob's record gives how fast it
   walks and at most runs (`mob.speed`, [build_mobs.md](build_mobs.md)),
   both within the hub's `space.maxSpeed`. At level 3 the same limits
   bound what the physics lets anything do.
8. **The map's layout changes as little as it can** from update to
   update: anchored, only overlaps nudged, so it doesn't jump about when
   one person moves.

### 6.2 Physics modes

Each place says which way down is, and how moving things slow:

```json
"physics": { "mode": "gravity", "g": 9.8, "bounce": 0.3 }
"physics": { "mode": "weightless", "damping": 0.8 }
"physics": { "mode": "surfaces", "g": 9.8, "surfaces": [ ... ], "bounds": [ ... ] }
```

- **`gravity`** (the default, what text places assume): one floor, down
  is down. People's feet stay on the floor. A thrown thing flies in an
  arc, lands, and rests, or bounces a set number of times, losing
  `bounce` of its speed each time.
- **`weightless`:** people and things float and stay where they stop.
  `damping` is the air resistance: slowing in proportion to speed (a
  game engine's linear damping), so a thrown thing glides to a stop at a
  fixed distance, its speed divided by `damping`, and never flies for
  ever.
- **`surfaces`:** several floors, each a flat surface with a direction
  and an edge. A person's down is into the last surface they touched; a
  thing's, its last toucher's. A throw is an arc toward that down.
  Decided with it:
  - **`bounds`**, a box round the place: a thing reaching it rests there
    (or goes back to where it last stood, a setting), so falling past an
    edge never goes on for ever;
  - **corners**: touching two surfaces at once, the newest contact wins;
  - **arriving** from another place: on the doorway's surface, under the
    new place's mode from then on.

**Worked out by formula, not simulated** (below level 3): a throw or a
jump is stored as where it started, its velocity and its time. Under
each mode the path has an exact form (an arc, a damped glide, an arc to
a surface, bounces), so every viewer draws the same path and the hub
works out where it rests and when it hits a floor or the bounds, without
a loop running. Two moving things meeting has no such form: below level
3 they pass through each other.

**The 2D map** projects straight down in `gravity`; picks a plane in
`weightless` (depth shown by size or shade); and shows each surface as
its own panel in `surfaces`. **Mobs** follow the same rules (a weightless
dog's up is its keeper's).

### 6.3 Simulation levels

The hub can be a game server where it has the power, and works with
less where it hasn't. Each place runs at a **level**, each a promise
views can rely on:

| Level | What the host does | What views can count on |
|---|---|---|
| 0, symbolic | places and `near` (stage 1) | where things are, in words |
| 1, calculated | positions; throws and jumps by formula (§6.2), or, since space 1.61, a built thing's throw worked out once against what's in the place (hub plan H57) and sent as a path; movement trusted within the limits below | everyone sees the same rest positions |
| 2, checked | as 1, and moves checked against the room's walls, by its walkable area from its 3D model | no one walks through walls |
| 3, simulated | a fixed-rate physics loop: things colliding, catching, pushing; positions streamed | a game server |

1. **Some checks hold at every level,** whoever hosts: the place's
   bounds, a speed limit, moving between places only by exits the place
   allows, who may enter (blocks, the join rule), mobs' three yeses, and
   the rate limits. What a lower level drops is the costly accuracy
   (walls, collisions): walking through a wall within a room is
   harmless; getting into a room one is kept out of isn't, and that check
   never goes.
2. **Views are told the level,** in the place's zone in the live model
   (`physics: { mode, level, host }`), and draw what it promises: at
   level 1, thrown things pass through each other; at 3, streamed
   positions, predicted between updates.
3. **Each place has a highest level** its owner allows, and **each hub a
   highest level it runs itself** (a setting). A place runs at the lower
   of the two, or higher where it is hosted elsewhere (§6.4).
4. **Stepping down under load:** a level 3 place's loop has a time budget
   per step; over it again and again, the place drops a level, says so,
   and steps back up later when there's room. Levels change only when
   things are at rest; anything in flight finishes by formula.
5. **Off the main thread:** a level 3 place runs its loop in a worker of
   its own, as programs do, so one heavy room can't stall the chat or
   the live model; a setting caps how many run at once. Its engine is an
   existing physics engine compiled to WebAssembly, not one of our own.
6. **Its stream is its place's alone,** on a channel of its own, apart
   from the live model's changes: people elsewhere get only the place's
   rest state.

**The engine, and degrading by what a hub can do** (the owner's,
2026-12-11). Level 1 stays our own formulas (build_places_physics.md):
for a thing in an empty box they're enough, and every view draws a
flight from a few numbers. Levels 2 and 3 use an existing engine, not
more of our own:

- **Rapier** (Rust, Apache-2.0; WebAssembly with official JavaScript
  packages) is the choice: the same engine in the hub (Node) and, if
  ever wanted, in a browser; deterministic across platforms when built
  for it, so the same inputs give the same results everywhere; and the
  engine of the Bevy world, which suits the Bevy trial (H42). **Jolt
  Physics** (C++, MIT, a WebAssembly port) is the second choice:
  capable and deterministic, though (as understood in 2026-12) only on
  the same build and kind of machine. Not PhysX (heavy, awkward on the
  web), nor cannon-es or ammo.js (not deterministic; ammo.js old). Its
  JavaScript packages and determinism option are checked before it's
  taken up.
  *Looked at again 2026-12-28:* Rapier's packages now come from its main
  repository; version 0.21 has a `-deterministic` build, slower, whose results
  are the same on every machine. Jolt's own page now says its simulation is
  deterministic, and it has ragdolls, vehicles, soft bodies and buoyancy; its
  JavaScript port is kept up. The two are compared before step 1. The order
  of the steps is hub_development_plan.md H57.
- **First use, before streaming:** a throw worked out by the engine in
  the hub against the room and its furniture (bounces off tables,
  rolling, tumbling, friction), sent as a path: positions and turns
  sampled over time, which views follow. Views still simulate nothing,
  and everyone sees the same. A paper plane's drift becomes small seeded
  forces in it. Then level 3: live pushing and stacking, by streaming,
  or views running the same deterministic engine on the same inputs.
  Carrying, throwing, the play layer, resets, tools and reactions sit
  above it unchanged; only working out the flight changes.
- **Degrading, as this section says:** the hub decides the level, for
  each throw, never each viewer, so a lower level is simpler but still
  shared; a flight in the air keeps the level it began with. The level
  is the lowest of the hub's highest (its admin's setting, for its
  machine), the place's own choice (an owner may want less), and what
  load allows: a budget of physics time a minute, and a cap on how many
  things move at once; over it, the hub steps down, and back up later
  after a wait, so it doesn't flicker.
- **Every level still makes sense:** where things don't meet furniture
  (level 1), the hub checks where one lands and lifts or nudges it so it
  never rests inside a table.
- **Places that need physics** (a puzzle, a game) say the least level
  they need; on a hub that can't give it, the place says why rather than
  half-working.
- **People are told,** briefly ("simple physics right now", on the map
  and in 3D), and views and tools read the level in the place's zone
  and the hub's capabilities.
- **Later, elsewhere:** heavier physics run on a resource node, as
  nodes run programs for boards now, so a small hub can still offer a
  rich room (§6.4's hosting).

### 6.4 Hosting: boards and leaves

**A low-power hub runs the lower levels and leaves realism to those who
bring the power.** Above the hub's own highest level, a place's
simulation needs a **host**: a connected board, or a headless leaf
(resource_node.md) offering compute. This is the compute spec's zones
(§4.4) placed on a leaf, with the levels' promises.

1. **Whole places, never pieces of one.** A physics loop needs every
   moving thing in one machine's memory each step; one place split over
   machines would trade state many times a second. More hosts means more
   places at full realism, not bigger places.
2. **Granted, as compute is.** The hub's admin lets a host run
   particular places (as `hubctl compute` grants), and the place's owner
   agrees (the admin for the hub's places, the board for its own).
3. **The hub keeps the rules that matter:** a host runs only the physics
   of its places. Who may enter, blocks, moderation, identity, exits and
   the limits of §6.3, 1 stay the hub's; positions that break them (someone
   suddenly inside a room they're blocked from) are ignored, and the hub
   can take the hosting away. A host is told only its own places'
   positions.
4. **Sized to fit.** A host says what it can carry (processing, upload);
   a position is about 30 bytes, 20 times a second, so a room of 20
   moving things with 20 viewers is about 2 Mbit/s up from the host. The
   hub gives it places that fit.
5. **When the host goes,** the place steps down to the hub's own level:
   positions held at their last rest, play going on at level 0 or 1, the
   views told. Hand-overs between hub and host happen at rest.
6. **How viewers reach it, in order:**
   1. **through the hub's tunnel** (as boards are reached today): works
      for any host behind any router, costs an extra hop (perhaps 50 to
      150 ms; fine for walking, chatting and throwing, not for fast
      games) and the hub's bandwidth to relay;
   2. **directly, to a host with a public address** (a server, or a
      forwarded port, with a name and certificate): a WebSocket, or
      WebTransport (closer to UDP, better for movement); the hub gives
      viewers the address after checking they may enter, and relays
      nothing;
   3. **directly through home routers** (WebRTC), later, only if the
      tunnel's delay proves a problem.
7. **Addresses and privacy:** a direct connection shows the host's
   operator each viewer's IP address, and viewers the host's; through the
   tunnel, only the hub sees viewers' addresses. So the tunnel is the
   default, and a direct connection is the viewer's choice or plainly
   said ("this place connects you to coolbbs's server"); the hub's terms
   need a line on it (a question for the lawyer).
8. **Said in the views:** a place's page says who runs its physics, so
   people know whose server they rely on, and whom to tell when it lags.

A host can make its own place's physics strange or unfair; the harm
stays in that place, and the hub can withdraw the hosting: the same
bargain as boards running programs.

### 6.5 Portals (designed 2026-12-01)

A portal is a pair of linked openings: walk into one, come out of the
other, and, in a 3D view, see through it. An original design of a
general mechanic: our own look and names, not any game's.

1. **An exit with a shape.** Exits already join two places' frames at
   their doorways (§6.1, 1). A portal is the same link made of two flat
   openings, each with a position, a facing and a size, in one place or
   in two. Going through is leaving by an exit, so everything that holds
   for exits holds for portals: who may enter the far place, blocks,
   mobs' three yeses, the always-on checks of §6.3, 1. **A portal is never
   a way into a place one is kept out of.**
2. **Crossing maps position, velocity and facing** from one opening's
   frame to the other's: speed in, speed out, so falling into an opening
   in the floor can throw you out of one in a wall.
3. **By formula below level 3:** a thrown thing's path is worked out in
   pieces; the moment it meets an opening is exact, its velocity is
   mapped there, and it goes on under the far place's formula.
4. **Down afterwards:** in a `gravity` place, the far place's down; in a
   `surfaces` place, the surface the far opening is on (the last floor
   touched, §6.2).
5. **Seeing through needs the far place's agreement.** Drawing the far
   side means a viewer near the opening is also sent the part of the far
   place visible through it: more than its own zone, so more load, and
   people over there can be seen from elsewhere. A place's setting says
   whether it takes see-through portals; without it, its portals are
   walk-through only, drawn as a surface.
6. **Who makes them:** the admin or a place's owner places fixed
   portals in the settings (or, for a board's places, its record).
   Placing them in play (a portal tool) is a permission of each place:
   which of its surfaces take openings, who may place them (a set of
   people, [build_groups.md](build_groups.md)), how many each, and for
   how long; rate-limited as everything is.
7. **At each level of detail:**
   - text: "A shimmering ring hangs on the north wall; through it you can
     see the garden.", and `/go ring` takes you through;
   - the 2D map: the two openings as linked markers, a line between them
     even across places;
   - 3D: the far side drawn in the opening.
8. **Level 3 across hosts is the hard edge.** Ends in places run by
   different hosts would mean handing a thing in flight from one host's
   physics to the other's. So at first a level 3 portal joins places on
   one host only; across hosts, crossing works at levels 1 and 2, by
   formula.

**Stages:** fixed walk-through portals with the physics modes (§6.6,
stage 3); see-through portals with the 3D view; portals placed in play
with groups' permissions in places; level 3 portals after level 3
(§6.6, stage 5), one host first.

### 6.6 Stages

1. **Positions:** each place's size and anchors in the settings, laid
   out by default; positions worked out from `near` (approaching picks a
   spot); the map drawn from them (§6.1). Nothing else changes.
   **Built 2026-12-01.** As built: `space.ts` lays a place out (30 by 20
   m by default, or its `size`): doors on the walls by their names, the
   rest in spare spots; boards round the middle, as the map always drew
   them; the admin's `spots` (`exit:<name>`, `leaf:<board>`) in place of
   any. Stepping up to something picks a free spot a step from it towards
   the middle (in front of a board, along it), never within 0.8 m of
   anyone; at the entrance, round the middle. Those by something that
   leaves stay where they are. The live model sends each zone's `layout`,
   and `at`, `from` and `speed` for people and mobs
   ([live_model.md](live_model.md)); the map draws everyone where they
   stand and animates their walks. Mobs keep their spots across a
   restart (`mobs.json`); people's, as before, only in memory. Since the
   same day, only someone in the world may use an object's actions.
2. **Positions as the truth:** `near` worked out from them, with slack;
   mobs may ask for a position; heights within a place, and the map's
   layers. **Built 2026-12-02, but for heights** (they wait for a place
   with a stage or a balcony to show). As built: someone is by the
   nearest door, board, person or mob within `space.nearBy` (2 m) of
   where they stand, and stays by it until it is more than
   `space.nearUntil` (3 m) away; those by something that moves stay
   where they stand, by it while it is in reach (`World.nearest`,
   `resettle`). People may walk to a spot (`walk`, live_model.md; a
   click on the map's floor); mobs' programs may ask for one (`{ to:
   [x, z], pace }`) and are told where they and everything there stand
   (build_mobs.md). Going by a door from away from it is a walk up to
   it first, then through it once there, the hub's own timer; anything
   else asked for meanwhile calls it off. A walk starts from where they
   are along any walk not yet done. The dog's fetch is a run to the far
   side of the room from the thrower, then back.
3. **The physics modes at level 1** (§6.2), with the 3D view: throws and
   jumps by formula; `gravity` first, then `weightless`, then `surfaces`.
4. **Level 2:** walls checked against a place's walkable area, once
   places have 3D models.
5. **Level 3 on the hub:** the loop in a worker, streaming, stepping
   down under load (§6.3).
6. **Hosting** (§6.4): places on boards and leaves through the tunnel;
   then direct connections to hosts with public addresses.

Portals (§6.5) come in alongside: walk-through with stage 3, see-through
with the 3D view, placed in play with groups in places, level 3 after
stage 5.

Each stage is of use alone, and none undoes an earlier one.

## 7. Open questions

- Descriptions of people (world.md §4: a short line on arrival, a longer
  one for `look`): where a person writes theirs, and their limits. Stage 1
  shows a name, their board or account, and where they stand.
- Whether a place's room should keep a short scrollback for people
  arriving, as MUD rooms don't but chat rooms often do.
- ~~Positions in shared coordinates~~: designed in §6 (2026-12-01).
- ~~What a place's anchors look like in the settings~~: laid out by
  the hub, any of them set by name in `spots` (2026-12-01). Landmarks of
  their own (a fountain to stand by) when the views can show them.
- Which physics engine for level 3 (§6.3, 5), and whether viewers run
  the same one to predict.

## 8. Later: large outdoor spaces (noted 2026-12-10)

The owner asked what large outdoor spaces would need, so that building
doesn't assume places are always small rooms. Nothing needs changing now.

- **Size alone is fine.** A place may be 500 m on a side (`MaxSize`,
  space.ts), positions are each place's own, and at a few kilometres from
  its origin a graphics card's precision is still a fraction of a
  millimetre; jitter starts around 10 km. Raising `MaxSize` is a one-line
  change; shifting the world round the viewer (origin shifting) is only
  needed for places many kilometres across.
- **What doesn't scale yet:**
  1. **The live stream sends each viewer the whole hub.** A large, busy
     place needs each viewer sent only what's near them or in view (an
     area of interest), chosen by the hub. A change to live.ts; the
     stream's form doesn't stand in its way. With it, Vircadia World's
     lessons ([vircadia_review.md](vircadia_review.md) §2): each kind of
     thing sent at the rate it needs (people and flights often, furniture
     only when it changes), changes a key at a time, and a load priority
     so the door comes before the décor.
  2. **One chat room a place.** In a large place speech should carry only
     so far: voice is already positioned (H37); for typed lines, nearby
     or the whole place is a decision for then.
  3. **Far things drawn more simply,** as world.md §2.2 has it (a level
     per thing, by distance; sprites far off), with H35's levels.
  4. **Ground that isn't flat:** terrain is part of floor plans with
     heights (places level 2, build_3d_view.md §4); its shape is a fact,
     its look a look (H35 decision 4).
- **Bigger than one place: tiles.** A landscape larger than a place, or
  one several hosts share, is places joined along **open edges** (no
  wall; one sees straight across and walks straight over), as Second
  Life's regions are. Places joined by exits and gates, and see-through
  portals (§6.5), make that an extension, not a rethink; each tile keeps
  its own host, chat room and limits.
- **To keep while building:** positions stay relative to their place (the
  world store's instances are), so joining places at their edges later is
  each place knowing its neighbours' offsets, not moving anything.
