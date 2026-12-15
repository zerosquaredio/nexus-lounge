# Build: building from inside the world

Status: drafted 2026-12-08; all decisions settled by the owner on 2026-12-09 (4 and 12 in their shape); 13, visual scripts, the owner's on 2026-12-09. **Step 1 built** 2026-12-10 (§6), **step 2** the same day, **step 3a** (building in text, publishing as you go) the same day (§7.7), **3c** (the door, the hub's command list, §7.8) and **3b** (drafts in place, §7.9) the same day.
Hub plan H36.

The vision's goal is a MOO at every level (world.md §1): people "change
and program the world from inside it, at any level, within the
permissions its owners set". World.md §5 sketches the editing at each
level and §9 puts building third, after places and the MUD view, which
are built. This plan makes it concrete, and ties it to the drafts of
[build_asset_levels.md](build_asset_levels.md) (decision 12), so making
a place, a look or a program is one loop: **make, look, improve,
publish.**

## What there is now

Nobody builds from inside the world yet. Everything is made outside it:

| What | Made by | Where it's kept |
|---|---|---|
| The hub's places, exits, gates, physics, mobs | The admin, editing `space.places` and `space.mobs` | `hub.json` |
| A board's rooms, its door, its text portals | The sysop, in the fork's config (`atProto.publishing.places`) | `world.place` records in the board's AT account |
| A board's objects and mobs | The sysop, in the fork's config | `world.object` records; files through the manifest |
| Where a board's door and objects stand | The admin (`hubctl world door`; objects wait in the entryway until moved) | `data/board-places.json` |
| Looks | The admin (`hubctl look`), a board's manifest by slot, a person on `/me` | `hub-looks/`, the board, the registry |

What building can use that's already built:

- **Sets of people** ([build_groups.md](build_groups.md)): DIDs,
  handles, `board:X`, `board:X/sysop`, the hub's groups, Bluesky lists,
  time conditions; and the rule that **a person's list never grants
  power over the hub**, only over that owner's own things.
- **Positions as the truth** (places stage 1 and 2): sizes, spots,
  facing, and approaching things by name.
- **Rooms approved or free** for each board (`space.boardPlaces`), a
  changed room waiting for the admin again where approval is on.
- **Slots and layers** for looks, and H35's levels and drafts.
- **Owned zones** (compute.md §4.4, designed only): the admin gives a
  zone to a person or group, who then decide "who may build there",
  stricter than the hub, never looser.

## 1. Decisions for the owner

| # | Question | Recommended |
|---|---|---|
| 1 | **Who builds where** (accepted) | **Each place has an owner, and the owner says who builds there.** The hub's places: the admin, who can give a place (or a group of places, a zone) to people or groups as its **owners** (compute.md §4.4's owned zones, built here first). A board's rooms: its sysop, and the **builders** its config names (sets). A person's **home** (decision 10): them. Each place's `build` permission is a list of sets (as `enter` and `handlers` are), and the owner may narrow it but never widen it past what the hub allows. Building in a place you don't own is always allowed **as a draft only you see** (decision 6), the vision's "personal changes need nobody's permission" (vision §8.4) |
| 2 | **What can be built, first** (accepted) | **Places:** a title, a description, its size, exits (two-way by default), gates, physics within the hub's limits. **Things placed in a place:** an object kind (decision 3) at a position and facing, with its own title and description. **Looks** for any of them, from H35's drafts. Not at first: heights inside a place (a stage, a balcony), walls other than the room's own (places level 2), and see-through portals; they come with floor plans (§5) |
| 3 | **Kinds that need no code** (accepted) | Most things people put in a room don't need a program, so they need no approval to run. A first set of **kinds** the hub knows, each with its facts and verbs built in: **decoration** (just a look), **sign** (text or ANSI, read with `look`), **seat** (anchors to sit on, `sit`), **light** (on and off, a colour), **board terminal** (a board's door, placed where its owner may put it), **mob spawn** (where a kind of mob lives, within the place's `mobs` rules). An object with a **program** is the existing `world.object` record, and **can be placed like any other thing**: placing it never waits for approval. Its program runs only where approved, as now; until then it stands **static**, its look frozen, with the note saying why (as H34 built it), so a builder can furnish a room with it at once (the owner's point, 2026-12-08). What the kinds add is that their verbs work without any program at all. New kinds join the hub's list as the vision's roles do (world.md §6.4) |
| 4 | **Types and instances** (the owner's shape, accepted 2026-12-08) | **A tree of types, and instances of them, each with its own id.** At the root are the hub's kinds (decision 3: `decoration`, `seat`, `light`…, the vision's roles). Under them, **types** people define: `seat` → "armchair" → "Ana's red armchair". A type says what it changes and **inherits the rest from its parent**: facts (size, front, anchors), looks by level, verbs, and its program, as MOO objects inherit from their parents and as looks fall through layers now. **An instance** is one of a type placed in the world, with **a unique id** that stays the same wherever it's moved (from room to room, carried, in a box), so programs, history, moderation and reports can name it. It holds only what's its own: where it is (`at`, `facing`, its place), its state (the light is on, the chess game's position), and anything its type allows it to override (a title, a description). Changing a type changes every instance of it that hasn't overridden that part. **Ids:** a type is named as its record is (an AT URI for a board's, `hub:<name>` for the hub's); an instance by an id the place's keeper gives it (the hub's world store, or the board's records), never reused. **Who may derive from whom:** anyone may derive from the hub's kinds; deriving from another owner's type is remixing, under its licence (later, §5); a type's parent must stay reachable, and if it goes the instance falls back to the nearest ancestor still there, down to the kind. Today's board objects become types with one instance each, placed in the board's rooms. **Provenance** (the owner's, 2026-12-10): **a copy points at what it was copied from**, whose, which type or instance, and which version (`from`), for credit and licences along the chain (assets spec §7.2), and so a copy kept on its version (the personal library, §7) can say an update is ready. Ids are never reused, so the pointer keeps its meaning after the parent goes ("copied from something since removed"). **It's a courtesy, not trusted:** an owner could change it. So it comes in two kinds. **Witnessed:** made on the hub (from the library, `/keep both`, a team member's copy); the hub writes it and the owner can't change it; shown as fact. **Claimed:** made offline or on a node and brought in; shown as a claim ("says it's from Ana's lamp"), and **confirmed** only when the content's hash, computed by the hub, matches the claimed parent version's exactly; a changed copy stays a claim. **Nothing that matters rests on it:** content is shared in storage only by the hub's own hashes, never by a pointer (assets spec §6.4a); a pointer removed doesn't hide an exact copy, which the hub knows by its hash (§7.3) |
| 5 | **Editing at each level** (accepted) | **Every edit is one message to the hub** (`build.*` on the live connection), so every level is just a different way of sending the same edits, and anything made at one level is seen at all. **Text:** commands in the chat page and the door: `/dig north Garden` (a place and a pair of exits), `/make chair`, `/put chair by fountain`, `/turn chair west`, `/describe here …`, `/rename`, `/remove`, `/undo`, `/drafts`, `/publish`. **Map:** a build mode: drag things, turn them with a handle, drag a room's edges to resize it, drag exits along walls, a palette of kinds and looks. **3D:** the same build mode, with handles to move, turn and scale, snapping to a grid (25 cm, 15°), and **an object's facts set by handle** (its size box, its front arrow, its seat and hand points): easier than numbers, and what H35 decision 4 needs. Each level shows what it can and says what it can't ("heights are set in 3D") |
| 6 | **Drafts and publishing** (accepted) | The same drafts as H35. Edits go into **a draft of the place**, seen by its builder (and a group they choose, for a second opinion), in the real place, in place of the published version, at every level. **Publishing** applies the draft for everyone, checked against the place's rules and the hub's (sizes, budgets, limits). For quick work, a builder can **publish as they go**: each edit applies at once (moving a chair while others watch, as in Minecraft), still kept as a version and undoable. Where the hub (or the board's setting) says changes wait for approval, publishing sends the draft to the admin instead, as a changed room waits now. Anyone, owner or not, can keep a draft of any place they can see, for themselves, which is how a visitor can suggest a change: share the draft with the owner |
| 7 | **Versions and undo** (accepted) | Each publish is **a version** of the place, kept (the last 20 a place by default, the admin's setting), with who made it and when. **Undo** steps back the builder's own edits in a draft; **revert** returns a place to an earlier version, which its owner or the admin can do. The history is visible to the place's owners and the hub's moderators, so a bad change can be traced and undone |
| 8 | **Where it's kept** (accepted) | **The hub's places move out of `hub.json` into a world store** in the hub's data (the registry DB or a store beside it), versioned. `hub.json` keeps the hub's structure and limits (as the admin web-or-SSH rule has it: keys and structural settings by SSH); the places already in it are imported once and then built. **A board's rooms stay the board's records.** The hub can't write a board's AT account, so an edit to a board's room is **sent to the board** through its tunnel (a new versioned `leaf` call), the fork checks the builder is one its config allows, writes its records and publishes them; the hub shows the edit as a draft until the board's record arrives. A board that's offline can't be built in. **A person's home** is kept on their node, or by the hub within a small allowance (decision 10) |
| 9 | **Limits** (accepted) | The hub's settings, each also narrowable by an owner: **per place** (things, exits, size), **per builder** (places made, things placed, drafts kept, edits a minute), and **per look** (H35's budgets). Reports and moderation as for anything else: a moderator can remove a thing or revert a place, and everything a person built is listed on the admin page with them |
| 10 | **Homes** (accepted) | **Later, after the hub's places and boards' rooms.** Everyone may have a home: a few rooms they build and own, reached from a door the hub places (a street of doors, or a building). Kept on their node if they have one (so it's theirs and goes when the node does, after the usual grace), otherwise by the hub, if its admin offers homes, within a small allowance. Who may visit is the owner's `enter` set |
| 11 | **Credit and ownership** (accepted) | What a builder makes in a place belongs to **the place's owner** (the hub for its places, the board for its rooms, the person for their home) and stays when the builder leaves; the version history keeps **who made it**, shown on the thing ("built by Ana"). Looks and programs keep their own credit and licence, as H34 and H35 have them. Copying and remixing a place (world.md §2.1) comes later, under its licence |
| 12 | **Edits at each level's precision** (the owner's point, accepted 2026-12-08) | A view can only edit as precisely as it can see. "Move the chair near the east wall" from text says what, not exactly where or which way, and "dig a hole by the door" says nothing of its size, shape or depth. So: **(a) Placement rules on types.** A type says how it's placed when nobody says exactly (inherited like the rest, decision 4): on the floor, against a wall, on a table, in a corner, under things; facing the room, its back to the wall, or towards the nearest of a type (a chair to a table); at eye height on a wall. An edit from text is carried out by those rules: the nearest free spot that fits, snapped to the grid, facing as the type prefers. **(b) Kits for edits that need shape.** What text can't describe is made beforehand at a higher level, as a type: a hole, with a few named sizes (`small`, `large`, `pit`), its edges and depth made in 3D; `/dig a hole by the door` places one. People at low levels build from kits; people at high levels make them. **(c) Each owner says what each level may do,** for example: text places kits and moves things by rule; free shapes and exact placing only in 3D. An edit needing more precision than its view has is refused, saying which view can make it. **(d) A place's named features,** shared by every level: its walls by direction, its door and exits, its corners, its middle, and features a builder names (the fireplace, the stage), each a position in 3D. Text aims edits at them, and the hub describes things by them in turn, so a chair moved in 3D reads in text as "an armchair stands by the fireplace, facing the window": the text views never lose track of the room (world.md §3: nothing exists at only one level). **(e) Saying what happened, and marking rough work.** After an edit from text the hub says where the thing ended up ("The chair now stands against the east wall, facing the fireplace."). A thing placed by rule is marked **placed roughly** in the map's and 3D's build modes, so an owner or builder can find it and set it properly; the mark goes once someone places it by hand. **(f) Units as people type them** (the owner's, 2026-12-09, from [resonite_review.md](resonite_review.md) §15): sizes and distances in text take units (`/dig north Garden 30 ft by 20 ft`, `/move chair 2 feet west`, `/turn chair 45 degrees`); a number with none is in the person's own units (H39 decision 7); stored in metres and degrees, and replies give them back in the person's units |
| 13 | **Visual scripts** (the owner's, 2026-12-09, from [resonite_review.md](resonite_review.md) §5) | Resonite's ProtoFlux shows how much scripting without a toolchain matters in a world its visitors build; ProtoFlux itself is closed, so we keep WebAssembly underneath and add **a visual way to write.** **(a) Graphs as data.** A visual script is a graph of nodes from a fixed vocabulary: events (someone sits, enters, uses, a timer), conditions, actions on the instance's own state and verbs (turn the light on, say a line, open, play a sound), and a few maths and text nodes. It's stored as a small record on its type or instance. **(b) One approved interpreter.** A single WebAssembly program runs any graph; each host approves it once. A graph can do only what its nodes allow, metered and within the instance's limits, so **graphs need no approval of their own**: a builder scripts a door or a light in a place they may build in and sees it work at once. Fetching from outside or heavy work stays a full program, approved as now (compute.md). **(c) Edited at every level:** wired in 3D, as ProtoFlux is; as blocks on the map page and on phones; as readable text in the text views and for review ("when someone sits: turn the light on"), and written as text too. One graph, seen three ways. **(d) A way up:** a graph can be exported as AssemblyScript to grow into a full program. **(e) Drafts** as everything else (decision 6): wired in a draft, tried by its author, published. The vocabulary grows as the kinds do, each new node added to the interpreter and approved with it |

## 2. The messages

Every level sends the same edits; the hub checks each against the
builder's rights and the limits, and applies it to their draft (or, when
publishing as they go, to the place):

| Message | What it does |
|---|---|
| `build.place` | Make a place (title, size, description), joined to this one by a pair of exits |
| `build.set` | Change a place's or a placed thing's fields: title, description, size, physics |
| `build.exit` | Add, move along a wall, rename or remove an exit or gate |
| `build.put` | Make an instance of a type at a position and facing; the hub gives it its id |
| `build.move` | Move or turn a placed thing |
| `build.remove` | Remove a placed thing, an exit or (empty) a place |
| `build.look` | Give a thing or place a look from the builder's drafts or the slots |
| `build.type` | Make a type under a parent, or change what it overrides: facts (size, front, anchors), looks, verbs |
| `build.script` | Set a type's or instance's visual script (decision 13) |
| `build.batch` | Several of these at once, all or none, with ids the sender chooses for what it creates, so one batch can make a type and place it ([resonite_review.md](resonite_review.md) §3) |
| `build.kinds` | Ask which kinds and types a builder may use here, with their fields, placement rules and script nodes, so tools and help can be generated from it |
| `build.undo`, `build.publish`, `build.revert` | As decisions 6 and 7 |

Removing an exit or place with people in it moves them out first, as a
withdrawn board room does now.

## 3. Steps

1. **The world store:** the hub's places in a versioned store, imported
   from `hub.json`; the world read from it as now; versions and revert
   (`hubctl world history|revert`). **Widened (the owner's, 2026-12-09):**
   it holds **types and instances** too (decision 4) from the start, so
   building never sits on the old layout: today's board objects (records
   waiting in the entryway, their positions in `board-places.json`), the
   hub's mobs (`space.mobs`, positions in `mobs.json`) and boards' doors
   become instances of types, each with a lasting id, in one store.
   Nothing in play changes. Done after H39's step 1 (the strings and
   units machinery), so building's replies use it from the first; and
   before H38's `hub.json` schema, since `hub.json` changes shape here.
2. **Owners and builders:** the admin gives places to owners (sets) on
   the admin page and with `hubctl`; each place's `build` set; the
   limits (decision 9).
3. **Building in text:** `/dig`, `/make`, `/put`, `/describe` and the
   rest, for places, exits and the no-code kinds (decision 3); drafts,
   publishing, publishing as you go, undo; placement rules, a place's
   named features, the hub saying where things ended up, and things
   described by the features in `look` (decision 12). In the chat page
   first, then the door.
4. **Building on the map:** the build mode (decision 5).
5. **Building in 3D:** the build mode with handles, setting facts
   by handle, naming a place's features, the "placed roughly" mark, and
   making kits (decision 12); each owner's rules for what each level may
   do.
6. **Looks in building:** choosing a look for a thing from the
   builder's drafts and the slots (with H35's steps 1 to 5).
