# Build: the wheel, the inspector, and avatars as things

The owner's, 2026-12-28, from using Resonite: its wheel for what one points at or
holds, its dev tool and the inspector opened on any object, and avatars that are
objects like any other: copied, left standing in the air, edited, and put on like
a suit of clothes.

Status: steps 1 to 3 are live (2026-12-28); the rest is proposed.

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
there; that is the owner's own account.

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
   undo. A room's furniture could then be copied in one go. *Built on the test hub*
   (space 1.53, `building_group.ts`; view API 1.9): one edit, `group`, for up to 40
   things of one place, all checked before any is changed. Shift-click, or "Select
   more" on the wheel; in 3D one ring and one arrow for them all. Copies' own
   connections (a terminal's screen and server) go to the copies. Later: selecting by
   dragging a box round things, and a group kept by name.
5. **Pinning** the panel over the view, and two at once, to compare or to copy a
   setting across.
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

### To agree

1. Who may copy a figure standing in a place? Proposed: only its owner, unless they
   say otherwise, since a look is more personal than a chair.
2. Whether a figure may stand in a place after its owner deletes the look.
   Proposed: no, it goes with it.
