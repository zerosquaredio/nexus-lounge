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
operations.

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
