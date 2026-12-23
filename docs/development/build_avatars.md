# Build: avatars, a person's look as a body

Status: noted 2026-12-12 at the owner's request, from reading Resonite's
[Avatar](https://wiki.resonite.com/Avatar) construct and its
[list of avatar bases](https://wiki.resonite.com/Resonite_ready_avatar_bases).
The direction (VRM, below) is the owner's; phase 1's decisions too
(2026-12-12, below). Hub plan H43.

## What there is now

A person's look is a skinned glTF model with its own clips (H34, H35):
people choose what they wear (a board's, one the hub offers, or the
default; `Profile.lookFrom`), the 3D view plays its clips by name, and
things have seats and hand holds. Nothing tells the hub which bone is the
head or a hand, which is what makes a model a body.

## What Resonite's avatar adds

A hierarchy of its engine's components on top of the model: a humanoid
bone map so head and hand tracking drive the body (VRIK and its proxies),
the wearer's voice from the head and mouth shapes from speech (visemes
driving blend shapes), anchors on the hands for tools, protection so only
its owner wears or saves it, an away look, and blocks on being equipped by
others. Specific to its engine: worth learning from, not copying.

## The direction: VRM

[VRM 1.0](https://vrm.dev/en/) (`VRMC_vrm` and its companions) is an open
glTF extension made for exactly this, read by many VR apps and exported
free by VRoid Studio, with a maintained three.js loader
(`@pixiv/three-vrm`, MIT). It carries:

- **a humanoid bone map** (hips, spine, head, each arm and leg, fingers);
- **expressions**: blink, the emotions, the mouth shapes for speech (aa,
  ih, ou, ee, oh), each a set of blend shapes and material changes;
- **look-at** (where the eyes turn) and **first person** (what the wearer
  doesn't see of their own head);
- **spring bones** (hair, ears, tails, cloth that sway), as
  `VRMC_springBone`;
- **its licence in the file** (`meta`): who may wear it (only the author,
  some, anyone), whether violent, sexual or commercial use is allowed,
  whether it may be passed on or changed, and the credit; which fits the
  credit and licence the hub already keeps for every look.

## Phase 1, decided (the owner's, 2026-12-12)

1. **The viewer reads VRM with pixiv's `three-vrm`** (MIT, 3.6.x),
   copied into the hub as three.js is (pinned, each file's hash in a
   README, served from the hub's own address), loaded only when a look
   is VRM: the bone map (and its normalized skeleton, so one clip plays
   on any VRM), MToon, spring bones, expressions and look-at, for this
   phase and the next.
2. **VRM 1.0 and 0.x both** (`VRMC_vrm`, `VRMC_materials_mtoon`,
   `VRMC_springBone`, `VRMC_node_constraint`; and 0.x's `VRM`): the
   checker validates each part it keeps against the file (every node,
   mesh, material and texture it names in range, every number finite and
   bounded, every text short and without control characters), keeps only
   what it validated, and rewrites the extension from that, as it does
   the rest of the JSON; what it doesn't understand is dropped.
3. **A VRM's own terms are enforced for sharing:** its `meta` (who may
   wear it, commercial use, redistribution, modification, credit) is read
   into the look's credit and shown on the preview page; a look whose
   terms let only its author wear it, or forbid passing it on, is never
   offered to others or put in the library, only worn by whoever
   uploaded it.

**The order:** (a) the checker taking VRM (`src/vrm.ts`), with the
terms read; (b) `three-vrm` vendored and the viewers loading a VRM look
through it (MToon drawn, spring bones moving); (c) things held in the
hand bones, seats at the hips; (d) the terms enforced where looks are
offered and uploaded; (e) clips shared through the normalized skeleton.
`.vrm` files are taken as `.glb` (they are one). **Known gap:** the
hub's lighter copy (cutdown.ts) reads models with glTF Transform, which
drops extensions it doesn't know, so a VRM's copy for Low is a plain
model until that's handled.

## Phases (each useful alone)

1. **The bone map.** Read VRM's humanoid map (and, for models without
   VRM, offer one by measuring, as `looks/tools/rig_humanoid.py` does, for
   the author to confirm): things held sit in the real hand, seats meet
   the hips, and clips can be shared between avatars by retargeting
   (`looks/tools/retarget.py`). The checker takes `VRMC_vrm`'s parts it
   understands, checks their references like the rest, and keeps `meta`'s
   licence beside the look's credit; a look whose licence doesn't allow
   what the hub would do with it (offer it to others, say) isn't offered.
2. **Expressions.** Blinking; emotes from chat and the menu (a smile, a
   frown, surprise); mouth shapes once voice exists (H37), from the
   speech's loudness or visemes. Spring bones, as each viewer's Detail
   allows. Later, body emotes: a look's own one-off clips played on
   command (a landing, a sword flourish), not only idle, walk, run and the
   sits; Cyborg Oni's 7-second fly-in, landing and sword draw would be
   one, left out of her look until there's a way to play it (2026-12-19).
   Kits too (the owner's, 2026-12-19): a clip and its props as a package
   any look can use. The first, a smoking kit from Duane - Neon Demon: his
   40-second seated smoking clip made a `.vrma` (`sit-smoking.vrma`, in the
   node's new `animations` folder at the owner's wish, with its credit;
   not yet seen on another look: the scratch hub serves its clips from
   memory, so a swapped file wasn't picked up) and, once things can be held in the hand
   bones ((c)), his cigarettes, pack, lighter and flame as held things,
   shown and hidden at the clip's moments. Duane's own sit could also
   become a keyed emote, if it looks odd as his sit.
3. **Bodies in VR.** Head and hand tracking (WebXR) driving the bone map
   by IK, first-person hiding, hand anchors for tools. Much later, with a
   VR view.

## Ideas from VRCFury (noted 2026-12-12, the owner's find)

[VRCFury](https://vrcfury.com/) is a Unity editor add-on for VRChat
avatars (non-destructive: it works on a copy just before upload); not
something we'd run, but three of its ideas fit:

- **Attachments that bring their own setup:** a hat, wings, a tail, a
  jacket as a small glTF file that names the humanoid bones it follows
  (phase 1's bone map), so a person combines a base figure with pieces
  from the library rather than needing a whole model for each outfit.
- **A look's options:** parts to show or hide (glasses, a coat) and shape
  keys to set (a smile, a build slider), declared by the look, chosen on
  `/me` or in the world, carried in the live model as a few names and
  numbers, with the menu made from the declaration (no hand-made
  animation).
- **Originals untouched:** the choices applied as the look is worn, never
  by changing the maker's file; as the hub's own copies already are
  (build_asset_levels.md decision 10).

## Faces: expressions and tracking (noted 2026-12-12)

- **Naming is the standard, not the device.** Face tracking drives shape
  keys by name: ARKit's 52 (`eyeBlinkLeft`, `jawOpen`, `mouthSmileLeft`,
  ...), Unified Expressions (a larger superset, VRChat's community's), or
  SRanipal (HTC's); [VRCFaceTracking-Templates](https://github.com/Adjerry91/VRCFaceTracking-Templates)
  (MIT, Unity) maps between them. VRoid exports ARKit's names ("Perfect
  Sync"); VRM 1.0 allows custom expressions beside its presets. So: a
  look's shape keys are read by these names, ARKit's first, with a table
  from the others.
- **Tracking in a browser:** there's no headset face-tracking API in
  WebXR yet, but MediaPipe's Face Landmarker (Apache-2.0) runs in the
  page on a webcam and gives ARKit's 52 values. Opt-in and off by
  default; the picture never leaves the device, only the numbers (a few
  dozen, ten or twenty times a second) go to the hub and on to those who
  see the person, as the live model carries movement now. A headset's
  tracking follows if browsers expose it, or through a desktop client.
- **Without tracking:** blinking, and emotes from chat and the menu
  (phase 2), drive the same shape keys, so one avatar serves both.
- **Shaders:** avatars made for VRChat mostly use Poiyomi's toon shader
  (Unity only; nothing exports it), which is why they look plain
  elsewhere. VRM's toon material, MToon (`VRMC_materials_mtoon`), keeps a
  toon look inside glTF and three.js's VRM loader draws it: taking MToon
  (checked as the rest) is the way to keep those looks, with phase 1.

## Faces, the wheel and the keys (the owner's, 2026-12-18)

After a look at how Resonite and VRChat do it (Resonite: every face wired
up by the avatar's maker, with ProtoFlux on keys, controller buttons or
body pose, and face trackers; a radial context menu on T. VRChat: a
radial Action Menu on R holding the avatar's own Expression Menu, a
default set, and emoji that float over the head; hand gestures on
Shift+F1 to F8, which avatars mostly map to faces):

- **Blinking:** automatic, every few seconds at a slightly random
  interval, in each viewer's browser; no key.
- **Faces:** VRM's five emotions (happy, sad, angry, surprised,
  relaxed), and the faces a look's maker built in (its custom
  expressions); a tap shows one for a few seconds, then it fades. Sent
  to everyone who sees the person (a small live message, limited).
- **The face wheel, on R** (as VRChat's Action Menu): the faces, then
  emoji bubbles (shown over the head in 3D and by the name on the 2D map,
  for looks without faces too: the owner wants to see one first); worked
  with the mouse, or the arrows and Enter.
- **Keys:** Shift+F1 to F6 (neutral and the five), as VRChat's gesture
  keys; 1 to 5 as well. From the chat or a door, `/face happy`.
- **Later, opt-in: people programming their own face and avatar
  controls** (the owner's, 2026-12-18): their own keys and wheel entries
  for a look's own faces, shape keys and options, as Resonite's makers
  wire them with ProtoFlux and VRChat's with expression menus; and faces
  from body pose or a face tracker for those who can't use keys.

**Built 2026-12-18 (blinking, faces, the wheel, emoji):** the live model's
`express` and `expressed` (space 1.29: a face, VRM's five or neutral, or
one of twelve emoji; three a second and thirty a minute at most, what's
refused counted; to those in the place, the person too, not to those who
muted them; kept nowhere); the 3D view fades a face in and out over five
seconds on a VRM look that has it, else shows it as an emoji in a bubble
over the name, as every emoji; VRMs blink every 2 to 6 seconds; the 2D
map puts it by the name and the page reads it out. The wheel on R (and
Menu → Faces and emoji): six faces round the middle, twelve emoji round
them, by mouse or arrows and Enter. Keys 0 to 5 (bindable: neutral, then
the five) and Shift with F1 to F6 (fixed); `/mood` and `/emoji` in the
chat. Left: a board's door (the board protocol), a look's own custom
expressions in the wheel, and people's own controls (above).

**The default keys, matched where a browser allows** (the owner's,
2026-12-18; each still changed on the Controls page, and anyone's own
changes kept): movement, run, jump, crouch and use as both (WASD, Shift,
Space, C, E); turning to < and > (VRChat's), freeing R for the wheel; M
for the mic on and off (Resonite's); Y or Enter to the chat box
(VRChat's Y); Escape opens the Menu when there's nothing to back out of
(both open their menu on it). Kept as they were, for the browser: Z to
talk while held (both use V, but V stays first person, as F5, their
camera key, reloads the page when the view doesn't have focus), T to
throw, X to sit, L for labels, F for full screen. Not taken: Ctrl+N (a
browser's new window), F11 and F12 (the browser's), Tab (focus, for
keyboards and screen readers).

## Imports from Unity packages (later, with the baker)

Most avatars and assets sold on Booth, Gumroad and Jinxxy come as a
`.unitypackage`: a gzipped tar with a folder for each asset's GUID,
holding the file, its path and Unity's `.meta`. Two unpackers show the
first step (noted 2026-12-12, the owner's find):
[rust-unityextractor](https://github.com/ticpu/rust-unityextractor)
(BSD 3-Clause, a command-line tool writing each asset to its path) and
[package-extractor](https://peraperavrc.github.io/package-extractor/)
(in a browser; its licence isn't stated). Neither converts anything.
Unpacking is a few dozen lines in Node; the work is after it: the
models (FBX mostly) to glTF, in Blender as `looks/tools` scripts it; the
Unity materials (often Poiyomi or lilToon) to glTF's PBR by the shader
mappings of Resonite's Unity SDK (MIT; resonite_review.md §4), exact
matches first, then scored guesses the author confirms, then a clear
failure (build_asset_levels.md §5). It runs on the person's own machine,
as the baker does (world.md §7), since many packages' licences (Booth's
VN3 terms, often) limit which apps they may be used in, or forbid
converting or passing them on: the hub takes only what the licence
allows.

## To keep in mind

- **Shape keys from Blender and VRoid** come as sparse accessors, which
  the checker takes since phase 1 (a), held to their bounds (below).
- **Until phase 1**, a VRM file is taken as a plain model: the checker
  strips extensions it doesn't know, so its avatar parts and its licence
  in `meta` are dropped, safely.
- **Collecting avatars** (the owner's question, 2026-12-12): only those
  whose licence allows the hub to offer them (CC0, CC BY, CC BY-SA, with
  credit), original characters only (a CC BY tag on a fan model of
  another company's character doesn't license the character), never
  "free" ones with no licence stated, nor ones limited to one app. Social
  VR avatars are often heavy and use custom toon shaders: the preview
  page shows what's kept and the hub's copy for Low.
- **Protection** (only its owner wears it) is the hub's to enforce, not
  the file's: a person's own look is theirs by who uploaded it, as
  builders' uploads are now.

## As built: phase 1 (a), the checker taking VRM (2026-12-12)

- **`src/vrm.ts`:** `VRMC_vrm` (meta, humanoid, firstPerson, lookAt,
  expressions), `VRMC_materials_mtoon` on materials, `VRMC_springBone`,
  and 0.x's `VRM` (meta, humanoid, firstPerson, blend shapes, secondary
  animation, material properties), each read against a schema cut from
  the VRM consortium's: every index held to the file's nodes, meshes,
  materials, textures and images; each expression's morph target to its
  node's mesh; spring bones' colliders and groups to their own lists;
  numbers finite and bounded; texts short, without control characters;
  rebuilt from what holds, everything else (unknown fields, `extensions`
  and `extras` inside) left out. `VRMC_node_constraint` isn't taken yet
  (dropped, as any extension the hub doesn't take).
- **The maker's terms** (`ModelFigures.vrm`): version, name, authors,
  licence and its link, whether only its author may wear it, whether it
  may be passed on, whether commercial use is allowed; 1.0's
  `avatarPermission`, `allowRedistribution` and `commercialUsage`, 0.x's
  `allowedUserName`, `licenseName` (`Redistribution_Prohibited`, the
  `ND` licences and `Other` taken as not to be passed on) and
  `commercialUssageName`.
- **Two limits moved for avatars:** sparse accessors taken (their
  indices read, each above the last and within the accessor, both parts
  inside their buffer views; never for a mesh's indices or animation
  times, the only data the checker reads), and morph targets to a
  primitive raised from 8 to 64 (`3d-low`) and 128 (`3d`), the vertices
  they move together still held.
- **Tried:** the VRM consortium's samples: Seed-san (45,058 triangles,
  51 bones, spring bones) and the twist sample (36,470, 54 bones) taken
  with their terms (the VRM Public License, redistribution allowed), and
  two small expression and MToon tests; unit tests for each refusal, 0.x's
  terms, MToon and sparse accessors.
- **Next:** (b) `three-vrm` vendored and the viewers loading VRM looks
  (below).

## As built: phase 1 (b), the viewers drawing VRM (2026-12-12)

- **`three-vrm` 3.6.1** (pixiv, MIT): its minified module build copied
  into `vendor/three/examples/jsm/libs/` beside three.js, its 57 imports
  of `three` pointed at the hub's copy, recorded with its hash and licence
  in that folder's README, served from the hub. Loaded with the viewer's
  scripts (164 KB; a page's scripts may not import while running, so not
  only when a look is VRM, as first planned).
- **Read with every model** (`model_load.js`): `VRMLoaderPlugin`
  registered with the glTF loader, so a VRM look comes with its skeleton,
  MToon materials, spring bones and expressions; a 0.x one turned to face
  as 1.0's do.
- **In the 3D view:** a VRM look is one of its own for each who wears it
  (read again, from the browser's cache: its spring bones and
  expressions are the copy's), updated each frame, let go when its wearer
  goes; drawn at its own height in metres (as VRM is made), unless that's
  outside 0.3 to 2.5 m, and one with no clips of its own stands with its
  arms down (`restingPose`, through its normalized bones) rather than as
  it was made, until shared clips (e). The model page and the preview
  page the same.
- **Tried in a browser:** Seed-san as the hub's person look: two people
  wearing it, toon-shaded, life-sized, arms down, seen from behind and
  the side, nothing in the console. Its robotic arm, an accessory on
  bones of its own, stays as it was made.
- **Next:** (c) things held in the hand bones, seats at the hips; (d) the
  terms enforced where looks are offered; (e) shared clips.


## As built: an avatar made a VRM from its .blend (2026-12-12)

The first avatar from outside the VRM world: a VRChat and Resonite
avatar bought by the owner, its .blend made a VRM 1.0 the hub takes. The
file itself and its add-ons stay the owner's (its maker's terms; add-ons
sold for one's own copy are never applied to a version offered to
others); what's kept here is how.

- **`looks/tools/blend_to_glb.py`** (Blender, run with
  `--disable-autoexec`, as a .blend from elsewhere can carry scripts):
  pictures relinked to files given (a .blend names its maker's paths),
  shape keys left out by pattern (the empty dividers, `---.ARKit----`)
  or all but those listed (`keepKeys`: what the expressions use; the
  body-shape toggles nothing in the hub drives would be a row of every
  vertex each), exported as a binary glTF with skins and shape keys
  (sparse, positions only), no animations.
- **`looks/tools/make_vrm.ts`:** `VRMC_vrm` written in from a small
  description: humanoid bones by node name, expressions by shape-key name
  (presets: the emotions, the five mouth shapes, blinks; ARKit's 52 as
  custom expressions, for face tracking later), lookAt, the maker's terms
  as meta, and materials' alpha modes (Blender's "hashed" comes out
  blended, drawing an opaque body in the wrong order).
- **Spring bones from VRChat's PhysBones** (`springs` in the
  description): each spring named by its root bone, split into chains
  where the bones fork and stopped where another spring begins. The
  avatar's 21 PhysBones were read from its Unity scene; the scene names
  their bones only by Unity's internal numbers (from a hash we didn't
  reproduce), so each was matched to its bones by its name and settings,
  by hand. Settings translated roughly: VRChat's pull × 4 as VRM's
  stiffness, 1 − its spring (bounciness) as drag, gravity as is. 17 came
  across, as 24 chains of 88 joints (tail, tail feathers, ears, head
  feathers, wings, tongue); one moved only when pushed (VRM has no such
  setting) and one is on an optional part not exported. Tried in the 3D
  view: the tail swings out on a turn and settles.
- **Colliders** (`colliders`, `colliderGroups`, and a spring's
  `colliderGroups`): spheres, or capsules from one bone to another below
  it, that a spring's bones are pushed out of. The scene's two (on the
  toes) weren't taken; ours were added after the shared clips showed the
  wing feathers swaying through the legs: capsules on the thighs, shins
  and chest and a sphere at the hips, a little slimmer than the body
  measured from the vertices each bone moves. The wings are held out of
  the legs and body, the tail and its feathers out of the legs (they
  start inside the hip sphere). The feathers now stay outside the legs
  for most of the walk; the arms themselves still pass close, which only
  an adjustment of the clips can help.
- **The checker, for avatars' shape keys:** a sparse accessor unpacks
  to many times its bytes, as it should, so it no longer counts against
  "no more vertex data than twice the file holds"; sparse data drawn is
  held instead to the budget's own ceiling (`sparseBytes`: 16 MB at
  `3d-low`, 64 MB at `3d`, first guesses). This avatar's 63 shapes over
  33,700 vertices come to 25 MB. And where a 1.0 file names its maker's
  own terms (`otherLicenseUrl`) beside VRM's, the credit links those.
- **The result:** 64,472 triangles, 162 bones, 5 draw calls, 13 MB with
  4,096-pixel pictures: taken at `3d` (a person's budget there is 150,000
  triangles) and drawn on the preview page, textured, arms down, wings and
  tail as made. Not at `3d-low`: its pictures are over 1,024 a side, and
  the hub's own lighter copy fails on its bones (162, over 64: tail,
  feathers and ears have their own) and would drop the VRM parts anyway,
  the known gap below.
- **Known gap:** the hub's lighter copies (`cutdown.ts`) drop VRM's
  extensions, and can't merge away bones; an avatar needs its own lighter
  copy (fewer bones folded into their parents, the VRM parts carried
  across) before Low viewers see it as an avatar.

## As built: phase 1 (e), shared clips (2026-12-12)

Taken before (c), held things and seats, as walking matters more and a
seat will use the sit clips.

- **Where they come from:** the free tier of Quaternius's Universal
  Animation Library (CC0; 45 clips on one Unreal-style skeleton, its rest
  pose a T-pose facing +z). Weighed and not taken: MoCap Online's free
  packs (their licence forbids handing out the raw files, which a hub
  does), VRCMods (no licences, many clips taken from games), Carnegie
  Mellon's motion capture (free to copy and pass on, but raw: kept for
  motions Quaternius hasn't). Quaternius's Ultimate Modular Men and Women
  (CC0, 21 rigged characters, 24 clips on a skeleton of their own, a wave
  among them) are the next source, and candidates for starter avatars.
- **The format:** VRM Animation (`.vrma`, `VRMC_vrm_animation` 1.0),
  VRM's own: clips by VRM's bone names, played on any VRM avatar through
  its normalized bones by pixiv's `three-vrm-animation` 3.6.1 (MIT),
  vendored beside three-vrm the same way (its 20 imports of `three`
  pointed at the hub's copy; 34 KB).
- **`looks/tools/make_vrma.ts`:** a rigged model's clips made `.vrma`
  files: each frame, each bone's world rotation relative to its T-pose,
  undone by its parent's, so no skeleton's own bone axes matter; the
  file's skeleton the mapped bones alone, unrotated at their T-pose
  places, which is what the normalized bones are; the hips' place kept.
  `--pose` prints where the limbs point, to find a T-pose.
- **Six clips** in `looks/clips/` (25–65 KB each, with a README of their
  source): idle, walk, run (the jog), sit_down, sit, stand_up. Served at
  `/web/clips/<name>.vrma` from the viewer's fixed list of files.
- **In the viewers:** an avatar without clips of its own gets them (since
  2026-12-18, each it hasn't of its own: see the last section), made
  for its bones (`sharedClips` in `model_load.js`, each read once for the
  page), played as a model's own are: idle standing, walk and run as its
  wearer moves. The preview page offers them by name, marked as the hub's.
  Sitting waits for seats (c).
- **Tried:** Revali and Seed-san on the preview page and Revali in the 3D
  view: each clip plays, facing the right way, at each one's own size;
  Revali's spring bones (its tail, ears, feathers) sway on top.
- **Arms turned out for wide bodies** (`armSpread`, `spreadArms` in
  `model_load.js`, after the owner saw Revali's hands swing through its
  legs): the clips are a slim human's, so on an avatar wider at the
  thighs, or whose legs bulge forward as a bird's do, the upper arms are
  turned outward on top of each frame of the shared clips (never an
  avatar's own), the forearms half as much again, which lifts the hands
  to the side. How far is found by trying, once at load (under 10 ms):
  the walk and idle played on the avatar at eight moments each, and the
  least turn (0 to 30°, by 2°) at which its hands, fingertips and
  forearms stay out of its legs at every one; the legs capsules as thick
  as nearly all the vertices each bone mostly moves reach, measured as
  bound, and a twelfth of the leg's length more. A first try measuring
  the standing shape alone missed that the hands swing forward, into
  thighs that bulge forward. Revali gets 16° (24° at the hands), clear
  at every step; Seed-san 10°, a relaxed arm.
- **Revali offered on the public hub** (2026-12-12, the owner's copy,
  non-commercial with credit as its terms allow; the cap on offered looks
  raised from 12 to 24 for it). Its map icon by `render_icons.py` with the
  new `--lower` (an avatar's upper arms brought down from its T-pose
  before the picture; and each material's colour picture made the active
  one, which the flat renderer draws), then brightened by hand (a gamma of
  0.5): its own colours are dark browns that the hub's lighting lifts and
  a flat render doesn't.

## As built: phase 1 (c), held things in the hand (2026-12-12)

- **In the 3D view** (`palmOf`, `gripOf`, `inHand` in `space_3d.js`): a
  thing someone holds goes in their avatar's own right hand: its palm
  (between the wrist and the middle finger's first joint, as last drawn),
  the thing placed so its first hand hold (the anchor builders place, in
  its lean frame), or without one the middle of its size, meets it. Looks
  that aren't avatars keep the spot beside the hip worked out from the
  holder's place, as before; a grabber's thing held out in front too.
- **Not yet:** the thing turning with the wrist (it faces the holder's
  way); the left hand; and sitting, which needs the hub as well (who sits
  where), not only the viewer.
- **Tried:** Revali picking up the grabber in the test hub's Workshop:
  in its hand as it turns and walks.

## As built: phase 1 (c), sitting (2026-12-12)

The owner's shape: one may aim at a particular seat of a thing with
several; a seat that can't be moved is sat on by using it, one that can
be carried makes one choose (its panel: Sit or Pick up), until a radial
menu of a thing's interactions; for now a Sit key, or holding the use
key.

- **The hub** (space protocol 1.16): `sit` and `stand`, as ops and as
  `/sit THING [SEAT]` and `/stand`. Sitting is part of where one stands
  (`Standing.seat`: the thing and which of its seats), sent with one's
  presence; `at` is then the seat, at its height, worked out from the
  thing's place and facing and the seat's anchor (x to its right, z
  ahead), facing the way the seat does. Out of reach (1.5 m), one walks
  over first and sits on arriving, as `take` does. The nearest free seat
  where none is named; one person a seat. Not kept: leaving, or a
  restart, stands one up.
- **Up again:** `/stand`; any move (a walk, a step, going through a door,
  a jump: one stands a step ahead of the seat first); a stop (keys let
  go) leaves one sitting. A seat moved, taken away, picked up or thrown
  stands who sat on it (checked after every edit, and each minute); a
  thing someone sits on can't be picked up.
- **The map:** **X** (the new `sit` action in Controls) sits on what one
  stands by, or the nearest seat within 2.5 m, or stands one up; **E** by
  a seat that stays put sits, by one that may be carried opens its panel
  (held, it sits); on the map, a seat that stays put held, right-clicked
  or Enter sits; a thing's panel has Sit, or Stand up.
- **In 3D:** a fixed seat held or right-clicked sits on the seat nearest
  the point pressed. Someone sitting is drawn with their hips at the seat
  (an avatar's hips bone, as it last stood; a look without one, standing
  at its foot) and plays the shared clips: sit down once, then sitting;
  stand up once on getting up in place (not when walking straight off).
- **The Workshop's seats:** the sofa three, the armchair and lounge chair
  one each, at 0.42 m (`examples/workshop-furnish.json`).
- **Tried:** in the test hub, Revali right-clicking the armchair on the
  map walks over and sits; X stands it up in front of the chair, X again
  sits; a unit test for the hub's side.
- **Not yet:** the left hand, a held thing turning with the wrist; mobs
  sitting; a seat's colliders for spring bones (a tail through a chair
  back); moving smoothly between seat and floor (it snaps).

## As built: phase 1 (d), the terms enforced (2026-12-12)

- **One rule** (`termsForbid` in `vrm.ts`): an avatar whose maker's terms
  let only its author (or those they license separately) wear it, or
  don't allow passing it on, is one the hub won't pass on. A model that
  isn't an avatar has no terms in the file and is taken as before (its
  credit and licence are what the admin or uploader says).
- **Where it holds** (`passable` in `looks.ts`): a look offered on `/me`
  (`hubctl look offer`, `look import`), the hub's own look for a slot
  (`look set`), the library (an upload on the web or by hubctl, and a
  variant's file replaced), a board's look (not used, the reason in the
  log, as a look that fails the checker is) and a board's model kept for
  the hub's gallery (refused, as a blocked one is). Each says why: "The
  hub won't pass this on to others: its maker's terms (in the file) let
  only its author wear it."
- **The credit from the terms:** an avatar offered without `--credit`
  gets its own (its name, its authors, its licence and the link to it).
- **On the preview page:** an avatar's terms under its figures (whose,
  its licence, who may wear it, whether it may be passed on, commercial
  use), and where they forbid it, that the hub won't offer it, put it in
  the library or show it as a board's look.
- **Not yet:** a person wearing their own avatar that only they may (no
  way to bring one's own look exists yet; when it does, it's that
  person's alone, never offered). Looks kept before this aren't checked
  again; the public hub's one avatar (Revali: anyone may wear it and
  pass it on, with credit) passes.

## As built: an avatar's lighter copy, for Low (2026-12-12)

The known gap above, closed: the hub's own copy of an avatar for viewers
at Low is an avatar still (`src/cutdown_vrm.ts`, used by `cutdown.ts`).

- **Bones folded to Low's 64:** a bone that nothing moves on its own (not
  the humanoid's, not a spring's, not one an animation names: Revali's
  feathers, Seed-san's robotic arm) gives its vertices to the nearest
  bone above it that stays. A part modelled in another pose than it
  stands in (Seed-san's arm, modelled bent and straightened by its bones)
  has its vertices moved to where its bones held them, so it stands as
  before. Then spring bones, from each chain's root down, those carrying
  the most of the body first, as room allows; only where the humanoid's
  own are too many, its fingers into the hands, tips first. Every skin
  counted together, as the checker counts them.
- **VRM's parts carried across glTF Transform**, which drops what it
  doesn't know: the nodes, materials and pictures they name marked in
  `extras` before, found after, and the parts written back naming where
  they are now (humanoid, expressions, look-at, first person, spring bones
  cut where their bones were folded, colliders, MToon with its pictures
  made KTX2 with the rest, node constraints). The thumbnail isn't kept.
  MToon's outlines are left off at Low: a second drawing of each part,
  and on a simplified surface the outline's shell showed through the
  clothes in dark patches.
- **Pictures held to Low's total** (8 million pixels): where many pictures
  at 1,024 a side would be more, the largest are halved until they aren't
  (Seed-san's 14).
- **The head keeps more** (2026-12-23, the owner's: faces came out lumpy):
  what the head's bones hold (the eyes' and jaw's too, and hair on the
  head) counts for four times its size as triangles are given up, easing
  off down the neck, and a part that is all head keeps up to twice the
  share of the rest. The total is as before, so clothes and limbs give a
  little more. Compared on six avatars, old beside new: astra-lumen's
  visor and Chrome Arm's skull, jaw and mouth no longer torn, Revali
  without the red marks its thinned cheeks showed; at full height the
  bodies look much the same. On Robert, the shirt's hem is a little
  ragged, slivers of neck show through the
  collar and a faint patch on one shoulder.
- **Tried again after a deploy:** the copier has a version; a copy an
  older one failed at, or an avatar's plain copy, is made again the next
  time it's wanted.
- **The results** (on the preview page, beside the originals): Revali
  64,472 triangles to 9,500, 162 bones to 64 (the tail's 8, 13 spring
  chains in all; its tail-tip feathers no longer sway), 5.6 MB, made in
  7 s; Seed-san 45,058 to 13,787 triangles (the simplifier stops where the
  shape would suffer), 128 bones to 64, its MToon, expressions and 3 of 9
  springs, 2.5 MB. Both walk with the shared clips, arms turned out.
- **Not yet:** a 0.x avatar's copy is a plain model still. Simplified
  layered clothing can let the body show through at a bent knee
  (Seed-san, walking).

## Arms turned out, measured on the arms' surface (2026-12-13)

The owner saw Revali's hands still in its legs. The turn was found by
testing points along each arm (wrist, a guessed fingertip, the forearm's
middle), which miss how thick a hand and forearm are, at eight moments
of each clip. Now `armSpread` tests the arms' own surface: a sample of up
to 400 vertices each forearm, hand and finger mostly moves (not what
hangs from the arm, as Revali's feathers: the colliders keep those out),
each placed by its bone, at sixteen moments of the walk and idle; the
points as before only for an avatar whose arms move no vertices. The same
gap to the legs (a twelfth of the leg). Revali 16° to 24°, its hands
clear of its thighs through the walk; Seed-san 10° to 12°.

## Hands on the lap when sitting (2026-12-13)

The owner saw Revali's hands in its legs when sitting: the outward turn
made for walking (above) was applied to every clip, and pushed the hands
to the thighs' sides. Now `armFit` (in `model_load.js`) gives each avatar
both: the turn while standing and walking, and, as it sits, each hand
brought onto the top of its own thigh (over the thigh's line from hip to
knee, kept from either end, and as far above it as the thigh is thick,
measured as for the turn, and a twelfth of the leg more). The whole arm
turns at the shoulder to get there, so the elbow keeps its bend. The
change follows how far into sitting the clips are (`fitArms`, each frame):
none standing, all of it sat, in step through sitting down and standing
up, so nothing jumps. Revali's hands now rest together on its lap; a slim
human's (Seed-san's) on its thighs as before.

## As built: a look's options for its wearer (2026-12-17)

The owner's (2026-12-17): Revali offered in both its colourings, each with
the same body options (builds, bust, fluff, lashes, claws, teeth, tails,
wings), in words that don't say male or female; one file per colouring, as
pictures are most of a file's bytes, so a crowd in one colouring loads it
once, and people make variants of their own on their nodes.

- **In the file:** its own extras, `hubLookOptions`: a list of options,
  each `{ name, choices: [{ label, shapes, show, hide }] }`, the first
  choice its default. A choice sets its shape keys full and shows or hides
  parts; a part some choice shows is hidden but where chosen (an
  alternative tail). Written by `make_vrm.ts` from a description's
  `options`, every shape key and node checked against the model. The
  checker passes extras through untouched, so the viewers hold them to
  their shape (`web/look_options.js` readOptions: at most 16 options of 2
  to 8 choices, names of 1 to 80 characters without control characters,
  16 names a choice).
- **The wearer's choices:** the profile's `look_options` (schema 49), a JSON
  list of choices, one an option in order; sent on `/me/look`'s wear form
  (`options=1,0,2`), checked (whole numbers 0 to 7, at most 16), all
  defaults kept as null; kept when the same look is chosen again without
  options, cleared when another is worn. Sent with the look as `options`
  (space 1.28, `space/defs#look`).
- **Drawn:** `applyOptions` on the model as read, in the 3D view (each
  model's defaults, a person's choices on theirs: a copied mesh has its own
  shape weights and visibility) and on the chooser's stage, which lists
  the options under it once the file is read and redraws as they change;
  the stage's button then sends them ("Keep these choices" for the look
  worn). Shape keys an option doesn't name (expressions) are left alone.
- **Revali 1.5** (`Revali 1.5 VRC Unity Package`'s `Revali1.5.fbx`, newer
  than the `.blend` the first was made from, with the bust, chest fluff,
  second wings and alternative tail): its pictures from the package's two
  sets (the dark one, "dusk"; the white one, "pearl"; the package names
  them Male and Female) at 2048, put on its materials in Blender (the FBX
  brings them in glowing white: glow taken off), exported with the face's
  expressions and the options' shape keys (`blend_to_glb.py` keepKeys),
  and made VRMs with the first Revali's description and 9 options: 10.0 MB
  (dusk) and 11.8 MB (pearl), 65.5k triangles, against the first's 13.1 MB. **Dusk the hub's default look** (the owner's, 2026-12-17: slim, wings, no bust): the default look shows each option's first choice, so Build's choices are Slim, then Standard, in both; the slot and the offer the same file, one download.
- **Not yet:** the hub's lighter copy (`3d-low`) may lose shape keys (parts
  still show and hide); the map's icon is the look as made; options on a
  board's or node's looks are read the same way but untried; the hair
  feathers the VRChat menu shrinks bone by bone, and the dress, harness and
  warmers (other packages), aren't options yet.


## As built: an avatar's own clips with the hub's, and longer clips (2026-12-18)

The owner asked, preparing three Sketchfab people (the Neo Noir Punk
Vigilante, a sci-fi male character, Hero_Unit001), whether a VRM could keep
a walk of its own and still sit as the hub's do. Before this an avatar had
the hub's clips only if it had none of its own, all or nothing; and a clip
of its own on its humanoid bones didn't play at all, since three-vrm sets
each humanoid bone from its normalized one every update.

- **Own clips through the normalized bones** (`normalizedClips` in
  `model_load.js`): each track on a humanoid bone moved to its normalized
  bone, its turns converted (`normalizedTurn`: three-vrm's rig sets raw =
  parent⁻¹ · normalized · parent · rest, so normalized = parent · raw ·
  rest⁻¹ · parent⁻¹), the hips' place too; tracks on other bones (a face's,
  twist bones) stay where they are, which the rig leaves alone. Tested
  (`avatar_clips.test.ts`): a small VRM with bones turned at rest, its clip
  converted and played through three-vrm, puts every bone where the clip
  on the raw bones does, at three moments; unconverted, the rig undoes it.
- **Gaps filled** (`avatarClips`): an avatar's own clips, and the hub's
  for each name it hasn't. The arms are fitted (turned out, hands on the
  lap) only while the hub's play (`sharedArmFit`, `fitArms` weighing what
  is playing). The 3D view and the preview page both; the preview marks
  the hub's.
- **Longer clips:** 256 tracks a clip at both levels, from 64 (`gltf.ts`):
  a humanoid's clip with fingers, eyelids or twist bones moves 65 to 130
  (Mixamo's rig with fingers 66; the Vigilante's idle 98), and a track
  costs a viewer one interpolation a frame. Bones stay held, 64 at Low: its
  copy now folds the bones a clip moves that aren't the humanoid's, least
  of the body first, keeping their tracks (`foldBones`; tested in
  `hub_cuts.test.ts`, where it threw before).
- **`looks/tools/pose_rest.ts`:** a model's rest pose changed in the file,
  for an A- or I-posed model to become a T-posed VRM: named bones turned to
  point along an axis (towards the next joint), each vertex moved where
  that pose puts it, and the inverse bind matrices made again, so its own
  clips (whose keys are each bone's whole turn) play as they did. Blender's
  "apply pose as rest" breaks a model's own clips, which Blender keeps
  relative to the rest. Refuses a model with shape keys (not moved).
  Tested (`pose_rest.test.ts`).
- **`looks/tools/clean_rig.ts`:** a Blender (Rigify) rig cut to the bones
  that move the mesh: every joint that moves no vertex taken out (a
  Rigify export carries hundreds of control and mechanism bones; Robert,
  703, of which 159 move the mesh), each bone left hung from the nearest
  one above it that stays, or from the one a `NODE=BONE` names (the arms
  and legs hang from Rigify's controls, not from its DEF spine, so
  `ORG-spine.003=DEF-spine.003` hangs them on the chest), nothing moved
  at rest. `--bind-pose` makes the rest pose the one the mesh was bound
  in, for a model saved posed (`--z-up` where an export from Blender
  didn't carry its axes onto the part). A clip's tracks on bones taken out
  are dropped and each bone hung anew has its moves baked, from where the
  old skeleton put it at each key (2026-12-19: Duane's hands and feet hung
  from IK controls); where the rest moves (the bind pose, `--hide`), a
  track a clip left out as still is put back, held. `--hide BONE` sizes a
  prop 0 at rest, so it shows only where a clip sizes it (Duane's
  cigarettes and lighter, hidden during the hub's moves). Tested
  (`clean_rig.test.ts`). Bones that move no
  vertex can have empty inverse binds (Astra Lumen's), so a bind pose is
  only taken once they're gone. Its size is the skeleton's (the middle of the
  sizes each joint holds the mesh at), not the part's, which an FBX
  export can leave in centimetres (zero cyber hunter's; tested).
- **`fit_model.ts`, specular-glossiness:** a material in the old
  `KHR_materials_pbrSpecularGlossiness` form, which the hub refuses, is
  made metal-roughness as it's fitted: the diffuse its base colour, not
  metal, roughness one less its glossiness; a specular-glossiness picture
  can't carry over and is said (2026-12-19, the Assassin's).
- **`fit_model.ts --leave-out NODE` and `--leave-out-bone BONE`:** a part
  left out (Cyborg Oni's wings), with the pictures and data only it used;
  or the triangles a bone and those below it mostly move (one thing of
  several in a part: Oni's second sword, stowed on the wings). The bones
  stay; `clean_rig.ts` then takes out those that move nothing. A node with
  no part of its own is a holder: each part beneath it is left out
  (2026-12-19, a Sketchfab export's parts all named "defaultMaterial",
  each hung on one named for the thing: Neon Showcase 1's bottle).
- **Tried** on the preview page: the Vigilante VRM plays its own idle,
  walk, run, jump and talk, and sits as the hub's; its Low copy folds 99
  bones to 64, keeping all five clips. Hero_Unit001, its I-pose made a
  T-pose, plays its own idle and walk and the hub's run and sits; its Low
  copy merges its 79 parts into one draw call.
- **Options** on both (make_vrm's): the Vigilante's shades and neck
  bandana, the Hero's jets and shields, each on or off.
- **A broken download, the maker's FBX instead** (2026-12-19, Duane - Neon
  Demon): Sketchfab's glTF of an animated FBX can bind a bone stretched
  unevenly (his hips 2.3 times wider one way), which glTF players carry
  into every bone: he played as blades, in three.js as in any. Sketchfab's
  "original format" download, through Blender 5.3 (`blender --background`:
  FBX in, glTF out, the clip sampled; the pictures, which the FBX didn't
  link, wired in by the script), played right. Each prop's action came out
  as a clip of the whole skeleton as well: left out.
- **Later, two gaps in the tools** this showed: `fit_model.ts` sizes a
  skinned model by its unskinned mesh, which for Duane was 7.5 times off
  (sized by hand from the preview's drawn height); it should measure the
  mesh as skinned. And an avatar's own sit must lower the hips as the
  hub's does (41% of their standing height, onto the seat); Duane's clip
  kept them at standing height, so a held hips track was added by a
  one-off script. A tool, or the viewer matching a sit to the seat, would
  do it for all.
- **Later, thinning a mesh:** the stages showed models heavy in geometry
  alone: the Sci-fi Pedestal is 94k triangles and 4.8 MB with no
  pictures, nearly all in fine detail round its rim. `fit_model.ts` could
  take a `--simplify RATIO` (meshoptimizer, already among the hub's
  packages, through gltf-transform's simplify) and weld matching
  vertices first; a Low copy of such a model would use it too.

## More shared clips (2026-12-21)

Seven more, the owner's choice of the humanoid sources below: from the
Universal Animation Library, a jump (off, in the air, landing), talking
(standing and seated) and a dance; from Ultimate Modular Men, a wave
(its own bone map, `looks/clips/modular_men.json`). The 3D view plays
them with nothing new sent: a jump as someone rises or falls faster
than stairs take them, talking while their voice speaks, a wave as they
show 👋 and a dance while 🎉 is shown (the wheel's own emoji). Clips for
combat, swimming, driving and crouching are in the library still, for
when something calls for them.

## Animation sources weighed (2026-12-21)

The owner asked for usable animations for humanoids, humanoids with
tails and four-legged creatures. Nothing taken yet; the choices wait
for the owner.

- **Humanoids, usable:** Quaternius's Universal Animation Library (CC0,
  45 free clips; the 6 shared clips come from it, so about 39 more are
  there to take: jumps, crouching, swimming, more sitting, falls);
  Universal Animation Library 2 (CC0, GLB, 130+ clips of which a
  portion is free: combat, parkour, farming, fishing, more locomotion;
  the same "universal humanoid rig", to be confirmed on the files);
  Quaternius's Ultimate Modular Men and Women (CC0, 24 clips, a wave
  among them); Carnegie Mellon's motion capture (free, raw, for motions
  none of these have, a dance say).
- **Humanoids, not usable here:** Mixamo (its files may not be handed
  out, which a hub serving clips does), the Bandai Namco Research
  Motiondataset (CC BY-NC 4.0: gallery only, by the NC rule), AMASS
  (research only), MoCap Online's free packs (no raw files out).
  VRoid's free VRM Animation set: terms unread (its pages refused an
  automatic fetch); the owner to look.
- **Tails:** no clips needed. A tailed avatar walks with the humanoid
  clips through its humanoid bones, and a VRM's tail moves by its own
  spring bones, as the Revali's does; a figure (not VRM) with a tail
  would want a small sway of its own in the view (a spring-damper chain
  on its tail's bones), code rather than files.
- **Four-legged creatures:** there is no shared four-legged skeleton as
  VRM is for people, so each creature brings its own clips, which the
  hub already plays by name (idle, walk, run) for mobs and objects
  (`fit_model.ts --clip`). Candidates: Quaternius's Ultimate Animated
  Animal Pack (CC0, glTF, 12 animals, 12+ clips each: walk, gallop,
  jump, attack, death and more), Farm Animal Pack and Animated Dinosaur
  Pack (CC0, FBX and Blend, made glTF by Blender), Ultimate Monsters (50)
  and Cute Animated Monsters (21) (CC0); Kenney's Cube Pets (CC0, in the
  library). Truebones' Zoo is paid now ($100, royalty free).