7. **Boards' rooms:** the `leaf` call sending edits to a board; the
   fork's builders setting and its writing and publishing what's sent.
8. **A block editor:** making a simple model in the world, saved as a
   draft look (H35), for people without Blender.
9. **Programs from drafts:** with H35 decision 12 and nodes' compute
   (H24).
10. **Visual scripts** (decision 13): the vocabulary and the interpreter
    (approved like any program); scripts as text first, then blocks on
    the map page, then wired in 3D; export to AssemblyScript.
11. **Homes** (decision 10), with **the personal library** through the
    deck, placed copies kept on their version until accepted, and
    `/publish to PLACE`. **Editing teams** (`/team`) come before, with
    private copies (step 3).
12. **Walked through:** an owner given a place builds a room off it in
    text, furnishes it on the map, sets a chair's seat in 3D, and
    publishes; scripts a lamp to light when someone sits; a visitor
    suggests a change by sharing a draft; a bad change is reverted.

## 4. What it changes elsewhere

- [build_places.md](build_places.md): places are no longer the admin's
  settings alone; owners and builders.
- [build_board_places.md](build_board_places.md): rooms edited from the
  world, sent to the board.
- [build_object_actions.md](build_object_actions.md): types and
  instances (decision 4); objects no longer wait in the entryway once
  their board can place them in its rooms.
- compute.md §4.4: owned zones, built here for building first; §2:
  visual scripts run by one approved interpreter, needing no approval
  of their own (decision 13).

## 5. Later

- **Floor plans with heights and walls** (world.md §2.1; places level
  2): drawing walls and raised floors on the map, a stage or balcony in
  3D, and walls stopping movement.
- See-through portals, and portals and gates placed in play (build_places
  §6.5).
- Copying and remixing places, under their licence.
- Building together: several builders in one draft at once.
- Containers and carrying things placed by people.
- **Every way of editing goes through build_rights.ts** (vircadia_review.md
  §2, lesson 4): the web, text, map, 3D and tools (the live link) all
  check rights in that one module, never on their own, as Vircadia
  World enforces its permissions below its interface.
- **Expiry on instances** (vircadia_review.md §2): "gone if nobody
  touches it for N minutes", for temporary things a builder places
  (markers, a sign for an event) and things dropped or thrown.
- **Load priority on instances** (vircadia_review.md §2): how soon a
  viewer needs a thing (the door before the décor), for slow
  connections.
