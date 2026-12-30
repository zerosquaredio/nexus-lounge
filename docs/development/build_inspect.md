# Build: the wheel, the inspector, and avatars as things

The owner's, 2026-12-28, from using Resonite: its wheel for what one points at or
holds, its dev tool and the inspector opened on any object, and avatars that are
objects like any other: copied, left standing in the air, edited, and put on like
a suit of clothes.

Status: steps 1 to 3 are live (2026-12-28); §5's steps 1 and 2 are live too (parts,
materials, and a
part's handles in 3D); the rest is proposed.

## 1. What Resonite does

Read on its wiki, 2026-12-28 ([Context menu](https://wiki.resonite.com/Context_menu),
[Controls](https://wiki.resonite.com/Controls), [Dev Tool](https://wiki.resonite.com/Dev_Tool),
[Scene Inspector](https://wiki.resonite.com/Scene_Inspector), [Inventory](https://wiki.resonite.com/Inventory),
[Avatar](https://wiki.resonite.com/Avatar)):

- **The wheel** opens on T or the middle button. What's on it depends on what one
  holds: a tool in hand puts its own actions there.
- **The dev tool** selects things. Its wheel has Create New, Open Inspector,
  one or many selected, Destroy Selected, and handles to move, turn or scale.
- **The inspector** has the scene's tree on the left and, on the right, all of the
  selected object: name, parent, place, turn, size, and each component with its
  fields. It can duplicate, destroy, add a child, or be pinned to its user.
- **On what's held:** Ctrl+D copies, Delete destroys, Ctrl+S saves.
- **An avatar** is an object with an avatar's root on it. Equipping one from the
  inventory destroys the one worn, so it must have been saved. One may be made so
  that only its owner can wear or save it.

The wiki doesn't describe leaving an avatar standing in the world and editing it
there; the owner's screenshots show it (2026-12-27).

**Seen in the owner's screenshots** (ten, desktop mode, 2026-12-27):

- **The wheel is the sum of what's so.** Nothing held but the dev tool: Undo, Redo,
  Locomotion, Scaling, Create New, Open Inspector, Single, Deselect All, Destroy
  Selected, Unequip. An avatar held and no tool: Duplicate, Save To Inventory, Equip
  Avatar, Locomotion, Scaling, Laser, Destroy. Both: all twelve, on one ring.
- **It hides little:** a small ring of separate wedges, clear between them, the words
  outside it. Each wedge has a coloured edge for its sort (green makes or puts on, blue
  saves, red destroys, yellow is moving about).
- **It says how things stand:** "Laser Enabled", "Scaling Disabled", "Single", and what
  Undo would undo ("Grab Objects"). What can't be done now is greyed, not gone (Redo).
  The wedge pointed at grows, and its picture shows in the middle.
- **The inspector stands in the world** beside the avatar, upright and at an angle, and
  stays while one looks about, with a pin and a cross. It is an object too: grabbed (right-click) and moved
  about like any other (the owner's, 2026-12-27). The tree is on the left (a tick
  on each part), the chosen part's fields on the right, with Reset for place, turn and
  size, Jump To, Bring To, and copy and delete on each component.
- **An avatar is held like anything else:** its parent goes from "Users" to "Holder".
- **Tools lie about as things** on a desk and shelves, to be picked up.

## 2. What we take, and what we don't

- **The wheel, in build mode**, on R (our wheel's key) and a right-click. One wheel,
  its choices given to it: the faces' and the build wheel are the same code.
- **The inspector is the build panel**, not a second window: it already sets nearly
  everything. It gains what it couldn't show.
- **No tree.** Our things are flat, each with a record; there are no parts within
  parts to walk. If live objects come to have parts, this is where it would go.
- **Undo instead of a warning** on Remove, as now.
- **Not: "modify absolutely anything".** Every change is still an edit the hub
  checks, by those who build there.

## 3. Steps

1. **The wheel and copying.** *Built:* `showWheel` (`map_voice.js`), `openBuildWheel`
   (`map_build.js`), Ctrl+D and Ctrl+Z, the `clone` edit.
2. **Everything about it.** *Built:* a thing's whole record, its wires, and what its
   model comes to as drawn (`modelOf` in `space_3d.js`).
3. **The wheel outside build mode**, on what one holds or points at: what it lets
   anyone do (pick up, sit, use, throw, look at closely), so there is one way to
   ask "what can I do with this?".
   *Built*, on the middle button (the owner's, recalling Resonite's): a click opens
   one's own wheel; with the right button held, that of what's under the pointer
   (`ownWheel`, `wheelOn` in `map_voice.js`). The middle button held and moved is
   still the free look, and in build mode slides the camera. To come: a finger's way
   to it on a phone outside build mode (a held finger uses the thing), and more for a
   person (their node's offers, muting).
   **A thing's own segments** (the owner's, 2026-12-28: "the object could have its
   own wheel segments … to do special functions"). *Built* (space 1.52): a reaction
   to being used may be named (`choice`), and each name is a segment, sent as `touch`
   with that name; a board object's actions are segments as they are; what one holds
   adds its own to one's own wheel. More than nine go on a second wheel (`showItems`).
   Later: choices that depend on what's so (Open, then Close), segments that open a
   wheel of their own, a program's (live objects made here, and WebAssembly ones)
   saying its choices as it runs, and more a choice can do than the five reactions:
   play a clip of the model's, a sound, take people somewhere, set a terminal's game.
4. **Several selected at once**: moved, turned, copied or removed together, as one
   undo. A room's furniture could then be copied in one go. *Live since 2026-12-28*
   (space 1.53, `building_group.ts`; view API 1.9): one edit, `group`, for up to 40
   things of one place, all checked before any is changed. Shift-click, or "Select
   more" on the wheel; in 3D one ring and one arrow for them all. Copies' own
   connections (a terminal's screen and server) go to the copies. Later: selecting by
   dragging a box round things, and a group kept by name.
5. **The wheel redrawn, and the panel standing in the world** (proposed from the
   screenshots; was: pinning the panel over the view).
   1. The wheel: wedges in a ring one can see through, words outside, a coloured edge by
      sort, the one pointed at shown in the middle; switches that say how they stand;
      Undo saying what it undoes; what can't be done now greyed. *Live since 2026-12-28*
      (`wheelButton`, `showWheel` in `map_voice.js`): up to twelve on one ring. Switches
      so far: Select more, and Wires in 3D.
   2. **Redo** (Ctrl+Shift+Z, Ctrl+Y, `/redo`). *Live since 2026-12-28* (space 1.54,
      `building_undo.ts`): taking back and doing again are one step, each way. With it,
      two faults of Undo put right: in a draft only the last change could be taken
      back; and taking back a place's own change put every other place's back too.
   3. The panel, in 3D, standing beside its thing: the same panel, seen by oneself
      only, closed by its cross. It behaves as a thing does (the owner's, 2026-12-27):
      grabbed with the right button and carried about the room, nearer and farther with
      the mouse wheel, and left where it's let go. A pin keeps it when something
      else is selected, so two can be compared, and a setting copied across. On the flat
      map and on phones it stays where it is now. *Live since 2026-12-28*
      (`web/space_panel.js` places the page's own panel over the view with a CSS
      matrix from the camera; `web/pages/map_stood.js` opens, pins, fills and closes
      them; `thingPanel` in `map_build.js` fills any panel for any thing). Things
      themselves are carried the same way (`carry` in `space_build.js`).
      Later: a setting dragged from one panel to another.
   4. Jump to it, bring it to me, and reset its place, turn and size, in the panel.
      *Live since 2026-12-28* (space 1.55, facts' `ownSize`; `jumpTo`, `bringHere` in
      `map_build.js`, `lookAt` in `space_build.js`). Its place goes back to where it was
      when the panel was opened: a room's middle, as Resonite's zero, helps nobody.
   Later: the panel a real thing of the room, that others see and may be handed; drawn in the scene itself for VR,
   where a page's own fields can't be shown.
6. **Avatars as things** (§4).

## 4. Avatars as things

Now: a look is a file of one's own, chosen on the profile. What's worn is fitted
on the profile page.

1. **A stand.** From the wheel or the profile, put a copy of one of one's looks in
   a place one builds in: a thing of a new kind, `figure`, drawn with the look, its
   options, what it wears, and a pose.
2. **Changed where it stands.** The inspector has a figure's options, height, colours
   and what it wears, each seen on it at once. What's changed is the figure's own
   and leaves the look one wears alone.
3. **Put on.** "Wear this" on its wheel makes what the figure has what one wears.
   Unlike Resonite, nothing is lost: what one wore is still in one's looks, and
   "Leave mine here" swaps the two.
4. **For others to try on**, only where its owner says so and the look's terms let
   others wear it (a VRM file says who may).

Reuses: the looks and their options, the wearing code, `clone`, and the
showcase figures' poses. Needs: figures drawn as people are but still (they
cost what a person costs, so a limit in each place), and the terms kept with the
figure.

### Agreed (the owner, 2026-12-28)

1. Only its owner may copy a figure, unless they let anyone who builds there.
2. It goes when its owner loses or deletes the look.
3. Limp ("floppy") by default, with poses to choose from, for viewing and for avatar
   galleries.

### Step 1, live 2026-12-28 (space 1.56)

- **My avatar** in the build bar and on the Add wheel stands a copy of what one
  wears. Kind `figure`: `src/building_figures.ts`; drawn by `web/figure_pose.js`.
- Limp: held by its middle, eyes shut, each limb a rod hung from the one before and
  kept to its joint's cone; it swings as it's carried and costs nothing at rest.
- Poses, still: standing, walking, running (each at its widest stride), sitting,
  waving, talking, dancing, jumping. From the wheel (Pose…), the panel's Avatar
  section, or `/pose THING POSE`; `/copies THING any|own` says who may copy it.
- Its owner alone poses it and says who may copy it. Any builder of the place may move,
  turn, rename or remove it. A copy someone else makes is still the owner's avatar.
- At most 8 in a place. Its look gone, it isn't shown, and it's removed after a day;
  removed at once when its owner's profile is.
- Found on the way: a page's edits shared the 20 messages a minute one may send the
  hub, and past that were dropped unanswered, though builders are allowed 60 edits.
  They're counted apart now, and a refusal says so.
- Found too: the panel showed the arcade's game settings, in no section, on seats,
  signs and the rest. Only decorations and terminals have them now.

### Step 2, live 2026-12-28 (space 1.57)

- The panel's Avatar section has its height, each of its look's options, its deck and a
  colour for each of its parts, every one seen on it at once; "as made" puts one back.
  Typed: `/fit THING height 1.6`, `/fit THING tail fan`, `/fit THING colour body red`,
  `/fit THING deck none`; `/fit THING` says what it has. Its owner's alone, and Undo
  takes each back. What one wears isn't touched.
- The hub reads a look's options and parts from its file (`site_profile.ts lookFacts`)
  and holds each change to them, so the panel works on the flat map too.
- A part is one of the file's materials, by its maker's name for it. Its paint is kept as
  light and dark, in the colour chosen (`web/look_colours.js`), so a dark feather can be
  made red. A look with one material, as many are, is all one colour.
- One stood now carries the deck its owner does. Those stood before have none till
  they're given one.

### Step 3, live 2026-12-28 (space 1.58)

- "Wear this" and "Leave mine here", on the avatar's wheels (everyday, and Wear… in build
  mode), in its panels, and typed (`/wear THING`, `/wear THING swap`). It is worn exactly as
  it looks: its look, height, options, colours and deck (`building_figures.ts wear`).
- Its owner's alone. Wearing needs no building rights; leaving the one worn in its place
  does. That one keeps the place, pose and who may copy it, and is named for its look unless
  the other had a name of its own.
- Undo takes either back, what one wore with it.
- What one wears has colours too, chosen on the look page beside its options and seen as
  they're chosen (`profile.look_colours`, schema 58). Another look clears them.

Next: others trying one on (4), once it's agreed.

Later: limp for looks that aren't VRM avatars (the plain figures have no joints the
hub knows, so they stand); a pose that moves; one's own poses, joint by joint; a room
as a gallery of avatars, past 8;
changing which look a figure has; height, options and colours of what one wears changed in
the world too, without standing a copy; a gentler tint beside the recolouring, keeping a part's own colours
(green tips on red feathers), for light ones.

## 5. The model itself changed in the world

Agreed by the owner, 2026-12-28: as Resonite does it, as much as can be is changed in the
world, on the thing itself; what needs finer work goes out to Blender and comes back.
What Resonite has is in §1. In its inspector a thing is a tree of parts, each part, material
and mesh open to change, and nothing says its maker is asked again. Not found there either:
moving a mesh's points one by one. That is Blender's.

What one can do, easiest first (each a step of its own, for things as for avatars):

1. **Parts.** The panel lists a model's parts as a tree. One is hidden, moved, turned, sized
   or taken off; another model's part or a library thing is put on (a visor, a hat), to a
   bone where there is one. A part may be pulled out as a thing of its own.
2. **Materials.** A part's material opened: its colour, tint or recolour (the gentler tint of
   §4 comes here), how metallic and rough it is, its glow, how clear it is, its pictures.
   Ready ones to put on: chrome, glass, neon, matte. One copied from a part and dropped on
   another, or on every part that has the same.
3. **The mesh as a whole.** Flat or smooth shading, inside out, both sides drawn, points that
   meet joined, split by material, fewer triangles, a picture's place on it moved or sized.
4. **Shape keys and bones.** A key set and kept, or taken out; a pose made its shape.
5. **Out to Blender and back.** "Export" gives the thing as it looks now as one GLB, with its
   credits and what was changed; the file brought back takes its place, checked as any
   upload is, and Undo brings the old one back.
6. **Resonite's own files in** (raised by the owner, 2026-12-28; not agreed yet). A
   `.resonitepackage` is a tree of parts with materials, meshes, bones and shape keys, so
   steps 1 to 4 give it somewhere to land: read into a GLB and the list of changes, not kept
   as a format of ours. Its behaviour (ProtoFlux, components we have no like of) is left
   out and said so. Its licence tag is shown and `CanExport` heeded (`assets.md` §10).
   Writing one, to take a thing back to Resonite, would come after reading.

How it's kept: the file as made, and a list of what was changed, as options, colours and
height are now. Then Undo, credit and going back to "as made" cost nothing, a changed copy
takes no room, and the maker's file isn't touched. The list is baked into a new file, one's
own, only when it is exported or when a change can't be drawn as it goes (step 3's joining
and splitting); the hub or one's own node does that, and the new file goes through the same
checks and limits as an upload.

To settle first, each with the step that needs it:

- Whose models: one's own and those whose licence lets them be changed (CC0, CC BY). A
  licence with no derivatives, and a VRM that says so, may only be posed and sized. What was
  changed is said beside the credit, as CC BY asks.
- Exporting someone else's thing gives away its file: only where its licence and its owner
  let it be had.
- Limits: how long a list may be, and how many parts one thing may carry.
- Where a baked file is kept: one's node, as gathered models are, not a board.
- How it's drawn: the list is applied in every view alike (3D at each Detail), and a lighter
  copy must keep the parts' and materials' names for it to work at Low.

### Step 1, live 2026-12-28 (space 1.59)

A thing's panel has **Parts**: its model's parts in a tree, read from its file. Each has Hide;
the one chosen is outlined in 3D and is moved, turned, sized about its own middle, taken off
or put back as made, each with Undo. A click on the thing already selected chooses the part
under the pointer, and again what that's on. Typed: `/part THING PART up 0.2`.

- **Kept** on the thing: the model's hash, and each part's changes by its place in the file's
  list of nodes (names repeat, places don't). Copies and kits carry it. Drawn as another
  model, it's left alone and begins anew. At most 64 parts of a thing, 300 listed.
- **Held by bones**: a skinned part, or one that holds such, may only be hidden or taken off.
- **Low**: the usual light copy has its parts merged, so a thing with parts changed gets one of
  its own, made the first time (some seconds; the full one is drawn meanwhile). It has more
  draw calls than the usual. Medium draws the full one.
- **Licences**: one with no derivatives refuses it. `/look THING` gives a thing's model's credit
  (it gave none before) and says its parts were changed.

**Handles in 3D** (live 2026-12-28; `web/space_parts.js`, view API 1.11). The part
chosen has an arrow to move it and a ring to turn it for each way, and a knob to size it, in
place of the thing's own ring and arrow while it's chosen. They're as large on the screen however
far or small the part is, and go the ways of what the part is on. A step is 1 cm, 15° and 0.05
times; with Alt, 1 mm, 1° and 0.01. It's drawn as it goes by the same sums as the hub's answer,
and sent once, when let go, so it's one Undo. A second finger gives a drag up.
At Low and Medium, where a thing is drawn as a copy with its parts merged, choosing a part has
the full model fetched for that thing alone. A turn is now kept to a tenth of a degree.

Later, for this step: another model's part put on (a visor, a hat); a part pulled out as a thing
of its own; how far it's gone shown beside it as it's dragged; the parts of a standing avatar; several parts at
once; what's solid of a thing following its parts (its box stays as it was).

### Step 2, live 2026-12-28 (space 1.60)

A part's **Material**, under Parts: its colour, metal, rough, clear, glow and brightness; for one
with a picture, whether that's seen through the colour, kept only as light and dark, or left
off. Ready ones to put on: chrome, gold, copper, glass, neon, matte, glossy. Changed on the
part alone or on all made of it; copied from one part and pasted on another, on any thing.
Typed: `/material THING MATERIAL glow teal 3`, or `/part THING PART chrome`.

- **Kept** with the parts, by each material's place in the file's list. A part's own takes the
  place of the material's everywhere; it begins as that is.
- **Low**: the light copy made for changed parts keeps the file's materials too.
- **Cost**: the view makes shaders for what's new. One material is a pause of about 80 ms here;
  20 at once on the Lucky Cat, 0.2 to 0.5 s.
- **Mended with it**: the panel wasn't shown again after a change made at once (Parts, Avatar),
  as if something typed were waiting to be saved.

Later, for this step: another picture put on, or one moved and sized; a material dropped on a part
in 3D; glass that bends what's behind it, at High; those shaders made ready before a visitor
sees the thing; a part whose file gives it no material; ready ones a place's builders save;
the parts and materials of a standing avatar.

### Step 5, live 2026-12-29 (space 1.66)

Under **Model file** on a thing's panel. **Export** (typed: `/export THING`) gives its model as it
looks now, in one `.glb`: changed parts and materials made part of it, what's hidden or taken off
left out, in metres, standing on the file's middle. **Bring it back** takes a `.glb` from this
computer or from one's own node and draws the thing as that, as large as it is in the file and on
the same spot, or as tall as the thing is now.

- **How** (`src/model_export.ts`, `src/model_trips.ts`): baked in a worker, one at a time; a link of
  one's own, good for ten minutes. About a second for a 1.5 MB cabinet.
- **Licences**: refused where the licence lets no changed copy be passed on (no derivatives, for
  this hub only) or isn't known. The credit, the licence and what was changed are in the file.
- **What comes back** is an upload, checked and counted as one, in the library as "NAME - changed",
  with the maker's credit and who changed it. The hub keeps it, so it stays when a node is off.
- **One before gives way** to the next, unless something else is drawn as it. The last five are
  kept for Undo, and any a kept version of a place has; the rest go. The same file again uses the
  one the hub has.
- **Mended with it**: a model with bones was measured without them, so one placed by its own size
  could come out many times too tall (`src/model_bounds.ts`).
- **Tried** with Blender 5.3: a cabinet with parts and materials changed, at Low, Medium and High;
  a robot dog with bones, its three animations kept.
- **Save to my node** (live 2026-12-29): beside Export, for those whose node is connected
  and has a folder that takes files from the hub; which one, where it has several. It goes the
  way files put on `/node` do (`src/node_upload.ts`), with the same limits. The file is then the
  one chosen under "or from your node". **Bring it back** has the node's list read again first,
  and says so if the file is still as it was exported.

In a headset the build wheel opens at the hand (hub_development_plan.md H56; on the test hub,
2026-12-30); Inspect itself is still on the page alone.

Later, for this step: a standing avatar, a partition or a globe exported; the seats and hand holds
of a thing moved when what comes back stands differently; uploads withdrawn by hand cleared away too, as they count against no one's room; exact
colours where a painted material has both a picture and coloured corners.
