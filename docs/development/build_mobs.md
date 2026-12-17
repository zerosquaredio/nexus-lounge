# Build spec: mobs and pets, live objects that move

Status: stage 1 built, deployed (2026-12-01, hub `7243ef0` and fixes since; test2 keeps the robot dog), with handlers (§9), and walked through (2026-12-01: petting, calling from the next room, throwing, the map)
Last updated: 2026-12-01

A pet that stays in a room, comes when called and fetches what's thrown;
a shop cat that wanders a board's rooms; a mascot in the entryway. MUDs
have had these for decades as **mobs**: a line in the room ("A small
robot dog is sniffing around here."), a longer description when looked
at, emotes ("The robot dog wags its tail at Ana."), and wandering by the
room's exits. That is the model here. The world is text first
([build_places.md](build_places.md)): a mob is whole in text and on the
map, and a 3D view, when places have one, draws the same mob with its
model, changing nothing underneath.

A mob is a **live object that moves**: the same record, program, value
type and actions as any live object
([build_object_actions.md](build_object_actions.md)), plus a position its
own program sets, text to be seen by, and rules for going into rooms.

## 1. Decisions

1. **Two links: keeper and host.** The **keeper** is whose it is: who
   names it, whom it follows, who answers for its name and description
   when reported. A board, the hub, or (stage 3) a person. The **host** is
   whose compute runs its program, and so whose permission and limits
   apply: today the hub, under a board's grant (`hubctl compute`) or the
   hub's own; later a leaf, a board's own server, the hub only showing
   it. The keeper answers for what it is called and says it is; the host
   answers for what it does.
2. **Only approved programs run,** as now. A mob's program is approved
   by the hub's admin like any other. A person adopting a pet (stage 3)
   brings no code: they pick a program already approved, and give it their
   own name, description and model.
3. **Moving takes three yeses.** A mob goes into another room only when:
   1. **its program chooses to**, among the rooms its record says it may
      roam (`roams`: a list of places, or `any`); a pet that should stay
      home lists one room;
   2. **the room lets it in**: each place says which visiting mobs it
      takes (`none`, `own`: its owner's, or `any`), and how many at once;
   3. **its host may run it there**: on the hub, its board's grant holds
      in every hub place; a place in a world a board runs itself (places
      stage 3) must agree to run the program too, and until it does the
      doorway refuses the mob, which stays where it is.
4. **Its own position, set only by its own program.** A mob is in one
   place, near something in it, as people are. Its program can move it
   (an exit, or to stand near someone or something there); it can never
   move anyone else.
5. **What a program sees is what anyone in the room sees.** Its place,
   the exits, who and what is there, and the room's last few lines of
   activity in plain form: nothing a person standing there couldn't see.
   **Following is the keeper's choice:** only while its keeper has set it
   following does the hub tell the mob which place its keeper is in, so a
   mob can't be used to track anyone else between rooms.
6. **Limits, against noise and load:** changing rooms at most once a
   minute; emotes at most one a minute a mob, and six a minute in a room
   from all mobs; visiting mobs a room holds (5 by default); mobs a
   board keeps count against its objects (`perOwner.objects`), and their
   runs against its wakes (`perOwner.wakes`) as any object's do.
7. **Moderated as anything is.** A mob is reportable and blockable as an
   object. A moderator can **send a mob home** (to its home place), and a
   place's owner can send home a mob visiting their place (places stage 2).
   Its name and descriptions are its keeper's words, shown as theirs.

## 2. The record

A mob is a live object record with a little more:

| Field | |
|---|---|
| `mob` | `{ home, roams, short, long }` |
| `mob.home` | the place it starts in and goes back to, a place id |
| `mob.roams` | the places it may go: a list of place ids, or `"any"` |
| `mob.short` | its line in a room, ≤ 100 characters: "A small robot dog is sniffing around here." |
| `mob.long` | what `look` says, ≤ 1000 characters |
| `model` | optional: its 3D model, an asset by hash, as an object's look may name one (for the 3D view; the gallery shows it now) |

`title` is its name, as any object's. Plain text throughout; rated by the
record's self-labels and its keeper's listing, as objects are (§5.2 of
build_value_types.md).

## 3. Its program

The program contract gains two optional parts, so programs that use
neither are unchanged.

**In, with each run** (with a mob's record only):

```json
"world": {
  "place": { "id": "garden", "title": "The Garden", "exits": ["south", "the gate"], "size": [30, 20] },
  "near": "person:did:plc:…",
  "at": [4.5, -2],
  "here": [ { "id": "person:did:plc:…", "kind": "person", "name": "Ana", "at": [5.7, -2] },
            { "id": "object:…", "kind": "object", "name": "Chessboard" } ],
  "lately": [ "Ana arrived from the south.", "Ana threw a ball." ],
  "keeper": { "place": "entry" }
}
```

`size`, `at` and each `here`'s `at` (since 2026-12-02): metres, [x, z]
from the middle of the place, x east, z south ([build_places.md](build_places.md)
§6). `keeper` only while it is following (decision 5). `lately`: the room's
last five lines of activity (arrivals, leavings, emotes, actions), as
anyone there saw them.

**Out, beside its values, state and `wake`:**

```json
"move": { "go": "the gate" }              // or { "approach": "person:did:plc:…", "pace": "run" },
                                           // { "to": [-12, 8], "pace": "run" }, or { "home": true },
                                           // or { "throw": { "from": "person:…", "to": [x, z] }, "fetch": true }
"emote": "wags its tail at Ana."           // ≤ 140 characters, said as "<name> wags its tail at Ana."
```

A move the hub refuses (no such exit, the room won't take it, too soon,
not in `roams`) leaves it where it is; the next run sees where it is.

**Throwing** (since 2026-12-06, [build_places_physics.md](build_places_physics.md)):
`throw` has the hub throw a ball from a person here (their hand) or the
mob itself, to come to rest at `to`, bounces and all, or by a wall. With
`fetch`, the mob runs to where it lands and picks it up, through a gate
after it if the ball went through one and the mob may go there. Things
show in `here` as `{ id, kind: "thing", name, at }`. `go` takes a gate's
name as an exit's.
`go` from away from the door walks it up to the door first, and through
once there (since 2026-12-02); `to` walks it to a spot, kept inside the
walls; `pace` is `walk` (the default) or `run`.

**Facing** (since 2026-12-08, [facing.md](facing.md)): a mob faces the
way it walks, what it walked up to, and into the room when it comes in
by a door. Its program may turn it where it stands with
`"move": { "face": 90 }` (degrees clockwise from north, rounded to one
of 32 ways) or `{ "face": "person:did:plc:…" }` (toward someone or
something here, a door, gate or portal); that holds until it next moves.
Its view gains `facing`, its own, and each person's and mob's in `here`
that faces a way.

## 4. In the live model and the views

- An object gains `near`, as a person in the world has; its `zone`
  becomes where it is, not only its board's. An object with `mob` carries
  `short`.
- **The door** lists mobs in a room by their short line, says their
  arrivals and leavings ("A small robot dog trots in from the south."),
  and `look dog` gives the long description and its values in words.
- **The map** draws a mob in its place, near what it stands by, moving
  when it moves.
- **Emotes** are lines in the place's talk, as actions' "acted" lines are
  (not sent to the place's IRC channel, as those aren't).
- **The 3D view,** when there is one: the model, walking where the hub
  says it is going. The hub decides intentions every few seconds ("walking
  to Ana, from 12:00:03"); each viewer animates the walk itself, as chess
  clocks count down in the viewer from when they started. A thrown ball
  is the same: the program decides where it lands, every viewer draws the
  same arc. Real physics (catching a ball a hand really threw) needs a
  shared real-time simulation, which is a world a board runs itself
  (compute spec §4.4), not the hub.

## 5. Rooms' settings

Each place in `space.places` gains:

```json
"mobs": { "visitors": "own", "max": 5 }
```

`visitors`: `none`, `own` (mobs kept by the place's owner: for the hub's
own places, the hub's mobs and mobs the admin lists by board), or `any`;
`own` by default. `max`: visiting mobs at once, 0 to 50. A mob in its
home place counts as at home, not visiting. The admin changes these in
`hub.json`; for boards' rooms (places stage 2), the board's record says.

`hubctl space mobs` lists the mobs, where each is, its keeper and host;
`hubctl space send-home MOB` sends one home, in the moderation log.

## 6. A first program: a robot dog

`programs/pet`: an original design, not any game's character. A small
robot dog:

- **Wanders** its rooms now and then, and naps when nobody is about.
- **Greets** someone arriving: approaches them, an emote.
- **Actions:** `pet` (anyone in the room: it sits, an emote), `call`
  (it comes to whoever called), `throw` (a ball lands near an exit or
  someone; it fetches it and brings it back to the thrower), and for its
  keeper `follow` / `stay` and `name`.
- **Its type**, a board type ([build_board_types.md](build_board_types.md))
  in the `game` category: `doing` (a choice: `idle`, `wandering`,
  `following`, `sitting`, `fetching`, `sleeping`), `mood` (a choice:
  `happy`, `curious`, `sleepy`), and `since` (a time).
- Wakes every 15 to 60 seconds when someone is in its room, every few
  minutes when not.

## 7. Stages

1. **Board-kept mobs in the hub's places.** The record's `mob`, the
   program's `world`, `move` and `emote`, the three yeses, the limits, the
   views in text and on the map, `send-home`, and the robot dog, kept by
   test2. Needs places stage 1 deployed.
2. **Hub-kept mobs.** The hub publishing objects from its own account
   (a mascot in the entryway), under the hub's own grant. **Built
   2026-12-02, from `hub.json` instead** (decided that day: no new
   permission for the hub's account; publishing them on the network can
   come later): `space.mobs`, each as a board's object record says it
   (title, a vetted program by hash and publisher, input, interval,
   `mob`), read with the boards' objects and kept under the name `hub`
   (reserved, so no board's), as `did:web:<domain>`. The hub is its
   keeper: places count it as their own, the hub's admins are its owner
   and handlers, and it follows no one.
3. **People adopting pets.** A person's own record (in their AT account)
   naming an approved program and its host (the hub, or a board that
   offers pets), with the person as keeper: their name, description and
   model for it, and following them if they set it. A new record type, so
   added to the sign-in permission set; a per-person limit (one or two
   pets each); the host's grant and limits apply.
4. **3D.** The model drawn in a 3D view of places, when there is one.

Places stage 2 (boards' own rooms) and stage 3 (boards' own worlds) add
their rooms' settings and the doorway check of decision 3.3 as they come.

### As built (stage 1, 2026-12-01)

- `mobs.ts`: the record's `mob` (a mob the hub can't take means the
  object isn't taken), where each mob is (kept in `mobs.json` beside the
  live objects' state, so a restart leaves it where it was), the three
  yeses, the limits, what a program is told, and its emotes.
- The program contract: `world` in; two new host functions,
  `move(ptr, len)` (JSON: `{ go }`, `{ approach }`, `{ home: true }` or
  `{ follow: true | false }`) and `emote(ptr, len)` (text, 140
  characters). `world.place.exits` gives each exit's name **and where it
  leads**, `{ name, to }`, so a mob following its keeper can find its way.
- **Where whoever acts is:** a mob's program, run for an action, is told
  the actor's place too (`action.by.place`), so a pet can come when
  called from the next room. They chose to act on it, so it tells the
  program nothing they didn't.
- **Actions for those `near`:** the map and the chat walk someone up to
  the object first, then do it (petting the dog, casting into the pond).
- **Following:** the program asks `{ follow: true }`, and the hub takes it
  only on a run for its keeper's own action; anyone's run may stop it.
- **Its home must take it too:** a place takes a mob as its home where
  visitors are `any`, or where the mob is the hub's own (its board in
  `space.ownMobsFrom`), even where visitors are `none`; anywhere else the
  mob is left out of the world. So no board can put a mob in a hub place
  without the admin's say.
- **When its host stops running it** (§10): its object gone from the
  hub's list (record withdrawn, program unapproved, grant off), it leaves
  the world, said as going.
- Handlers (§9) are built: the `handlers` who-level, the record's
  `mob.handlers` (sets of people, [build_groups.md](build_groups.md): a
  handle can't be in a record, and a list must be the record's own), and
  the hub's `home`, `go PLACE` and `reset`, for its keeper, its handlers
  and the hub's moderators.
- Views: the chat page and the door list mobs in a place by their lines,
  `look dog` gives the long description and its values, and say their
  comings and goings; the map draws each in its place, by what it stands
  near, and opens its actions.
- `hubctl space mobs` and `space send-home BOARD/RKEY`.
- The fork publishes an object's `mob` as written (at most 4 KB).
- The robot dog: [programs/pet](../../programs/pet/README.md).
- **Speed** (added 2026-12-01, with positions, build_places.md §6.6
  stage 1): the record's `mob.speed`, `{ walk, run }` in metres a second
  (both optional; a small robot's 1.4 and 4 without; `run` at least
  `walk`), capped by the hub's `space.maxSpeed` (30 by default since
  2026-12-02, fast enough for a cheetah or a darting hummingbird). The
  speed is the owner's to set, a board's or, with the hub's leave, a
  person's headless leaf's: the program that makes a kind of creature
  gives it that kind's speeds, and one creature's record may give its
  own instead. The hub knows no kinds of creature; it only caps the
  speed, and falls back to a small robot's. A program's `approach`
  may ask `pace: "run"`. Each mob stands at a spot (`at`) beside what it
  is near, and walks there at its speed, which views animate.
- **Walked through** (2026-12-01): the walk-through found the map
  drawing mobs and people off it or over each other, controls shown to
  those not in the world, petting not walking you up, calling not
  bringing it, and those by the dog dragged along with it; all fixed.
- **Later, with positions** ([build_places.md](build_places.md) §6.6
  stage 2, when a mob may ask for a position): fetching should look like
  fetching, the dog running to a random spot towards the far side of the
  place and back, not from one `near` to another. Left until then, since
  the location underneath changes.

## 8. Carrying things (decided 2026-12-01)

A mob may pick something up and carry it (the dog bringing back a ball,
a cat stealing a sock) only when everything it touches agrees, as moving
takes three yeses:

1. **The thing lets itself be carried.** An object's record says who may
   carry it: `carry: { by, leaves }`. `by` is `none` (the default:
   nothing is carryable unless it says so), `own` (mobs of the same
   keeper), or `any`. `leaves` is whether it may leave its home place, or
   the places it may be taken to; by default it stays in its home place.
   Its own program, if it has one, may also refuse (a chessboard in a
   game never goes anywhere).
2. **The room it is taken from lets things go**, and **the room it is
   taken into takes them**: each place's settings gain
   `items: { out, in, max }`, as its `mobs` (§5); by default things may be
   carried about within a room but not out of it.
3. **The carrier's program chooses to,** and is a mob (people carrying
   things is planned in build_building.md §10, 2026-12-11).

A carried thing is shown with its carrier ("The robot dog trots in from
the south, a red ball in its mouth."), and is where its carrier is. Put
down, it is near its carrier. A thing left away from home for a day (the
owner of the place it's in may say shorter) goes home by itself, and a
moderator or its keeper can send it home at once. A thing can't be
carried while someone is acting on it, and its keeper can always pick
`none`.

The program's `move` gains `{ "take": "object:…" }` and
`{ "drop": true }`; refused, nothing happens and the next run sees it so.

This comes after stage 1, before hub-kept mobs: stage 1's dog fetches a
ball that exists only in its own values (thrown, landed near an exit,
brought back), which needs none of this.

## 9. Handlers (decided 2026-12-01)

A keeper may name **handlers**: people, or a group, who may look after
the mob in the keeper's place. Not walking it (following stays the
keeper's), but setting it right and sending it somewhere.

- **One list, in the mob's record:** `mob.handlers`, up to 10 sets of
  people in the forms of [build_groups.md](build_groups.md) §2: accounts,
  boards' members, the hub's groups, the keeper's own Bluesky lists, with
  conditions on time if wanted (`board:coolbbs?memberDays=30`). The keeper
  changes it by changing the record, or the Bluesky list it names.
- **One new `who` level for actions:** `handlers`, meaning the keeper and
  those the list names, beside `anyone`, `here`, `near` and `owner`
  ([build_object_actions.md](build_object_actions.md) §2), whose `owner`
  row already said "later, those it names". A program may mark any of its
  own actions `handlers`.
- **Three actions every mob has,** given by the hub, not its program, for
  handlers (and the keeper, and the hub's moderators, as always):
  - `home`: back to its home place at once;
  - `go PLACE`: to a place, by the same three yeses as any move (it must
    be in `roams`, the room must take it, its host must run it there);
    it arrives by the hub's doing, its program told on its next run;
  - `reset`: home, and its program's state back to how it started (with
    a confirm question: a pet forgets what it was doing, its name and
    keeper stay).
- Each is a line in the place's talk naming who did it, and in the
  object's log, as actions are.

No more levels than that: anything finer (a handler who may only send
it home) is the program's own rule, as whose turn it is is the
chessboard's.

## 9b. A mob's own model (2026-12-13)

Until now every mob of a board wore the same look, its board's `mob` slot,
fitted to a person's box (1 by 1.8 by 1 m). The owner chose (2026-12-13)
that a mob names its own model in its record, as a room does:

- **The record** (`world.object`, the vision repo's lexicon): `model`, a
  file by hash (`defs#fileRef`, model/gltf-binary) the board serves, listed
  in its manifest for the object's record; and `modelCredit`
  (`world.place#fileCredit`), who made it and its licence. Made in metres,
  standing on the floor, facing +z.
- **Its height (H46, 2026-12-17):** the record's `heightCm` (10 to 1000),
  the fork's `"height"` in metres beside `"model"`: the mob or object drawn
  that tall whatever its file, its name tag above it; left out, as its file.
- **The fork:** an object's `model` (a path to a .glb) and `modelCredit` in
  `atProto.publishing.objects`, read as the object publishes; one that
  can't be read is left out, the object published without it; the file
  listed in the manifest for the object's record.
- **The hub** (`board_objects.ts`, `live.ts`, `looks.ts` `ownLook`): the
  model kept and checked as any board look (the avatar terms too), with
  the hub's lighter copy for Low; worn over the board's slot look. A
  record's model that isn't one is left out, the object taken as before.
- **The views:** a mob's own model drawn as made (unless its height can't
  be metres, under 5 cm or over 5 m, when it's fitted as before); its
  credit, linked, when someone looks at it (`/look NAME` in the chat), and
  under the mob's line in the room's text only in the Debug view (not in
  everyone's way).
- **The hub's own mobs** (`space.mobs` in hub.json) name theirs from the
  hub's library: `"model": { "library": NAME, "variant": N }` (its default
  without a variant), drawn as made with the library's credit. Another
  colouring of a model is another variant: `looks/tools/fit_model.ts
  --colour MATERIAL=#RRGGBB` makes it. The hub's robot dog is the Botdog
  in gunmetal inside a teal shell ("robot dog" in the library).
- **The robot pets' looks** (test2's dog and cat): Botdog by Nikki Morin
  (CC BY 3.0, Poly Pizza), turned to face +z and made 0.5 m tall; Robotic
  Cat by thibsert (CC BY 4.0, Sketchfab), 0.7 m nose to tail, its "Ready
  to jump" crouch its idle (it has no walk; its "Chilling", lying down,
  kept as `rest`), and the tracks that never move left out, under the
  hub's 64 a clip. Both made by `looks/tools/fit_model.ts`.
- **The hub's lighter copies, on the way:** parts riding what an animation
  moves (the cat's 102 pieces hung on its bones) are skinned to it, so
  those of a material are drawn together (102 draw calls to 7); where hard
  edges leave the simplifier little it may join (the dog: 59,814 vertices
  on 15,701 points), it tries again joining across them (30,088 triangles
  to 18,502, 52 draw calls to 2); and each picture's sides are made a
  multiple of four, as compressed textures must be (a 486 by 453 sticker
  came out a grey square).

## 9c. A maker's own lighter model, and credits for copies (2026-12-14)

The owner asked that a maker's own Low version is never replaced by the
hub's, and keeps its own credit; and that the hub's copies say they're
changed (CC BY 4.0 asks that changes be noted).

- **The records** (vision repo): `world.object` and `world.place` gain
  `modelLow` (a file by hash, its maker's lighter version for 3D Low,
  the same size and facing) and `modelLowCredit` (where its credit isn't
  `modelCredit`'s). Each only beside `model`.
- **The fork:** `modelLow` (a path) and `modelLowCredit` beside `model` in
  `atProto.publishing.objects` and `.places`, listed in the manifest for
  the record. One that can't be read is left out and the sysop told; the
  object or room is published with its model all the same.
- **The hub** (`looks.ts` `lowGiven`): a maker's lighter model is checked
  at 3D Low's ceilings and drawn for Low viewers as it is, its credit
  with it (`LookRef.low.credit`); the hub makes no copy of its own. One
  over Low's budget, not kept yet, or missing: the hub's copy, as before.
  The hub never changes a board's files; its copies are files of its own.
- **Credits:** where the hub made the lighter copy, the credit says
  "simplified for low-resolution viewers" (`SimplifiedNote`, levels.ts):
  in the room's text, `/look NAME`, and the avatars offered on the
  profile page. A maker's own lighter model's credit follows the model's:
  "…; at Low: Low dog by Ben, CC0-1.0".
- **Also found:** a record's own model (a mob's or a room's) was checked
  at Low's ceilings, so the robot dog (30,088 triangles) and cat were
  refused and drawn in the slot look; now at `3d`'s.

## 10. Open questions

- Whether someone other than its keeper may set a pet following them
  for a while (a dog walked by a friend); left out for now: following
  stays the keeper's.
- ~~What a mob does when its host stops running it~~: taken out of the
  world (decided in building stage 1).