- **A tracer** (the owner's idea, 2026-12-12): a tool, beside the paint
  gun, inflator and grabber, that when used on a thing draws lines from
  it to what it's connected to, each kind of link its own colour: its
  data link to its room's node interface (the one unseen sphere on a wall
  that every node with anything in the room is merged into, or a
  person's deck while they're present; resource_node.md §1.2, renamed
  2026-12-14 from "terminal"), so a thing's link always ends in its room,
  and only the node interface's links to its nodes leave it; vision.md
  §8.9 and the note of 2026-12-06, whose open question, how to draw that
  link out of the room, this tool would answer), what it reacts to and
  acts on (10e's reactions naming other things), its kit and the things
  made from it, its home spot. A link shows how busy it is, never what
  passes (vision.md, as decided). The same lines at Debug for the things
  near one. It works on a person or their deck too, showing their node's
  links. **Waits for node interfaces** (the owner's, 2026-12-12): what
  the world records today is a thing's kit, its home spot, and a board
  object's board and where its program runs; reactions act only on the
  thing itself, so the tracer's purpose, showing data flowing, comes with
  node interfaces and their links. **How it draws** (the owner's, 2026-12-15): a traced thing's
  links as straight lines, as at Debug, not routed as cables, whatever the
  room's Wires switch says: shown with Wires off, and over the routed ones,
  highlighted, with Wires on.
- **Doors that arrive at a door, choose, or sort** (the owner's,
  2026-12-10). Today every exit gets its own way back, so ten exits into
  a hall make ten doors in it. Later:
  - **Arriving at an existing door:** an exit may name the door it lets
    people out at ("to the hall, at its west door") and add no way back,
    so many doors and portals lead to one.
  - **A door that chooses:** among a list of places, at random or by
    turns; `look` says "leads to one of 3 places".
  - **A door that sorts,** by its program (a `world.object` program, run
    only where approved, as any): it decides from what it's allowed to
    see of the one going through, nothing more. Static (not approved, or
    its node offline) it uses its first place.
  - **Always checked:** the hub checks the person may enter wherever
    they're sent; if not, the door's first place, or "the door won't
    open for you". No door can send someone where they couldn't walk.

## 6. As built

**Step 1, the world store** (2026-12-10): `hub/control/src/world_store.ts`,
registry schema 35 (tables `world_place`, `world_instance`,
`world_version`).

- **Places:** the hub's own, in order, each as `space.places` had it. On
  the first start with the store, hub.json's are imported (a version each,
  by `hub.json`); from then on the world is made from the store
  (`configFor`), and the log says so while hub.json still has different
  places. Changed with `hubctl world export` / `import` (checked as
  hub.json's were: `placesOf` and `checkWorld`; refused whole if wrong),
  taken up when the hub restarts. **Not live yet:** reloading places in a
  running hub (boards' doors and chat rooms rebuilt) comes with building.
- **Instances,** each `i<n>` (SQLite's AUTOINCREMENT, never reused), with
  a key for those the hub makes itself:
  - **boards' doors and MUDs' entrances,** `door:<name>` of type
    `board:<name>`, in the place they open from. `board-places.json`'s
    `doors` were moved in once and emptied; `BoardPlaces.doorOf` and
    `setDoor` use the store (`storeDoors`), so `hubctl world door` moves
    are versioned; a door in a place the hub no longer has is in none
    (the entryway). A MUD's entrance closing takes its door away.
  - **boards' objects and mobs,** keyed by their live id
    (`object:<did>/<rkey>`), of the type their record is (its AT URI, or
    `hub.json: space.mobs <name>`), a mob at its home, anything else in
    the entryway where it stands now. Placed a minute after start and
    every five; one not seen for an hour, once the hub has been up an
    hour, is taken away. **Nothing reads these yet:** building will.
- **Versions:** each change to a place or to what stands in it keeps a
  snapshot of the place and its instances, with who and why; the last 20
  a place. `hubctl world history` lists them; `hubctl world revert` puts a
  place back (its data checked as an import is; instances where they
  stood; things placed there since taken away; things moved in since
  from elsewhere left).
- **Not moved:** boards' rooms (their records, `board-places.json`'s
  `rooms`, `status`, `blocks`), where people stand (`world_standing`; the
  comments saying it was memory-only corrected), programs' and mobs'
  running state (`mobs.json` keeps where a mob is walking now).
- **hubctl:** `world places`, `export [FILE]`, `import FILE`,
  `things [PLACE]`, `history PLACE`, `revert PLACE VERSION`; `world rooms`
  shows doors from the store. Documented in docs/admin/hubctl.md and
  running_a_hub.md.
- **Tests:** `world_store.test.ts` (8: importing once, then the store
  used; the lone lounge; imports checked, versions kept and pruned;
  instances' ids, moves and versions; reverting; doors, and moving
  board-places.json's in). The 13 test files that set `space.places` in
  config are unchanged. 1088 tests pass.

**Step 2, owners and builders** (2026-12-10): `hub/control/src/build_rights.ts`.

- **On the hub's places:** `owners` and `build` (sets of people), kept
  with the place in the world store, so each change is a version (`by`
  the admin's DID or `hubctl`). Checked as other sets in settings are
  (`settingSets`), and **never a Bluesky list** (`buildSets`): a person's
  list never gives power over the hub's places. Used **at once** by who
  may build, without a restart (`BuildRights` reads the store).
- **Who owns:** the hub's admins every place; a place's named owners; a
  board's sysop its rooms (`board:NAME/sysop`; its own builders at step 7).
  **Who builds:** owners, and those the owners name who are also in
  `space.building.builders` (default `group:signed-in`), so an owner can
  narrow the hub's rule, never widen it.
- **`space.building`** in hub.json: `builders`, and `limits`
  (`thingsPerPlace` 200, `placesPerBuilder` 10, `thingsPerBuilder` 500,
  `editsPerMinute` 60, `drafts` 20), checked at start; enforced when
  editing comes (step 3).
- **Setting them:** `hubctl world owners|builders PLACE [SET...]` (handles
  looked up; `none` for none), and the admin page's new **Places** view
  (DIDs and groups; logged as `place-owners` / `place-builders`).
  Owners naming their builders in the world comes with building in text.
- **Also:** hub.json's places are taken into the store even on a hub
  whose chat is off, so the admin page and hubctl see them.
- **Tests:** `build_rights.test.ts` (6) and an admin page test; 1095
  pass.

## 7. Step 3, building in text: the plan (for the owner, 2026-12-10)

What building in text needs, what it says back, and in what order. It
keeps to the rules the reviews left (§5): every edit through
build_rights.ts, instance data kept flexible, replies through H39's
strings and units.

### 7.1 Where commands are understood

Today the chat page reads `/go`, `/face` and the rest itself and sends
the live messages they mean. Building's commands are many, with units,
names in quotes and features, so **the hub reads them**: a text view
sends `build.say { text }` with the line as typed, and the hub parses it,
checks it, does it, and replies. One parser, so the chat page and the
door (§7.6) say and understand exactly the same; the map and 3D send the
structured `build.*` messages of §2 instead.

### 7.2 The commands

Names in quotes when they have spaces; a thing can be named by its
title, by its id (`i42`), or as `it` (the last one you made or moved).
Sizes and distances take units (`3 m`, `10 ft`), a bare number in your
own (decision 12f).

| Command | Does | Says back (English) |
|---|---|---|
| `/build` | What you may do here: whether you own or build here, your draft if any, your limits | "You can build here: you're one of the Garden's builders. 12 of 200 things here; 40 edits a minute left." |
| `/make KIND "NAME" [by FEATURE]` | A new thing of a kind (`decoration`, `sign`, `seat`, `light`), placed by its kind's rules, near you if no feature is said | "An armchair (i42) now stands by the fireplace, facing the middle of the room." |
| `/move THING [to\|by\|near] FEATURE` | Moves it there, by its rules | "The armchair now stands against the east wall, facing west." |
| `/turn THING DIRECTION` or `/turn THING to FEATURE` | Turns it (north… or degrees, or toward something) | "The armchair now faces the window." |
| `/describe THING\|here TEXT` | Its description, or the place's | "Described." |
| `/rename THING "NAME"` | Its title | "The armchair is now called 'the reading chair'." |
| `/write SIGN TEXT` | What a sign says | "The sign now reads: Welcome." |
| `/remove THING` | Takes it away | "The armchair is gone (undo with /undo)." |
| `/feature "NAME"` | Names the spot you stand on (the fireplace, the stage), for everyone's text to aim at; `/feature "NAME" remove` | "This spot is now 'the fireplace'." |
| `/features` | The place's features: walls, corners, middle, exits, gates, boards, things, and named spots | a list |
| `/dig DIRECTION "TITLE" [W by D]` | A new place beyond an exit this way, with the way back | "You dig north: the Reading Room (12 by 8 m) lies beyond the new north exit." |
| `/size here W by D [high H]` | The place's size | "The Garden is now 40 by 30 m." |
| `/exit add NAME to PLACE`, `/exit remove NAME` | Exits between places you may build in | "An exit east now leads to the Lane." |
| `/builders [SET...]` | A place's owner names its builders (as `hubctl world builders`; handles looked up) | "The Garden's builders: group:keepers, @ana.example." |
| `/undo` | Takes back your last edit here | "Undone: the armchair is back by the door." |
| `/history` | The place's last versions, who and why | a list |

**Placement rules** (decision 12a), each kind's own: a **seat** on the
floor, its back to the nearest wall when by one, facing the middle (or
the feature it was put by, when that's a table or a stage); a **sign** on
a wall at eye height (1.6 m), facing into the room; a **light** on the
floor, or by the ceiling when said `up`; a **decoration** on the floor,
facing the middle. Then the nearest free spot, at least 0.8 m from people
and things, snapped to 25 cm and 15°. Things placed this way are marked
**placed roughly** for the map's and 3D's build modes (decision 12e).

**Features** (decision 12d): the walls (`the north wall`…), corners
(`the northeast corner`…), `the middle`, every exit, gate, portal and
board by name, every thing by its title, and the spots builders name with
`/feature`, which are kept with the place (versioned).

**`look`** describes things by features (decision 12d): "An armchair
stands by the fireplace, facing the window. A sign on the north wall
reads: Welcome." The text views and the door show what the hub writes,
so all of them agree.

### 7.3 What's shown, at every level

A thing made in text must be seen by everyone at once, or it isn't
built. So step 3 also makes **instances of the kinds visible**: the live
model gains them (kind, title, position, facing, a sign's text), the map
draws a small marker and label, and 3D a simple shape for its kind (a
seat, a post with a light, a panel for a sign) until looks come (step 6).
And **places change while the hub runs**: a dug place, a resized one, a
new exit or feature is in the world at once, with its chat room, and
boards' doors put back where they were (the live reload step 1 left for
now).

### 7.4 Drafts, and publishing

Decision 6 has edits go into a draft by default, with publishing as you
go as a choice. Drafts need each viewer to see their own version of a
place: easy in text (`look` shows your draft), harder on the map and in
3D. So the order I'd recommend:

- **3a, publishing as you go:** every edit applies at once for everyone,
  kept as a version, undoable (`/undo`) and revertable (`hubctl world
  revert`). Builders only: owners and those they name. This is what
  makes building usable soonest.
- **3b, drafts:** `/draft` to start one here (anyone may, for themselves,
  as decision 6 says), edits going into it and shown only to you (and
  those you `/share` it with) in `look`; `/publish` applies it all as one
  version; `/discard`. On the map and in 3D, drafts come with their build
  modes (steps 4 and 5).
- **3c, the door:** the fork sends `build.say` for these commands, so
  callers on the BBS build as chat-page users do.

**How a draft is lived in** (the owner's, 2026-12-10): both ways, by
what's being drafted.

- **In place, by default.** The builder stays in the real place: they
  stand where they were, see and hear everyone, and talk as usual. Their
  draft is shown only to them (and those they share it with) over the
  real place, drawn faded or outlined so it's plainly not real yet.
  Others see a small mark on them ("building"), so pointing at empty
  space or sitting on nothing is explained. Using a draft thing (sitting,
  switching a light) stays private.
- **Stepping into a private copy,** for what exists only in the draft (a
  place dug in it): the builder leaves the shared place and enters their
  copy of the new one, where those they shared the draft with can join
  them; others see them as away, building, until they come back or
  publish.
- **`/publish`** makes it real for everyone as one version; `/discard`
  throws it away.

**Publishing merges** (the owner's, 2026-12-10, in place of `/publish
anyway`, so nobody's work is overwritten unseen): three ways, item by
item, as git merges lines. When a draft first touches a thing or one of
the place's settings (its name, description, size, height, exits, each
named feature), it keeps how that was; at publish each is compared with
the draft and with the real place now.

- **Changed only in the draft:** the draft's goes in. **Changed only in
  the real place, or not by the draft:** the real place's stays; a draft
  never overwrites what it didn't change. **Made in the draft:** never
  clashes; if something now stands where it was, it's placed nearby by
  its rules and marked rough, and the builder is told.
- **Changed in both, differently: a clash,** never settled silently.
  Publishing goes ahead with what merged and keeps the clashes in the
  draft, saying which. `/conflicts` lists them, each with both versions
  and who changed the place since. `/keep theirs NAME` drops the draft's
  change; `/keep mine NAME` keeps it, deliberately, and the version it
  makes notes whose change it replaced; `/keep both NAME`, for a thing,
  keeps theirs and makes the draft's a new thing beside it (not for a
  place's settings, or whole places, where two can't stand). Each is
  settled in the draft, so a visitor can settle clashes before sharing it
  with an owner, and `/publish` then puts them in.
- **The owner has the last word:** every version is kept, so whatever a
  builder keeps over another's work, the place's owner can see in
  `/history` and revert.
- **Losing the rights keeps the draft:** publishing says you may not, and
  the draft stays, to share with an owner. **Later, with homes:** publish
  a copy of a draft's things into a place of your own (`/publish to
  PLACE`), so work drafted somewhere one can no longer build isn't lost.

**Editing teams** (the owner's, 2026-12-10; next, beside private
copies): several people building one draft together. Building live with
everyone fails through strangers griefing, half-finished work in public,
no review and colliding edits; a team keeps the first three away, since
its members are chosen by name, the draft stays unseen until published,
and it's still published as one version by someone with the rights.
Collisions inside a team are left to the team, a few people who can see
each other in the draft and talk, as in a shared document: edits apply
live, each member with their own undo; the merge still covers the team
against the place's other changes at publish.

- **`/share` lets people see a draft; `/team WHO...` lets them edit it.**
  The draft's owner leads it. A member's building commands go into the
  team's draft; while in one for a place, it's their only open draft
  there, so where an edit goes is never in doubt.
- **Publishing:** the lead, or any member with the rights there. The
  version names everyone who edited it, so `/history` credits the team.
- **In private copies** (a place only the draft has), the team steps in
  and builds it together before anyone else sees it.
- **When the team ends** (published, discarded, or the lead takes
  someone off), its members can no longer edit it; what they built stays
  in the place, under its owners' rights like anything else. **Each
  member may keep a personal copy** of the draft's things, in their own
  library (below), to work on or use elsewhere.

**A personal library through the deck** (the owner's, 2026-12-10; with
homes, decision 10): people make rooms, things, mobs and code in their
own space or offline (H35's workshop folder on their node, in Blender or
VS Code) and keep them as **their library**, which their cyberdeck
(vision §8.9) shows them anywhere. **Putting something from it here**
makes a new instance of their type, with the usual checks: the right to
build here, the hub's rules for looks at each level and its budgets, and
code only through the approved interpreter. **A placed copy stays on the
version it was made from** until the place's owner accepts an update, so
improving the original never changes someone else's room unseen.
**Later, with the library:** publishing a draft's things into a place of
one's own (`/publish to PLACE`), and keeping a copy of a team draft.

Most worlds keep building apart from the live world (Minecraft's
creative worlds, Roblox's and Resonite's studios and sessions); drafting
in place keeps building social, and the private copy covers what can't
be shared yet.

### 7.5 Limits and checks

Every edit: rights (build_rights.ts; publishing only by builders), the
limits of `space.building.limits` (things a place, things and places a
builder, edits a minute), a place's size within its bounds, names within
their lengths, and a sign's text through the same filters as chat. Each
refused edit says why and which limit.

### 7.6 Decisions for the owner

| # | Question | Recommended |
|---|---|---|
| 1 | **Where commands are read** | **On the hub** (`build.say`), one parser for the chat page and the door (§7.1) |
| 2 | **The commands and their words** | As §7.2. Plain words rather than MOO's `@dig`/`@create`, matching `/go`, `/look` and `/face`; `/dig` kept, as MUD builders know it |
| 3 | **The first kinds** | `decoration`, `sign`, `seat`, `light`; `board terminal` and `mob spawn` with step 7 and mobs, since they touch boards' doors and mobs' rules |
| 4 | **Seen everywhere from the start** | Yes: instances in the live model, a marker on the map, a simple shape in 3D (§7.3), and places changing while the hub runs |
| 5 | **The order** | 3a (publishing as you go) first, then 3b (drafts), then 3c (the door) (§7.4) |
| 6 | **Types made by builders** | Not yet: in step 3 a thing is an instance of a kind with its own title and description; builders' own types (an "armchair" others can place too) come with looks (step 6), where they matter most |

### 7.7 As built: step 3a (2026-12-10)

Decisions 1 to 6 of §7.6 accepted by the owner. Built:

- **`building.ts`:** the hub reads `/build`, `/make`, `/move`, `/turn`,
  `/describe`, `/rename`, `/write`, `/remove`, `/feature`, `/features`,
  `/dig`, `/size`, `/exit`, `/builders`, `/undo`, `/history`, sent as
  typed in the live message `nexus.cyberspace.space.build { text }` (a new
  lexicon in the vision repo), and replies with a notice in the builder's
  language and units (H39). Only in the hub's own places (a board's rooms
  say their sysop builds them), only by builders (build_rights.ts), within
  `space.building.limits` (things a place and a builder, places a builder,
  edits a minute). Things are named by title, id (`i42`) or `it`.
- **`placement.ts`:** each kind's rules (a seat or decoration on the
  floor, by a wall facing into the room, or facing what it was put by; a
  sign on the nearest wall at 1.6 m facing out; a light on the floor, or
  high with `up`), the nearest spot 0.8 m clear of people, things and
  doors, snapped to 25 cm and 15°; things placed so are marked
  `rough`. A place's features: walls, corners, the middle, exits, boards,
  portals, gates, things by title, and spots builders name (`features`
  on the place, versioned like the rest). Where a thing stands is said by
  them ("stands against the east wall, facing the fireplace").
- **Places change while the hub runs** (`World.setHubPlaces`): a dug,
  resized or re-exited place is in the world at once, with its chat room;
  boards' doors stay where they were (to the entryway if their place
  went); anyone in a place that went goes to the entryway.
- **Seen everywhere:** built things are `built` entities in the live
  model (with `said`, the hub's sentence for the text views), listed by
  `/look` on the chat page, drawn on the map as a small square with the
  way it faces and its title (dashed while rough), and in 3D as a simple
  shape for its kind; they can be walked up to and faced.
- **Undo** keeps each builder's last 20 edits in memory: a thing put back
  under its own id (`WorldStore.restore`), or the places as they were; not
  if someone changed the place since.
- **Store:** `add`, `update`, `removeId`, `restore`, `versionOf`,
  `placesMadeBy` for things builders make (no key; known by their ids).
- **Not yet:** the English sentence in `said` is the hub's language, not
  each viewer's (one entity for everyone); `placesMadeBy` counts from a
  place's first version, which a place's twentieth change prunes, so it
  can undercount; drafts (3b) and the door (3c).
- **Tests:** `building.test.ts` (7); the strings test now checks a
  module's own `t('key')` calls too. 1102 tests pass.

**Walked through** (2026-12-10, on the public hub, `8be6aa5`): the owner
built in the garden from the chat page, and all the commands worked. Two
faults found and fixed on the way: in 3D a seat's back was drawn on its
front (a figure's front is +z), and on the map built things' facing mark
had no style (`facingfacing`), so it didn't show.

### 7.8 As built: step 3c, the door, and the hub's command list (2026-12-10)

- **The hub publishes its command list** (the owner's question): on
  connecting, a viewer who may act is sent `space.commands` (a new
  lexicon): each command's name, how it's typed and what it does, in their
  language (`command.<name>.usage` and `.about` in the strings). Text views
  forward exactly the commands listed, as typed, and show their help from
  it, so the hub can add a command without any view or board changing.
  This is the start of §2's `build.kinds`: a view asking the hub what it
  can do.
- **The chat page** now forwards from that list instead of its own (the
  owner's: changed now rather than left for later); `/turn` stays the
  page's own for turning oneself, going to the hub only for a thing.
  `/help` adds the hub's list. A reply of several lines (`/history`) shows
  line by line.
- **The door** (fork, `core/hub_space.js` and `core/atproto/hub_space.js`):
  keeps the list, forwards those commands as `build`, adds them to
  `/help`, shows replies line by line, and `/look` lists built things in
  the hub's words, with `/look NAME` for one of them.
- **Tests:** hub `building.test.ts` (8, the list); fork
  `atproto_hub_space.test.js` (the list kept and filtered, a reply of
  several lines).

**Walked through** (2026-12-10, test2's door, hub `7035eff`, boards on
`enigma-bbs:f4a719e5`): the owner, as test2's member cnx-tester2 (linked
to @cnx-tester1.bsky.social, made a builder of the Garden with `hubctl
world builders`), built from the door: `/make sign "test" by the north
wall` gave "A test (i14) now hangs on the north wall." First refused, as
it should be, before being named a builder.

### 7.9 As built: step 3b, drafts in place (2026-12-10)

- **`drafts.ts`:** a draft is one person's own version of a place, kept in
  the registry (schema 36, `world_draft`) and in memory. It holds only
  what it changed: the place's settings (description, size, features) if
  changed, and each thing changed, made (ids `d1`, `d2`…) or taken away;
  the rest reads through from the real place (`DraftSpace`, which the
  builder uses in place of the store while a draft is open).
- **Commands** (in the hub's list, so the chat page and door have them at
  once): `/draft` (start one here, or say how it stands), `/publish`,
  `/conflicts`, `/keep mine|theirs|both NAME`, `/discard`, `/share
  WHO...` (`none`: only you), `/drafts`.
  With a draft open, every building command changes the draft, and
  `/undo` undoes within it.
- **Anyone may draft,** even where they can't build; publishing needs the
  rights, so a visitor shares their draft with an owner. **Publishing**
  applies the whole draft as **one version** of the place
  (`WorldStore.batch`), made things given real ids, **merged** with
  changes made meanwhile (above, "Publishing merges"; 2026-12-10, in
  place of the first cut's `/publish anyway`): the draft keeps each
  thing's base (`bases`) and the place's settings' (`rawBase`) when it
  first touches them; `mergeDraft` compares base, draft and real for
  each, `afterPublish` leaves only the clashes in the draft. A draft
  begun before merging has no bases: what both changed there clashes.
- **Seen only by its builder and those they share it with:** the live
  model gives each viewer their own view (`overlay`, after the muting):
  drafted things marked `draft` (faded on the map and in 3D, "(draft)" in
  `/look` and the door), things the draft removed hidden, the place's
  drafted settings shown. Others see a **"(building)" mark** on someone
  drafting where they stand (`drafting` on the person).
- **Private copies** came next (§7.10). Also each builder's draft limit
  (`limits.drafts`, 20).
- **Tests:** `building.test.ts` (2 more, 10 in all); 1105 pass. With
  merging, 3 in place of the `anyway` one (12 in all); 1107 pass.

### 7.10 As built: private copies (2026-12-10)

- **Digging in a draft** makes a place that exists only in it
  (`DraftData.places`, by id; `DraftSpace` reads them with the real
  places and takes changes to them, never to another real place). Its id
  is kept free of every real place's and every draft's, so it can become
  real under it. Each counts against the builder's places
  (`limits.placesPerBuilder`) while drafted.
- **The world has it,** marked as the draft's (`Place.draftOf`: its
  builder and the place it was dug from), rebuilt whenever a draft's
  places change (`Building.reload`, also at start-up). **Seen and entered
  only by its builder and those they `/share` the draft with**
  (`Building.maySee`): the live model hides it as a board's shut room is,
  but per viewer (`hideMuted` takes which shut places a viewer sees;
  `LiveServer.seesZone`, `seesMove`), with its things and whoever is in
  it; `world.mayEnter` keeps others out. Admins see it, as they see shut
  rooms. Its chat room is reachable only by standing in it.
- **The way in is theirs alone:** the new exit is in the draft's version
  of the place, so the world gives it only to them (`world.ownExits`,
  with where its door stands in their draft); the map, 3D, chat page and
  door show it to them through their overlay (the zone's exits).
- **Only its builder builds there;** those shared with may walk in and
  look (`draft.notYours`). Teams (§6, editing teams) come next.
- **Publishing makes it real** with the rest of the draft, as one
  version, under its id (a new one only if an admin's import took it
  meanwhile); whoever is in it stays. **Discarding**, or undoing the dig,
  takes it away and puts anyone in it back where it was dug from.
- **Exits merge one by one** (`exits.NAME`, as features do), so a new
  exit doesn't clash with someone else's change to another.
- **Also fixed:** walking up to a built thing (`world.thingAt` lost its
  `built:` case when the site set it again).
- **Tests:** `building.test.ts` (2 more, 14 in all), `board_places.test.ts`
  (shut places a viewer may see); 1109 pass.

### 7.11 As built: editing teams (2026-12-10)

- **`/team WHO...`** (`none`: just you) names who builds in a draft with
  its builder (`DraftData.team`, sets of people as `shared` is). A team
  sees the draft as those it's shared with do, and its places, and goes
  into them.
- **One draft at a time:** a member's building commands go into the team's
  draft of the place they stand in (`Building.draftFor`); their own draft
  of the same place, if they have one, comes first. `/draft` tells a
  member whose draft they're building in; `/drafts` lists the drafts
  they're on the team of.
- **Only the builder** shares it, changes its team or discards it
  (`draft.leadOnly`); any member may `/conflicts` and `/keep`, and any
  member who may build in the place may `/publish`.
- **Credit:** everyone who edited it (`DraftData.editors`) is named in the
  version's note ("published a draft with ...").
- **Taken off the team** (or no longer shared with), one stops building in
  it at once and is put out of its private places, back where they were
  dug from. Keeping a personal copy of the draft's things waits for the
  library (§7, the personal library).
- **Not yet:** each member's `/undo` refuses once a teammate has edited
  the draft since (it checks the draft's own version, as for a place);
  undoing one's own edit past others' comes with the map's build mode.
- **Tests:** `building.test.ts` (2 more, 16 in all); 1111 pass.

## 8. Step 4, building on the map: the plan (for the owner, 2026-12-10)

Decision 5's build mode for the 2D map: the same edits as the text
commands, made by pointing and dragging, through the same code on the
hub, with drafts, merging, teams and undo as they are.

### 8.1 The messages

The map sends **structured edits** (`space.edit`), not typed lines: one
lexicon with an `op` and its fields, the first of §2's `build.*`
messages in practice:

| `op` | Fields | Same as |
|---|---|---|
| `make` | `kind`, `title`, `at`, `facing` | `/make` |
| `move` | `thing`, `at`, `facing` | `/move`, `/turn` |
| `set` | `thing` or `here`, and `title`, `description`, `text` | `/rename`, `/describe`, `/write` |
| `remove` | `thing` | `/remove` |
| `size` | `x`, `z` | `/size here` |
| `door` | `exit`, `at` (along its wall) | (new: a door's place, kept as the place's `spots`) |
| `feature` | `name`, `at` (or `remove`) | `/feature` |
| `dig` | `wall`, `at`, `exit`, `title`, `back` | `/dig` |
| `undo`, `draft`, `publish`, `discard` | | the commands |

The hub runs each through the same functions the text commands use (the
text parser becomes a front for them), so rights, limits, drafts and
history are the same, and replies the same: a short notice ("The bench
now stands by the fireplace"), which also tells screen-reader users what
happened.

**Notices** (decision 5, the owner's, 2026-12-10):

- **The builder** gets each reply in full in their chat log, refusals
  too ("Not yours to move: the hub's pew"), the dragged thing going back.
- **Others in the room** get one line when a run of live edits ends,
  folded as versions are (§8.2): "Ana rearranged the room (5 changes)".
  This is new for text as well: live text edits tell no one today, and
  the room sees only the things change.
- **In a draft,** only teammates, with the same folded line.
- **The text-only view** shows the same lines, so text users know to
  `look`.

### 8.2 The build mode

- **A Build button** on the map, for **whoever has somewhere for their
  edits to go** (decision 2, the owner's):
  - **live,** with build rights for the place: the edits are kept with
    the place and count against its host (the hub, or a board's node),
    not the builder, so a builder without a node can build live within
    the place's limits;
  - **a draft,** if they're **signed in** and there's **room for it**:
    their node online, or space in the hub's allowance (§8.7).
  - **Board guests never see it:** they have no account on the hub, and
    drafting for them would be the hub publishing as itself for someone
    no one can name. (A board could later hold its guests' drafts for its
    own rooms on its node and answer for them; its choice, off by
    default.)
  - **Short only of resources** (the hub's full and their node offline),
    it shows **greyed, with the reason** ("No room for drafts right now:
    connect your node, or try later"), not hidden.

  In build mode a
  bar shows where edits go: **"Live"** (published as you go) or
  **"Your draft"** (or "Ana's draft, on its team"), with **Draft**,
  **Publish**, **Discard** and **Undo** buttons, and **Conflicts** when
  there are any.
- **Build mode is the hub's to say, each view's to show** (the owner's,
  2026-12-10). Entering and leaving it is an edit (`space.edit` op
  `mode`, `on: true|false`); the hub keeps who is in it and tells **all
  of that person's streams** with a message of its own,
  **`space.building`**: `{mode: 'live' | 'draft' | null, place, lead?}`
  (null: not building), sent again whenever it changes (they move to
  another place, open, publish or discard a draft, are taken off a
  team, lose the rights). Each view shows it its own way:
  - the 2D map and the 3D view: an **orange border** (in full screen
    too), thick enough to read without colour, and the bar's words
    ("Build mode: live", "Build mode: your draft");
  - the text views and the door: a line, and a mark in the prompt or
    status;
  - Resonite or another tool: whatever it does for editing.
  So two windows (the map in one, 3D in another) never disagree, and a
  view that doesn't know the message just ignores it. Typed commands
  work without build mode, as now; it's for views where clicks walk.
  Leaving the world (or the last stream closing) ends it.
- **Full screen** (the owner's, 2026-12-10; done before build mode): the
  2D map has a Full screen button and F, as the 3D view has; the
  browser's own full screen where it allows it for part of a page,
  otherwise the map over the whole window; Esc leaves it. Build mode's
  bar, palette and panel go inside it, so building works full screen.
- **Clicks select and drag instead of walking;** keys (and the pad on a
  phone) still walk. A drag is one edit, sent when it's let go; a click
  on empty floor deselects. Leaving build mode puts the map back as it
  was (decision 3, the owner's: "we can try that").
- **Runs of edits fold into one version** (the owner's, 2026-12-10).
  Every live edit stores a snapshot of its place, so a run of edits by
  one person to one place, with no one else's between and under about
  2 minutes apart, is kept as **one version**, each edit replacing the
  run's newest snapshot ("Ana moved and turned 3 things"). **Undo still
  steps one edit at a time** (its 20 are in memory, not stored); its
  check is adjusted so folding doesn't fool it. Drafts need nothing new:
  publishing makes one version. **Correction (2026-12-10):** the store
  already thins, keeping only a place's last 20 versions
  (`KeepVersions`), so without folding 20 drags would push out all of a
  place's older history; folding is what keeps it. **Thinning by age**
  (all for 30 days, then one a day per place, in place of the flat 20)
  is for later, as versions are the owner's final say.
- **A palette** of the kinds (decoration, sign, seat, light): pick one,
  then click where it goes.
- **Selected thing:** drag it to move it; a handle on its facing mark
  turns it; a small panel sets its name, description, sign text and
  "up high" (lights), and removes it.
- **The room:** drag an edge to resize it; drag a door along its own
  wall (kept in `spots`, merged per door; the room on its other side
  keeps its own; to another wall is changing its direction);
  click "Name this spot" for a feature; click "New exit" then a wall to
  dig (a name and a title asked for).

### 8.3 Exactness

- **Placed by hand is placed exactly:** snapped to the 25 cm grid and 15°
  steps, and **not marked rough** (a thing placed roughly by text becomes
  exact once moved by hand). Alt (or a "fine" toggle on a phone) turns
  snapping off. Kept inside the walls; nothing refuses overlap, but the
  panel says what it overlaps or stands on (decision 4, the owner's).
- **Height, in 4b** (the owner's, 2026-12-10): the panel has a height
  field, metres above the floor in 25 cm steps up to the room's height,
  with "up high" kept as a shortcut; the map labels raised things with
  their height. In text, `/move lamp up 2m`. For shelves, lamps, and
  things floating in weightless places.
- **What the map can't set it says** (decision 5): **tilt** (later, an
  optional field beside facing, set by the 3D view or tools through the
  edit API; the map shows "tilted, set in 3D" and keeps it when
  dragging). Tilt comes with `surfaces` (build_places_physics.md §3).

### 8.4 Phones

Tap to select, drag with a finger, a larger turning handle; the palette
and panel as a strip below the map. Holding (which uses things outside
build mode) does nothing in it.

### 8.5 The order

- **4a:** the messages; build mode with the bar, palette, selecting,
  dragging, turning, the panel and removing; undo, draft and publish
  buttons.
- **4b:** the room: resizing, doors along walls, features, digging; and
  things' height (§8.3), with `/move THING up N`.
- **4c:** phones, and the chat page's help naming the map's way of doing
  each command.

### 8.6 Decisions for the owner

| # | Question | Recommended |
|---|---|---|
| 1 | **Structured edits** (accepted, 2026-12-10, as the edit API of §8.7) | Yes: `space.edit` (part of the space protocol, 1.1) with an `op`, run through the same functions as the text commands (§8.1) |
| 2 | **Who sees the Build button** (accepted, 2026-12-10) | Whoever has somewhere for their edits to go: build rights for the place (live), or signed in with room for a draft. Board guests never; greyed with the reason when only resources are short (§8.2) |
| 3 | **Clicks in build mode** (accepted, 2026-12-10, to try) | Select and drag, not walk; keys still walk; runs of edits fold into one stored version, undo still per edit (§8.2) |
| 4 | **Placed by hand** (accepted, 2026-12-10) | Exact: grid and 15° snapping, not rough, overlap allowed but said (§8.3) |
| 5 | **Notices for map edits** (accepted, 2026-12-10) | The builder's replies in full; one folded line for the room (or the team, in a draft) when a run of edits ends (§8.1) |
| 6 | **Doors along walls** (accepted, 2026-12-10) | Kept as the place's `spots`, which admins can already set; a door slides along its own wall only (changing its direction is a separate edit); only this side moves; merged per door (§8.2) |
| 7 | **The order** (accepted, 2026-12-10) | 4a, then 4b, then 4c (§8.5) |

### 8.7 The edit API, drafts for tools, and where drafts live (the owner's, 2026-12-10)

**One edit API, versioned.** Every view models changes its own way (the
text views in words, the map by dragging, 3D by handles, tools by their
own scenes) but all send the same edits, so the interface is a standard
of its own: **`space.edit`**, a lexicon in the vision repo, **part of the
`space` protocol** (since 1.1, 2026-12-10: one protocol, one version, as
build_versioned_interfaces.md has it; at first it was given a version of
its own, a mistake the owner's question caught).

- **Rough and exact are two ways of saying where,** not two kinds of
  edit: `near` (a feature: the hub places it by its rules and marks it
  rough) or `at` and `facing` (exact). The text commands become a
  translation into `space.edit` (`/make seat by the fireplace` is
  `{op: make, kind: seat, near: fireplace}`), so the hub has one way in.
- **Structured replies:** done or refused, a reason code, the ids of what
  was made, and the sentence in the builder's language; tools never
  parse English, and the text views show the sentence.
- **A capability message** on connecting: the version and the ops the
  hub takes, and the kinds this builder may use here (§2's `build.kinds`),
  so tools and help are generated from it and a newer tool degrades
  gracefully.
- **Versioning:** the `space` protocol's (build_versioned_interfaces.md):
  new ops and optional fields are a minor version of it (1.1 brought the
  edit API); anything that changes a meaning is its next major, served
  beside the old one until the admin retires it. Every message carries
  the major (`version: 1`); `space.editing` says the full version
  (`space: "1.1"`). **Views will say theirs** when they open the stream
  (`Cyberspace-Protocol: space=1.1`), as boards' doors do, with build
  mode (the first view not the hub's own is a tool's).
- **Who uses it:** the views, the door, H35's live link and the
  ResoniteLink receiver ([resonite_review.md](resonite_review.md) §3),
  batches, bots and scripts, other hubs' tools.

**Direct access to drafts, for tools.** Resonite gives tools the world's
own data model; we don't give the shared world to anyone but through
checked edits. But a draft is private, so it can be the place tools work
directly:

- **The live world:** only `space.edit`, each edit checked as it's made
  (rights, limits, rates), since everyone sees it at once.
- **A draft:** a second, looser interface, also versioned: read the whole
  draft, write batches, subscribe to its changes; no check for each edit,
  so a tool may send a scene at full rate, a thousand changes a second
  while dragging in Blender, or half-finished states.
- **Publishing is the gate:** everything that matters is checked at
  `/publish` as now: the rights, the hub's rules for looks at each level
  and its budgets, the limits, the merge, code only through the approved
  interpreter. A tool can't put anything into the shared world that the
  hub wouldn't take from a person typing.
- **Shared drafts are still seen:** the checks on anything shown (blocked
  files, ratings) apply when a teammate or someone shared with looks, not
  only at publish (files are checked as the hub takes them in already).
- **The link goes through the person's node,** never an open port on the
  hub.

**Where drafts live:** as storage and compute do elsewhere, the hub
gives a small allowance and people's nodes carry the rest.

- **On the builder's node by default,** when they have one online: it
  saves the hub's resources, and it's where their tools are, so editing
  is fast and works offline.
- **On the hub otherwise,** within its allowance (`limits.drafts` per
  person, caps on a draft's size, and **a total for all drafts the hub
  holds**): anyone signed in can draft without a node while there's
  room. When the total's reached, new drafts go to nodes or wait.
- **Over the hub's allowance,** the hub offers to move the draft to the
  builder's node, or says which limit and why; it never cuts a draft
  down silently.
- **A board's rooms** (step 7) are drafted on the board's node.
- **Teams and sharing:** the node holds the draft; the hub relays
  teammates' edits to it and shows it to those it's shared with. **While
  the node is offline** the draft is unavailable to them, saying why (as
  a board's door is); the hub keeps no copy.
- **Publishing:** the hub takes the draft from the node and checks
  everything itself, trusting nothing the node says it checked; the
  published place is the hub's (or, for a board's rooms, the board's
  records).
- **Provenance:** a copy made in a draft on a node wasn't seen by the
  hub, so its parent pointer is claimed, not witnessed (decision 4),
  confirmed by hash as any claim.

**In the order:** `space.edit`, its replies and the capability message
come first in 4a, with the text commands moved onto it before the map
uses it. Direct draft access and drafts on nodes come with H35's live
link and the node's building support (H24, H38), after step 5.

**As built (4a, first part, 2026-12-10): the edit API.**

- **`space.edit`** (the lexicons `space.edit`, `space.edited`,
  `space.editing`, in the vision repo and the hub's copy): one flat
  message, `op` and its fields, `ref` echoed in the reply. Ops: `make`,
  `move` (near or at, and/or facing or toward: `/turn` is a move),
  `set` (title, description, text; `here` for the place), `remove`,
  `feature`, `size`, `dig`, `exit`, `builders`, `undo`, the draft's
  (`draft`, `publish`, `conflicts`, `keep`, `discard`, `share`, `team`,
  `drafts`) and the questions (`status`, `features`, `history`).
- **The text commands are a translation:** `building.ts` reads a line
  into an edit (`parse`, which finds things by name and turns them into
  ids) and does it the same way as one sent (`apply`), so the rights,
  limits, drafts and words are one code path. Checks of the values
  themselves (kinds, lengths, limits) are in `apply`, so tools get them
  too.
- **Exact placing:** `at` puts a thing exactly, inside the walls, on or
  above the floor (to the room's height), to the cm, and not rough; a
  thing placed by hand loses its roughness. Facing is whole degrees.
- **Replies:** `{ok, code, said, ids}`; the code is the reply's string
  key (`build.made`, `build.mayNot`, `edit.bad`), and `ok` is from a
  list of the codes that mean done. `checkOp` checks an edit as sent
  field by field (`edit.bad` names the field; `edit.op.unknown`;
  `edit.version`). New: `build.write.notSign` (text on a thing that
  isn't a sign).
- **The live link:** `space.edit` from anyone who may act, answered by
  `space.edited` to them alone; `space.editing` (version, ops, kinds)
  sent on connecting, beside `space.commands`. The text views still
  send `space.build` lines.
- **Tests:** `building.test.ts` (4 more), `places_live.test.ts` (1);
  1116 pass.

**As built (4a, second part, 2026-12-10): folding.**

- **In the store** (`world_store.ts` `snapshot`): a change folds into the
  place's newest version when both are by the same person (a DID: never
  the hub, `hub.json` or `hubctl`), under `FoldMs` (2 minutes) apart, and
  neither is a publish, an import or a going back. The newest version is
  replaced by one **numbered on** (so drafts' `from` and undo, which
  watch the numbers, see a change), noted as the run's first edit and how
  many more: "made stool (seat) (and 30 more)".
- **Undo** in the world now refuses only once **someone else** changed
  the place since (a version after the edit's, by another); one's own
  later edits, folded or not, are undone first, so several undos in a
  row work (before, only the newest could be). In a draft it's as it
  was: its own versions don't say who.
- **Tests:** `world_store.test.ts` (1), `building.test.ts` (1); 1118
  pass.

**As built (4a, third part, 2026-12-10): the room's notices.**

- **A run of edits** (anything that changes the place or the draft, as
  typed or sent) is told to the others standing in the place as **one
  line** when the builder has made none for `QuietMs` (10 s): "@ana
  changed The Garden: 2 edits (/history lists them)." Questions
  (`/build`, `/history`) don't count.
- **In a draft,** only its builder and team are told ("@ana changed the
  draft of The Garden: 1 edit."); **a publish** is told to everyone
  there at once ("@ana published a draft of The Garden (/history).").
- **Each person in their own language:** the building's `tell` hook takes
  a line made from each stream's Accept-Language (`Live.tellEach`), as a
  notice, so the text views and the door show it too. Names are
  @handles where the hub knows them.
- **The builder's own replies** are as before, in full, to them.
- **Tests:** `building.test.ts` (1); 1119 pass.

**As built (4a, fourth part, 2026-12-10): where edits would go.**

- **`status` answers with `build`** (lexicon `space.edited#build`): `live`
  (may build in the place), `draft` (a draft of theirs or their team's
  open here, or room to start one), or `full` with `why` (no room for
  now); left out where they can't build at all (a board's room, a place
  in someone else's draft). The map asks on entering each place: shown,
  greyed with the reason, or hidden (decision 2). Board guests have no
  account on the hub, so they never act and never see it.
- **`space.building.limits.draftsOnHub`** (default 500): all the drafts
  the hub holds; at it, `/draft` is refused with `draft.hubFull` until
  some are published or discarded. Nodes holding drafts come later
  (§8.7). In running_a_hub.md.
- **Tests:** `building.test.ts` (1); 1120 pass.

**As built (4a, fifth part, 2026-12-10): build mode on the hub.**

- **The `mode` edit** (`on: true|false`) turns it on or off; the hub
  keeps who is in it. **`space.building`** (lexicon in the vision repo)
  goes to all of that person's streams when it changes: `{on, mode:
  live|draft|full, place, lead?, drafting?, why?, said}`; `said` is the
  sentence for text views and screen readers. A stream opening while
  they're in it is sent it at once (a second window agrees).
- **Kept current:** after every edit and draft command (anyone's: a team
  changed, a draft published), on moving to another place (the building
  listens to the world's moves), and only when it changed.
- **Ends** on the mode edit, on leaving the world, or when their last
  stream closes (`streamsGone`).
- **Anyone may draft (decision 2):** in build mode where they may not
  build for everyone, their **first change begins a draft** (mode
  `draft`, `drafting: false` until then), refused only by the drafts'
  limits (`full`). Typed commands outside build mode are as before.
- **Tests:** `building.test.ts` (1), `places_live.test.ts` (more); 1121
  pass.

**As built (4a, sixth part, 2026-12-10): the map's build mode.**

- **The Build button** (top left of the map, in its frame): shown when
  one stands in a place with a layout and `status` says one's edits can
  go somewhere (asked on coming into each place), greyed with the reason
  when `full`, hidden otherwise and in 3D. It sends the `mode` edit.
- **From `space.building`:** the **orange border** (`--build`, a 5 px
  outline on the map, light and dark), and **the bar** above the map:
  the hub's sentence (a status for screen readers), the kinds from
  `space.editing` (Decoration, Sign, Seat, Light), Undo, **Publish** and
  **Discard** while a draft is open (Discard for its own builder),
  **Done** (the mode edit off).
- **Clicks build:** a kind picked, a click on the floor makes it there
  exactly (25 cm grid, Alt for the cm) and selects it; a thing is
  **dragged** to move it (one edit on letting go; drawn back if
  refused), **clicked** to select it (marked orange). Floor clicks don't
  walk; keys and controllers still do; doors, people and objects work as
  before.
- **The panel** under the map for the thing selected: its kind (and
  "placed roughly" or "in the draft"), Name, Description, and What it
  reads for a sign, Save; ⟲ Turn and Turn ⟳ (15°), Remove, Close. Filled
  again as the hub's change arrives, unless one is typing in it.
- **All inside the map's frame,** so building works in full screen.
- **Tried in a browser** on a local hub: an owner placed, dragged,
  turned, renamed and undid live; a visitor's first sign began a draft
  (the bar said so before and after), the sign shown faded "(draft)", his
  name "(building)", Publish refused with "share it with an owner".

**As built (4a, the rest, 2026-12-10):**

- **Views say their `space` version** on opening the stream: the header
  `Cyberspace-Protocol: space=1.1`, or from a browser (which can't set
  one) `?protocol=space=1.1` on `/space/live`; a major the hub doesn't
  speak is refused first (400, `UnsupportedProtocol`); none said is
  taken as the current one (the hub's own pages before this).
- **Share** in the bar (one's own draft): asks for @handles or groups
  (`share` now takes @handles as sent, looked up by the hub). **Publish**
  shows only to those who may publish here (`space.building.mayPublish`);
  the Share button's tip says to share it with an owner otherwise.
- **Conflicts (N)** in the bar when a draft clashes (`clashes` in
  `space.building`): `conflicts` answers with each clash as data
  (`space.edited#clash`: name, thing, both sides in words), listed in the
  panel with **Keep mine**, **Keep theirs** and (for things) **Keep
  both**.
- **A turning handle:** the selected thing has a knob on its facing line;
  dragged round, it turns it in 15° steps (Alt: by the degree), one edit
  on letting go.

**As built (4b, 2026-12-10): the room.**

- **The `door` edit** (`name`, `at`): an exit slid along **its own
  wall** (the nearest to where it is: the perpendicular kept, only the
  along changed), kept in the place's `spots`; a board's door isn't
  (step 7). Drafts merge `spots` **per door** (`spots.exit:NAME`), a
  clash named "door NAME", so two people moving different doors don't
  clash (decision 6).
- **`dig` takes `at`:** its door on the nearest wall to that point.
- **Height:** `/move THING up N` (in the builder's units), or `move` with
  `at.y`; kept between the floor and the room's height. Things up high
  are labelled with their height on the map.
- **Features in the live model:** the zone's `features` (lexicon
  `space.defs#zone`), a draft's in its overlay.
- **On the map, in build mode:**
  - the room is drawn at **three quarters** of the map (its outline
    dashed), so its **corner handle** can be dragged out as well as in;
    the size goes to the half metre (Alt: the cm), about its middle;
  - **doors** are dragged along their walls;
  - **named spots** are drawn (a diamond and the name), dragged to move,
    clicked for a panel with Remove;
  - **Name a spot** and **New exit** in the bar: a click on the floor
    (for New exit, near the wall the door goes on), then the names asked;
  - the panel has **Height above the floor** for the thing selected.
- **Tried in a browser:** a spot named, the south door slid along its
  wall, a place dug west where clicked, the room made smaller and then
  larger from its corner, a light set 2.5 m up.
- **Tests:** `building.test.ts` (2 more), `live.test.ts` (1); 1125 pass.

**As built (4c, 2026-12-10): phones and help. Step 4 is done.**

- **Phones:** in build mode a finger drags rather than scrolling the
  page (`touch-action: none` on the map); on a touch screen (`pointer:
  coarse`) each thing has a finger-sized target, and the turning knob
  and the room's corner are larger. Tapping selects, places and
  deselects as clicking does; holding does nothing in build mode. The bar
  and panel are above and below the map, wrapping to the width. Tried on
  an emulated phone (390 px): placing, the panel, the handles.
- **The chat page's help** names the map's way of doing each command:
  `space.commands` gives each a `map` where it has one ("Build, a kind
  in the bar, then click the floor"), and `/help` shows it beside the
  typed form.
- **Tests:** 1125 pass.

## 9. Step 5, building in 3D: the plan (for the owner, 2026-12-10)

Decision 5's build mode for the 3D view, decision 12's kits and each
owner's rules for each level, and H35 decision 4's facts set by handle.
The hub side of building is done (the edit API, build mode, drafts,
teams, folding, notices); 3D is mostly a new front end, plus the facts.

### 9.1 What there is

- **The 3D view** (`web/space_3d.js`, three.js, the Doom-style preset):
  takes the map page's state and sends through it (`window.hubMap`);
  built things are a simple shape per kind; a camera that follows one's
  figure, dragged to look round. **Build mode is hidden in 3D** (the
  Build button, the bar and the panel are the 2D map's).
- **No facts yet:** a thing has a place, a facing and a height; nothing
  says its size, its front, where one sits on it or holds it. Types are
  the hub's four kinds; types people make don't exist yet.

### 9.2 Build mode in 3D (5a)

- **The same bar, panel and Build button** as the map, shown over the 3D
  view too, and the orange border round it: one piece of the page, so
  every button works the same in both.
- **A builder's camera:** in build mode the camera comes off one's figure
  and **orbits** the room: drag to go round, the wheel or a pinch to come
  nearer, a right-drag or two fingers to slide; **Back to me** returns
  it. One's figure stays put; hold to walk, and keys walk, as on the map.
  **Keys** (the owner's, 2026-12-10): Q and R orbit it left and right
  round the room, Page Up and Page Down tilt it, and **C** switches what
  it circles between the room's middle and one's figure (Back to me
  does the same); the arrows and WASD still walk.
- **Selecting a thing** shows its **handles**:
  - drag **the thing** across the floor (25 cm steps; Alt, the cm);
  - drag **an arrow up** for its height (25 cm steps, to the room's
    height): the map's height field, by hand;
  - drag **a ring round its foot** to turn it (15° steps);
  - **the panel** as on the map.
- **The room:** posts at its corners to resize it; doors slid along
  their walls; named spots as markers, dragged; **Name a spot**, **New
  exit** and the palette, placing where one clicks on the floor.
- **Placed roughly:** in build mode a thing placed by rule has a dotted
  outline and says so, until someone moves it by hand (decision 12e).
- **Our own handles, not three.js's TransformControls:** we keep only
  where on the floor, how high and which way (and later tilt), snapped;
  a general gizmo offers axes we'd refuse and is hard to use with a
  finger. Ours are a few hundred lines.
- **Phones:** tap to select; one finger on a thing moves it, on empty
  space orbits; two fingers zoom and slide; larger handles.

### 9.3 Facts by handle (5b)

H35 decision 4's facts, set by hand rather than by numbers:

- **Its size:** a wire box round the thing; drag its faces for width,
  height and depth (25 cm steps; Alt, the cm). A look's model is fitted
  into it, as slots are now, and the map draws it to its footprint.
- **Its front:** an arrow on the floor; turning it says which side of the
  look is the front, without turning the thing in the room.
- **Seats and hand holds:** **Add a seat** (seats) and **Add a hand
  hold** put a point in the box, shown by a sitting figure or a hand,
  dragged into place and turned; for sitting, VR and mobs later.
- **Tilt:** a second ring for leaning a thing (forward and sideways, 15°
  steps), for pictures, ramps, things on the walls of rooms with other
  floors; the map shows "tilted, set in 3D" and keeps it when dragging.
- **Messages** (`space` 1.2, a minor version): `move` takes `tilt`; a
  new op, `facts` (`thing`, and `size`, `front`, `seats`, `holds`). In
  text, `/size chair 80 cm by 1 m by 80 cm`; seats and holds are "set in
  3D".

### 9.4 Kits, and each level's rules (5c)

- **Make a kit of this** (decision 12b): a thing, its look and its facts
  saved as **a type**, named, with named sizes if wanted (small, large).
  It's offered in the palette beside the kinds and made from text by
  name (`/make armchair`, `/make hole small by the door`); its instances
  follow it unless they've changed that part (decision 4).
- **Each level's rules** (decision 12c): a place's owner may say what
  text may do there (place kits by rule, move things by rule) and what
  needs the map or 3D (exact placing, facts); an edit asking for more
  than its view can do is refused, naming the view that can.

### 9.5 Decisions for the owner

| # | Question | Recommended |
|---|---|---|
| 1 | **One bar and panel** (accepted, 2026-12-10) | The map's bar, panel and Build button shown over the 3D view as well, the same buttons doing the same things |
| 2 | **A builder's camera** (accepted, 2026-12-10, to try) | In build mode the camera orbits the room, off one's figure, with Back to me; hold or keys to walk. The owner's: Q and R orbit it, C switches between the room's middle and one's figure |
| 3 | **Our own handles** (accepted, 2026-12-10) | Drag the thing, an arrow for height, a ring to turn, snapped; not a general gizmo |
| 4 | **Where facts are kept** (accepted, 2026-12-10) | On each thing for now (its own size, front, seats, holds); a kit copies them, and its instances follow the kit |
| 5 | **Tilt** (accepted, 2026-12-10) | Yes, in 5b: forward and sideways in 15° steps (Alt, the degree), all the way round; a second ring in 3D, `/tilt THING forward 15` in text, `tilt` on `move`; the map marks it and keeps it. How a thing is drawn only: which surface it rests on and where down is come with surfaces |
| 6 | **Whose kits** (accepted, 2026-12-10) | The place's owner's (the hub's kits for its places), offered in every place of that owner, credited to the builder who made it; changed or removed by the owner or that builder; made in a draft, it exists only there until published. People's own kits come with their personal library (step 11) |
| 7 | **Each level's rules** (accepted, 2026-12-10, to try) | By default every level may do what it can now; an owner may narrow it, place by place ("exact only": no placing or moving from text; "kits only from text"), with `/build rules` or the admin page's Places; a refusal names the view that can |
| 8 | **The order** (accepted, 2026-12-10) | 5a, then 5b, then 5c, each tried on a phone and a computer |

### 9.6 As built: 5a, build mode in 3D (2026-12-10)

- **One bar and panel** (decision 1): when the 3D view opens, the map
  page hands it its Build button (put with the view's buttons), its bar
  (above the view) and its panel (below), and takes them back on going
  to 2D; so the same code runs both, and they're inside the 3D view's
  full screen. The view has a frame of its own (`.view`) for this; the
  orange border is on the 3D canvas too. `window.hubMap` gives the view
  `building()`, `armed()`, `selected()`, `select()`, `edit()`,
  `buildAt()` (a floor tap: the kind picked goes there), `walkTo()` and
  `coarse`.
- **The builder's camera** (decision 2): in build mode it goes round the
  room's middle (or, with **Back to me** or C, round oneself), drag on
  empty space, Q and R, Page Up and Page Down; the wheel, − and +, or a
  pinch, nearer and farther; a right-drag, Shift-drag, middle-drag or two
  fingers, sliding. Its turning is the camera's only: **one's facing
  isn't sent while building** (the map page's steering leaves it out),
  and keys walk the way the camera looks, one's figure facing the way it
  walks. C, which goes down where one flies, goes round instead in build
  mode; V (first person) does nothing in it.
- **Handles** (decision 3), on the thing chosen: drag the thing across
  the floor (at its height; 25 cm, Alt the cm), the ring round its foot
  to turn it (15°, Alt the degree; not for lights), the arrow beside it
  to raise it (25 cm, up to the room's height). A thing let go is kept
  where it was put until the hub's answer comes, and drawn back if it's
  refused. Doors slide along their walls, named spots (diamonds) move,
  the post at the room's corner resizes it (to the half metre, Alt the
  cm), each measured at the height it was taken. Taps: on a thing chose
  it, on a spot opens its panel, on the floor places the kind picked (or
  chooses nothing); a hold or a right-click on the floor walks there, a
  hold on a door goes through it.
- **Placed roughly:** in build mode a thing placed by rule has an orange
  ring and "(placed roughly)" by its name.
- **Phones:** larger handles on a touch screen; in build mode First
  person, − and + are put away (fingers do them) so the view's buttons
  fit on one row, and the help is shorter.
- **Fixed on the map:** dragging a raised thing kept it on the floor; it
  now keeps its height.
- **Tried in a browser** on a local hub: placing a sign and moving,
  raising and turning it; naming a spot and dragging it; sliding a door;
  the room resized from its corner; C, Q, right-click to walk; full
  screen; Stop building and back to 2D. On an emulated phone (390 px):
  a tap placing a seat, one finger dragging it, a pinch zooming.
- **Tests:** 1127 pass (the view has no unit tests; it was tried by
  hand as above).

### 9.7 As built: 5b, a thing's facts and lean (2026-12-11)

- **`space` 1.2** (a minor version): the `facts` edit (`thing`, and
  `size` {x, y, z} metres across, up and front to back; `front`,
  degrees round from where the thing faces; `seats` and `holds`, each
  `{at, facing}` in the thing's own frame, x to its right, y up, z
  ahead, up to 8 of each, an empty list taking them away), and `tilt`
  {forward, side} on `move` (whole degrees, read round to between -180
  and 180; both 0 stands it level; kept when it's moved or turned). The
  lexicons (`space.edit`, `space.defs#built`, `space.editing`) in the
  vision repo and the hub's copy. Kept on each thing (decision 4).
- **Checks:** a size no larger than the room (`build.facts.big`), at
  least 2 cm; seats and holds kept to the thing's box (a hand's width
  beyond its edges allowed). Each kind has a size box when none is set
  (`KindSizes`, the shapes the views draw).
- **Typed:** `/size THING W by H by D` (width, height, depth; in m, cm,
  ft or inches), `/tilt THING forward|back|left|right [N]` (15 if not
  said) and `/tilt THING level`; `/help` shows both.
- **The panel** (map and 3D): Size (wide, high, deep), Leans (forward,
  to its right), Its look's front; Add a seat (seats), Add a hand hold,
  No seats, No hand holds; and how many there are.
- **The map:** a thing with a size of its own has its footprint drawn,
  dashed, turned as it faces; a leaning thing says "(tilted)"; dragging
  keeps its lean.
- **3D:** things drawn to their size box, their look turned to its front
  and then fitted to the box, the whole leaning about its foot. In
  build mode, seats (flat squares) and hand holds (dots) are shown and
  dragged. **Shape** (with the view's buttons, while a thing is chosen)
  swaps the move, turn and raise handles for: its size box with a knob
  on its right, top and front faces (5 cm steps, Alt the cm); an arrow
  on the floor for its look's front (15°, Alt the degree); two rings,
  across and along it, to lean it forward and to the side (15°).
  Handles are drawn over the thing (seen through it) and a press takes
  a handle before the thing itself.
- **Fixed in 3D:** a line counted as clicked from a metre away (three.js's
  default), so a door's outline near the camera took clicks meant for
  other things; now 5 cm.
- **Not yet:** turning a seat (each faces the thing's way until a later
  step); sitting, and VR hands, which will use seats and holds.
- **Tried in a browser** on a local hub: size, lean, a seat and a hand
  hold from the panel; in Shape, the top and side knobs, the front
  arrow, the forward ring and a seat dragged; a bench 1.6 m long with
  its look turned a quarter round; a sign leaning 30° up on a wall; the
  map's footprint and "(tilted)".
- **Tests:** `building.test.ts` (2 more); 1129 pass.

### 9.8 As built: 5c, kits and each level's rules (2026-12-11)

- **`space` 1.3** (a minor version): the `kit` edit (`name`, and `thing`;
  or `sized` with `size` or `remove`; or `remove`), `kits` (asks; the
  reply's `kits`), `rules` (`rule`: all, kits or exact; none asks);
  `make` takes `kit` (id or name) and `sized`; the `built` entity
  `kit` (its name) and `sized`; `space.building` the `kits` one may
  make there. Lexicons in the vision repo.
- **Kits** (schema 37, `world_kit`; decision 12b, decision 6 of §9.5):
  a thing's kind, name, description, sign's words, size, front, lean,
  seats and holds saved under a name, with named sizes; the hub's (its
  places' owner), credited to the builder who made it, with where it
  was made from (decision 4's provenance, witnessed). The thing it was
  made from becomes one of it. **Its instances** are of type
  `kit:<id>` and keep only what's their own (their place, a name
  given, a part changed); the rest they follow, so changing the kit
  changes them. A part taken away (its seats, its lean) is kept as
  none, so the kit's doesn't show through. Ids are never reused.
- **Who:** anyone who may build (or draft) here makes one; its maker
  and the hub's admins change or remove it. **Made in a draft**, it
  exists only there (its builder and team make from it) until the draft
  is published (renamed "NAME 2" if the name was taken meanwhile), and
  goes if it's discarded; a published kit isn't changed from inside a
  draft. **Removed,** what was made from it keeps its shape as its own,
  as things of its kind (decision 4 says an instance falls back to the
  nearest ancestor; keeping its shape seemed kinder when the owner
  removes it), and that isn't undone. Making or changing one is undone
  with `/undo`. Limits: 50 a builder, 500 on the hub, 8 sizes a kit.
- **Typed:** `/kit NAME from THING` (made, or changed to be like it),
  `/kit NAME size SIZE W by H by D` (or `remove`), `/kit NAME remove`,
  `/kit NAME` (what it is), `/kits`; `/make NAME [SIZE] [by FEATURE]`.
- **The map and 3D:** the kits in the bar after the kinds (dashed), each
  named size its own button; a thing's panel says which kit it's from,
  with **Make a kit of this** (asks its name) or **Update the kit**.
- **Each level's rules** (decision 7 of §9.5): a place's `rules: { text:
  all | kits | exact }`, kept in its settings (a version, like owners).
  `kits`: typing makes only kits, and doesn't size or lean things;
  `exact`: typing doesn't place, move, turn, lean or size things at
  all; words (names, descriptions, signs), removing, spots and digging
  are still typed. Edits sent as they are (the map, 3D, tools) are
  exact and always may. A refusal names the views that can. Set with
  `/build rules all|kits|exact` (owners) or the admin page's Places
  ("Typing may"); `/build rules` says it.
- **Not yet:** kits of kits (a kit is one level under the kinds); a
  person's own kits (the personal library, step 11); looks in kits
  (with step 6); a thing put back to following its kit in a part it
  changed (change the kit from it instead).
- **Tried in a browser** on a local hub: a seat made a kit from its
  panel, widened and the kit updated from it, then made from the bar on
  the map and in 3D, each 1.6 m wide and saying its kit.
- **Tests:** `building.test.ts` (4 more), `admin_page.test.ts` (1
  more); 1134 pass.

## 10. Carrying, throwing and resets: the plan (for the owner, 2026-12-11)

The owner's question (2026-12-11): a bone built into a room for the dogs
to fetch. Building sets where it starts; in play people pick it up,
carry it, drop it and throw it, and the room puts it back. This joins
three things already planned or built: the hub's thrown things
(build_places_physics.md decision 4, a ball that flies and lies a
minute), mobs carrying things (build_mobs.md §8, three yeses) and hand
holds (5b). Planned as a step after 5c, before looks.

### 10.1 Home and where it is now

- **A built thing's home** is where it was built: its place, position,
  facing and lean, as now. In play it may also have **where it is now**
  (lying elsewhere, in someone's hand, in the air), kept apart from its
  home and kept across restarts (unlike today's balls, which a restart
  lets go). Building edits the home; play never does.
- **Carryable is a fact, not a kind:** any thing may have `carry:
  { by, leaves }` (build_mobs.md §8): `by` is `none` (the default),
  `own` (its keeper's people and mobs) or `any`; `leaves` below. A
  sign or a chair may be carried as well as a bone. Set in the panel
  and with `/carry THING any`.
- **Each level's rules** (5c) gain who may pick things up in a place.

### 10.2 Holding, dropping and throwing

- **Holding:** one thing at a time, for people and mobs alike (the
  owner's, 2026-12-11; both hands, pockets and bags later).
  The thing's first hand hold goes in the hand, so 3D and VR draw it
  held right; with no hold, it's held by its middle. Text says it
  ("Ana is holding a bone"); the map draws it at its holder.
- **Dropping:** at the holder's feet, lying as built (its lean). One who
  leaves the hub holding something drops it where they were.
- **Throwing** is a verb of anything held. The view sends the intent,
  a direction and a strength; **the hub works out the flight**, as
  now, so every view sees one path and no one can throw at 500 m/s
  (the speed capped, the throws rate-limited):
  - **3D and VR:** where one faces, the camera's pitch for high or low;
    holding the button winds it up.
  - **Map:** a click where to throw, as now (the strength found from
    the distance).
  - **Text:** `/throw bone north`, `/throw bone at the fountain`, a
    default strength.
- **Per thing, later facts:** a weight (heavier flies shorter) and a
  bounce (a bone shouldn't bounce like a ball); today bounce is the
  place's. It comes to rest lying flat by its lean; a spin in the air is
  a look only.
- **Not yet:** a thrown thing meets only the room's bounds (physics
  level 1), so it passes through a table until things collide (level 3).
- **Mobs:** the dog sees the bone as a thing it may fetch, and takes and
  drops it with the program's `take` and `drop` (build_mobs.md §8), by
  the same `carry` rule.

### 10.3 Leaving a room

The three yeses of build_mobs.md §8, for people as for mobs:

- **The thing says where it may go** (`leaves`): only its home room (the
  default), a list of places, any of its owner's places, or anywhere.
- **Each room says what it allows** (`items: { out, in, max }`): whether
  things may be taken out, brought in, and how many it holds.
- **Carried where it may not go:** the person goes, the thing is dropped
  by the door ("The bone stays in the garden; you leave it by the
  gate."). Nobody is ever stopped from moving, and text can say it
  plainly. A room that's full or takes nothing is the same.
- **Thrown at a gate it may not pass:** it bounces off the opening as
  off the wall (today things fly through gates).
- **Boards' rooms** (the owner's, 2026-12-11): covered from the start.
  The hub already keeps where mobs are in a board's rooms, and keeps
  things there the same way; what a board adds is its rules. **By
  default a board's rooms take no things from outside**, and a board's
  own things move freely among its own rooms, as its mobs do. A board
  may say otherwise in its room records (`items`, and with it the
  rooms' `mobs` rule, which today is always the default). A board
  room's reset is set by the board, in its records, as a hub place's
  by its owner; its sysop may reset it, and send home things lying
  there, as a place's owner may.

### 10.4 Resets

- **One thing:** "send home" puts it back as built. Its keeper, the
  place's owner and admins, and moderators may; `/home THING` or the
  panel.
- **A room:** `/build reset` or the admin page's Places: everything whose
  home is this room goes back (wherever it lies, other rooms too);
  anything from elsewhere lying here goes to its own home; flights stop.
- **A room's schedule** (`reset`, set by its owner): every N hours;
  when empty, after a wait (10 minutes by default, so stepping out
  doesn't reset it); or never. A time and when-empty may both be set.
  **Never is the default.** A thing left away from home still goes home
  after a day (build_mobs.md §8; the owner may say shorter).
- **In someone's hand:** a reset leaves it there, and it goes home when
  put down. An admin's "send home" takes it at once.

### 10.5 What it changes

- `space` gains `take`, `drop`, `throw` and `home` (play) and a place's
  `reset` and `items` (building), and the thing entity its `carry`,
  where it is now and who holds it: a minor version, with lexicons.
- The world store keeps where carryable things are now (a schema bump,
  the DB backed up first).
- A board's room records (build_board_places.md §2) gain `items`,
  `mobs` and `reset`, in the board's lexicon.
- build_mobs.md §8's "people carrying things comes later, if at all"
  becomes this; build_places_physics.md's "people carrying and throwing
  things of their own" too.

### 10.6 Decisions for the owner

| # | Question | Recommended |
|---|---|---|
| 1 | **Carryable as a fact** (accepted, 2026-12-11) | `carry` on any thing, not a kind of its own |
| 2 | **The hub works out throws** (accepted, 2026-12-11) | Views send a direction and strength; the hub caps, limits and computes the flight |
| 3 | **Carried where it may not go** (accepted, 2026-12-11) | Dropped by the door; the person is never stopped |
| 4 | **Resets** (accepted, 2026-12-11) | One thing, a whole room, and a schedule (every N hours, when empty after a wait, never); never by default; things in hand left alone |
| 5 | **How much one holds** (the owner's, 2026-12-11) | One thing at a time, people and mobs; more later |
| 6 | **Boards' rooms** (the owner's, 2026-12-11) | Covered from the start: by default they take no things from outside; a board's own things move among its rooms; the board's records may say otherwise (`items`, `mobs`, `reset`) |

### 10.7 The order

As the owner widened it (2026-12-11, §10.9 and §10.10):

- **10a**, carrying (built): `carry`, picking up, holding, putting
  down, sending home, where things lie kept, leaving a room with or
  without it, a place's `items`.
- **10b** (built), the play layer, each thing's physics, and throwing: what
  play imposes on a thing kept apart from its defaults, for any
  attribute (§10.9); a thing's weight, bounce and drag, the room's
  where it says none; throwing from the hand, the hub working out the
  flight; a gate a thing may not pass bouncing it; mobs taking and
  dropping built things by the same rule. The hub sends things' events
  (§10.10) from here on, though nothing listens yet.
- **10c** (built), resets (a thing's, a room's, a room's schedule: each clears
  the play layer) and boards' room records (`items`, `mobs`, `reset`).
- **10d** (built), tools and what may be changed in play (§10.9).
- **10e** (built), events and reactions: without code for now (§10.15);
  programs (and later visual scripts) answering a thing's events come
  with programs from drafts (§10.10).
- **10f** (built), the test room: the Workshop (§10.16), made by
  `hubctl world apply` from a file.

### 10.8 As built: 10a, carrying (2026-12-11)

- **`space` 1.4** (a minor version): the edits `take` (thing), `drop`
  and `home` (thing), for anyone in the world, not only builders;
  `items` (owners); `facts` takes `carry` {by, leaves}; the `built`
  entity gains `carry`, `away`, `heldBy` (a person's id) and `home`
  (its home's zone). Lexicons in the vision repo.
- **Where things are now** (schema 38, `world_loose`, `carrying.ts`): a
  row for each built thing away from home (lying elsewhere, or held),
  apart from its home, kept across a restart; none: at home. A
  builders' change to a thing, or removing it, puts it home.
- **`carry`** on any thing (and in kits): picked up by none (the
  default), own (its home place's builders) or any (anyone in the
  world); taken only about its home place (the default), anywhere in
  the hub's places, anywhere that takes it, or to the places named.
  Set in the build panel (Picked up by, Taken) or `/carry THING any [to
  the hub|anywhere|home|PLACE, PLACE]`.
- **Picking up:** one thing at a time; farther than 1.5 m, one walks to
  it and takes it on arriving (told if someone took it first). Others
  in the room are told. **Putting down:** at one's feet, on the floor,
  facing as one does. Leaving the world (or a restart): put down where
  one was.
- **Leaving a room with it** (§10.3): it goes with them where the thing,
  the room left and the room entered all agree; else it's left by the
  way out, and they're told why. Its home always takes it back. A
  place's `items` (`out`, `in`, `max` from elsewhere, 20 by default;
  `/build items in yes|no out yes|no max N`, owners): all allowed by
  default. A board's rooms take nothing from outside (their records
  come in 10c).
- **Home:** `/home THING` (or Send home) by the place's owners, whoever
  made it, the admins, or whoever holds it; after a day lying away, it
  goes by itself (the site sweeps every 5 minutes).
- **The map:** a thing that may be carried (or is away) opens its panel
  when clicked, with **Pick up**, **Put down** or **Send home**; one held
  is drawn beside its holder as they walk. **3D:** held in the holder's
  right hand. **Text:** `/take`, `/drop`, `/home`; `look` says "@ana is
  holding a bone."
- **Not yet:** throwing (10b); mobs taking built things (10b); resets
  and boards' records (10c); a thing's own weight and bounce.
- **Tried in a browser** on a local hub: a bone made carryable in the
  build panel, picked up from across the room (walked over), carried
  on the map and in 3D, put down.
- **Tests:** `building.test.ts` (2 more); 1136 pass.

### 10.9 The play layer, and tools (the owner's, 2026-12-11)

The owner's view: a thing has fixed attributes, its looks and colours
among them, sent when it's made; play may impose others on it, from
people or other things. A thrown ball already works so: its default
position, facing and stillness, and those its thrower imposes. So:

- **Two layers.** Its **defaults** are what building set (and its kit):
  look, colour, size, lean, home position, physics. Its **play layer**
  holds what play imposed on it, attribute by attribute: where it is,
  who holds it, its velocity, and in time its colour, size, glow, on or
  off. What a view shows is the play layer over the defaults. Building
  edits the defaults only; a builders' change to an attribute clears
  play's for it. **Resets clear the play layer**, putting a thing back
  as built. 10a's `world_loose` is its first part (position and
  holding); 10b makes it general.
- **Each thing's physics:** weight, bounce and drag as its own facts
  (in kits too), the room's where it says none; the hub works out how
  far a throw goes from them.
- **Tools** are things one holds whose verb acts on another thing: one
  aims, the hub checks, one attribute changes within limits. First as
  **built-in kinds that need no code**, as seats and lights are: a
  **paint gun** (its colour, a simple tint until looks come), an
  **inflator** (its size, kept inside the room and the hub's limits),
  a **grabber** (holding a thing at a distance, and launching it: the
  holding and throwing of 10a and 10b, from afar). Tools made with
  programs or visual scripts later, approved as any program is.
- **What may be changed, and by whom:** each thing says which of its
  attributes play may change, and who may (none, its place's
  builders, anyone), as `carry` says who may pick it up: a ball anyone
  may paint but no one resize. The hub keeps every change within its
  limits, as it does throws.
- **Every level says it:** text says "The ball is red now."; the map
  colours its marker; 3D its shape.
- **The same tools in build mode** (the owner's, 2026-12-11): one set of
  tools, two places a change goes. In play, to the play layer
  (passing: a reset clears it). In build mode, to the thing's defaults,
  as an edit: by those who may build, into a draft when drafting, undone
  with Undo, kept in the place's history. In build mode they're in the
  bar beside Shape, nothing held: a **brush** (colour, then textures
  from the builder's looks once step 6 comes; from a palette, or taken
  from another thing), a **sizer** (the inflator, snapped as the size
  knobs are), a **grabber** (placing from afar); in VR later, held in
  the hand. Each has its typed form (`/paint ball red`). 10d builds
  both.

### 10.10 Events and reactions (the owner's, 2026-12-11)

Things may have code that runs when people or other things act on
them: a paper airplane that drifts when thrown, a ball that changes
colour when thrown, or lights up, a lamp that toggles when used.

- **Events:** the hub tells a thing what happens to it: taken, put
  down, thrown, landed, used, changed by a tool, sat on. Sent from 10b,
  whether or not anything listens.
- **Reactions:** a thing's program (approved, as now; later a visual
  script, step 10 of §3) answers with changes to its own play layer
  (colour, glow, size, on or off), within the same limits as tools,
  or a line said; within the compute limits for each owner and person.
- **Shaped flights:** every view draws one path, so code doesn't steer
  a thing frame by frame. Thrown, its program may say how it flies:
  the pieces of its path (glides that drift, a slow fall) or settings
  (lift, drift, a seed for its randomness). The hub checks them (speed
  caps, inside the room, a time limit), works out the path and sends it
  as any throw, so every viewer sees the same wobbles. Without a
  program, it flies by its own physics, or the room's.
- **Without code:** the built-in kinds' verbs (a light's on and off)
  need none, as now.

### 10.11 Decisions for the owner (2026-12-11)

| # | Question | Recommended |
|---|---|---|
| 1 | **The play layer** (accepted) | Defaults from building, a play layer over them for any attribute; builders' changes clear play's for that attribute; resets clear it all |
| 2 | **Tools** (accepted) | Built-in kinds first (paint gun, inflator, grabber), each thing saying which attributes play may change and by whom; programmed tools later |
| 3 | **Shaped flights** (accepted) | Programs describe a flight when thrown (pieces or settings and a seed); the hub checks and sends it; no steering frame by frame |
| 4 | **The order** (accepted) | 10b play layer, physics and throwing (events sent); 10c resets; 10d tools; 10e reactions; 10f the test room |
| 6 | **Tools in build mode** (accepted) | The same tools edit a thing's defaults in build mode (in the bar, beside Shape), its play layer in play; 10d builds both |
| 7 | **Commands by context** (the owner's, 2026-12-11) | **A person's commands follow what's around them,** from three sources: **always** (the hub's own: `/look`, `/go`, `/take`…); **what's in their place** (a lamp offers `/switch lamp`, a sign `/read sign`); **what they hold** (a paint gun `/paint THING COLOUR`, a grabber `/grab`, a toy gun `/fire gun`). The hub sends each person their list (`space.commands`, as it sends the hub's now) when it changes, on entering a place, picking up, putting down; `/help` shows what one can do now, and the map's and 3D's panels draw their buttons from the same list. Outside its context a command doesn't exist for them; typed anyway, it says why ("You need a paint gun for that"). **Declared by things:** the built-in kinds their verbs now; programs and visual scripts theirs later; boards' live objects' actions as direct commands (`/move board e2 e4` for `/use board move e2 e4`). **Never confusing:** a thing's verb never replaces one of the hub's own; two offering one are told apart by name (`/fire gun`, `/fire cannon`); and a verb is offered only where the hub holds all it needs to show it at every level (looks decision 4). **When:** the tools' verbs and lamps' switching onto contextual lists soon, a small step; programs' and objects' verbs with programs for built things |
| 5 | **The test room** | Our own room and look, with each mechanic to try: the bone and the dog, a paper plane, a ball that changes colour when thrown, a lamp, the tools |

### 10.12 As built: 10b, the play layer, a thing's physics, and throwing (2026-12-11)

- **`space` 1.5** (a minor version): the `throw` edit (`at`, a spot; or
  `facing`, `pitch` and `strength`); `facts` takes `weight`, `bounce`
  and `drag`; the `built` entity gains `flight` and `since` (in the
  air, drawn as the hub's thrown things are), `physics` ({damping},
  where its own drag changes how views draw a glide), `weight`,
  `bounce` and `drag`. Lexicons in the vision repo.
- **The play layer** (schema 39, `world_loose.play`): a thing's row
  holds its flight's legs and, for later steps, `attrs` (what play
  changed of it); kept when it's picked up or put down. A builders'
  change still clears the whole row (by attribute when there are any).
- **A thing's physics** (in kits too): weight (kg; 1 when not said),
  bounce (the share of its speed kept at a bounce; else the place's),
  drag (its slowing where there's no gravity; else the place's). In the
  build panel (Physics) or `/physics THING weight 200 g, bounce 0.6,
  drag 1`.
- **Throwing** what one holds: toward a spot (launched at 45°, or level
  where there's no gravity, its speed found so it rests there, as near
  as it can), or a way, up so far, so hard. The hardest throw is 15 m/s
  for 1 kg, less for heavier (over the square root of its weight),
  never above the hub's 25. 20 throws a minute. The hub works out the
  flight from its physics over the place's, **through the gates it may
  pass** (its `carry` and the places' `items`) and off the others as off
  a wall (a glide stops at it); it lies where it lands, in whatever
  place. It can't be picked up while in the air. Others are told; the
  thrower is told where it landed ("It lands by the fountain.", or "It
  flies on into The Void.").
- **Views:** the map's panel has **Throw** (then a click on the floor,
  on the map or in 3D, throws there); in 3D, **hold T and let go**: the
  way one looks, a little up, harder the longer it's held (up to 1.2
  seconds). Text: `/throw [north|...] [far|gently]`, `/throw up`,
  `/throw at the fountain`. A thing in flight is drawn along its path
  with its shadow on the map, and flies in 3D.
- **Events** (§10.10): taken, dropped, thrown, landed and home are sent
  to whatever listens (`Building.onThing`); nothing does yet.
- **Not yet:** mobs taking and dropping built things (with programs, in
  10e: the pet's program changes on test2 too); throwing on a phone in
  3D (Throw then a tap works; no hold to wind up).
- **Tried in a browser** on a local hub: a ball made light and bouncy in
  the panel, picked up, thrown at a spot on the map (seen in flight,
  with its shadow), and thrown with T in 3D, landing against the north
  wall.
- **Tests:** `building.test.ts` (1 more), `physics.test.ts` (1 more);
  1138 pass.

### 10.13 As built: 10c, resets and boards' room records (2026-12-11)

- **`space` 1.6** (a minor version): the `reset` edit (`now`; or
  `every` hours and/or `empty` minutes, `remove` for never; none:
  asks). Lexicons in the vision repo, and `world.place` gains `items`,
  `mobs` and `reset`.
- **A reset** puts a place back as built: everything whose home it is
  (wherever it lies, other rooms too) and everything lying in it from
  elsewhere goes home, flights and all; what anyone holds stays in
  their hands. It clears the play layer's row, so whatever play changed
  goes with it. Others in the room are told. Things go home sent as an
  event (`home`).
- **Who:** a place's owners (and the admins): `/build reset now`, or
  the admin page's Places, **Reset now**. A board's rooms: its sysop,
  now only; their schedule is the board's, in their records.
- **Schedules** (a place's `reset: { every, empty }`): every so many
  hours (1 to 720), and/or once it has been empty so many minutes (1 to
  1440; once each time it empties). `/build reset every 6 hours and when
  empty after 15 minutes`, `/build reset never`, or the admin page.
  Never by default. When each place was last reset is kept (schema 40,
  `world_reset`), so hours count across a restart; a schedule set
  counts from then. The site's sweep now runs each minute.
- **Boards' room records** (the fork's `atProto.publishing.places`, the
  hub's `board_places.ts`): `items` ({in, out, max}; by default out,
  not in, 20), `mobs` ({visitors: none, own, any or sets, max}: the
  rule every board room had fixed until now) and `reset`. The fork
  checks them as it publishes and says why it can't; the hub reads them
  into the room's place.
- **Not yet:** a thing's own "home after" time (a day, for every thing);
  a person putting a room back by voting; a reset clearing one
  attribute and not another (all, for now).
- **Tried:** the tests (`building.test.ts` 1 more, `board_places.test.ts`
  1 more, `admin_page.test.ts` 1 more; the fork's `atproto_places.test.js`
  1 more); 1141 hub tests pass. Not tried in a browser: the local test
  hub has no admin page.

### 10.14 As built: 10d, tools, in play and in build mode (2026-12-11)

- **`space` 1.7** (a minor version): the `use` edit (`thing`, and
  `colour` or `grow`); `make` takes `tool` (kind `tool`); `facts` takes
  `colour` and `changes`; the `built` entity gains `colour`, `changes`,
  `tool`, `play` ({colour, scale}: what play changed, over its own) and
  `grabbed`. No schema change: a thing's colour and `changes` are in its
  data (and kits), play's in the play layer's `attrs`.
- **Colour:** a thing's own colour, a name from twelve (red, orange,
  yellow, green, teal, blue, purple, pink, brown, black, grey, white)
  or #rrggbb, said in text ("A red ball stands by the fountain."), the
  map's marker and 3D's shape in it.
- **What play may change:** `changes: { colour, size }`, each none (the
  default), own (its place's builders) or any. Build panel (Painted in
  play by, Resized in play by) or `/changes ball colour any, size own`.
- **Tools**, a new kind (`tool`): a **paint gun**, an **inflator**, a
  **grabber**; made from the bar (each its own button) or `/make tool
  paint|inflate|grab`; carried by anyone about the hub's places. Held,
  its panel has **Paint…** (with a colour), **Grow…** and **Shrink…**,
  or **Grab…**, then a click on a thing (map or 3D) within 12 m. Typed:
  `/paint ball red`, `/inflate ball`, `/deflate ball`, `/grab ball`.
  The inflator works in quarter steps, from a quarter of its size to
  four times, never larger than the room. A grabber holds a thing out
  2 m in front (one at a time, besides the grabber itself); `/throw`
  launches it half as hard again (never above the cap), `/drop` lets it
  go where it is. Others are told; events say `changed` (with what and
  to what), `taken`, `thrown`.
- **In build mode** (§10.9's two places a change goes): the bar's
  **Paint** (with a colour) and **Resize** (Shift: smaller) change a
  thing's own colour and size by a click, as edits (drafts, Undo,
  history); typed without a tool in hand, `/paint THING COLOUR`,
  `/inflate THING` and `/deflate THING` do the same. A tool in hand
  makes them play's.
- **A builders' change** clears play's for that attribute only: its
  colour, play's colour; its size, play's scale; moved, turned or
  leaned, the thing goes home. (10a's "any change sends it home" is so
  narrowed: a change to who may carry it leaves it where it lies.)
- **Not yet:** textures (with looks, step 6); an eyedropper; a grabber
  in build mode (dragging does it); tools on a phone in 3D (Paint… then
  a tap works); a thing's own say in which colours.
- **Tried in a browser** on a local hub: a blue ball anyone may paint
  and resize, a paint gun from the bar, picked up, the ball painted red
  in play (map and its words); then in build mode the bar's Paint
  (green, clearing play's red) and Resize; in 3D, the green ball a
  quarter bigger, the gun in hand.
- **Tests:** `building.test.ts` (1 more); 1142 pass.

### 10.15 As built: 10e, reactions without code, and shaped flights (2026-12-11)

The owner's choice (2026-12-11): built things can't carry programs yet
(that's the later building step, programs from drafts), so 10e gives
them reactions without code now, the vocabulary visual scripts grow
from; programs answering the same events come with that step, and the
dog fetching built things with them (its program on test2 changes too).

- **`space` 1.8** (a minor version): the `touch` edit (`thing`: used by
  hand); `facts` takes `reacts` (the whole list), `lift` and `drift`;
  the `built` entity gains `reacts`, `lift`, `drift`, `play.glow`, and
  `physics.g` (a lifted thing's lighter gravity, while it flies).
- **Reactions:** up to 8 on a thing (in kits too), each **when** thrown,
  landed, picked up, put down, used or painted, **does** turn a colour
  (one, `random` or `next`), light (`on`, `off`, `toggle`), grow, shrink
  (as the inflator, within the same limits), or say a line (to everyone
  in its place: "The ball: Boing!"). They change its play layer (a
  reset clears them), not its own; what a reaction does sets off no
  more; a thing reacts at most 30 times a minute. Build panel
  (**Reactions**, with Add and ×) or `/react ball when thrown colour
  next; when landed say Boing!`, `/react ball` (lists), `/react ball
  none`.
- **Used by hand:** `touch` (a **Use** button in its panel, or `/touch
  THING`), within 3 m, for a thing that reacts to being used; a light
  switches without any reaction said (**Switch**). Lit things glow (the
  map's marker ringed, 3D's shape glowing in its colour); a light put
  out is dimmed.
- **Shaped flights:** a thing's **lift** (0 to 0.95, the share of
  gravity it doesn't feel) and **drift** (0 to 3 m/s, how much it
  wanders): thrown where there's gravity, the hub works out short arcs
  under the lighter gravity, each turned a little by a seeded random
  (the thing's id and the time), off the walls slower, to rest on the
  floor; views draw them with the lighter gravity. Kept to its place
  (its gates as walls). Build panel (**Flight**) or `/flight plane lift
  0.85, drift 2`.
- **Not yet:** programs answering events (with programs from drafts);
  the dog fetching built things (then too); lift and drift in weightless
  places; reactions with conditions, or to other things.
- **Tried in a browser** on a local hub: a plane with lift and drift and
  a reaction added in the panel (when thrown, a random colour), thrown
  with T in 3D: it turned red and drifted down; a light switched off
  from its panel; a reaction listed as soon as it's added.
- **Tests:** `building.test.ts` (2 more), `physics.test.ts` (1 more);
  1145 pass.

### 10.16 As built: 10f, the Workshop (2026-12-11)

- **`hubctl world apply FILE`:** building as the hub from a file of
  edits, `{ "edits": [ ... ] }`, each the edit API's as the map sends it
  (§8.7), with `in` the place it's made in (else the last one's), and a
  thing named by its title where an edit wants its id. It says what each
  edit did and stops at the first refused. The hub (`hubctl`, an admin)
  isn't held to a builder's limits; its edits are kept as versions like
  anyone's. Things show in the running hub at once; a place dug or
  changed needs a restart. `applyEdits` in building.ts, used by hubctl
  and the tests.
- **The Workshop** (`hub/control/examples/workshop.json`, 44 edits): dug
  east of the Garden, 20 × 14 m and 6 m high, with gravity; reset every
  6 hours and once empty 15 minutes; named spots for its stations, a
  sign at each saying what to do:
  - **carrying and throwing:** a bone (light, hardly bouncing) and an
    orange ball (bouncy), anyone's to pick up;
  - **paper planes:** a white plane (says "Wheee!" when it lands) and a
    blue one, on a table, with lift and drift;
  - **colour:** a purple mood ball that turns a random colour when
    thrown, and a grey statue anyone may paint and resize;
  - **the tool rack:** a paint gun (red), an inflator and a grabber, on
    a rack;
  - **lamps:** two, switched by hand.
  
  Everything stays in the Workshop (taken only about its own place),
  so nothing wanders off. The hub's admins own it; no one else builds
  there unless named.
- **Not yet:** the dog (with programs from drafts); kits for the
  Workshop's things, so builders can make their own.
- **Tried in a browser** on a local hub that applied the file as it
  started: the Garden's new east exit, the Workshop's description,
  stations, signs and lamps on the map, and the room in 3D; the welcome
  sign moved off the door, and the planes apart, after the first look.
- **Tests:** `world_apply.test.ts` (new: the Workshop made by hubctl; a
  refused edit stops it, saying which and why), `building.test.ts` (1
  more: the file applied, its things checked); 1148 pass.

### 10.17 Renaming and taking away places (2026-12-11)

The owner, digging `/dig north 5 by 4`, got a place called "5 by 4"
and no way to rename or remove it (and `/undo` had gone with a
restart). So: **`/rename here "NAME"`** (`set` with `here` and
`title`); **`/exit rename NAME NEW`** (`exit` with `rename`: this
place's own exit, or the way back another place's exit gave it, its
door kept where it stands); **`/undig WAY`** (`undig`): the place that
way and the way to it taken away, only one of the hub's own places
(not the entryway, a board's room or a draft's), empty of people and of
built things, with no other way in or out, by those who may build
there; kept as versions, so `hubctl world revert` brings it back.
**`/dig`** with a size where the name goes (no quotes) is refused,
with an example. `space` 1.9. The owner's "5 by 4" was taken away on
the public hub with hubctl the same evening. Tests: `building.test.ts`
(1 more); 1152 pass.

