# Build: a board's manifest, its files from the board

Status: drafted 2026-12-07 from the owner's idea and the discussion that
day; **decisions 1 to 8 accepted** the same day (1 and 7 in the owner's shape), 9, 12
and 13 the owner's own; 10 and 11 accepted too: all settled. **Step 1
built** the same day (§5), **steps 2 to 4** too; **step 5** on 2026-12-08, and **steps 6 to 9** the same day: all built, and walked through on the public hub.
Hub plan H34.

A board should be able to give the hub everything the hub needs to put it
in the world (its rooms, portals, models, sounds, pictures and live
objects), with a manifest saying what they are, without running a
resource node. The owner had two worries about doing that through AT
Protocol alone:

1. **Someone else's storage.** A board's AT account lives on a host
   (a PDS) neither we nor the board controls, offered free. We shouldn't
   rely on it for bulk, or use it in ways it wasn't meant for.
2. **Overflow.** A board with many models and sounds could fill whatever
   its host allows, and the hub would be the reason.

The answer drafted here is a split. **AT carries a small manifest,** the
kind of signed public record it's made for. **The board serves its own
files,** which it already can, since every board speaks the `leaf`
protocol and its `leaf.getFile` (H33). **The hub keeps a copy under limits
its admin sets.** A node stays optional, for boards that want more.

## What there is now

| What | Described by | The file comes from |
|---|---|---|
| Rooms and portals | `world.place` records | (no files yet: rooms have no models of their own) |
| Live objects | `object` records | their program, source and types as **AT blobs** |
| Models | `asset.item` records (`form: model`) | **AT blobs**, `assets.models`: 8 MB each, 5 a board, 200 MB in all |
| ANSI art | `asset.item` records in a catalogue | **AT blobs**, 64 KB each |
| Splash and emblem | the board's listing | **the board**, by hash through its tunnel |
| Members' portraits | the board's members | **the board**, through its tunnel (kept off AT for consent) |
| Sounds | nothing yet | |

So most of a board's files already go through the blob storage on its
AT host. That's the part this plan moves off AT.

## 1. Decisions for the owner

| # | Question | Recommended |
|---|---|---|
| 1 | **What goes on AT** (accepted, in the owner's shape) | **One manifest record a board**, plus the records it has now (places, objects, assets), which stay as they are. The manifest is an index of **what the board needs the hub to set up by default**: every file of it, each by **hash, size, kind and media type**, and the record it belongs to. A few kilobytes however much the board has. It can list at most 500 files. **What's added afterwards isn't in it:** objects a board's admins or its users put in the world as they go are their own records, naming their files by hash the same way, fetched from the board (or a person's node) when they appear, and counted in the same limits (decision 5) |
| 2 | **Its name** (accepted) | **`nexus.cyberspace.leaf.manifest`**, key `self`, in the `leaf` group because a node or MUD could publish one too. Added to the boards' permission set, so publishing it needs no new login (record_names.md §2) |
| 3 | **Where files come from** (accepted) | **The board, by `leaf.getFile`.** The hub tries, in order: its own copy; the board, through its tunnel; the board's node if it has one; an AT blob only if the record gives one. Every file is checked against its hash and the size the manifest gave before it's kept |
| 4 | **AT blobs** (accepted) | **Allowed, never relied on.** A board may still attach a blob (useful for a small file while it's often offline), and records already published keep working. The fork stops uploading blobs for what it serves itself, by default. New boards are told the board-served way is the expected one |
| 5 | **The hub's copy and its limits** (accepted for now; the owner expects them to rise with higher-resolution models and textures, which is why they're the admin's settings) | The hub keeps what it fetched, under the admin's limits in `hub.json` (`assets.boardFiles`): **a total a board** (100 MB by default), **a size a kind** (models 8 MB, sounds 4 MB, pictures 2 MB, programs 1 MB, ANSI 64 KB), **files a manifest** (500). A file two boards name is stored once and counted against each. What's over a limit isn't fetched; the board's page and the admin's notices say which and why, as problems are reported now. The existing `assets.models` limits fold into this |
| 6 | **When a board goes away** (accepted) | Its files are kept while it's registered, so it can stay in the world while it's offline if the hub allows that (`whileOffline`, places stage 2). After it's been gone `keepDays` (30 by default), or when it's removed, its copies go, unless another board names them |
| 7 | **A board that's offline** (accepted, with the owner's addition) | **Whatever can still be had is used:** the hub's own copy (from before, or the same file another board named), the board's node if it's up, or a blob if the record gives one (decision 3). Only what none of them has shows the hub's default look for its slot (decision 12) until the file comes; the hub tries the board again on its usual schedule. So a board seen for the first time while it and its node are both down is the one case that starts out in default looks |
| 8 | **Telling boards the terms before they join** (accepted) | The hub's limits go in its public manifest (`/.well-known/cyberspace`, H33) and on `/protocol`: storage a board, sizes a kind, whether it runs boards' programs and on what terms. So a sysop can see what a hub offers before registering |
| 9 | **Live objects: who runs them** (the owner's, 2026-12-07) | A program only runs where its host says yes. **A board that wants its live objects to work for certain brings its own compute,** a node with compute on, whose owner approves what it runs; the hub only shows the result, and can still block what it shows, as any board content. **Otherwise it's at the hub's mercy:** its objects run on the hub only if the admin grants the board compute and approves each program (`hubctl compute`, as now), and else they're **static**: their model, frozen, with a note saying why. Fetching a program's file is never approval to run it |
| 10 | **Saying where an object runs** (accepted) | The object record gains `run`, places to try in order: `own` (the board's node), `hub`. `["own", "hub"]` asks for the node and falls back to the hub if it's approved there; `["own"]` never runs on the hub; no `run` means `["hub"]`, as today. While the node is down, an object with no fallback freezes with a note. `own` waits for nodes' compute (H24), so until then it's read and shown as "waiting for its board's compute" |
| 11 | **Room models and sounds** (accepted) | A place record gains an optional `model` (a room's own model, by hash) and `sound` (a loop played while you're there, quiet, off by default in the viewer); a new asset form, `audio` (Ogg Vorbis or Opus, up to the hub's sound limit). Both are listed in the manifest like any file. Checked as models are (the 3D budget) and sounds by their header and length |

| 12 | **Defaults and overrides** (the owner's, 2026-12-07) | Every look comes from a **slot**, from one list the hub defines: a room's shell, floor and walls, a door, a portal, a gate, a person, a mob, an object of each type, a room's sound. **The hub has a default manifest** filling every slot with its own models, which its admin can swap one by one (so each hub has its own style); the built-in shapes the 3D view draws now stay underneath, so nothing is ever missing. Manifests then **layer, the most specific winning**: the built-in shapes, the hub's defaults, the board's (in its own rooms, and its door where it stands in a hub place), the person's own (decision 13), and a record's own `model`. Each layer overrides only where it has the right: a board's choices never reach the hub's places or another board's rooms. A manifest may fill as few slots as it likes. The hub's defaults are its own files, outside any board's quota |
| 13 | **A person's look** (the owner's, 2026-12-07) | **From their board by default; their own, later, overrides it.** A board's manifest may fill the `person` slot for its members, and the member wears it wherever they go in the hub, as a portrait from their board is drawn now (members' assets, step 1): counted in the board's quota, used while the board offers it and the member has said yes. Someone on several boards picks which on `/me`, as with portraits. **A look of their own**, kept on their own node (members' assets §4, item 3), overrides the board's while the hub has a checked copy. With neither, **the hub's**: its default, or one of a few looks its default manifest offers, chosen on `/me`, so someone with no board or node still has a choice. On the 2D map their Bluesky picture stays their face until one of these replaces it. **Nothing is kept in a person's own AT storage** (the owner's, 2026-12-07; members' assets §4 says why). The hub's limits (size, the 3D budget, ratings) apply to every look |

### 1.1 Why not require a node

Every board already serves files by hash, so a node adds nothing a board
needs just to be in the world. Requiring one would put a second program
between every sysop and the hub for no gain. A node stays the way to offer
**more**: compute for live objects (decision 9), storage past what the
hub keeps, or files for many boards at once.

### 1.2 What this means for each side

- **The board:** publishes one more record and serves the files it names.
  Its AT host holds a few small records.
- **The hub:** fetches and keeps files under its own limits, on its own
  disk. How much it gives each board is its admin's choice, published.
- **AT:** used for what it's made for, small signed records anyone can
  check, and not as file storage.

## 2. The record

```json
{
  "$type": "nexus.cyberspace.leaf.manifest",
  "protocols": [ { "name": "board", "version": "1.0" }, { "name": "leaf", "version": "1.0" } ],
  "files": [
    { "sha256": "9f2c…", "size": 412233, "kind": "model", "mediaType": "model/gltf-binary",
      "for": "at://did:plc:…/nexus.cyberspace.world.place/reading-room" },
    { "sha256": "51ab…", "size": 98112, "kind": "sound", "mediaType": "audio/ogg",
      "for": "at://did:plc:…/nexus.cyberspace.world.place/reading-room" },
    { "sha256": "c07e…", "size": 6410, "kind": "ansi", "mediaType": "text/x-ansi", "for": "splash" },
    { "sha256": "e3d1…", "size": 88120, "kind": "program", "mediaType": "application/wasm",
      "for": "at://did:plc:…/nexus.cyberspace.object/robot-cat" }
  ],
  "totalBytes": 604875,
  "updatedAt": "2026-12-07T12:00:00.000Z"
}
```

`kind` is one of `model`, `sound`, `picture`, `ansi`, `program`,
`source`, `type`. `for` names the record a file belongs to, `splash` or
`emblem`, or a slot (decision 12) as `slot:<name>`, such as
`slot:door` or `slot:person` for the board's default in its own rooms
and for its members' looks. Portraits aren't listed: they stay on the
tunnel, fetched only for members who agreed.

The hub's default manifest has the same shape, every file's `for` a
slot, kept in the hub's data directory and served at
`/.well-known/cyberspace` beside its protocols, so a board can see what
it would be overriding. The lexicon goes in the vision repo with the
others and is checked by its tool.

## 3. Steps

1. **The hub's file store** (`board_files.ts`): files by hash on the
   hub's disk, counted against each board that names them, the limits of
   decision 5 in `hub.json` with their checks, dropped as decision 6 says.
   The limits added to the hub's public manifest and `/protocol`.
2. **The lexicon**, a draft in the vision repo, its copy in the hub, and
   the tests that check real records against it (as H33).
3. **The fork publishes the manifest** from what it already publishes
   (places, objects, assets, splash, emblem) and the files on its disk,
   and serves each listed file by `leaf.getFile`. A setting
   (`atProto.publishing.blobs`, off by default) keeps uploading blobs for
   boards that want them.
4. **The hub reads manifests** as it reads boards' other records (the
   jetstream and its hourly read), fetches what it lacks from the board,
   and keeps it. The readers of models, art and programs take their
   files from the store, using a blob only when there is one and the
   board can't be reached. What's refused or over a limit shows on the
   board's page and in the admin's notices.
5. **The slots and the hub's defaults** (decision 12): the list of
   slots; the hub's default manifest, with a first set of models for
   each, swapped by the admin with `hubctl`; the 3D view and the map
   choosing each look by the layers, the built-in shapes last. Then the
   `person` slot (decision 13): a board's default for its members, the
   choice on `/me`, and a person's own look from their node when there is
   one.
6. **Our boards switch:** test and test2 publish manifests, stop
   uploading blobs, and their models, art and programs come from the
   boards. Checked with each board offline for a while: still in the
   world, from the hub's copy.
7. **Room models and sounds** (decision 11): the place record's `model`
   and `sound`, the `audio` form, the 3D view drawing a room's model and
   playing its sound when asked.
8. **`run` on objects** (decision 10): read and shown now ("runs on the
   hub", "static: its program isn't approved here", "waiting for its
   board's compute"); `own` honoured when nodes report compute (H24).
9. **Walked through:** a test board with a room model, a door of its
   own, a sound, a default look for its members and a robot cat whose
   program isn't approved: the room drawn, the door in the hub's place,
   the sound played, a member wearing the board's look and a guest the
   hub's, the cat static with its note; then approved, and the cat
   moving.

## 4. Later

- Nodes serving a board's files for it, named in the manifest, so a
  board on a slow line can point the hub elsewhere.
- Several hubs sharing copies of the same file by hash.
- A board offering its own compute without a node (a WebAssembly runtime
  in ENiGMA itself).
- Agreeing the terms at registration (storage and compute granted),
  shown to both sides, instead of the admin setting them afterwards.

## 5. As built

**Step 1** (2026-12-07): `board_files.ts`, the store. A board **names**
its files (`name(board, files)`, each by hash, kind and size), and what
fits the limits is **taken** in the order named, the rest **refused**
with a reason for its page (`refused(board)`); `wanted(board)` is what's
taken and not yet kept, for the readers to fetch; `put(sha256, body)`
keeps a file only if a board took it and its bytes match the hash and
the size named. A file two boards name is kept once and counted against
each (`usage(board)`); a file no board names is deleted. `seen(board)`
and `sweep(registered)` forget a board no longer registered at once,
and one not seen for `keepDays`. Kept in `board-files.json` and
`files/<sha256>` under the store's directory; a file whose bytes went
missing is wanted again. Settings `assets.boardFiles` (`totalBytes`,
`maxFiles`, `keepDays`, `maxBytes` by kind: `model`, `sound`,
`picture`, `ansi`, `program`, `source`, `type`), checked at start. The
hub's terms (`boards` in `/.well-known/cyberspace`: its file limits, and
whether it runs boards' programs) and a section of `/protocol` saying
them. Nothing uses the store yet: the readers come with step 4. 8 tests.

**Step 2** (2026-12-07): the lexicon, `nexus.cyberspace.leaf.manifest`
(a draft in the vision repo, `lexicons/nexus/cyberspace/leaf/manifest.json`),
with `protocols` a list of `{ name, version }` (a lexicon can't describe
a map), at most 500 `files`, each `sha256`, `size`, `kind` (the store's
kinds), and optionally `mediaType` and `for`. Added to the boards'
permission set (`authBoard`), which takes effect when the lexicons are
next published, a step the owner approves. Samples, good and bad, in the
vision repo's check. The hub's copy (`scripts/sync_lexicons.sh` copies
it), and a test that a manifest as the plan shapes it is the lexicon's
and that the lexicon's kinds are the store's.

**Step 3** (2026-12-07, fork `750c1fbb`): `core/atproto/manifest.js`
publishes the manifest last in `publishContent()`, after the art,
objects and rooms: every file of what the board publishes (art, models
and their preview pictures, programs and their sources, types, each
`for` its `asset.item` record; the splash only as the sysop agreed to it
and by its hash; the emblem when named), each file once, at most 500.
Written only when it differs from the one published, and not at all
when the art couldn't be read, so it never lists less than there is. Every
file it lists is served by `leaf.getFile` (`/assets/<sha256>`) while
listed, read again and checked against its hash; the splash and emblem
are left to the splash handler, which checks the sysop's agreement each
time. The record type is asked for beside the others
(`repo:…leaf.manifest`, or in the permission set); an account without
it publishes the rest and no manifest, so nothing waits on it.
**Blobs are still uploaded:** the asset record's lexicon requires a blob
and the hub reads models, art and programs from blobs alone, so they
stop in step 6, once the lexicon makes them optional and the hub reads
from boards (step 4). Six tests (`test/atproto_manifest.test.js`), and
the two that list the permissions updated.

**Live** (2026-12-08): the lexicons published (the manifest, and the
permission set naming it); test2 on this fork published its manifest on
its next start, without signing in again.

**Step 4** (2026-12-07): `board_manifests.ts` reads each active board's
manifest (its account's `leaf.manifest`, key `self`) as the stream says it
changed (the stream now follows the type) and hourly, names its files to
the store, and fetches what's taken through the board's tunnel by
`leaf.getFile` while it's connected: at once, then each minute; a file
the board serves wrong (another hash or size) isn't kept and is left an
hour; at most twice a board's `totalBytes` an hour. A board connected is
**seen**, so its files are kept `keepDays` from then; one removed,
suspended or refused is let go. Files newly kept have the board's art,
models and objects read again. The readers of art, models and programs
(their modules, sources and types) take a file from the store before its
blob (`fileOrBlob()`), and check it exactly as before. The sysop's
**Your systems** page shows, for each board, what was taken from its
manifest, how much is fetched, and what was refused and why; the admin's
guide has the settings. Not yet: refused files in the admin's notices
(they're on the sysop's page), and `hubctl program check` still reads a
program's sources from blobs. 6 tests of the reader, one of the page,
and the stream's and names' tests updated. Live on the public hub
(2026-12-08): test2's manifest named 29 files, all taken and kept.

**Step 5, in three parts** (2026-12-08). The 3D view drew no models at
all before this step, only its built-in shapes, so step 5 also teaches
it to. **5a, the slots and the hub's defaults:** `looks.ts` holds the one
list of slots (`room`, `floor`, `wall`, `door`, `gate`, `portal`,
`board`, `person`, `mob`, `object` and `object:<type>`, `sound`), each a
kind (model, picture or sound) and, for a model, the box it's fitted
into, the size of the built-in shape it stands for. A file is checked
for its slot as boards' files are, under the same `maxBytes`: a model
by the model checker (its cleaned copy kept), a picture as PNG or JPEG
of at most 2048 pixels a side, a sound as Ogg Vorbis or Opus. The
hub's own looks are kept beside the database in `hub-looks/`
(`looks.json`, and the files by hash), set with `hubctl looks`,
`look set|clear`, and `look offer|withdraw` for the looks people may
choose (at most 24); the running hub reads them again within two
seconds of a change. Served at `/assets/<hash>` like boards' models,
listed in `/.well-known/cyberspace` (`looks`: the slots, the hub's
files in a manifest's shape with `for: slot:<name>`, and the looks
offered) and on `/protocol`. **Starter looks** in `hub/looks/`: a door,
a portal, a board's stand, an object's pedestal, a mob and three
figures, made of boxes by `test/starter_looks.ts`; none are set until
the admin sets them. 6 tests.

**5b, the layers and the 3D view:** the manifest reader keeps which of a
board's taken files fill which slots (`manifestSlots`: each slot once,
by the first file of the kind it takes). `WorldLooks` picks a look:
the board's layer before the hub's, a slot at a time (so a board's
`object` is worn by its objects before the hub's `object:<type>`). A
board's file is checked for its slot the first time it's wanted, once
kept, and a model's cleaned copy kept in `board-looks/` and served at
`/assets/<hash>`; one that fails is logged once and the hub's look used.
The live stream carries them: a place its `looks` (`room`, `floor`,
`wall`, `door`, `gate`, `portal`, `sound`, its board's over the hub's),
a board's door into its rooms and its portals their `model` where the
board has its own, a board's stand its `model`, an object or mob its
`model` (the space lexicon describes the fields, and a `look`). The
3D view reads a model once however many wear it (`web/model_load.js`,
the model page's checks moved there to be shared), fits it into its
slot's box, hides the built-in parts it replaces and plays its `idle`
animation, or its first, unless the viewer asked for less motion; a
room's model is drawn at its own size in place of the floor and walls
(the floor, hidden, still takes clicks to walk); floor and wall
pictures are tiled a metre a tile. The map page's policy gains
`img-src blob:`, for pictures inside models. Seen in a browser with the
starter looks. Not yet: the 2D map is unchanged, and the `sound` slot is
played from step 7. 4 tests, and the viewer's source checks moved with
the loading.

**5c, a person's look** (decision 13): a profile keeps their choice
(`look_from`, schema 34): `hub`, `board:<name>`, `offer:<hash>`, or
none. `WorldLooks.person` gives a board's look while they still
confirm that board and it offers one, an offered look while the hub
offers it, and with no choice the first of their confirmed boards
(by name) that has one; otherwise, or if what they chose has gone, the
hub's default, else the built-in figure. Someone shown on a board's
word (not signed in) wears that board's look. `/me` has "Your look in
3D", with the choices it may take (a board only once confirmed); a
choice takes effect at the live model's next tick. The 3D view puts
the figure in place of the post and picture, the name kept above. The
space lexicon's person has `model`. **Not yet:** a look of their own
from their node (members' assets §4, item 3), which waits for nodes to
serve one; figures turning to face
the way their person heads (the pictures always faced the camera); and
the 2D map, unchanged. A test of the choices, and one of the page.
**Since 2026-12-15 the choice has a page of its own,** `/me/look`: a
stage over a strip (`chooser_page.ts`, the same as the deck one,
resource_node.md §1.2), each look's picture on the strip and the one
picked on the stage in 3D, playing its first clip, with its credit;
`/me` says what they wear and links to it.
**Next, for looks and decks alike** (the owner's, 2026-12-15): the strip
also shows the models a person may use on their confirmed boards' nodes
and their own node (a `looks/` or `decks/` folder in its share, say),
grouped by where they come from. They pick **a main one**, which may be
a node's, and **one for when that node is away**, which must be one the
hub always has (its own, or a board look it has checked); with none
picked, the hub gives them one at random but stable (from their DID, so
it doesn't change each time the node drops). A node's model is checked
as a board's look is (size, budget, ratings), drawn from the hub's
checked copy, never the node directly, and kept in the hub's capped
cache, so it may stay drawn a while after the node goes; the file
itself stays on the node, with its credit beside it (as `CREDITS.md` in
`glb_models`). It builds on node file sharing (resource_node.md §5.5).

**Step 6, the code** (2026-12-08). The asset lexicon's `blob` is
optional (vision repo `f6bfd0a`; a sample with none in its check), so a
record may name its files by hash alone, the board serving them. **The
fork** (`atProto.publishing.blobs`, off by default) uploads no blobs:
each version names its file, and the manifest lists it. A published
record whose blobs aren't as the setting asks is written again, so
turning blobs off takes them out of what's already published and the
account's host can let them go; turning them on puts them back. **The
hub** reads a version with no blob (`namedFile`: its `cid` null; a blob
that's there must still be whole), and takes its file from the store
alone. A file the board hasn't served the hub yet isn't a failure
(`NotKeptYet`): the record is left, and read again when the file is
kept, not an hour on. `hubctl program check` reads a program's sources
from the store before any blob. Tests: the lexicon's sample, two of the
fork's (none by default; written again either way), and the hub's
reading with no blob, waiting for a file, and checking a program from
the store.

**Step 6 live** (2026-12-08): the asset lexicon published; the hub on
`736c9dd`, both test boards on fork `03cbb96d` with blobs off. test2
wrote its 15 asset records again without blobs, and the hub read them
all again from its store (its five models, six programs), fetching no
blob. **Offline check:** test2 stopped for six minutes: its models stayed
in the gallery and its files served, and its robot dog's program was
checked from source; its rooms left the world, as `whileOffline: false`
says for it. Started again, it published nothing new. test has no art,
so nothing changed for it.

**Step 7** (2026-12-08): **the lexicon** (vision repo): the place record
gains `model` and `sound`, each a file by hash (`defs#fileRef`), and the
asset record's forms gain `audio`; samples good and bad in its check.
**The fork** (`41bdfd43`): a room in `atProto.publishing.places` may
name `model` (a `.glb` path, checked as a piece's model is) and `sound`
(an Ogg Vorbis or Opus path, at most 4 MB, by its header); each is named
in the room's record and listed in the manifest `for` that record, and
served while listed. A file that can't be read or fails leaves a new
room published without it, and a published one as it was (`held`), so
a file being copied doesn't take a room's look away. **The hub** reads
a room's `model` and `sound` (a malformed one refuses the record, as
any malformed field does) and carries them to its place (`own`);
`WorldLooks.place` wears them over its board's `room` and `sound` looks
and the hub's, each checked the first time it's worn, as boards' slot
files are. A sound is now also checked for how long it plays (from its
last Ogg page and its rate): at most ten minutes (`MaxSoundSeconds`).
A room given a new model or sound is a changed room, so it waits for the
admin again where rooms need approval. (**Since 2026-12-15** a room let
open before stays open while a change to it waits: the hub keeps the
version an admin last let open (`BoardPlaces` `approved`, in its saved
file), and everyone, admins too, sees that one until the change is let
open; the admin page and `hubctl world rooms` say it's a change, and the
page which of its fields changed. A room never let open still waits
shut, admins alone going in to look round.) **The 3D view** has a Sound
button, off on every visit (the viewer's rules keep nothing about the
person in the browser): on, the room's sound loops quietly (a third of
full volume), and stops when the room has none or the tab is out of
sight. The map page's policy gains `media-src 'self'`; the viewer's
rules allow one `Audio`, in the 3D view, made only from an address
checked to be the hub's `/assets/<hash>`. Tests: the lexicon's samples,
three of the fork's rooms and one of its manifest, and the hub's reading,
layering and sound length. **Not yet:** a board publishing a sound as
an `audio` asset (the form is in the lexicon only), sound on the 2D map,
and `oputil` reporting rooms.

**Step 8** (2026-12-08): **the lexicon** (vision repo `b16e487`): an
object's `run`, places to try in order, `own` and `hub`. **The fork**
(`1a76d835`): an object in `atProto.publishing.objects` may give
`run` (`["own", "hub"]`, `["own"]` or `["hub"]`), published in its
record. **The hub** reads `run` (places it doesn't know left out; none
it knows, nowhere here) and now **keeps a board's objects whatever
becomes of their programs**, fetching a program only for an object that
asks for the hub. `BoardObjects.running` says where each runs: on the
hub (`objects()`, which now also leaves out an object not asking for
the hub); else **waiting** for its board's compute where it asks for
`own` (boards can't offer it until nodes report compute, H24); else
**static**, with why: its program isn't approved here, isn't here yet,
is blocked, or the hub won't run it (its type, or the hub's count).
`resting()` lists those shown but not run, from boards whose objects
the hub takes and that are linked. The live stream gives every object
`runs` (`hub`, `static` or `waiting`) and, when not run, a `note`;
one not run has no values, nothing to use and no page. The map says
its note in place of a reading, its badge "Static" or "Waiting",
dimmed; the 3D view's screen says it too, and its model is frozen (no
animation). Tests: the lexicon's samples, one of the fork's, and the
hub's reading of `run`, static and waiting objects, and the live
stream. **Not yet:** `own` honoured (with nodes' compute, H24); a
board not let run objects here still has none shown (the hub reads
objects only from boards in `compute.owners`).

**Credits for a room's files** (2026-12-08, before step 9; the owner's
choice when the walkthrough's sound turned out to be CC BY 4.0): the
place record gains `modelCredit` and `soundCredit` (vision repo
`3c8a0e4`), each text, and links to the work and its licence, with the
licence's id. The fork (`1252559d`) publishes each only beside its file; the
hub reads it (links https only; one with no text refuses the record),
and carries it with the room's look (`LookRef.credit`). The 3D view
says the sound's credit while it plays; the map's text of the room says
both, linked.

**Step 9, the walkthrough** (2026-12-08, on the public hub, the owner
looking on a computer and a phone). Made for it: test2's own looks from
boxes (`hub/control/test/walkthrough_looks.ts`, in `hub/looks/walkthrough/`:
the Reading Room's shell at the room's own 18 m by 12 m, a door, and a
member figure), the fork's `atProto.publishing.looks` (a board's looks by
slot, listed in its manifest for `slot:<name>`; the fork had none), a
room's `modelCredit` and `soundCredit` (the sound chosen, Erokia's
"Ambient Wave 34", is CC BY 4.0), and a robot cat (`programs/cat`: the
dog's program with a cat's words, so a program of its own). test2's
config named them; seen: **the Reading Room** drawn as its model, after
the admin approved it again (a changed room); **its sound** looping
when Sound is on, on a phone too, its credit shown in the 3D view and,
linked, in the room's text; **test2's door** in the entryway; **the
owner wearing test2's look**; **the robot cat static** in the garden,
standing still in its look, "(static)", its note "its program isn't
approved here" (in the panel, and, after two fixes, by a tap on the 2D
map and over the view in full screen); then **its program approved**
(`compute.programs`) and run: it wants to wander, and the entryway
keeps it out until its keeper asks and the admin grants it, as for the
dog (test2's mobs are an untrusted board's). Found on the way: showing
a static mob first hung the hub (`Mobs.prune` letting it go, the live
model standing it again in the map being walked, for good: rolled back,
fixed in `929e031` with a test that hung before); the 2D map's mobs could
be tapped only when they had actions; the 3D view's panel can't be seen
in full screen.

**After the walkthrough** (2026-12-08), some of the "not yet"s above:
**refused files in the admin's notices**: a file a board's manifest
names that's over the limits is told once (for each file and reason,
kept across restarts) in the admins' DMs, and `hubctl files [NAME]`
lists each board's files and what wasn't kept; **objects of boards not
let run any here** are taken and shown static ("its board doesn't run
objects on this hub"), their programs neither fetched nor put to the
admin; **figures turn** to face the way they walk in the 3D view (looks
face +z), not on a jump across the room (since then, the way the hub
says they face: [facing.md](facing.md)); and the fork's
`oputil.js atproto rooms` shows each listed room's own files checked,
their credits, and whether what's published says the same. Still not:
sound on the 2D map (the viewer's rules allow one `Audio`, the 3D
view's), `audio` assets (nothing on the hub shows them yet), and files
the readers refuse on a closer check (a model's, a sound's length) are
only logged.
