# The hub's shared clips

What any VRM avatar without clips of its own does as it stands, walks, runs
and sits (H43 step e, `docs/development/build_avatars.md`): VRM Animation
files (`VRMC_vrm_animation` 1.0), served at `/web/clips/<name>.vrma` and
played through each avatar's normalized bones by three-vrm-animation.

| File | From |
|---|---|
| `idle.vrma` | `Idle_Loop` |
| `walk.vrma` | `Walk_Loop` |
| `run.vrma` | `Jog_Fwd_Loop` |
| `sit_down.vrma` | `Sitting_Enter` |
| `sit.vrma` | `Sitting_Idle_Loop` |
| `stand_up.vrma` | `Sitting_Exit` |
| `jump_start.vrma` | `Jump_Start` |
| `jump.vrma` | `Jump_Loop` |
| `jump_land.vrma` | `Jump_Land` |
| `talk.vrma` | `Idle_Talking_Loop` |
| `sit_talk.vrma` | `Sitting_Talking_Loop` |
| `dance.vrma` | `Dance_Loop` |
| `wave.vrma` | `Wave`, from Ultimate Modular Men (below) |

All from the free (Standard) tier of the **Universal Animation Library by
Quaternius**, CC0 1.0 (public domain): its `UAL1_Standard.glb`, the version
without root motion. Made by `looks/tools/make_vrma.ts` with `ual.json`
(the library's bones by VRM's names; its rest pose is a T-pose facing +z):

    node looks/tools/make_vrma.ts UAL1_Standard.glb looks/clips/ual.json looks/clips

The wave is from **Ultimate Modular Men by Quaternius**, CC0 1.0: its
`Casual_2.gltf` made a `.glb` (by glTF Transform, unchanged), its bones
by VRM's names in `modular_men.json` (its rest pose a T-pose):

    node looks/tools/make_vrma.ts Casual_2.glb looks/clips/modular_men.json looks/clips

The 3D view plays them (2026-12-21): a jump off, in the air and landing
as someone rises or falls fast; talking while their voice speaks
(sitting, the seated one); a wave as they show 👋, a dance while 🎉 is
shown.
