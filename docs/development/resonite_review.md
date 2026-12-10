# Resonite: what of its open-source parts fits

Status: started 2026-12-09 at the owner's request, one repository at a
time. Sources: the Resonite wiki and the repositories at
<https://github.com/orgs/Yellow-Dog-Man/repositories>.

## 1. Resonite, against this project

| | Resonite | Here |
|---|---|---|
| Levels | Desktop and VR only (Windows, Linux) | Text to VR, phones included |
| Core | Closed (FrooxEngine); some parts MIT | Open |
| Accounts | Its own cloud accounts; distributed on Steam | AT Protocol identities; no central account |
| The world | One synced data model: **slots** (a scene tree) carrying **components** with fields, every element with an id, edited live | Places, people, types and instances in the hub's live model; records on AT; views draw it at each level |
| Hosting | A session's host (a person, or a **headless** server, from a paid supporter tier) | The hub, boards, people's nodes |
| Roles | Per session: Admin, Builder, Moderator, Guest, Spectator | Sets of people; owners and builders by place (H36) |
| Building | In the world, with tools (the DevTool, the inspector, the material tool); undo; items saved to an inventory | H36: text, map and 3D, drafts and publishing |
| Code | **ProtoFlux**, visual scripting wired in 3D; C# plugins (which split sessions) | WebAssembly programs, approved by whoever runs them |
| Outside data | HTTP, WebSocket and OSC from ProtoFlux; each person allows or blocks each host; no authentication on those connections | Programs' fetches under their manifest and the host's approval |
| Renderer | Unity, now a separate process behind an open IPC layer (Renderite); a replacement being sought | Our own views: the map, three.js, text |
| Asset levels | Not found documented (no per-device versions) | H35: people make each level |

So Resonite goes much further at the top (live, collaborative, everything
editable in VR) and doesn't try the lower levels at all. What we can
take is mostly **ideas and formats**: almost all its repositories are C#
for .NET, and the hub is TypeScript on Node with browser views, so code
can rarely be used as it is.

## 2. The repositories, sorted

About 120, most of them forks of general libraries or the company's own
operations. For each one examined, three questions (the owner's,
2026-12-09): **can we use it as it is; could we, changed; and what does
its design teach us** even if we use none of its code.

**To examine, in this order:**

1. **ResoniteLink**: a WebSocket protocol for outside tools to read and
   write a live world (done, §3).
2. **Resonite.UnitySDK**: building a Resonite world from the Unity
   editor in real time, over ResoniteLink. Against H35's workshop folder.
3. **Renderite**, **Renderite.Unity.Renderer**, **Renderite.Candidates**:
   the engine and renderer split, and their search for a new renderer.
   Against our views and the 3D and VR levels.
4. **Babbelite**: self-hosted live captions and translation. Voice
   reaching people on text, and across languages.
5. **Ssimulacra2.NET** (and SSIMULACRA 2 itself, BSD): a measure of how
   much a picture lost. For H35's preview page and the hub's fill-ins.
6. **Splat.NET**, **Spz.NET**: Gaussian splat formats (world.md's
   backdrops).
7. **OpenLipSync**: lips moving with speech, for avatars.
8. **Msdfgen.NET**: sharp text at any size in 3D, for signs readable in VR.
9. **BasicDockerHeadlessSetup**, **pterodactyl-resonite-simple**: how
   people run their own servers. Against our boards and nodes.
10. **Locale**: their translation files; we have none yet.
11. **Elements.Quantity**: units and quantities.
12. **resonite-oauth-example**, **JSONSchemas**,
    **ResoniteAccountDownloader** (taking your data away), **PrideFlags**
    (CC0 art).

**For reference only:** Resonite.UnityShaders, Elements.Core and Data,
Mikktspace.NET, Compressonator.NET and Crunch.NET (texture compression;
the browser's is KTX2 and Basis), RNNoise.NET (browsers suppress noise
themselves), ApplicationLoopback.NET, ColorLUT, the audio libraries.

**Not relevant:** forks of general libraries (TwitchLib, LiteNetLib, SDL,
brotli, assimp, FFmpeg wrappers and the like), MediaWiki parts, their
websites, and their operations (invoices, Patreon, monitoring).

## 3. ResoniteLink

**What it is.** MIT, in beta (its authors still expect breaking
changes). A person enables it in a session they host, in the game or on
a headless server; it listens on a local port with **no
authentication**. A tool connects over WebSocket and sends JSON:

- read the scene tree (`getSlot`, to any depth), add, update and remove
  slots and components, call their methods;
- import assets: meshes (as JSON or raw buffers), textures, cubemaps,
  audio;
- ask what component types exist and their fields (reflection);
- **batches** of edits, applied in order with no engine update between,
  so nobody sees half an edit;
