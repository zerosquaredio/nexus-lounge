# Build: looks at every level, made by people

Status: drafted 2026-12-08 from the owner's discussion that day.
Decisions 1, 2 and 12 are the owner's; 3 to 11 accepted the same day;
13 (the live link, Resonite's tools) the owner's, 2026-12-09: all settled. Hub plan H35.
**Steps 1 and 2 built** 2026-12-12 (§6), as looks and content's step (e).

The world is drawn at many levels, from text to full VR, and will gain
more. A look made for the highest level doesn't shrink into a good one
for the lowest: a 3D model turned into ANSI art looks bad, and a
detailed avatar cut down automatically for a phone mangles its face.
VRChat has the same problem; its creators make separate headset
versions by hand, and many never do.

The owner's answer: **people make the look at each level and check it,**
with tools that make that as easy as possible; **the hub fills in only
what they left out,** and **each hub decides how much it insists on.**

This changes the rule in the vision ([world.md](https://github.com/zerosquaredio/cyberspace-framework/blob/main/docs/world.md)
§6.1), which was "make the highest level you care about; the tools
derive the lower ones". The baker (world.md §7) stays, as a tool that
drafts lower levels for an author to finish, not as the main source.

## What there is now

- **Slots and layers** ([build_board_manifest.md](build_board_manifest.md),
  decisions 12 and 13): every look fills a slot (a door, a person, a
  room's shell…), from layers: built-in shapes, the hub's defaults, the
  board's, the person's, a record's own `model`.
- **One file a slot.** A manifest names each file by hash, size and
  kind, `for` a record or slot. There is no level: a model is drawn in
  the 3D view, a picture or ANSI file where it was always drawn.
- **Limits by kind** (`assets.boardFiles.maxBytes`), not by level, and
  a model is checked against the one 3D budget (build_3d_view.md
  decision 8: 3D Light).
- **The 2D map** draws its own shapes and people's pictures, not slots.

## 1. Decisions for the owner

| # | Question | Recommended |
|---|---|---|
| 1 | **Who makes each level** (the owner's, 2026-12-08) | **People.** An author makes the look at each level they want shown well, going through each one themselves (with tools that draft it, §3) and checking it looks right. The hub fills in what's missing, and that is the fallback, not the plan |
| 2 | **How strict a hub is** (the owner's, 2026-12-08) | **Each hub's own setting.** A hub can refuse looks that aren't complete to the levels it requires, or take them and fill the gaps. See decision 7 |
| 3 | **The levels** (accepted) | The vision's presets (world.md §2.2), as levels a look can be made for: **`text`** (a description), **`ansi`**, **`map`** (an icon, and optionally a sprite sheet), **`3d-light`**, **`3d-standard`**, **`3d-full`**. The Doom-style preset draws `map` sprites in 3D, so it needs none of its own. **VR isn't a level of its own:** a headset uses the 3D level one class below the same device on a screen (a standalone headset `3d-light`, PC VR `3d-standard` or `3d-full`), as world.md §2.2 says, plus VR's rules (true scale, no flashing), which apply to every 3D level anyway. **So the levels rank detail, not immersion:** VR is a way of viewing at whichever 3D level the device can afford, and often a lower one than a desktop drawing the same scene (the owner's observation, 2026-12-08). What VR adds isn't detail but care: true scale, anchors for hands, and text and close-up surfaces readable from up close New levels can be added later; a look that has none for a new level falls back as for any gap |
| 4 | **What is made once, for every level** (accepted) | Not part of any look: **the record's facts.** Its name, description, kind and slot; its **size and footprint** in metres, its **front** (which way it faces), its anchors (where one sits, where a hand holds it) and collision shape; its states and events (world.md §6.3). Each level's look must fit them: the hub checks a model's bounding box against the record's size, within a tolerance, and a model that doesn't fit is reported, as a wrong hash is. So distances, positions and scale are never per level, and a chair is the same size for everyone |
| 5 | **Families** (accepted) | Levels fall into **three families**: words (`text`), flat pictures (`ansi`, `map`), and 3D (`3d-light`, `3d-standard`, `3d-full`). **Within a family**, a lower level can be derived from a higher one fairly well (a model simplified, a texture made smaller), so tools draft it and the hub may fill it. **Across families**, it can't (a model rendered to ANSI), so a missing level there is filled by a **lift** or the **slot's default** (world.md §2.3), never by a generated picture shown as if it were the author's |
| 6 | **Marking what was checked** (accepted) | Each file in a manifest gains a **`level`** and a **`made`**: `hand` (made at that level by a person) or `checked` (drafted by a tool and looked over by the author, who changed what needed it). There is no `made: generated` in a manifest: what the hub generates is the hub's, kept and marked as its own. A file without a `level` is read as the level its kind is drawn at today (models `3d-light`, pictures `map`, ANSI `ansi`), so manifests now keep working; without `made` it's `hand` |
| 7 | **Each hub's rules** (accepted; `hub.json`, `assets.levels`; in the public manifest beside its limits, so a sysop sees the terms before joining) | **`required`**: the levels every look must have (default `["text"]`, a description, which every view needs anyway: world.md §3). **`missing`**: what happens when a required level is missing: `refuse` (the look isn't taken; the board's page and the admin's notices say which level and why, as files over a limit are now) or `fill` (taken, gaps filled, §2). **`budgets`** for each level (decision 8): over budget is refused, never cut down silently. **Optionally stricter in the hub's own places** (`shared`: the same three settings, for looks shown in the hub's common places, a board's door there and people's looks) than in a board's own rooms, so casual building inside a board isn't shut out. Defaults are lenient: `text` required, gaps filled |
| 8 | **Budgets** (accepted) | The admin's settings, starting from the figures in world.md §2.2 (VRChat's ranks): **3D Light** a person 10,000 triangles, an object 5,000, a room 30,000, textures up to 1024 pixels; **3D Standard** 70,000, 20,000 and 100,000, textures 2048; **3D Full** 150,000, 50,000 and 300,000, textures 4096; **map** an icon up to 128 pixels square, a sprite sheet up to 2048; **ANSI** up to 80 columns. The file size limits by kind stay as they are, and apply to each file **Added 2026-12-10, the owner's, from Resonite's guidance** ([resonite_review.md](resonite_review.md) §19), each the admin's setting too: **blend shapes** for people and mobs (how many, and the vertices of meshes that carry them, since any active one recomputes its whole mesh each frame); **meshes drawn a place** (1,000 is a desktop's ceiling; far fewer for phones); **lights with shadows a place** (none at 3D Light, a few at Full); **block-compressed textures required** at the 3D levels (KTX2 with Basis, which becomes BCn on desktops and ETC or ASTC on phones); **mirrors and realtime reflections** only as each viewer chooses, never forced. The preview page shows draw calls, triangles and texture memory for each look at each level, as Resonite advises measuring rather than guessing |
| 9 | **Which version a viewer draws** (accepted) | World.md §2.3's order, made precise: for a slot at the viewer's level, take **the most specific layer that has anything for the slot**, and from it, in order: its version at this level; its version at a higher level of the same family, as the hub's cut-down copy; a lower level of the same family; a lift of another family's version; then try the next layer. So **whose look it is matters more than how well it fits the device:** a phone shows a board's chair cut down, not the hub's default chair made for phones. A viewer that struggles can drop a level, as now |
| 10 | **What the hub fills, and what it costs** (accepted) | **Within the 3D family only, at first:** textures made smaller and compressed, meshes simplified (gltf-transform and meshoptimizer, which run in the hub's Node without anything outside), only for levels below one the author made. Done once a file, in the background, under an admin's limit on time; kept beside the hub's copy, **not counted** against the board's quota, and dropped with the file. Shown as the hub's in the preview (§3) and the technical view, so nobody takes it for the author's work. Rendering models to icons and sprites needs a 3D renderer on the server; later, if at all, and by the admin's choice |
| 11 | **Tools for authors** (accepted) | **Point to what exists** (§3), and **build one thing ourselves: a preview page.** An author gives it their manifest (or a single look) and sees every slot at every level side by side, **drawn by the hub's own viewers** (the text line, the ANSI, the map, the 3D view at each class), with each level's measures against this hub's budgets, what's missing, what would be refused here, and what the hub would fill. A model can look right in Blender and wrong in our view, which is why it uses ours. Then the baker (world.md §7) as a drafting tool, its output marked `checked` only when the author says so |
| 12 | **Drafts: make, look, improve, look again** (the owner's, 2026-12-08) | Making a look or a program is a loop, so it must be quick. **A draft** is a look or program **seen only by its author** (or a group they choose, for feedback), in the real world in place of the published one, at every level they view it at: the override anyone may make in their own view (world.md §6.5), plus a file. Drafts aren't held to the hub's rules (the preview page says what would fail); **publishing** a draft sends it the usual way, and the rules and the admin's approval apply then. Versions are kept, so going back is one step. **Two ways in:** (a) **a workshop folder on the person's node**, which the node watches: Blender exporting a `.glb` there, Moebius saving an ANSI, VS Code saving a program's source, and the node checks it (compiling the source with the pinned compiler, on the person's own machine), sends it to the hub as a draft, and the person's open views swap it in within a second or two; a draft program runs on the node's own compute (H24), driving the author's draft copy, its errors shown in the editor's terminal and on the page; a small file beside each draft says which slot or object it's for and at which level. (b) **Without a node,** dropping files on a hub page, and a program compiled and run in the author's own browser: slower, but nobody is shut out. In-world editing (placing, scaling, setting the facts of decision 4 by dragging handles, a block or voxel editor) belongs to building, which uses the same drafts |
| 13 | **A live link, and Resonite's tools** (the owner's, 2026-12-09, from [resonite_review.md](resonite_review.md) §3, 4 and 6) | Beside the workshop folder, **a live link on the person's node**: a local WebSocket a tool connects to and sends edits as they're made, not only files when saved. It takes two kinds of message. **Ours:** H36's `build.*` messages, with batches (all or none) and ids the sender chooses for what a batch creates, and a message describing the kinds and types a builder may use. **ResoniteLink's** (the protocol Resonite's tools speak), for the part our world can hold: an object tree with positions, meshes, textures, standard materials, lights, colliders, audio, an avatar's marked head and hands; what has nothing to become here (ProtoFlux, particles, Resonite's own components) is refused, naming it. So the Blender extension, Resonite's Unity SDK and the libraries written for ResoniteLink can send to our world as they are. Either way the link **makes the person's drafts match** what the tool sends (reconciling, not replaying events), with the person's rights, and **never writes the world**: drafts are published as any draft is. ResoniteLink is in beta, so the link says which version it speaks and follows theirs. **Later, extending their tools** for what only we have (levels, kinds, anchors, descriptions): our own component types in a `Nexus.` namespace, which Resonite ignores and we accept; an add-on package for their Unity SDK rather than a fork; our own Blender add-on speaking both; and anything useful to them too offered back upstream |

## 2. The hub's part

1. **Read** each file's `level` and `made` from the manifest (decision 6).
2. **Measure** each file against its level's budget and the record's
   size (decisions 4, 8); over budget or the wrong size is refused with
   the reason.
3. **Apply the hub's rules** (decision 7) to each look: the levels it
   has against `required`, in the hub's places or a board's rooms.
4. **Fill** what's allowed to be filled (decision 10), in the
   background.
5. **Serve** each look's levels on the live stream, each marked whose
   it is and how it was made; viewers choose (decision 9).

## 3. The tool set

What an author uses for each level. We point to these in a guide for
authors; we don't rebuild them.

| Level | Tools | Notes |
|---|---|---|
| `text` | Any editor | A sentence or two; the description is also the caption for screen readers |
| `ansi` | Moebius, PabloDraw, icy draw | What ANSI artists already use; SAUCE for credit |
| `map` | Aseprite, LibreSprite, Krita | Icons and sprite sheets; 8 directions for sprites that turn |
| `3d-*` | Blender (its Decimate modifier, texture baking, glTF export); gltf-transform and gltfpack on the command line; MagicaVoxel for the grid style | Make the highest 3D level, then each lower one, drafting it with the tools and fixing what they spoil (faces, hands, hair, thin parts) |

Ours:

- **The preview page** (decision 11), on every hub, for its own rules.
- **A guide** for authors in the user docs: the levels, the budgets,
  the tools, and how to list each level in a board's manifest (the
  fork's `atProto.publishing.looks` gains a level for each file).
- **Later:** a Blender add-on exporting a look's 3D levels with their
  names and a manifest entry for each; the baker's drafts (world.md §7).

## 4. Steps

1. **Levels in the manifest:** `level` and `made` in the lexicon
   (vision repo) and the hub's copy; the hub reads them, with old
   manifests read as decision 6 says; the fork's looks settings take a
   level. Nothing is drawn differently yet.
2. **Measuring:** each level's budget and the size check (decisions 4,
   8), reported on the board's page and in the admin's notices, without
   refusing yet.
3. **The preview page** (decision 11).
4. **Each hub's rules** (decision 7): `required`, `missing`, `budgets`,
   `shared`; refusing; the terms in the public manifest and `/protocol`.
5. **Viewers choosing** (decision 9): the 3D view by its class, the map
   drawing `map` looks for slots it now draws as shapes, the text views
   and door using `text` and `ansi`.
6. **The hub filling** within the 3D family (decision 10).
7. **The guide for authors,** with the tools (§3).
8. **Walked through** with one look made by hand at every level and one
   made for 3D only, on a computer and a phone.
9. **The workshop folder** on the node (decision 12), for looks first;
   programs with nodes' compute (H24).
10. **The live link** (decision 13): our messages first (with H36's
    `build.*`), then ResoniteLink's subset, tried with the community
    Blender extension and Resonite's Unity SDK.
11. **Our tools:** a Blender add-on speaking both, and an add-on package
    for the Unity SDK with our component types.

## 5. Later

- Rendering icons and sprites from models on the hub (decision 10).
- The baker as a desktop tool (world.md §7), and a Blender add-on.
- Themes as role packs at each level (world.md §6.4), which use the
  same levels.
- New levels between or above these, if devices call for them.
- **Lessons from the Resonite review** (2026-12-09, [resonite_review.md](resonite_review.md)),
  for the steps they belong to:
  - **What the hub generates is the hub's** (§4, the Unity SDK): it may
    replace its own fill-ins freely and never alters what a person made
    (decision 10).
  - **Reconcile, don't replay** (§4): the workshop folder and the live
    link make the drafts match what the tool has now, compared by hash,
    rather than replaying a stream of events that can be missed
    (decisions 12 and 13).
  - **LOD groups arriving through the live link** (§8) are offered as the
    `3d-full`, `3d-standard` and `3d-light` versions, `made: hand`, for
    the author to confirm, rather than the hub generating them.
  - **The preview page** (decision 11): SSIMULACRA 2 scoring how much
    each lower level lost against the one above, flagging one that lost
    too much (§16), run as a tool on the hub or node; draw calls,
    triangles and texture memory for each look (§19); and a set of test
    looks kept like the Unity SDK's test scenes, so a change that breaks
    one is caught (§4).
  - **Imports: exact matches first, then scored guesses, then a clear
    failure** (§4), for the baker's conversions and for proposing a kind
    for an imported model (a seat point: offered as a `seat`), the author
    confirming. The Unity SDK's MIT shader mappings (Poiyomi, lilToon,
    MToon) are worth reading before the baker translates toon shaders.

## 6. As built: steps 1 and 2, levels and measuring (2026-12-12)

- **Levels in manifests** (decision 6): a manifest's file says its
  `level` (text, ansi, map, 3d-light, 3d-standard, 3d-full) and `made`
  (hand, checked); without them, its kind's level and by hand: a model
  3d-light, a picture the map's (a floor's or a wall's, 3d-light), ANSI
  ansi. A level the hub doesn't know, or one its kind can't be, is kept
  but not drawn (`leaf` 1.1). The hub reads them (`board_manifests.ts`,
  `levels.ts`); a slot keeps a file for each level, and draws the one at
  its kind's level, as before, else the first given.
- **The checker's ceilings by level:** a model made for 3D Standard or
  Full is checked against larger ceilings than 3D Light's (300,000 and
  600,000 triangles, textures 2048 and 4096 a side), so it isn't refused
  for being what it was made as; a 3D Full picture may be 4096 a side.
- **The library:** each variant says its level and how it was made
  (`hubctl library add --level --made`, and in `library.json`), and the
  hub's public manifest lists them; the starter content is 3D Light,
  made by hand.
- **The fork:** `atProto.publishing.looks` takes a slot's file for each
  level: `{ "door": { "3d-light": path, "3d-full": { "path": path,
  "made": "checked" } } }`, a path alone as before; listed with its
  level and how it was made; the board speaks `leaf` 1.1.
- **Measuring** (decision 8): each look file kept is measured against its
  level's budget (`assets.levels.budgets`, the admin's: triangles for a
  person, an object and a room, the longest texture side; the map's
  sprite-sheet side), by its class (a person's or a mob's look, a room's
  shell, else an object). Shown on the board's page under **Files the
  hub keeps** ("12 triangles, within its budget", or what's over), and
  over budget told to the admins once in their notices. **Reported, not
  refused:** refusing comes with each hub's rules (step 4).
- **Not yet:** viewers choosing by level (step 5), the hub filling lower
  levels (step 6), a library variant with a file for each level, and
  the size check against a record's size (decision 4) for records'
  models.
