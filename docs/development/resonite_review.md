# Resonite: what of its open-source parts fits

Status: done 2026-12-09 at the owner's request, one repository at a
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
| Asset levels | **LOD groups** in the renderer (versions of a model switched by its size on screen, cross-faded, as Unity's are; §8); no per-device or text and flat versions | H35: people make each level |

So Resonite goes much further at the top (live, collaborative, everything
editable in VR) and doesn't try the lower levels at all. What we can
take is mostly **ideas and formats**: almost all its repositories are C#
for .NET, and the hub is TypeScript on Node with browser views, so code
can rarely be used as it is.

## 2. The repositories, sorted

About 120, most of them forks of general libraries or the company's own
operations. For each one examined, three questions (the owner's,
2026-12-09): **can we use it as it is; could we, changed; and what does
its design teach us** even if we use none of its code; and **is something they do categorically better or easier, so that we should change our design to follow it**; and **where should we work with their ecosystem**, its people, content and tools, since many people already make things for it.

**To examine, in this order** (all examined, 2026-12-09; §3 to 16):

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
6. **Drafts as the tools' direct model** (the owner's, 2026-12-10): what
   ResoniteLink gives tools over the whole world, we give over a draft
   only: read it whole, write batches, follow its changes, with no
   check per edit, and everything checked at publish. Drafts live on the
   builder's node by default, where the tools are. See
   [build_building.md](build_building.md) §8.7.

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

## 5. Should we change course? ProtoFlux against WebAssembly

The owner's question (2026-12-09): would we want to switch from
WebAssembly to ProtoFlux?

**What ProtoFlux is.** Resonite's visual scripting: nodes placed and
wired in 3D with a tool, in the world, in VR or on a desktop, working as
soon as they're wired. Packed into an object, a graph travels with it.
It's part of Resonite's closed engine, runs inside its synced data
model, and has no official way to check a person's permissions.

**What it does better.** Scripting with no toolchain: nothing to install,
nothing to compile, built where the thing is and tried at once. People
who would never write code wire up a door that opens or a light that
follows them. For a world built by its visitors, that matters a great
deal, and it's the part of Resonite most worth learning from.

**Why not switch.** ProtoFlux itself isn't available: it's closed and
tied to Resonite's engine. And the two aren't the same kind of thing.
WebAssembly is **where programs run**: sandboxed, metered, the same on
the hub, a node or a browser, with its source published and approved by
whoever runs it (compute.md). ProtoFlux is **a way of writing** them, and
large graphs are hard to read, compare and review, which approval needs.

**What to do instead: keep WebAssembly underneath, add a visual way to
write.** Recommended:

1. **Graphs as data, run by one approved interpreter.** A visual script
   is a graph of nodes from a fixed vocabulary (events, conditions,
   actions on the object's own state and verbs, a few maths and text
   nodes), stored as a small record. One interpreter, itself a
   WebAssembly program, runs any graph; the host approves the
   interpreter once. Since a graph can only do what its nodes allow,
   within the object's limits and metered, **graphs need no approval of
   their own**. A builder could script a seat, a light or a door in a
   place they own and see it work at once. Anything beyond the
   vocabulary (fetching from outside, heavy work) stays a full program,
   approved as now.
2. **Edited at every level:** wired in 3D, as ProtoFlux is; as blocks on
   the map page and on phones (Scratch-style blocks suit small screens
   better than wires); as readable text in the MUD view and for review
   ("when someone sits: set light on"). One graph, three ways to see it,
   as everything else here.
3. **A way up:** a graph can be exported as AssemblyScript to grow into
   a full program, as Scratch users graduate to code.
4. **Drafts as everything else** (H35 decision 12, H36 decision 6):
   wired in a draft, tried by its author, published.

Accepted by the owner on 2026-12-09: [build_building.md](build_building.md)
decision 13.

## 6. Working with their ecosystem: people, content and tools

The owner's question (2026-12-09): many people already make content and
tools for Resonite; where would it be best to work with them?

