# Build: looks at every level, made by people

Status: drafted 2026-12-08 from the owner's discussion that day.
Decisions 1, 2 and 12 are the owner's; 3 to 11 accepted the same day;
13 (the live link, Resonite's tools) the owner's, 2026-12-09: all settled. Hub plan H35.
**Steps 1 and 2 built** 2026-12-12 (§6), as looks and content's step (e);
**step 5's 3D part** (§9) and **step 6's first part**, the hub's own
`3d-low` copies (§10), the same day; **step 3's 3D part**, the preview
page (§11), with them; **step 5's map part**, looks' icons (§12); **step
4**, each hub's rules (§13).
**Revised 2026-12-12, the owner's:** the 3D levels are now one version
and an optional lighter one made by hand (`3d`, `3d-low`), and how much a
view draws is the viewer's setting (decision 3); each 3D setting gets a
target device, and the budgets are provisional until measured (§7);
packs, a person's own looks over the defaults (§8).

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
| 3 | **The levels** (revised 2026-12-12, the owner's; first accepted 2026-12-08 as below) | **The ways of seeing, and one optional hand-made 3D version:** **`text`** (a description), **`ansi`**, **`map`** (an icon, and optionally a sprite sheet), **`3d`** (a model's one full version, within the hub's ceiling) and **`3d-low`** (optional: a lighter version made by hand for phones and standalone headsets, used there in place of `3d` cut down by machine, which spoils faces, hands, thin parts and lettering). **How much a 3D view draws is the viewer's setting, not a level:** its **Detail**, Low, Medium or High, draws `3d-low` where there is one at Low, and otherwise `3d` as made or cut down (textures capped, meshes simplified: decision 10). So an author makes one 3D version, and a second only where cutting down fails. **Why:** games scale detail by the device without the author making a version for each (textures by their mipmaps, a quality setting capping the largest loaded, streaming within a memory budget; meshes by simpler versions at a distance), and a platform (VR, desktop, web) doesn't say what a device can draw: a standalone headset is a phone's class, PC VR a desktop's. VR adds care, not files: true scale, anchors for hands, text readable up close, which every 3D look keeps. New levels can still be added; a look that has none for a new level falls back as for any gap. *Before the revision:* the vision's presets (world.md §2.2), as levels a look can be made for: **`text`** (a description), **`ansi`**, **`map`** (an icon, and optionally a sprite sheet), **`3d-light`**, **`3d-standard`**, **`3d-full`**. The Doom-style preset draws `map` sprites in 3D, so it needs none of its own. **VR isn't a level of its own:** a headset uses the 3D level one class below the same device on a screen (a standalone headset `3d-light`, PC VR `3d-standard` or `3d-full`), as world.md §2.2 says, plus VR's rules (true scale, no flashing), which apply to every 3D level anyway. **So the levels rank detail, not immersion:** VR is a way of viewing at whichever 3D level the device can afford, and often a lower one than a desktop drawing the same scene (the owner's observation, 2026-12-08). What VR adds isn't detail but care: true scale, anchors for hands, and text and close-up surfaces readable from up close New levels can be added later; a look that has none for a new level falls back as for any gap |
| 4 | **What is made once, for every level** (accepted) | Not part of any look: **the record's facts.** Its name, description, kind and slot; its **size and footprint** in metres, its **front** (which way it faces), its anchors (where one sits, where a hand holds it) and collision shape; its states and events (world.md §6.3). Each level's look must fit them: the hub checks a model's bounding box against the record's size, within a tolerance, and a model that doesn't fit is reported, as a wrong hash is. So distances, positions and scale are never per level, and a chair is the same size for everyone |
| 5 | **Families** (accepted) | Levels fall into **three families**: words (`text`), flat pictures (`ansi`, `map`), and 3D (`3d`, `3d-low`; before the revision, `3d-light`, `3d-standard`, `3d-full`). **Within a family**, a lower level can be derived from a higher one fairly well (a model simplified, a texture made smaller), so tools draft it and the hub may fill it. **Across families**, it can't (a model rendered to ANSI), so a missing level there is filled by a **lift** or the **slot's default** (world.md §2.3), never by a generated picture shown as if it were the author's |
| 6 | **Marking what was checked** (accepted) | Each file in a manifest gains a **`level`** and a **`made`**: `hand` (made at that level by a person) or `checked` (drafted by a tool and looked over by the author, who changed what needed it). There is no `made: generated` in a manifest: what the hub generates is the hub's, kept and marked as its own. A file without a `level` is read as its kind's usual level (models `3d`, floors' and walls' pictures `3d`, other pictures `map`, ANSI `ansi`), so manifests now keep working; without `made` it's `hand` |
| 7 | **Each hub's rules** (accepted; `hub.json`, `assets.levels`; in the public manifest beside its limits, so a sysop sees the terms before joining) | **`required`**: the levels every look must have (default `["text"]`, a description, which every view needs anyway: world.md §3). **`missing`**: what happens when a required level is missing: `refuse` (the look isn't taken; the board's page and the admin's notices say which level and why, as files over a limit are now) or `fill` (taken, gaps filled, §2). **`budgets`** for each level (decision 8): over budget is refused, never cut down silently. **Optionally stricter in the hub's own places** (`shared`: the same three settings, for looks shown in the hub's common places, a board's door there and people's looks) than in a board's own rooms, so casual building inside a board isn't shut out. Defaults are lenient: `text` required, gaps filled |
| 8 | **Budgets** (accepted; revised with decision 3, 2026-12-12) | The admin's settings, starting from the figures in world.md §2.2 (VRChat's ranks), **provisional until measured on real devices (§7)**: **`3d`**, the most a hub sends everyone, aimed at a desktop with its own graphics card: a person 150,000 triangles, an object 50,000, a room 300,000, textures up to 4096 pixels; **`3d-low`**, a phone's or a standalone headset's: 10,000, 5,000 and 30,000, textures 1024 (VRChat's middle rank, 70,000, 20,000 and 100,000 with textures 2048, is now the viewer's Medium cutting `3d` down, not a level). **A budget is what makes a level's label mean something:** a viewer only sees the label, and can draw a busy room at its Detail only if each look in it is within its share. So budgets stay even though the viewer adapts; what goes beyond them is a pack, which only the person who chose it downloads (§8); **map** an icon up to 128 pixels square, a sprite sheet up to 2048; **ANSI** up to 80 columns. The file size limits by kind stay as they are, and apply to each file; **a model's file size is also its level's** (added 2026-12-12, the owner's): `3d` 32 MB, `3d-low` 8 MB, refused over it as a file over the kind's limit is (the kind's limit for models raised to 32 MB). A model is mostly its textures (one 2048 texture 1 to 3 MB, a realistic material three or four), so a `3d` model at its budget is about 20 to 45 MB before compression and 10 to 20 MB after (decision 10), when `3d`'s may come down **Added 2026-12-10, the owner's, from Resonite's guidance** ([resonite_review.md](resonite_review.md) §19), each the admin's setting too: **blend shapes** for people and mobs (how many, and the vertices of meshes that carry them, since any active one recomputes its whole mesh each frame); **meshes drawn a place** (1,000 is a desktop's ceiling; far fewer for phones); **lights with shadows a place** (none at 3D Light, a few at Full); **block-compressed textures required** at the 3D levels (KTX2 with Basis, which becomes BCn on desktops and ETC or ASTC on phones); **mirrors and realtime reflections** only as each viewer chooses, never forced. The preview page shows draw calls, triangles and texture memory for each look at each level, as Resonite advises measuring rather than guessing |
| 9 | **Which version a viewer draws** (accepted) | World.md §2.3's order, made precise: for a slot at the viewer's level, take **the most specific layer that has anything for the slot**, and from it, in order: its version at this level; its version at a higher level of the same family, as the hub's cut-down copy; a lower level of the same family; a lift of another family's version; then try the next layer. So **whose look it is matters more than how well it fits the device:** a phone shows a board's chair cut down, not the hub's default chair made for phones. A viewer that struggles can drop a level, as now. **With the revision (decision 3):** the viewer's Detail chooses: Low takes `3d-low`, else `3d` cut down to Low's caps; Medium and High take `3d`, Medium cut down to its caps. A person's packs come first, over the defaults (§8) |
| 10 | **What the hub fills, and what it costs** (accepted) | **Within the 3D family only, at first:** textures made smaller and compressed, meshes simplified (gltf-transform and meshoptimizer, which run in the hub's Node without anything outside), only for levels below one the author made. **With the revision (decision 3), to be checked:** a KTX2 texture holds its whole mipmap chain, so one file may serve every Detail, the viewer loading only the sizes up to its cap (which needs partial downloads, as three.js's loader reads the whole file); meshes then need the hub's simplified copies, textures perhaps none. Done once a file, in the background, under an admin's limit on time; kept beside the hub's copy, **not counted** against the board's quota, and dropped with the file. Shown as the hub's in the preview (§3) and the technical view, so nobody takes it for the author's work. Rendering models to icons and sprites needs a 3D renderer on the server; later, if at all, and by the admin's choice |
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
| `3d`, `3d-low` | Blender (its Decimate modifier, texture baking, glTF export); gltf-transform and gltfpack on the command line; MagicaVoxel for the grid style | Make `3d`; make `3d-low` only where the hub's cutting down spoils it (faces, hands, hair, thin parts, lettering), drafting it with the tools and fixing what they spoil |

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
2a. **Targets and the bench page** (§7): each Detail's target device
   written down; a page drawing the Workshop at each Detail and showing
   frame rate, draw calls, triangles and texture memory, run on the
   owner's phone, laptop and any headset; the budgets moved to fit.
   Then the viewer's private counts (§7).
3. **The preview page** (decision 11).
4. **Each hub's rules** (decision 7): `required`, `missing`, `budgets`,
   `shared`; refusing; the terms in the public manifest and `/protocol`.
5. **Viewers choosing** (decision 9): the 3D view by its Detail, the map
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
- New levels between or above these, if devices call for them (the
  bench page and the viewer's counts would show it, §7).
- **Packs** (§8), after compressed textures (decision 10; the hub's
  copies have them, §10).
- **The hub filling, the rest** (§10's "not yet"): KTX2 for `3d` files,
  Medium's own caps; copies of records' models once they're worn;
  merging parts whose materials differ in more than colour (a texture
  atlas made of their pictures).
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
    `3d` and `3d-low` versions (the most and least detailed), `made:
    hand`, for the author to confirm, rather than the hub generating
    them.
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

Built with the first levels (3d-light, 3d-standard, 3d-full) and changed
the same day to the revised ones (decision 3), before any board's
manifest gave a level; as it is now:

- **Levels in manifests** (decision 6): a manifest's file says its
  `level` (text, ansi, map, 3d, 3d-low) and `made` (hand, checked);
  without them, its kind's level and by hand: a model 3d, a picture the
  map's (a floor's or a wall's, 3d), ANSI ansi. A level the hub doesn't know, or one its kind can't be, is kept
  but not drawn (`leaf` 1.1). The hub reads them (`board_manifests.ts`,
  `levels.ts`); a slot keeps a file for each level, and draws the one at
  its kind's level, as before, else the first given.
- **The checker's ceilings by level:** a `3d` model is checked against
  larger ceilings than a `3d-low` one (600,000 triangles against 30,000,
  textures 4096 a side against 1024), so it isn't refused for being what
  it was made as; a `3d` picture may be 4096 a side. A builder's upload
  says no level, so it is `3d` too (and within the builder's quota,
  20 MB by default).
- **A model's file size by level:** each 3D level's budget has
  `fileBytes`, `3d` 32 MB and `3d-low` 8 MB, refused over it; the hub's
  limit for any model (`assets.boardFiles.maxBytes.model`) raised from
  8 MB to 32 MB to match, and `/protocol` says both.
- **A record's own model** (`assets.models`, a board's `asset.item`
  record) is `3d` too: checked against `3d`'s ceilings and held to its
  `fileBytes` (`assets.models.maxBytes` raised to 32 MB, the lesser
  applying). Its model and preview now come **only from the files the
  board serves**, never from its account's blobs, as an account holds
  small records only (the owner's, 2026-12-07); one not kept yet waits,
  and is taken once the board's manifest has it fetched. ANSI art and
  programs still fall back to blobs, to be changed the same way.
- **The library:** each variant says its level and how it was made
  (`hubctl library add --level --made`, and in `library.json`), and the
  hub's public manifest lists them; the starter content is `3d`, made
  by hand (and small enough for `3d-low` too).
- **The fork:** `atProto.publishing.looks` takes a slot's file for each
  level: `{ "door": { "3d": path, "3d-low": { "path": path,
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
- **Not yet:** the hub filling lower levels (step 6), a library variant
  with a file for each level, the map drawing `map` looks for slots, and
  the size check against a record's size (decision 4) for records'
  models. Viewers choosing, the 3D view's part: §9.
- **The viewer's Detail renamed** Low, Medium, High (from Light,
  Standard, Full), so it doesn't share names with the levels; a choice
  kept in a browser under the old names is read as the new.

## 7. Targets, and measuring rather than guessing

**Where the figures come from now:** the levels were the vision's
presets, and the budgets VRChat's ranks and Resonite's advice. That's
experience, but other platforms', and VRChat's is for a room full of
avatars, not ours. Nothing yet comes from our own viewers or devices:
the 3D view starts a touch screen at Low and others at Medium, shows its
frame rate on screen, and tells the hub nothing.

**Each Detail gets a target,** a device and a frame rate in a busy room
(a dozen people and thirty things), and the budgets are whatever meets
it. Proposed, to be tried on the bench page:

| Detail | Draws | Target |
|---|---|---|
| **High** | `3d` as made, textures as large as the card allows | 60 fps on a desktop with its own graphics card, four years old |
| **Medium** | `3d`, textures capped at 2048, far things simplified | 60 fps on a laptop's built-in graphics |
| **Low** | `3d-low` where there is one, else `3d` cut down; textures 1024; no shadows | 30 fps on a mid-range phone four years old; a standalone headset its own rate (72 fps or more) |

**The bench page** (step 2a): the Workshop drawn at each Detail, showing
frame rate, draw calls, triangles and texture memory (three.js's own
counts) and the largest texture the browser allows. Run first on the
owner's phone, laptop and any headset: the quickest real data while there
are few people.

**As built (2026-12-12):** not a page of its own but a **Bench** button in
the 3D view's Debug Detail, so it measures our viewer in whatever room
one is in (the Workshop for figures to compare). It draws the room at
Low, Medium and High for five seconds each, after two to settle, as it
is and then with a crowd of twelve unanimated copies of someone drawn
there (sharing their geometry and textures, so the crowd adds draw calls
and triangles, not texture memory), and shows a table to copy: frame
rate, the mean of the slowest 5% of frames, draw calls and triangles a
frame, textures drawn and their memory uncompressed (with mipmaps and
the shadow map), and the device's own facts (its graphics as WebGL names
them, largest texture, view size, touch screen, cores, memory where the
browser says). Nothing leaves the page. Frame rate stops at the screen's
refresh, so the slowest frames are the figure to watch. **First figures**
(the owner's desktop, an RTX 5070 Ti, the Garden at 677 by 440): about 175
fps at every Detail, slowest frames 6 to 7 ms; 31 to 50 draw calls and
10,000 to 21,000 triangles as the room is, 151 to 278 and 79,000 to
160,000 crowded; texture memory 6, 10 and 21 MB. Far within any target:
the phone and the laptop are what will tell. **The owner's phone**
(an iPhone 15 Pro Max, "Apple GPU", in Chrome, which on iPhone is
Safari's engine, WebKit, as every iPhone browser must be; the Workshop,
full screen, portrait,
third person; 860 by 1502 pixels): 60 fps at every Detail, crowded or
not, slowest frames 17 ms (18 at Medium crowded); 31 to 68 draw calls and
7,000 to 16,000 triangles as the room is, 96 to 229 and 54,000 to
143,000 crowded; 22 textures, 7, 11 and 22 MB. So a recent flagship phone
draws a busy room at High; starting every touch screen at Low is too
cautious for such phones. **What it can't say:** WebKit on iPhone holds a
page to 60 fps, so every row is at the cap, and five seconds is too short to see
a phone slow as it warms. An Android phone, whose Chrome is its own
engine, is a different case and still wanted.

**Added 2026-12-12, for headroom:** each frame's own **work** (the scene
moved and drawn, timed on the processor apart from waiting for the
screen; the graphics chip's time isn't seen, WebGL's timer being missing
on iPhones); **the largest crowd held** at each Detail, the crowd doubled
from 12 to 192 until the slowest frames pass 20 ms, with its draw calls
and triangles; and **Long bench**, High with a crowd of 12 for three
minutes, each half minute's figures, for heat. The desktop: work 1 to
2.6 ms a frame; a crowd of 96 held at every Detail (886 draw calls and
500,000 triangles at Low, 1,769 and 1,070,000 at Medium and High),
slipping at 192 (23 to 36 ms).

**The owner's phone, for headroom** (the same iPhone, Chrome, landscape,
1610 by 736, from a corner seeing the whole Workshop): work 2.1 to 3.8 ms
a frame; with a crowd of 12, 313 draw calls and 172,000 triangles at
Medium and High, all at 60 fps; **the largest crowd held: 192+ at Low
(1,807 draw calls, 1.29 million triangles), 96 at Medium and High (1,741
and 1.29 million), slipping at 192 (25, 26 ms)**: about five times the
busy Workshop. **What follows, provisionally:** (1) draw calls are the
likely limit on both devices, near 1,700 to 1,800 at 60 fps, so
Resonite's 1,000 meshes for a desktop is about right, if cautious; (2)
starting every touch screen at Low wastes such phones: start at Medium
and drop when the slowest frames pass about 20 ms for a few seconds
(with step 5, viewers choosing); (3) `3d`'s person budget times a busy
room (12 times 150,000 triangles, 1.8 million) is past what this phone
held, so a look within its budget isn't enough: the room as a whole
(above) is needed. **Caveats:** the crowd's copies share one figure's
model and textures, so twelve different people would cost more texture
memory and materials; and a 2023 flagship, not the mid-range phone four
years old that Low is for. **Heat (Long bench, the same phone):** High
with a crowd of 12 for three minutes held steady, the slowest frames 17
to 18 ms and work 3.5 to 3.6 ms in every half minute. That load is about
a fifth of what the phone can draw, so it may not warm it much; a phone
near its limit is the harsher case.

**Then the viewer's counts,** kept by the hub, never anything about a
person: how many sessions use each way of seeing and each Detail; how
often people change Detail, and which way; frame rate in bands for each
Detail; and broad facts of the device (a touch screen or not, WebGL 2,
the largest texture size). No graphics card names or other
fingerprinting, nothing sent anywhere else, and a line in the privacy
notice.

**What a browser can't tell us:** games choose their settings from the
card's model and memory; WebGL doesn't give the memory, and browsers
increasingly hide the card's name. So the viewer starts from a guess and
adjusts by frame rate.

**A better first guess** (built 2026-12-23, after the owner asked: the Old
Street was about 75 MB at Medium). All worked out in the page
(`web/detail_guess.js`, `sharpen()` in `space_3d.js`), nothing sent to the
hub:

- *Light first, then better.* Every look's light copy at once; then, two at
  a time and the largest-looking first, the better one for what looks large
  enough from here (its size over its distance: 0.1 at Medium, 0.04 at
  High), more as one walks. What's seen through a gate stays light. People's
  looks too, since 2026-12-25; decks aren't changed once on, so they come
  as they are.
- *A copy for Medium* (`mid`, space 1.44; `hub_cuts.ts`): the model as made,
  its pictures compressed and at most 2048 a side; High has the file as
  made. A file over 1 MB gets copies however few its triangles, where a copy
  is sent in under 80% of it. Copies are kept packed and sent so (gzip), and
  a look says what it and each copy take to fetch (`bytes`).
- *Timing the files as they come*, in every browser: where the better ones
  would take over 40 seconds, things stay light, saying so once.
- *The browser's word only starts it lower*: Low for a largest texture under
  4096 or 2 GB of memory or less; the light copies, drawn as well as ever,
  for data saving or a slow connection. No word means Medium.
- *Remembering*: frames slow enough to step down to Low twice in 30 days on
  a device start it at Low there. A Detail the person picks wins over all of
  this, and clears it.
- *Stepping down is fairer*: while models come, the middling frame is judged
  and not the slowest ones. Before, the hitches of files arriving put a
  fast PC at Low.
- *A glow's colour* is written beside its compressed picture (`hubGlow`), as
  a browser can't read it from there for a room's lamps.

Measured on the test hub, from the street's start, the page choosing for
itself (one PC, its line held to each speed):

| Line | Before: whole street shown | Now: whole street shown | Now: all sharpened | Fetched, before and now |
|---|---|---|---|---|
| 50 Mbit/s | 17 s | 4 s | 13 s | 93 MB, 32 MB |
| 10 Mbit/s | over 78 s | 15 s | 37 s | over 90 MB, 32 MB |
| 3 Mbit/s | not measured | 50 s | stays light | 10 MB now |

(Before includes 11 MB of Low copies, fetched as it wrongly stepped down.)
The first visits after a hub is updated are as before, until it has made its
copies: 4 to 30 seconds each on this PC, one at a time, and about three
times that on the public hub.

**Whole places, lighter** (live 2026-12-25). The Long Street had no
Low copy, so Low was sent the street as made: 28 MB, 373,000 triangles.

- *A place is thinned by the metre* (`thinPlace`, `cutdown.ts`): all its
  surfaces let move the same few millimetres, then more, until it is within
  120,000 triangles; a part that would lose its surface is held back while it
  can be. Its light counts as the eye has it, or a night street's shutters go
  dark. An even share of each part tore signs and doorways.
- *Its own limits at Low* in the hub's copy: 120,000 triangles and 64 draw calls
  (an object's stay 5,000 and 32).
- *No light copy to be had:* Medium's is sent, not the model as made.
- *Heavy models are sent packed too*, for High (`packedModel`, `hub_cuts.ts`).
- *Normals in 8 bits, picture places in 16* (`packVertices`), in the hub's
  copies and by `fit_model.ts --pack`.

First visit to the Long Street, all copies made (the same PC, 60 frames a
second throughout):

| Detail | Fetched, before and now | Triangles a frame, before and now |
|---|---|---|
| Low | 37 MB, 11 MB | 461,000, 195,000 |
| Medium | about 40 MB, 36 MB (its things' own Medium copies not all made yet) | 701,000, 567,000 |
| High | 62 MB, 43 MB | 1,929,000, 1,527,000 |

**Later:** at
3 Mbit/s, showing a place before all its light copies are here in order of
nearness; Medium copies of people's looks, if faces hold up; and an object's
Low copy refused by a hair (33 draw calls against 32): the copier to try
again a little tighter. An avatar of 74 face shapes (64 allowed at Low) needs
the least used let go.

**Live** since 2026-12-23 (`e79fdf17`): the public hub made 41 Medium and 19
Low copies in 40 minutes, with never less than 707 MB of memory free.

**The room as a whole** (later): per-look budgets can't stop a room from
simply being crowded. The viewer may add up what's in view and, when a
room is over its Detail's total, draw the heaviest looks a step lower
first, as games do by distance and importance, rather than dropping the
whole view a step.

## 8. Packs: a person's own looks over the defaults (later)

Like a Minecraft resource pack: **a set of looks one person chooses for
their own view,** which nobody else downloads. So a pack has no hub
budget: the person who chose it pays for it. Photoreal ones are
practical only with compressed textures (decision 10), so packs come
after them.

- **What it is:** a manifest, as a board's, naming files for **slots**
  ("door", the default floor, a chair: everything of that kind) and
  **library names** ("concrete 2": that look wherever it's used). It
  may cover only some (just floors and walls); what it doesn't name
  stays as it was. Each file says its licence and credit, as the
  library's do.
- **Choosing:** a list in the person's settings, turned on and ordered
  (the higher wins where two cover the same name); before one is turned
  on it says how much it would download. Files kept in the browser's
  cache, so fetched once. The choice kept in that browser, or on the
  profile (only the packs' names).
- **What it replaces:** by default only looks nobody chose for that
  place, the hub's defaults and the library's. **Not a board's own
  looks** (its sysop chose that chair) **nor people's** (their look is
  who they are): decision 9's "whose look it is matters more". A switch,
  off by default, lets a pack replace everything, for those who want one
  consistent world.
- **Still checked:** every file passes the model or picture checker, for
  safety, not size; a file blocked by its hash is blocked in a pack too;
  the viewer still drops Detail when frames slow, using the pack's own
  `3d-low` files at Low where it has them.
- **Only one's own view:** others see the world without it.
- **Where packs live,** in order: **the hub's library**, as named
  collections curators review as they review uploads (simplest, within
  the hub's storage cap, so modest packs); **a board or a person's
  node** serving it, as boards serve their manifests (big packs, the
  storage theirs, as files from boards and nodes are); **any web
  address** only later and opt-in, being an outside service.

## 9. As built: viewers choosing, the 3D view's part (step 5, 2026-12-12)

- **A look's low version** (`space` 1.13): where a board's slot has a
  `3d-low` model besides its `3d` one, the look the live model carries
  gains `low` (its URL and hash), once that file too is kept and passes
  the checker at `3d-low`'s ceilings; a slot whose only model is
  `3d-low` is drawn as that at every Detail (decision 9, a lower level
  of the same family). The hub's own slots, the library and records'
  models have one file each, so no `low` yet.
- **The 3D view chooses** (decision 9): at **Low** it draws a look's
  `low` where there is one; at Medium and High, the look. Cut-down
  copies where an author made no `low` come with the hub filling
  (step 6).
- **Starting, and stepping down** (§7): every device starts at
  **Medium** until the person chooses (touch screens started at Low
  before). Every three seconds, once settled five seconds after a
  redraw, the view takes its frames' gaps; when the slowest 5% are over
  20 ms, or a quarter over the screen's own pace if that's slower (a
  phone saving power holds pages to 30 fps), in two windows running, it
  steps down (High to Medium, Medium to Low) and says so over the view.
  Never up again by itself, and never once the person has chosen;
  a step down isn't kept as their choice.
- **The room as a whole, a first version** (§7): every three seconds,
  the last frame's draw calls and triangles against its Detail's total
  (`RoomLimits` in the viewer: Low 600 and 300,000, Medium 1,000 and
  700,000, High 1,400 and 1,000,000; about three quarters of what the
  owner's phone held), and when over it, the heaviest look with a `low`
  (its triangles times how often it's drawn) is drawn as that, one a
  time, until within or none is left; kept until the room changes. Until
  the hub makes cut-down copies (step 6), only looks whose maker made a
  `low` can be lightened this way.
  **Since 2026-12-25:** as many at once as it takes (`overTotal`), each
  swapped in its place; not those too small to matter, the place's own
  ground and sky, or anything where the person chose the Detail.
- **Tried:** in a browser, the view starting at Medium with no choice
  kept, and with frames slowed on purpose, stepping to Low within about
  ten seconds and saying so, not kept; the live model carrying `low` by
  unit test; the view's drawing it, and the room's total, only by
  reading so far, as no board serves a `3d-low` model yet.
- **Since step 6** (§10): the hub's own copies fill `low` where the
  maker made none, for boards', the hub's, the library's and offered
  looks alike, so the room's total can lighten any heavy look.

**The hub's own library, hand-made light versions** (2026-12-27): a
library variant may carry one too (`low` beside its file; `hubctl library
low`, or `"low"` in an import list), checked at `3d-low`'s ceilings. The
first is the apartment's aquarium, whose thin plants fell to scraps when
cut (271,961 to 8,559 triangles): its light one stands three cut-out
pictures of the plants behind one another, 4,797 triangles.

## 10. As built: the hub filling, its own `3d-low` copies (step 6, 2026-12-12)

- **What's made** (decision 10): for a model given out as a look with no
  `3d-low` of its maker's, when it's over `3d-low`'s budget for its class
  (person, object or room: `classOfSlot`) or has a picture over its
  `textureSide`, the hub makes a copy (`src/cutdown.ts`):
  - **triangles** simplified primitive by primitive toward the share
    (meshoptimizer's `simplifyWithAttributes`), texture coordinates
    weighing heavily (4) and normals a little (0.5) in each collapse, so
    a face coloured from a cell of an atlas keeps its colour; and no
    primitive's shape moved more than 2% of its size, since parts laid
    close over one another (a helmet over a head) are simplified each on
    its own and past that the one beneath shows through. A lean model may
    so stay over its share: the starter knight, 5,800 triangles against a
    trial share of 2,000, came to 3,409, looking as the original does;
    a 5,000-triangle sphere reaches 1,000. The vertices no triangle uses
    are left out; skins, morph targets and animations stay as they were.
  Parts are then merged into fewer draw calls (below, "Fewer draw
  calls").
  - **pictures** decoded (`pngjs`, `jpeg-js`), made no larger than the
    side (each new pixel the average of those it covers), and encoded as
    Basis Universal ETC1S in KTX2 with all their smaller sizes
    (`vendor/basis`, Binomial's own WebAssembly build of v2.50, in Node):
    colour as sRGB, normal maps with the encoder's preset for them, the
    rest linear. A 1024 picture takes about 2 seconds on a desktop; a
    2048 one about 8, which is why it's made smaller first (and the
    build refuses a 4096 one).
- **Where it runs** (`src/hub_cuts.ts`): asked for the first time a look
  is given out without one, made in the background one at a time in a
  worker thread (`src/cutdown_worker.ts`) ended after the admin's
  `assets.levels.fill.seconds` (default 120; `enabled` default true),
  then checked as the hub's own (`gltf.ts` `hubCopyBudget`: `3d-low`'s
  ceilings, with `KHR_texture_basisu`, which no file from outside may
  use) and kept in `hub-cuts/` by hash, with an index of what became of
  each model (made, already within, failed and why), by its hash and the
  target, so nothing is made twice and a failure is tried again only
  when the budget changes. Not counted against any board's quota; kept
  until its model is no longer served and nobody has wanted it for a
  week (a model is only known to be served once wanted again after a
  restart, so not at once).
- **Given out** as the look's `low` with `hub: true` (`space` 1.14), for
  boards' looks, a room's own model, the hub's own slots, the library's
  variants and offered looks; a maker's own `3d-low` always first, and a
  model made for `3d-low` gets none. The view needs no change: it draws
  `low` at Low and in the room's total (§9). The preview and the
  technical view showing it as the hub's wait for the preview page
  (step 3).
- **The checker and KTX2** (`gltf.ts` `checkKtx2`): a KTX2 picture is
  taken only under `hubCopyBudget`: one 2D image, vkFormat 0, BasisLZ or
  Zstandard or none, a whole or partial chain of sizes, its index's
  every part inside the file and apart, nothing after its end. Kept as it
  is, since the hub wrote it.
- **The pages' policy:** turning KTX2 into the graphics card's formats
  is Basis Universal's transcoder, WebAssembly that three.js's
  `KTX2Loader` runs in workers made from `blob:` addresses. The pages
  drawing models (the 3D view's and the model page) now allow
  `'wasm-unsafe-eval'` and `worker-src blob:` (`model_files.ts`
  `DrawingModels`), and nothing more: the package's transcoder made
  functions from strings, which needs `'unsafe-eval'`, so the hub builds
  its own from Basis Universal's source without that (Emscripten's
  `DYNAMIC_EXECUTION=0`; `vendor/basis/build_transcoder.sh`, recorded in
  `vendor/three/README.md`), and a test holds it to that.
- **Tried:** unit tests of the copy (triangles, KTX2 pictures within the
  side, refused in a board's file), of the KTX2 check, of the worker and
  its time limit, and of the copies kept (asked once, kept over a
  restart, fits, failed, the admin's switch, pruning); in a browser, the
  starter knight's copy at Low in the 3D view, drawn through the hub's
  transcoder with nothing in the console, the same to look at as the
  original at Low.
- **To look at them** (`hub/control/looks/tools/cut_preview.ts`): `node
  looks/tools/cut_preview.ts <models or folders>` serves a page on this
  computer with each model as the hub takes it for `3d` beside the copy
  it makes, one camera turning both (front, sides, back, top, under,
  turning, wireframe, the soft light on or off, an animation playing),
  the share and the pictures' side changeable, and the figures of each.
  First tried on Khronos's sample models: the damaged helmet's copy at a
  person's share (15,452 to 9,499 triangles, 2048 to 1024 pictures) hard
  to tell from it; BrainStem's refused at first, its 59 draw calls over
  `3d-low`'s 32, which led to the next.
- **Fewer draw calls** (2026-12-12, the owner's go-ahead): a model over
  `3d-low`'s draw calls (32) gets a copy too, even within its triangles
  and pictures. Plain materials (no pictures, no extensions) differing
  only in colour are made one, each part's colour put on its vertices
  (`COLOR_0`), and the simplifier weighs those colours as it does
  coordinates; then, after simplifying, primitives with the same
  material and attributes are merged: skinned ones of the same skin from
  the same place, and still ones (no node above them animated) with
  where they stood worked into their vertices, drawn from a new node at
  the scene's root (a mirrored node's triangles turned back). Morph
  targets and animated parts stay as they are; nodes keep their names.
  Simplifying comes first because the shape's 2% is of each part's own
  size: merged first, the starter knight reached a 2,000 share but its
  eyes lost their round (the owner saw it); merged after, 3,409 and the
  eyes nearly as made, still a little off (the owner's view: likely as
  good as cutting gets, which is what a hand-made `3d-low` is for). On
  the samples: BrainStem 59 draw calls to 1 (and 14,482 triangles, over
  a person's 10,000, within the check's 30,000), the Lantern 3 to 1, the
  knight 9 to 1, each looked at moving and from the sides.
- **Builders' uploads and records' models** (2026-12-12): an upload is
  a variant in the hub's library, worn through `libraryLook`, so it gets
  the hub's copy as the library's do, reviewed or not (a test holds it).
  A record's model (`board_models.ts`) is never drawn in the world, only
  on its own page in the model viewer, alone, where a room's total
  doesn't come in; so none is made for it, until records' models are
  worn.
- **Not yet:** KTX2 for the `3d` file itself (smaller to send and to
  hold, at every Detail); Medium cutting `3d` down to its own caps
  (decision 9); the room's total lightening a look before its copy is
  made (it's asked for as the look is first given out, and the view
  sees it once it next reads the look, on a new room or a reload).

## 11. As built: the preview page, its 3D part (step 3, 2026-12-12)

- **Where** (decision 11): `/looks/preview` (`src/look_preview.ts`, the
  page's script `web/look_preview.js`), for those who build in one of
  the hub's places and boards' sysops; linked from the library page and,
  beside each model look, from **Files the hub keeps** on a sysop's
  **Your systems**.
- **Try a file:** a `.glb` (up to `3d`'s `fileBytes`) and what it is (a
  person, an object, a room). The hub checks it as a board's file
  (`3d`'s ceilings), measures it against `3d`'s and `3d-low`'s budgets
  for its class, and makes the copy it would make (the same cut, in the
  same worker, within `assets.levels.fill.seconds`), checked as its own.
  One at a time across the hub, four waiting at most; held in memory for
  its sender alone, half an hour, eight at most; logged.
- **A board's look:** each of a sysop's boards' model slots, as the hub
  keeps it: the file it serves and the low version a viewer at Low gets
  (the board's own `3d-low`, or the hub's copy), or how the copy stands
  (light enough already, being made, failed).
- **Drawn by the hub's own viewer code** (`model_load.js`, its checks,
  the KTX2 transcoder), the two side by side, one camera turning both:
  front, sides, back, top, under, turning, wireframe, the soft light on
  or off, any clip playing; each side's triangles, draw calls, file and
  picture sizes, bones and clips, within or over this hub's budget, the
  hub's copy marked as the hub's with what it came from and how long it
  took. The page has the model page's policy; its script's one fetch
  sends the file to the hub's own address (a test holds it to that).
- **Tried:** site tests (who may, from where, a refused file, a model and
  its copy, its files to its sender alone, filling off, a board's look
  to its sysop alone); in a browser, Khronos's damaged helmet tried as an
  object: 15,452 triangles to the hub's 4,749 with pictures 2048 to
  1024, in 6.6 seconds, drawn side by side with nothing in the console.
- **Not yet:** the other levels (the text line, ANSI, the map's icon) and
  a whole manifest at once; what's missing, by each hub's rules, with
  step 4.

## 12. As built: viewers choosing, the map's part (step 5, 2026-12-12)

- **A look's icon** (`space` 1.15): a board's manifest may give a slot
  with a model a picture at the `map` level beside it; that's its icon,
  kept and checked as a picture (`map`'s level, measured against
  `iconSide`), and carried by the look as `icon` (`url`, `sha256`). The
  hub's own looks (its slots, the library's variants, those offered)
  carry theirs where the admin set one (build_looks_content.md §11).
- **The 2D map draws it** in place of a shape: a person's look's icon
  where they have no profile picture of their own, a mob's and a built
  thing's in place of their squares; from the hub's own address only.
- **Tried:** unit tests (a manifest's icon, a board's look carrying it
  once kept and only if it's a picture, the hub's looks carrying theirs,
  hubctl setting them); in a browser, people drawn as the knight's icon
  and the Workshop's library things as theirs.
- **Not yet:** an icon with no model (a slot drawn on the map only),
  sprite sheets (the map's `sheetSide`), and the text views and door
  using `text` and `ansi`.

## 13. As built: each hub's rules (step 4, 2026-12-12)

- **The admin's** (`assets.levels.rules`, decision 7): `required` (levels),
  `missing` (`fill` or `refuse`), `overBudget` (`report` or `refuse`), and
  `shared`, the same three for the looks seen in the hub's common places
  (`person`, `door`, `board`: `levels.ts` `SharedSlots`). **Defaults, the
  owner's (2026-12-12):** `text` required and counted as met for now
  (every slot has words of its own; no manifest gives a look its own
  description yet), gaps filled, over budget reported, not refused, so
  nothing on boards already joined changes until an admin says so.
- **Judged** (`levels.ts` `missingLevels`, `ruledOut`): of the levels a
  slot's kind can be made for (a model's: `3d`, `3d-low`, and `map`, its
  picture beside it), those it lacks; refused if the rules refuse gaps,
  or if it's over budget and the rules refuse that, with the reason.
- **Where it shows:** on each measure of the file a slot draws
  (`board_manifests.ts`), so on the board's page (**Refused here**, with
  the rules in words) and in the admin's notices, once each, with what's
  over budget; a refused look isn't drawn (`WorldLooks.boardLook`), the
  hub's own showing instead; the preview page shows it to its sysop all
  the same, saying why; the rules in the public manifest (`boards.levels`,
  with the budgets) and on `/protocol`.
- **Tried:** unit tests of the rules (the defaults, the levels lacking,
  refusals and why, the common places', the config's checks), a board's
  measure carrying its refusal and telling the admin, a refused look
  not drawn, the manifest and `/protocol`, and the preview showing a
  refused look with the reason.
- **Not yet:** `text` really checked, once a manifest can give a look its
  own description (a lexicon change); `ansi` required of the looks that
  can have it (boards' art, not slots); a record's model judged (records'
  models aren't worn yet).