- **ids the tool chooses** for what it creates (prefixed to avoid
  clashes), so one batch can make something and refer to it at once.

It isn't meant for real-time control, for long-term storage (the JSON
is the running version's, not a file format), or to replace scripting.
There are libraries in Python, Rust, Go, C#, JavaScript and TypeScript,
and **a Blender extension** that sends a scene into Resonite live.

**Does it fit as it is? No.** It is Resonite's data model exposed
directly: slots, components and FrooxEngine's field types. Speaking it
would mean imitating a component engine we don't have, and its open
local port is a model we wouldn't copy.

**What to take from it, into H36 and H35:**

1. **A live link for tools, beside the workshop folder.** The Blender
   extension shows people want it: Blender, or a script, sends edits as
   they happen, not only files when saved. For us it would be **the same
   `build.*` messages** (H36 §2), sent by a tool through the person's
   node, with the person's rights and drafts, never an open port.
2. **Batches:** a `build.batch` applying several edits at once, all or
   none, so a tool (or a kit placed from text) never leaves a place half
   changed.
3. **Ids chosen by the sender** for what a batch creates, so it can make
   a type and place an instance of it in one go; the hub then gives each
   its lasting id (H36 decision 4).
4. **Reflection:** a message listing the kinds and types a builder may
   use, their fields and placement rules, so tools and the text view's
   help can be generated from it, not written twice.
5. **Saying what the link is not:** as they do, the live link edits
   drafts; storage stays the records and the manifest.

**Later, possibly:** a bridge tool that reads a Resonite world through
ResoniteLink and writes glTF and our records, so people can bring what
they built there. Theirs to run, on their own machine, under the
content's licences.

## 4. Resonite.UnitySDK

**What it is.** MIT, in beta. A Unity editor package that sends a scene,
an avatar or a prop into a running Resonite session over ResoniteLink:
once ("send current scene"), or in **realtime mode**, where each change
in the editor appears in Resonite as it's made, so an author can wear an
avatar in VR while still editing it. Aimed largely at people bringing
work over from VRChat. How it works:

- **Bindings, generated.** A generator connects to a running Resonite,
  walks every component type it reports (ResoniteLink's reflection) and
  writes a C# shell for each: its fields, no behaviour. So the SDK never
  needs Resonite's closed engine.
- **Converters** map Unity's components (meshes, lights, colliders,
  audio, particles, text, animators) to those bindings. Each is written
  to **make its target match the current state**, adding, updating or
  removing what it needs, rather than replaying events. One converter can
  suppress another (text claims the mesh renderer it uses).
- **Material converters**, because Resonite has a fixed set of shaders:
  by **exact match** for known shaders (Poiyomi, lilToon, MToon,
  Standard), else by **heuristics**: each converter scores how
  confident it is with an unknown material, and the highest score wins;
  none, and it fails, saying so.
- **Two phases a pass:** work out what the Resonite side should be, then
  collect only the differences and send them as **one batch**. Realtime
  mode listens to Unity's change events and redoes just what changed.
- **Avatars:** the author adds a descriptor and marks the head, hands
  (feet and hips optional), with arrows showing forward and up.
- **What it couldn't convert** is reported by category (material,
  component, asset), each with test scenes that every change must still
  convert.

**As it is? No.** It's a Unity editor package in C# writing Resonite's
component model; few of our authors will use Unity, and Blender is the
tool H35 points to.

**Changed? Not the code, but its knowledge, later.** Its material
converters encode how the common VRChat shaders map to plainer ones.
When the baker translates toon shaders (world.md §7.2), its MIT mappings
are worth reading first.

**What to learn:**

1. **Live editing from an outside tool works, and people want it.** It
   confirms H35 decision 12. The order for us: the workshop folder on
   save first (simple), then a live link for Blender (its change events
   sending `build.*` messages through the person's node).
2. **Reconcile, don't replay.** A tool should make the draft match what
   it has now, not send a stream of events that can be missed or
   reordered. The node's watcher should compare the folder with the
   drafts by hash and send what differs, removing what's gone.
3. **Work out the whole change, then send it as one batch** (with
   ResoniteLink's batches, §3).
4. **Exact matches first, then scored guesses, then a clear failure.** A
   pattern for the baker's imports, and for proposing a kind for an
   imported model (a model with a seat point offered as a `seat`), the
   author confirming.
5. **Generated parts belong to their generator.** The SDK removes what
   its converters made and never touches what the author attached by
   hand. The same rule for H35's fill-ins: what the hub generated it may
   replace freely; what a person made it never alters.
6. **Marking points with arrows** (head, hands, forward, up) is how they
   set an avatar's facts; H36 decision 5's handles, confirmed.
7. **Test content for every conversion,** so a change that breaks one is
   caught: H35's preview page could keep a set of test looks the same
   way.