**Their tools: speak ResoniteLink on a person's node.** The strongest
option, and not costly. Three layers: **ResoniteLink** can do much more
than its tools use (read a whole world, any of hundreds of component
types, call their methods, describe types); **the tools written for it
use a small part**: the community Blender extension (GPL-3.0, on the
Python library) sends an object tree with positions, meshes (with UVs,
normals, tangents, vertex colours) and a default material, and the Unity
SDK adds textures, materials, lights, colliders, audio and avatars, as
well as particles and ProtoFlux; and **a receiver here would take only
the part of what they send that our world can hold.** A
**ResoniteLink-compatible receiver** on the node, on a local port as
theirs is, would turn that into the person's **drafts** (H35 decision
12): the tree and meshes into glTF, materials into glTF's PBR, colliders
into collision shapes, lights and audio as ours, a marked avatar's head
and hands into its anchors. What has nothing to become here (ProtoFlux,
particle systems, Resonite's own components) is refused with a clear
error naming it, as their own converters report what didn't convert.
So the Blender extension would work nearly whole, and the Unity SDK for
models, rooms and avatars but not for its scripting or effects. Then
**Blender, Unity and the Python, JavaScript, Rust and Go libraries
written for Resonite could send to our world as they are**, and an
author keeps one workflow for both. Caveats: ResoniteLink is in beta
and will change, so the receiver says which version it speaks (their
session data carries one) and follows it; the Unity SDK asks about
component types (reflection), which the receiver answers for its
subset only; and it never writes the world directly, only drafts,
published as any draft is. Fits with H35's live link (§3, item 1): the
same receiver, two dialects.

**Extending their tools for what only we have** (the owner's question,
2026-12-09). Our world has things theirs doesn't: H35's levels (an ANSI
version, a map icon, a text description, each marked made or checked),
H36's kinds, types and placement rules, a thing's facts (size, front,
anchors) and a place's named features. Their tools can carry these
without forking them:

- **Our own component types, sent through their pipeline.**
  ResoniteLink names a component by a type string; Resonite would refuse
  ones it doesn't know, but our receiver accepts its own, in their own
  namespace (`Nexus.Seat`, `Nexus.LevelVersion`, `Nexus.Anchor`…). A
  tool sending to Resonite leaves them out; sending to us, it includes
  them.
- **Unity: an add-on package, not a fork.** The SDK finds converters
  and binding shells by itself (§4), so a separate package of ours adds
  components an author attaches in Unity (this mesh is the `3d-light`
  version, this is a seat with these anchor points, this text is the
  description) and their converters, without touching the SDK, and
  keeps working as it updates. Their README welcomes both add-ons and
  forks.
- **Blender: our own add-on.** The community extension is small and
  GPL; rather than fork it, our add-on speaks our own protocol (the
  live link, H35) with these extras built in, and ResoniteLink as well,
  so one add-on sends to either world. GPL code we reuse keeps our
  add-on GPL, which suits a tool.
- **Upstream where it helps everyone.** Anything useful in Resonite too
  (exporting several levels of detail, marking anchors) is offered back
  to their projects as pull requests rather than kept in ours.

Later, after the receiver itself.

**Their content.** Much of what people wear and build in Resonite
started as Unity projects, FBX or VRM, which the baker's imports
already plan for (world.md §7.1); the Unity SDK's material mappings
help there (§4). What lives only inside Resonite (its saved items and
worlds) is in its own formats, not documented in what we've read;
getting it out would go through ResoniteLink (§3, "later"). Licences
come with the content, and some (VN3) restrict platforms, which the
baker already checks.

**Their world, from inside.** ProtoFlux can make HTTP and WebSocket
calls but can't read JSON. A few **plain endpoints on the hub** (a
place's people, its recent chat, a board's status, as plain text or one
value at a time) would let Resonite builders make a window onto our
world inside theirs: a sign showing who's in the lounge, a portal
object. Cheap, and it brings their people to us; later.

**Their accounts.** Resonite is adding OAuth (under construction;
credentials given by hand to chosen applications). Later, someone could
link their Resonite account to show a checked Resonite name on their
profile, as an opt-in outside service, off by default.

**A live bridge,** a hub place joined to a Resonite session (a headless
host with ResoniteLink, people on each side shown on the other), is
possible in principle but large, needs a paid headless host, and its
terms would need checking: much later, if at all.

**Recommended order:** the ResoniteLink-compatible receiver with H35's
workshop and live link; the plain endpoints; the account link; the
bridge last.

## 7. Taken into the designs

- **H35 decision 13** ([build_asset_levels.md](build_asset_levels.md)):
  the live link on a person's node, speaking our `build.*` messages and
  ResoniteLink's subset; later, our extensions to their tools (§3, 4, 6).
- **Noted for H35** (§8): an LOD group arriving through the live link is offered as hand-made `3d-*` versions for the author to confirm.
- **H39** ([build_languages.md](build_languages.md)): the hub's words in other languages, in Locale's format (§14).
- **H38** ([build_easy_setup.md](build_easy_setup.md)): a node in one download, and schemas for config files (§13).
- **H37** ([build_voice.md](build_voice.md)): voice at every level, with Babbelite's protocol for transcription (§9).
- **H36 decision 13** ([build_building.md](build_building.md)): visual
  scripts as graphs run by one approved interpreter (§5); and
  `build.batch` and `build.kinds` from ResoniteLink's batches and
  reflection (§3).

## 8. Renderite, its Unity renderer, and the search for a new one

**What it is.** MIT. Resonite's engine (FrooxEngine, on .NET 10) runs in
one process and Unity draws in another; they talk through shared memory
and messages, which Renderite defines. Each frame the renderer says it's
ready (with the input it read, its performance, and results such as
finished reflection probes), and the engine sends what changed: moved
transforms, meshes, skinned meshes and blend shapes, lights, cameras,
reflection probes, billboards, trails, **Gaussian splats** and **LOD
groups** (versions of a model switched by its size on screen,
cross-faded), and assets as they load. The renderer side is kept "as
light as possible" and language-neutral, so it can be replaced.
**Renderite.Candidates** is their open search for that replacement:
requirements (open source and permissively licensed, Vulkan, clustered
forward lighting, OpenXR, single-pass stereo, foveation; Windows, and
**Android and Quest required on the roadmap**), and candidates written
up against them: Bevy, Godot, Stride, the Forge, Ogre-Next, and
Renderide, a community renderer in Rust that speaks Renderite.

**As it is, or changed? No.** It's a native, same-machine split in C#
for a desktop engine; our views run in browsers over the network.

**What to learn:**

1. **The same principle as ours, confirmed:** one model, and whatever
   draws it kept separate and replaceable. Their line runs between two
   processes; ours between the hub and every view (the map, 3D, text,
   the door), over the live stream. Their rule is worth adopting
   explicitly: **keep views thin**, so a new one is easy to write.
