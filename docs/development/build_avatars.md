# Build: avatars, a person's look as a body

Status: noted 2026-12-12 at the owner's request, from reading Resonite's
[Avatar](https://wiki.resonite.com/Avatar) construct and its
[list of avatar bases](https://wiki.resonite.com/Resonite_ready_avatar_bases).
The direction (VRM, below) is the owner's; nothing else is decided and
nothing is built. Hub plan H43.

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

## Phases (each useful alone; none designed yet)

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
   allows.
3. **Bodies in VR.** Head and hand tracking (WebXR) driving the bone map
   by IK, first-person hiding, hand anchors for tools. Much later, with a
   VR view.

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

- **Shape keys from Blender** often come as sparse accessors, which the
  checker refuses (saying how to export again without them, 2026-12-12,
  from Resonite's importing guide); phase 2 makes the checker expand them
  into plain ones as it cleans the model, since expressions are made of
  shape keys.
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