2. **Treat the live stream as a published view protocol.** Renderide
   shows that an open, documented boundary brings renderers from
   outside. Ours is already versioned (H33); documenting it as the way
   to write a view invites others' clients: a native VR client, a Godot
   or Bevy one, a terminal one.
3. **Views report how they're doing.** Their renderer sends its
   performance every frame; ours could send a struggling frame rate so
   the hub (or the view itself) drops a level (H35 decision 9).
4. **A ready evaluation for a native client, if we ever want one.** For
   3D Full or a headset app outside the browser, their requirements and
   candidate write-ups are free research. Of their candidates, Bevy
   stands out for us since it also builds for the web (WebGPU and
   WebGL2), though it has no VR built in; Godot is the other to read.
   For now the browser (three.js, WebXR on phones and standalone
   headsets) stays our path: it's what reaches every level.

**Should we change course? No.** Browser-first is what lets us reach
phones and text; a native engine would trade that away. The thing to
watch is WebGPU in the browser, for 3D Standard and Full there.

**Their ecosystem:**

- **LOD groups map onto H35's levels.** Content arriving through the
  live link (H35 decision 13) with an LOD group could offer its versions
  as `3d-full`, `3d-standard` and `3d-light`, each `made: hand`, for the
  author to confirm, rather than the hub generating them.
- **They're heading for Quest and Android,** so their creators will be
  making lighter versions too: the same work H35 asks for, and a reason
  their content and ours may meet in the middle.
- **Gaussian splats** are in their renderer, which raises the Splat.NET
  and Spz items (§2, item 6).

## 9. Babbelite

**What it is.** MIT, C# on .NET, last changed 2026-05. A service anyone
can run themselves for **live captions and translation**, made for
Resonite but meant for anyone ("raise the bar of accessibility across
the industry"). Why self-hosted: speech-to-text services charge by the
minute, so offering them would mean a paywall, and they believe
accessibility shouldn't be behind one.

- **A WebSocket server** with a small JSON protocol. A client opens a
  **session per voice**, pushes that voice's audio into it, and gets
  back **updates**: text that is partial at first and firms up, then a
  final chunk for each stretch of speech, each with a **confidence**
  and the **detected language**. A separate message translates a piece
  of text from one language to another.
- **Transcription:** Whisper, run locally (whisper.net), with Silero's
  voice-activity detection cutting the audio into stretches of speech.
- **Translation:** LibreTranslate (which can be self-hosted too) or DeepL
  (a paid outside service).
- **Found on the local network** by a UDP broadcast; no authentication
  that we saw, so it's meant for a trusted network.

**As it is? Possibly, as a separate service.** It's self-contained,
speaks plain WebSocket and JSON, and its licence allows it. A node could
run it beside itself, bound to the machine only (the broadcast off),
and talk to it; nothing in it is tied to Resonite. It needs .NET (or
its Docker image), which our nodes don't otherwise use.

**Changed?** Only around the edges: bound to localhost, or behind our
own authentication, if it ever ran anywhere but the person's own
machine.

**What to learn, and where it fits here.** It fits us better than it
fits Resonite, because our world has **text levels**: captions are how
people on the MUD view, the door and the chat page follow a voice
conversation, the bridge world.md §3 asks for ("Voice is positioned for
3D viewers. Transcribing it for text callers makes a record, so it
needs the speakers' consent.").

1. **Caption on the speaker's side.** The speaker's own node (or their
   browser, with Whisper in WebAssembly) transcribes **their own
   voice**, and the hub passes the text on like chat. Consent is then
   simple: you turn on captions for yourself. The cost is the
   speaker's own machine, not the hub's, which keeps it free in the
   way Babbelite wants, and matches nodes giving their compute.
2. **Listener-side captions too,** for people who can't hear: their own
   node or browser captions what they hear, shown only to them and not
   kept. Whether that needs the speakers' consent, since nothing is
   recorded, is the owner's decision.
3. **Its protocol's shape is right:** a session per voice; partial text
   that firms up, shown in place; confidence, so doubtful words can be
   shown as doubtful; the language detected. Ours should look the same,
   and could simply **be** Babbelite's, so a Babbelite server someone
   already runs could serve our clients.
4. **Translation as an option:** LibreTranslate self-hosted by a node or
   hub; DeepL only as an opt-in outside service, off by default.
5. **The other direction,** for completeness: people typing could be
   heard as speech by those in 3D and VR (text to speech in the
   listener's browser). Not Babbelite's, but the same bridge.

**Should we change course?** No; voice isn't built here yet (hub.md
plans an SFU). It should be designed with captions from the start.

**Their ecosystem:** speaking Babbelite's protocol means one captioning
server can serve people in both worlds.

**The owner's direction** (2026-12-09): not only captions. Everything
said aloud is printed in the text views as dialogue, text users choosing
text, audio or both; and what text users type is spoken by their
figure, in a voice that's part of their look. Transcribed by default,
with notice. Drafted as [build_voice.md](build_voice.md) (H37).

## 10. Splat.NET and Spz.NET

**What they are.** Gaussian splats are a way of capturing a real place
from photos or video: millions of soft coloured blobs, photographic to
look at, heavy to download, and not geometry (nothing to collide with,
hard to edit). world.md §7.1 lists them for backdrops only.
**Splat.NET** (MIT, C#, 2026-10) reads the common splat files: PLY, SPZ
(Niantic's compressed form), SOG (PlayCanvas's) and splats in GLB. Its
readers are ported from PlayCanvas's own (MIT, JavaScript), by way of a
Unity project. **Spz.NET** (MIT, C#) was a pure C# SPZ reader and
writer, now **deprecated**: Niantic's format changes too fast to keep up
with, so they'll bind Niantic's own library instead. Resonite's renderer
draws splats (§8).

**As it is, or changed? No:** C#. The code they started from is
JavaScript, though: for us, **PlayCanvas's readers and tools** on the
hub and node (checking and converting splat files), and a splat renderer
for three.js in the 3D view. Both MIT; which renderer is for when splats
are built, checked then.

**What to learn:**

1. **Don't write our own decoders.** Spz.NET is the warning: a
   fast-moving format outran a careful reimplementation. Take files in
   the common formats, convert them on intake with the maintained tools,
   and keep **one** form ourselves. glTF is gaining a standard extension
   for splats, which would fit our glTF-everywhere rule; watch it.
2. **Splats in H35's terms:** a splat is a `3d-*` look for a room's
   backdrop. Lighter levels come from **pruning** (fewer, larger blobs,
   less colour detail), which works within the family, so it's one of
   the things the hub may fill (H35 decision 10). The map and text levels
   need their own: a picture or panorama for the map, a description for
   text, made by the author.
3. **The facts stay separate from the look** (H35 decision 4): a splat
   has no floor or walls, so the room's own size, floor and collision do
   that job, as they do now. A splat backdrop never changes where people
   can walk.
4. **Scans can capture what shouldn't be published:** someone's home,
   faces, a licence plate. A splat look needs its licence and, for
   private places or people in it, the same care as a photo; rated and
   reported like any look.

**Change course? No.** **Their ecosystem:** splats people bring to
Resonite are the same standard files, so the same intake reads them.

## 11. OpenLipSync

**What it is.** Apache-2.0, **experimental**; Yellow Dog Man's fork
(2026-01) of KyuubiYoru's project (2026-02). It turns live speech into
mouth shapes: a small neural network (a temporal convolutional network,
run with ONNX Runtime) reads 16 kHz audio as a mel spectrogram and
predicts, frame by frame, which of **15 visemes** the mouth should make:
silence, PP, FF, TH, DD, kk, CH, SS, nn, RR, aa, E, ih, oh, ou. That is
the set of Meta's closed OVR LipSync, which it imitates through a
matching interface (and an emulator of Resonite's own viseme analyser),
so it can replace it without changing avatars. Trained on LibriSpeech
(CC BY 4.0; English), aligned with the Montreal Forced Aligner; trained
models are released (0.2.0, 2025-09).

**As it is?** The model, possibly: it's an ONNX file, which ONNX Runtime
runs in browsers too (bundled, never from a CDN). The C# inference
around it (resampling, the spectrogram, smoothing) would be ported to
JavaScript; small. Being experimental and English-trained, it's one
option among others, not settled.

**What to learn, for H37:**

1. **Visemes are named states** (world.md §6.3), so each level shows
   speech its own way: in 3D, blend shapes on the face; on the map, a
   sprite's talking frames; in text, nothing, or "Ana is speaking". The
   hub only needs to carry which viseme, not how it looks.
2. **Work them out once, on the speaker's side,** and send them beside
   the voice: a few bytes a frame, so every listener's figure moves the
   same and no listener runs a model. A listener without them falls
   back to the voice's loudness (an open-and-shut mouth).
3. **Spoken text needs no model.** A speech engine such as Piper knows
   each phoneme and its time as it speaks, so typed lines spoken by a
   figure (H37 decision 7) get exact visemes from a phoneme-to-viseme
   table, like the one this project trains with.
4. **Support both viseme sets.** VRM faces have five mouth shapes (aa,
   ih, ou, ee, oh); avatars made for VRChat and Resonite carry OVR's 15
   (`vrc.v_aa`…). Mapping 15 to 5 is a table; carrying 15 means imported
   avatars keep their full mouths. This joins world.md §7.2's list of
   what the baker translates.

**Change course? No.** **Their ecosystem:** avatars from Resonite and
VRChat already have OVR's 15 viseme shapes, so supporting that set means
they talk properly here.

## 12. Msdfgen.NET

**What it is.** MIT, a thin .NET wrapper (P/Invoke, prebuilt for
Windows and Linux) around their fork of **msdfgen** (MIT, Viktor
Chlumský's library, by way of a community fork), last changed 2025-11.
msdfgen makes **multi-channel signed distance fields**: each glyph of a
font stored as a small picture of distances to its edges, from which a
shader draws the letter **sharp at any size, distance or angle**, with
crisp corners, from one small atlas per font. It's how engines keep text
readable in VR.

**As it is? No:** a native library wrapped for .NET. **Changed?** Not
needed: msdfgen and its atlas generator are command-line tools we could
run ahead of time (at build, or on the hub when a font arrives), and
three.js can draw MSDF text with a small shader, so the 3D view keeps its
rule of no workers and no WebAssembly.

**What to learn:**

1. **Canvas text won't do for VR.** Our 3D view draws labels as canvas
   textures (`label()` in `space_3d.js`): fine on a screen at a
   distance, blurred up close and shimmering far away, which is exactly
   what H35 decision 3 warns of for VR ("text and close-up surfaces
   readable from up close"). Signs (H36's `sign` kind), name tags, chat
   bubbles and in-world panels (settings_ui.md §9) should be MSDF text
   when VR comes.
2. **Atlases made ahead of time** for the hub's fonts, served as
   assets; a font is then one more file in a manifest, with its licence
   (most free fonts are SIL OFL). Fonts with very many glyphs (Chinese,
   Japanese) don't fit one atlas, and need glyphs generated as they're
   used: later, and the one place runtime generation would be needed.
3. **ANSI is different:** CP437 is a pixel font of 256 glyphs, and
   ANSI art wants its pixels. A texture with nearest-neighbour filtering
   (and mipmaps for distance) keeps that look more faithfully than
   distance fields; MSDF is for smooth fonts.

**Change course? No,** but adopt MSDF for text in 3D when signs and VR
arrive. **Their ecosystem:** nothing particular.

## 13. Running your own server: BasicDockerHeadlessSetup and pterodactyl-resonite-simple

**What they are.** MIT, both small. Resonite's own server (a "headless",
§1) run in Docker:

- **BasicDockerHeadlessSetup** (2026-03): one Compose file using a
  community-made image, one config file (a world to start, who may
  join), a logs folder. Its stated goals: **keep it simple, keep it
  stable, no additional software, no additional credentials**, a "try
  this", not a production setup. It needs a **Steam username and
  password** (they advise a separate Steam account) and a **code from
  their bot that only paying supporters get**, both in an `.env` file.
- **pterodactyl-resonite-simple** (2026-02): the same for
  **Pterodactyl and Pelican**, the web panels game-server hosts run, as
  an "egg" (a panel's recipe: image, install script, settings, start
  and stop commands), with its image rebuilt and published every week
  so it picks up updates.
- The headless config carries a **JSON Schema** (`$schema`), so editors
  check it and suggest its fields.

**As it is, or changed? No:** they run Resonite.

**Against ours.** A board runs from the fork's Compose file beside its
tunnel agent (docs/admin/joining_a_hub.md), built locally; a hub is set
up by hand; **a node has no packaged setup at all** (the program and
`frpc`, started by hand).

**What to learn:**

1. **A "try this" setup for each, with the same four goals.** Above all
   for nodes, which are meant for ordinary people's own machines, where
   Docker is a hurdle: a node should start with one download and one
   command (or a double-click on Windows), and a board with one Compose
   file. A production guide can come separately.
2. **Publish JSON Schemas for our config files** (`hub.json`,
   `node.json`, the fork's hub settings), as we do lexicons for records,
   so editors check them and suggest fields. Cheap, and it would catch
   mistakes before a restart does.
3. **Published images, rebuilt on a schedule,** so a sysop pulls rather
   than builds, and gets fixes. A public image is an outward-facing step,
   for the owner to approve.
4. **Eggs for the panels.** Plenty of people rent game servers through
   Pterodactyl or Pelican; an egg for a board and one for a node would
   let them run ours from the same panel. Later, cheap.
5. **What not to copy:** an account password in a config file, and a
   paid tier to run a server at all. Ours use scoped tokens and app
   passwords, and anyone can run a board or node; keep it that way.

**Change course? No;** we're already the more open of the two here.
**Their ecosystem:** people hosting Resonite headlesses on Pterodactyl
panels could host boards and nodes on the same panels, through eggs.

## 14. Locale

**What it is.** MIT, active (2026-12-09). The text of Resonite's own
interface in 26 languages (Toki Pona among them), about 3,400 strings,
translated by the community through pull requests:

- **One JSON file per language:** its code, **its translators credited
  by name**, and each string by key. English is the source; **a missing
  key falls back to English**, so a half-done language still works.
- **ICU MessageFormat** (Unicode's standard) for every string, so
  plurals, choices and the order of parts follow each language's
  grammar: `Saving {n, plural, one {# item} other {# items}}...`.
- **Checked and counted by CI:** each file validated on every change, a
  completeness figure per language in the README, and a list of missing
  keys per language, all generated.
- **Rules for translators:** no purely machine-made translations
  (machine drafts, corrected, are fine); don't translate features not yet
  merged; don't change keys, report them; coordinate each language in an
  issue, since the team can't judge conflicts in languages it doesn't
  speak; **test in context**: drop the file into the program, which
  reloads it live.
- Store and marketing text kept apart, and not counted.

**As it is?** Their strings, no. **Their format and process, yes,** as
they are: ICU MessageFormat has maintained JavaScript libraries, and
Node and browsers already know every language's plural rules (`Intl`),
so it costs little.

**What to learn:**

1. **Take strings out of the code early.** Ours are written into the
   pages and programs, in English. Each page added makes moving them
   later dearer; doing it now, with one file per language and English as
   the source, is cheap.
2. **ICU MessageFormat answers an open question** of settings_ui.md
   §11, "how sentences read in other languages, where the parts come in
   another order".
3. **The same machinery:** fall back to English; validate in a test;
   generate completeness and missing-key lists; credit translators in
   each file, as we credit art.
4. **Choosing a language:** from the browser's own setting by default,
   changeable on `/me`; and a way to load a language file being worked on,
   to test it in context.
5. **The text levels have a limit:** the door and the MUD view draw in
   a terminal, and ANSI art is CP437, which has no letters for most of
   the world's languages. Translated interface text there needs UTF-8
   terminals; for others it stays English. Worth saying plainly when
   languages come.
6. **Interface and content are separate:** this is for the hub's own
   words. What people write (descriptions, chat, spoken lines) is
   translated on request, H37 decision 9.

**Change course? No.** **Their ecosystem:** nothing to share directly,
but their rules for translators are a good starting point for ours.

## 15. Elements.Quantity

**What it is.** MIT, C#, no dependencies (2026-08). Physical quantities
as types (distance, angle, time, mass, temperature, velocity,
acceleration, pressure, torque, voltage and more), **stored in SI units**
and **parsed and formatted** in any unit, grouped (metric, imperial,
astronomical…), compound forms included ("1 m 20 cm"). With it, a
**compiler check that flags a quantity turned into text without its
unit**, so no bare number reaches a person.

**As it is? No:** C#. **Changed? Not needed:** browsers and Node already
format units (`Intl.NumberFormat` with `style: 'unit'`: metres, feet,
degrees, km/h, °C, °F…), and the parsing we need is small.

**What to learn:**

1. **Store one unit, show the person's.** We already store metres,
   degrees and seconds (H35 decision 4), which is right. Shown, though,
   they should follow the person: metric or imperial, from their
   language and region by default (H39), changeable on `/me`. The
   altimeter, sizes in building replies, a weather display's °C and
   km/h.
2. **Read units people type.** Building in text (H36) will take sizes and
   distances: `/dig north Garden 30 ft by 20 ft`, `/move chair 2 feet
   west`. A number with no unit is in the person's own units.
3. **Never a bare number.** One formatting helper, used everywhere a
   quantity is shown, with a test that fails on raw numbers in the
   interface's strings; with H39's MessageFormat, a quantity is a
   placeholder formatted with its unit.
4. **Value types keep fixed units** (build_value_types.md: `weather` in
   °C and km/h), and views convert them for each reader; `counter`'s
   free-text unit stays as it is, since it names what's counted.

**Change course? No.** **Their ecosystem:** nothing particular.

## 16. The last four, and SSIMULACRA 2

**resonite-oauth-example** (GPL-3.0, 2026-04). A small Express app
signing someone in with Resonite's OAuth (scopes `profile` and
`offline_access`) and showing their profile. Their OAuth is "under
construction", with credentials given by hand to chosen applications.
Nothing to take now; it's what §6's later, opt-in account link would
use.

**JSONSchemas** (2024-11). The schemas for their server's and client's
config files, **generated from their source** by a small generator; they
take no pull requests to the schemas, only to the code they come from.
The lesson sharpens H38 decision 5: **generate a schema from the
program's own definition of its config wherever we can**, rather than
keep two by hand; where we can't, the agreement test catches drift.

**ResoniteAccountDownloader** (2026-12). A desktop app that downloads
everything in someone's Resonite account (inventory, worlds, files,
their groups') to their own disk, in a form other programs can read,
because "as a part of a user's data rights they have the right to a copy
of the data". A fork of a community tool for an older platform, kept
deliberately narrow. **For us:** much of a person's data is already
theirs by design (their records live in their own AT account, their
files on their board or node). What the **hub itself** holds about them
(settings, choices on `/me`, group memberships, their node's details,
recent chat and lines, logs for three months) is small, and a
**"download what this hub holds about you"** button on `/me` would be
cheap: a ZIP of JSON. It also fits the privacy notice. Worth a small
plan item.

**PrideFlags** (CC0, 2026-06). 41 pride flags as SVG and PNG (128 and
1024), made for profiles and name badges, CC0 so anyone may use them,
"not just another company that turns out a logo rainbow for a month".
**Usable as they are:** a set of badges people can choose on `/me` and
wear on their name tags in the map and 3D, from the hub's own looks.
At the text levels a flag's stripes are easy in ANSI half-blocks, so
each could have an ANSI version made by hand (H35 decision 1). Small,
and welcoming.

**Ssimulacra2.NET and Verify.ssimulacra2** (MIT, 2025-07). A .NET wrapper
for SSIMULACRA 2 (BSD), a measure of how much a picture lost by
compression or resizing, scored as a person would see it; and its use
as an image comparer in tests. **For us:** H35's preview page can score
each lower level of a look against the one above it and flag one that
lost too much ("the face lost detail at 3D Light", as world.md §7.2
puts it), and check the hub's own fill-ins the same way. Run as a tool
on the hub or node (the C++ original, or a port), not in browsers.
Also useful in our own tests: comparing a rendered view with a
reference picture by eye-like closeness, not exact pixels.

## 17. For reference only

Read in passing; nothing to take now, and why:

- **Resonite.UnityShaders:** their shaders, "for reference only". Our
  look comes from the hub's style (world.md §8), not their shaders.
- **Elements.Core, Elements.Data:** their engine's maths and
  collections, in C#.
- **Mikktspace.NET:** tangents for normal maps. glTF expects MikkTSpace
  tangents; our tools (Blender's export, gltf-transform) already make
  them.
- **Compressonator.NET, Crunch.NET:** texture compression for desktop
  formats. Browsers want KTX2 with Basis, which gltf-transform makes.
- **RNNoise.NET:** noise suppression. Browsers do their own; a node
  transcribing voice (H37) might use RNNoise before Whisper.
- **ApplicationLoopback.NET:** capturing one Windows program's sound,
  or everything but it. An idea for later: sharing a program's sound
  (music, a game) into a place from one's node.
- **ColorLUT:** reading colour look-up tables. An idea for the hub's
  style (world.md §8): a place's colour grading as a LUT, the palette
  mapping that ties mismatched assets together.
- **The audio libraries** (Ogg Vorbis, Opus, SoundPipe, SteamAudio),
  **the rest of the forks**, their websites and their operations: not
  relevant.

## 18. Summary

**Taken into the designs:** the live link speaking ResoniteLink, and
later extensions to their tools (H35 decision 13); visual scripts run by
one approved interpreter, `build.batch` and `build.kinds` (H36 decision
13); voice at every level with Babbelite's protocol and lip sync (H37);
easy setups and config schemas (H38); the hub's words in other
languages, with units in each person's (H39, H36 decision 12f).

**Planned since:** the "download what this hub holds about you" button
(H40) and pride badges (H41), §16.

**Proposed, not yet planned:** SSIMULACRA 2 on
the preview page (§16); MSDF text in 3D when signs and VR come (§12);
the live stream documented as a protocol for views (§8); plain
endpoints for Resonite builders (§6); splats through maintained tools
(§10).

**What Resonite does better, and we learned from:** building and
scripting inside the world with no toolchain (ProtoFlux, §5); outside
tools editing a live world (§3, 4); a renderer kept thin and replaceable
(§8); captions as a free, self-hosted service (§9); simple "try this"
setups (§13); translation by the community (§14).

**What we do that they don't:** every level from text to VR, phones
and browsers included; open identity (AT Protocol) instead of their
accounts and Steam; anyone may run a board or node, with no paid tier;
programs sandboxed and approved by whoever runs them.

**No change of course** came out of it: the review added to the
designs rather than replacing any of them.

## 19. Resonite at the high end: what it supports and recommends

Asked by the owner (2026-12-10), to check H35's budgets for the top 3D
levels. Sources: the wiki's Optimization guidelines, Dynamic texture and
mesh loading, Culling, Slot count, Texture2D and Avatar creation pages,
and Renderite.Candidates' requirements. **The wiki gives guidance, almost
no numbers:** no triangle budgets, avatar ranks, world size or precision
limits, audio or video limits, or per-device budgets are documented;
they point to measuring in the engine instead.

**What it does say:**

- **Textures:** a 2048 texture "will usually be enough" for an avatar;
  larger for noisy normal maps, very large meshes and atlases; any size a
  multiple of 4. **Block compression almost always**, by default on
  import (not for pixel art). Keep video memory as low as reasonable.
  Smaller texture **variants** exist (a "maximum texture size" setting),
  but how they're made isn't documented.
- **Meshes:** more than **1,000 mesh renderers in view** degrades
  performance; skinned meshes aren't instanced. **Blend shapes are
  costly:** any non-zero one recomputes every vertex of its mesh each
  frame, and spawning processes them all; split dense ones (faces) off.
  Object count alone doesn't matter until it's tens of thousands.
- **Lights:** cost grows with pixels lit; **shadows are much dearer**, a
  point light's six times over. Realtime reflection probes cost about six
  cameras; baked ones are cheap. Mirrors cost two more passes, so make
  them opt-in for each viewer.
- **Their new renderer must have:** level-of-detail switching by size on
  screen, block-compressed textures (BCn on desktop, ETC and ASTC on
  phones), mipmaps loaded progressively, 4K video; Quest and Android on
  the roadmap; GPUs from the last ten years.

**Against H35 decision 8** (our starting budgets; the additions below taken into it by the owner, 2026-12-10):

- **Textures fit:** 1024 for 3D Light, 2048 for Standard (their "usually
  enough" for an avatar), 4096 for Full (their atlases and large
  surfaces). **Block compression** is our KTX2 with Basis, which turns
  into BCn on desktops and ETC or ASTC on phones; worth requiring for
  the 3D levels.
- **Worth adding to the budgets**, each the admin's setting:
  **blend shapes** (count, and the vertices of meshes that have them) for
  people and mobs; **meshes drawn per place** (their 1,000 is a ceiling
  for desktops; far fewer for phones); **lights with shadows** per place
  (none at 3D Light, as now; a few at Full); and **mirrors and realtime
  reflections** as each viewer's own choice, never forced.
- **World size:** they say nothing; our places are rooms (30 by 20 m by
  default, ceilings to 200 m), far inside where floating point causes
  trouble. Large outdoor places, if they come, would need the world
  moved around the viewer instead (origin shifting).
- **Measuring, as they advise:** the 3D view's frame rate corner already
  exists; H35's preview page could add draw calls, triangles and texture
  memory for each look at each level.

## 20. Where each lesson lives now

Moved into the designs that own them (2026-12-10), so none lives only
here:

| Lesson | Where |
|---|---|
| The live link, ResoniteLink's subset, extending their tools (§3, 4, 6) | H35 decision 13 |
| Reconcile, don't replay; generated parts are the hub's; LOD groups as hand-made levels; SSIMULACRA 2, measures and test looks on the preview page; exact, scored, then failing imports; the Unity SDK's shader mappings (§4, 8, 16, 19) | H35 §5, Later |
| Budget additions: blend shapes, meshes and shadowed lights a place, compressed textures, mirrors by choice (§19) | H35 decision 8 |
| Visual scripts; `build.batch`, `build.kinds` (§3, 5) | H36 decision 13, §2 |
| Voice at every level, Babbelite's protocol, lip sync and both viseme sets (§9, 11) | H37 |
| Easy setups, eggs, published images; schemas generated from the code (§13, 16) | H38 |
| Translation in Locale's format; units (§14, 15) | H39 |
| A copy of what the hub holds (§16) | H40 |
| Pride flags as badges (§16) | H41 |
| MSDF text; thin views; views reporting how they cope; the live stream as a published protocol; a native client's research; splats through maintained tools (§8, 10, 12) | build_3d_view.md §4 |
| Large places: what to send each viewer (§8 via Vircadia) | build_places.md §8 |
| Plain endpoints for Resonite builders; linking a Resonite account; a bridge from Resonite worlds; sharing a program's sound; colour grading as a LUT (§3, 6, 16, 17) | hub_development_plan.md, "Ideas from the reviews" |
| Moderation: their commands' words, roles, steps short of a ban, who may ban (§21) | H48 |

## 21. Moderation: their servers' commands and roles

Looked at 2026-12-18 at the owner's request, for lessons, and for
command names to share so that people moving between the two find the
same words. Sources: the wiki's
[headless commands](https://wiki.resonite.com/Headless_server_software/Commands),
[configuration file](https://wiki.resonite.com/Headless_server_software/Configuration_file),
[Moderation](https://wiki.resonite.com/Moderation),
[Permission System](https://wiki.resonite.com/Permission_System) (a stub),
[UserRestrictionsSettings](https://wiki.resonite.com/Component:UserRestrictionsSettings)
and [SessionAccessLevel](https://wiki.resonite.com/Type:SessionAccessLevel);
the issues tracker (Yellow-Dog-Man/Resonite-Issues).

**The headless's console**, on the world it is focused on (`worlds`,
`focus ID`), names in quotes where they have spaces:

| Command | What it does |
|---|---|
| `users` | who is in the world |
| `kick NAME` | out of the session; they may come back if its access level lets them |
| `ban NAME`, `unban NAME` | out of every session that headless's account hosts |
| `banbyname NAME`, `banbyid U-…` (and `unban…`) | the same for someone not there |
| `listbans` | the bans |
| `silence NAME`, `unsilence NAME` | their voice off for everyone |
| `respawn NAME` | back to the start, as if they had just come in |
| `role NAME ROLE` | Admin, Builder, Moderator, Guest or Spectator |

Also `accesslevel`, `hidefromlisting`, `maxusers`, `awaykickinterval`,
`invite`, `message`, `close`, `save`, `saveconfig`. The same acts are in
the world, on the dash's Session tab (with Jump, to go to them).

**Bans live with the account**, not the config or the world: the
account's cloud settings (`UserRestrictionsSettings`: name, id, machine
ids, fully banned, a list of worlds). A headless on one's own account
shares one's own ban list. The config has no bans; it has access levels,
roles given on joining by name (`defaultUserRoles`), and cloud variables
that allow, deny or set the role of a person (`allowUserCloudVariable`,
`denyUserCloudVariable`, `roleCloudVariable`), or a join checked by a
world's own script (`useCustomJoinVerifier`).

**Roles**, a ladder, each with everything below it: Admin (everything);
Builder (edit the world); Moderator (kick, silence, respawn, change roles;
ban not listed); Guest (use the world, spawn things); Spectator (move,
talk). Kept in the world, with the role a newcomer gets set apart for
strangers, signed-in people, the host's contacts and the host.

**Access levels:** Private, LAN, Contacts, Contacts+, Registered users,
Anyone. A kick keeps someone out only as far as the level does; a ban
always.

**Each person's own:** mute someone for oneself; show someone's avatar as
plain spheres; a mutual block (neither sees nor hears the other), which
also bans them from sessions one hosts, and stays a ban when the block is
lifted (by design, issue 70); "ban from my hosted sessions" on a contact.

**The platform's own moderators** (marked by a badge in the session list
that can't be faked) take reports through a ticket site, and have steps
short of an account ban: a **mute ban** (starts silenced in every world;
anyone allowed to silence may lift it there), a **listing ban** (a name
hidden), a **spectator ban** (only a Spectator in others' worlds, the
name shown red), and a **public ban** at three strengths (can't join
public sessions; then also not invited; then neither invite nor be
invited). Hosts keep their own rules under the platform's.

**What goes wrong** (from the issues):

- No page of one's bans: to lift one, find the person in Contacts
  (1713).
- A ban is easy to give by mistake, the button barely changing, and the
  person can't tell a mistake from a ban (1161).
- A headless on one's own account has wiped its ban list; console bans
  lost on a restart (522).
- Away-kick catches moderators and people still loading at events (4710,
  4047).
- No log of who changed what (1406); rules seen only after joining
  (1452).
- No shared ban lists: each account its own.

**Against ours.** Our bans are kept in the hub's database with who gave
them and why, listed (`space blocks`, **Everyone**), lifted from a page,
logged (`space log`), and the person told; our toggles show their state.
What we take (H48): **their words** for the commands everywhere (`kick`,
`ban`, `unban`, `bans`, `silence`, `unsilence`, `respawn`, `users`,
`role`), ours kept as aliases; slash commands in the world for whoever
has the say there; a **moderator role for a place**; owners keeping
someone out of their own places (their "ban from my hosted sessions");
**steps short of a ban** (can't build; starts silenced); the hub's admin
choosing **who may ban from the whole space** and for how long; a
place's or board's **rules shown before going in**; and, opt-in and
later, **ban lists shared** between hubs and boards, which they lack.
