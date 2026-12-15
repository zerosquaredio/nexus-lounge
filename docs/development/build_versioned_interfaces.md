# Build: versioned interfaces and a manifest

Status: drafted 2026-12-07; **decisions 1 to 10 accepted** by the owner the
same day (1, 3, 6 and 9 in the owner's shape). Hub plan H33; item 10 of
the list before public launch (hub_development_plan.md §5.2).

Outside sysops may run board, node or MUD programs of their own, so what
the hub expects of them has to be written down, versioned and published
before they connect. The direction is settled
([resource_node.md](resource_node.md) §3.1; vision §8.3): a core every
hub serves that only grows within a major version, unknown fields
ignored, named extensions, a public manifest, a program saying which
versions it speaks and the hub answering with the one they'll use, and a
refusal that names the reason and links to the manifest. This spec turns
that into steps for the interfaces the hub has today.

Now is the cheapest time: every board, node and program connected is
ours.

## What there is now

These interfaces carry data between the hub and programs its operator
didn't write. Almost none of them says what version it is.

| Interface | Between | How | A version today |
|---|---|---|---|
| **Board calls** | a board → the hub | HTTPS under `/api/bbs/`, with the tunnel token: `presence`, `signon`, and the door's `chat/token`, `chat/people`, `mutes`, `mute`, `report` | none |
| **The live model** | the hub ↔ a board's door (and the hub's own pages) | a WebSocket, `/api/bbs/live` and `/space/live`: snapshots and changes one way, moves (`go`, `walk`, `head`, ...) the other | `version: 1` on the hub's messages (the fork drops others); none on moves |
| **Chat** | a board's door ↔ the hub | IRC over a WebSocket, `/api/bbs/chat`, a few commands allowed | the WebSocket's own; IRC's |
| **Node files** | the hub → a node | HTTPS GETs through the tunnel: `/_node/files.json`, `/_node/files/<hash>`, `/_node/sites.json`, `/_node/accounts.json` | none |
| **Board files** | the hub → a board | `GET /assets/<hash>` through the tunnel (splash screens, emblems, portraits) | none |
| **The tunnel** | frpc ↔ the hub | frp, with a config the hub writes; the hub checks logins and proxies (`/frp/handler`) and the paths a board may serve | frp's own (`0.1.0`, ignored); the config none |
| **Programs** | the hub runs a live object's WebAssembly | imports from `cyberspace` (`input_read`, `fetch`, `keep`, `move`, ...), exports `memory` and `step` | WebAssembly's own; the hub's imports none |
| **MUDs** | the hub → a MUD | telnet, through the tunnel (`CONNECT` with the portal) | telnet's |
| **Records** | boards and the hub publish, the hub reads | AT records under `nexus.cyberspace.*`, lexicons published | by name (lexicons) |

Unknown fields are already ignored almost everywhere, as the direction
asks. Two places refuse them on purpose, as checks the hub makes for
safety: the tunnel's proxy settings (a newer frp's settings are reviewed
before they're allowed) and a program's imports. One place is stricter
than it needs to be: a presence report with one malformed member is
refused whole.

## 1. Decisions for the owner

| # | Question | Recommended |
|---|---|---|
| 1 | **What gets a version** (the owner's shape, 2026-12-07) | Each interface is a **protocol** with its own version, and the leaves' protocols **build on a shared base**, as a node and a MUD are leaves of their own kinds: **`leaf`**, the base every connected program has (a file by its hash, which boards' `/assets/` and nodes' files both are; status; the tunnel's rules), then **`board`** (presence, sign-on, chat, mute, report), **`node`** (its files, sites and accounts listed) and **`mud`** (telnet through the gate), each including `leaf`. Beside them, on their own: **`space`** (the live model, used by views and doors as well as leaves), **`tunnel`** (the agent config) and **`program`** (live objects' WebAssembly). Records keep their lexicon names. A program follows its own protocol's version only; the manifest says which `leaf` it includes (§1.1) |
| 2 | **What a version is** | **Major.minor** per protocol, starting at **1.0**. A minor adds (a new call, an optional field); a major is anything an older program would get wrong. Everything today becomes 1.0 as it is, so nothing connected breaks |
| 3 | **How calls are named** | Calls move to **XRPC**, AT's way of naming calls, under their protocol's name: the base's under `nexus.cyberspace.leaf.*` (`leaf.getFile`, beside the `leaf.listing` and `leaf.status` records), a board's under `nexus.cyberspace.board.*` (`/xrpc/nexus.cyberspace.board.reportPresence`, `.signOn`, `.getChatTicket`, `.listChatPeople`, `.mute`, `.report`), a node's under `nexus.cyberspace.node.*` (`.listFiles`, `.listSites`, `.listAccounts`, served by the node). Each has a **lexicon** of kind query or procedure, so the shapes are published and resolved as the records' are, and AT's tools can make a client from them; what two protocols share (a file's entry, an error) is defined once and referred to. The old `/api/bbs/` and `/_node/` paths keep working as version **0** until our boards and node have moved, then go. The WebSockets keep their paths (XRPC's streams are binary), their messages written as lexicon types under `nexus.cyberspace.space.*`. New lexicon groups need a DNS record each (`_lexicon.board`, `_lexicon.node`, `_lexicon.space`), the owner's |
| 4 | **Saying the version** | A header on every call both ways, `Cyberspace-Protocol: board=1.0` (a program that speaks two majors sends both). The hub answers with the one it uses. On the WebSockets, on the request that opens them; on the tunnel, in the agent config the hub writes (a `protocol` line, which `oputil config hub` reads); a program declares it with an exported number (`cyberspace_abi`), none meaning 1 |
| 5 | **The manifest** | A public JSON at **`/.well-known/cyberspace`** on the hub, and a page for people at `/protocol` drawn from it: each protocol's versions spoken, the current one, any older major still served and **until when**, its lexicons and docs; the hub's extensions (none yet); the record types it reads. It goes into the hub's offer record when there is one (vision §4.1) |
| 6 | **Old versions** (the owner's, 2026-12-07) | **The admin's call, made with a view of what's connected**, never a fixed cadence: no promise is made about how often a protocol changes. The hub software serves the **current major and the two before it**, so a hub need not go more than two majors ahead of its boards; an old major works until the admin **retires** it, which sets a date shown in the manifest. A **Versions** dashboard on the admin page shows each board, node and MUD with the version it last used and when, the counts per version for each protocol, and a warning beside a version set to retire or two majors behind. Retiring a version still in use asks the admin to confirm and names who would be cut off; their sysops are told on their board's page and by DM when the date is set and again before it, and calls with it carry a warning header in the last stretch, so it shows in their own logs. **Every duration is set in `hub.json`** (`protocols`): the least notice before a version in use can be retired (30 days by default), when the reminder goes (30 days before), when the warning header starts (30 days before), and how far behind is warned of (2 majors). The hub remembers each system's last version (a column in the registry) |
| 7 | **Refusing** | A version the hub doesn't speak is refused before anything else, with AT's error shape: HTTP 400, `{"error": "UnsupportedProtocol", "message": "...", "manifest": "https://hub.../.well-known/cyberspace"}`; a WebSocket refused at its opening the same way; frp's login refused with the reason and the address; a program refused when it's vetted, a node marked "needs an update" on its owner's panel |
| 8 | **Unknown fields** | Ignored, never an error, in every protocol, as decided. The two safety checks stay (frp's proxy settings, a program's imports) and the manifest says so. A presence report with a bad member refuses that member, not the report |
| 9 | **Core and extensions** | Everything the hub has today is **core**. A hub's additions go under its admin's own names (`org.somehub.…`) and are listed in the manifest; a program that doesn't know one doesn't use it. Nothing of ours is an extension yet. **Extensions are packaged to travel** (the owner's, 2026-12-07): each is one self-contained piece (its lexicons under its own names, its code in its own folder, joined to the hub at one place, its tests and its docs), so a fork or a hub's own repo can offer it upstream as **one pull request**, and one that catches on **moves into core** by taking a `nexus.cyberspace.*` name, the hub accepting both names for a major version so programs using the old one have time. The joining place in the hub is built with the first extension, not before (§3) |
| 10 | **Keeping the schemas true** | The lexicons live in the vision repo with the records' (`lexicons/nexus/cyberspace/leaf/`, `board/`, `node/`, `space/`), checked by its tool. The hub's tests check real requests and answers against them, so code and schema can't drift apart. Publishing them to the project account is a step the owner approves, as the records' were |

### 1.1 How the protocols build on `leaf`

The manifest says, for each protocol built on the base, which version of
the base it includes:

```json
"leaf":  { "version": "1.0" },
"board": { "version": "1.0", "includes": { "leaf": "1.0" } },
"node":  { "version": "1.0", "includes": { "leaf": "1.0" } },
"mud":   { "version": "1.0", "includes": { "leaf": "1.0" } }
```

The rule that keeps it honest: **a change to the base shows in every
protocol built on it.** `leaf` gaining a call (1.0 to 1.1) gives each of
`board`, `node` and `mud` a new minor that includes it; a breaking change
to `leaf` is a new major for each. So a program only ever follows its own
protocol's number, and the base never changes under it unannounced. A
program names its own protocol in the header (`board=1.0`), never `leaf`.

## 2. Steps

1. **The manifest.** The protocols and their versions as constants in
   the hub; `/.well-known/cyberspace` and `/protocol`; the header read and
   answered on every board call and node read, nothing refused yet, and
   each system's last version remembered; the Versions dashboard and the
   `protocols` settings. No change for anyone connected.
2. **The schemas.** Lexicons for the board calls, the node's answers and
   the live model's messages, from the code as it is; the hub's tests
   checking against them; the presence report's per-member refusal.
3. **XRPC on the hub.** The new names beside the old paths, the same
   handlers; a missing header meaning version 0 (the old paths) for now;
   refusals for versions it doesn't speak.
4. **The programs.** The fork calls the new names with the header; the
   node serves its new names with the header; the agent config's
   `protocol` line; `cyberspace_abi` read from programs. Deployed: the
   hub, the board image on test2 (then test), the owner's node.
5. **Version 0 goes.** Once our boards and node are on 1.0, the old
   paths are removed and a call with no header is refused, so an outside
   program can't come to depend on them.
6. **Publishing.** The lexicons published to the project account and the
   docs for writing a board, node or program pointed at the manifest
   (with the owner's approval).

## As built

**Step 1** (2026-12-07):
- **`protocols.ts`**: the seven protocols at 1.0, `board`, `node` and
  `mud` including `leaf` 1.0; the `Cyberspace-Protocol` header read
  (`board=1.0, board=2.1`, highest first) and the version negotiated (the
  highest major both speak, at the hub's minor; none named is version 0);
  the majors served (the current one and the two before it that exist).
- **The manifest** at `/.well-known/cyberspace` (open to any page's
  scripts) and the page `/protocol`: each protocol's version, the majors
  served, what it builds on, its lexicon group, the two exceptions to
  unknown fields being ignored, extensions (none), and the records read.
- **Board calls** (`/api/bbs/*`) are answered with `board=1.0` and the
  version each board offered is remembered, after its token is checked;
  its door's live stream is remembered as `space` too. **Node reads**
  send `node=1.0` and remember what the node answers. A call naming no
  version is kept as `0.0`. Nothing is refused for its version yet.
- **Registry schema 33:** `protocol_seen` (system, protocol, version,
  when), written when the version changes or ten minutes after the last
  writing, and gone with its system.
- **The Versions page** (`/admin/versions`), after Log on the admin
  pages, and the `protocols` settings in hub.json (decision 6), checked.
- Not yet: the fork and the node sending the header (step 4), so both
  show `0.0` until then; retiring, which waits for an older major.

**Step 2** (2026-12-07):
- **The lexicons**, drafts in the vision repo (`lexicons/nexus/cyberspace/`,
  made by its `tools/protocols.cjs` until published, checked by its
  `npm run check` with AT's own library): `leaf.getFile`; `board.`
  `reportPresence`, `signOn`, `getChatTicket`, `listChatPeople`,
  `listMutes`, `mute`, `report` and `defs`; `node.` `listFiles`,
  `listSites`, `listAccounts` and `defs`; `space.` `snapshot`, `change`,
  `notice`, `acted`, `moved`, `go`, `approach`, `walk`, `head`, `stop`,
  `jump`, `use`, `at` and `defs`.
- **What Lexicon can't say:** numbers with a fraction (the live model's
  positions, speeds and headings; Lexicon has whole numbers only, and its
  `unknown` is always an object), left out of the properties and named
  in the descriptions; and an object keyed by its data (`labels`). The
  live model's entities are told apart by `type`, not `$type`, so each
  is checked as `defs#entity` and as the definition its type names.
- **The hub's copy** in `hub/control/lexicons/` (`scripts/sync_lexicons.sh`,
  `--check` to compare; a test compares too when the vision repo is
  beside this one), and `@atproto/lexicon` (0.7.22, as the vision repo's)
  for the tests only.
- **Checked against them:** every live message the hub's tests receive
  (`live.test.ts`, `places_live.test.ts`); board calls' inputs, outputs
  and parameters where the tests make them (presence, sign-on, the
  chat ticket and people, mutes, mute, report); a report as the fork
  makes it, with a portrait; what the map page says; and the node
  program's own three lists in its tests, which found `scannedAt` null
  before the first scan (now allowed).
- **A member that's wrong is refused alone** (decision 8): the report's
  answer lists it in `refused` with why, and the rest are taken; what
  isn't a report is still refused whole. For step 4: the fork reads only
  the status today, so it should log each refusal (once per member).

**Step 3** (2026-12-07):
- **The board's calls by their XRPC names**, `/xrpc/nexus.cyberspace.board.`
  `reportPresence`, `signOn`, `getChatTicket`, `listChatPeople`,
  `listMutes`, `mute` and `report` (`BoardCalls` in protocols.ts): the
  same handlers as their old `/api/bbs/` paths, which stay until step 5.
  A name the hub doesn't have is 501 `MethodNotImplemented`, the wrong
  method 405. Errors to calls by these names are in AT's shape,
  `{"error": "AuthenticationRequired", "message": "..."}`, named by status;
  the old paths keep `{"error": "..."}`.
- **Refusing** (decision 7): a board call, by either name, that offers only
  majors the hub doesn't speak is answered 400 before anything else,
  `{"error": "UnsupportedProtocol", "message": "This hub speaks board 1.x;
  the call offered 9.0.", "manifest": ".../.well-known/cyberspace"}`. The
  door's WebSockets the same, for `board` or `space`, when they open. A
  node answering a version the hub doesn't speak: its read fails, and its
  owner's panel says it needs an update. A call naming no version is still
  taken, as version 0, until step 5.
- The WebSockets keep their paths (`/api/bbs/live`, `/api/bbs/chat`), as
  decision 3 says: XRPC's streams are binary.

**Step 4** (2026-12-07), built (hub `3d97ae0`, node `ba120cf`, fork
`83e29b81`):
- **The fork** calls the board's calls by their XRPC names, saying
  `board=1.0` (its door's live stream `board=1.0, space=1.0`), reads the
  hub's words from an XRPC error's `message`, logs each member the hub
  refuses once while why stays the same, and serves its files at
  `/xrpc/nexus.cyberspace.leaf.getFile?sha256=` as at `/assets/`
  (`core/atproto/hub_protocols.js` names it all).
- **The node** says `node=1.0` on every answer and answers to
  `node.listFiles`, `listSites`, `listAccounts` and `leaf.getFile`
  beside its old paths.
- **The hub** asks nodes and boards by the new names first and falls back
  to the old paths for one that doesn't answer to them yet (a node tried
  again by the new names an hour later). Agent configs say
  `metadatas.protocol = "tunnel=1.0"`, a board's lets
  `/xrpc/nexus.cyberspace.leaf.getFile` through and a node's
  `/xrpc/nexus.cyberspace.` (the frp hook takes both); a login saying a
  tunnel version the hub doesn't speak is refused, one saying none is
  taken (version 0). A program's exported `cyberspace_abi` global names
  the program protocol's major it is for: none is 1, one the hub doesn't
  speak refused when it's vetted.
- **For agent configs already installed:** they keep working as they are
  (the old paths, version 0). To speak 1.0 and let the new names through,
  each gets `metadatas.protocol = "tunnel=1.0"` and the new path in its
  proxy's `locations`, or a new config from the hub.
- Not done here: `oputil config hub` reading the protocol line (frpc
  sends it; the hub checks it, which is what matters).
- **Deployed** the same day: the hub (`fc15af8`), both boards on
  `enigma-bbs:83e29b81`, the agent configs of test, test2 and shadow
  edited (protocol line, the boards' getFile path; backups
  `.pre-protocol`), and the owner's node restarted with its config
  edited. The Versions page then showed every board, node and agent at
  1.0, and test2's file came through the tunnel by its new name.

**Step 5** (2026-12-07): **version 0 goes.**
- The board's calls answer only by their XRPC names; an old `/api/bbs/`
  path answers 404, saying to call it by its XRPC name. The door's two
  WebSockets keep their paths.
- A call naming no version is refused like one naming a version the hub
  doesn't speak, `UnsupportedProtocol`, saying how to name one ("such as
  board=1.0"): board calls, the door's sockets (`board`; `space` where
  named), a tunnel's login ("the agent's config says no tunnel
  version"), and a node's answer (its reads fail, its owner told it
  needs an update).
- The hub asks nodes only by the node protocol's names, and boards'
  files only by `leaf.getFile`; the fallbacks to the old paths are gone.
  (The node and the fork still answer to their old paths, which nothing
  asks now.)
- Programs are unchanged: a program with no `cyberspace_abi` is for
  program 1, as decision 4 says.

**`space` 1.1** (2026-12-10): the first minor version of a protocol.
Since 1.0 the live model gained building: `build` (a command as typed),
`commands`, the `built` entity and drafts' marks, and the edit API
(`edit`, `edited`, `editing`, build_building.md §8.7), all additions,
so 1.1; it had stayed at 1.0 by oversight while they were added. The
edit API first carried a version of its own, now the protocol's major as
every space message does, `editing` naming the full version. Doors
saying `space=1.0` get 1.1 (the same major). Next: views saying their
version on opening the stream, with build mode.

**`space` 1.2** (2026-12-11): a thing's facts and lean
(build_building.md §9.7): the `facts` edit and its fields (`size`,
`front`, `seats`, `holds`), `tilt` on `move`, and the same on the
`built` entity. Additions only, so a minor version; a view saying 1.1
gets 1.2 and ignores what it doesn't know.

**`space` 1.3** (2026-12-11): kits and each level's rules
(build_building.md §9.8): the `kit`, `kits` and `rules` edits, `kit`
and `sized` on `make` and on the `built` entity, and `kits` on
`space.building` and `space.edited`. Additions only, a minor version.

**`space` 1.4** (2026-12-11): carrying (build_building.md §10.8): the
`take`, `drop`, `home` and `items` edits, `carry` on `facts`, and
`carry`, `away`, `heldBy` and `home` on the `built` entity. Additions
only, a minor version.

**`space` 1.5** (2026-12-11): throwing and a thing's physics
(build_building.md §10.12): the `throw` edit, `weight`, `bounce` and
`drag` on `facts`, and `flight`, `since`, `physics`, `weight`, `bounce`
and `drag` on the `built` entity. Additions only, a minor version.

**`space` 1.6** (2026-12-11): resets (build_building.md §10.13): the
`reset` edit with `now`, `every` and `empty`. Additions only, a minor
version. `world.place` (a board's room record) gains `items`, `mobs` and
`reset`, all optional; a hub that doesn't know them ignores them.

**`space` 1.7** (2026-12-11): tools (build_building.md §10.14): the `use`
edit, `tool` on `make`, `colour` and `changes` on `facts`, the kind
`tool`, and `colour`, `changes`, `tool`, `play` and `grabbed` on the
`built` entity. Additions only, a minor version.

**`space` 1.8** (2026-12-11): reactions and shaped flights
(build_building.md §10.15): the `touch` edit, `reacts`, `lift` and
`drift` on `facts` and the `built` entity, `play.glow`, and `g` in the
entity's `physics`. Additions only, a minor version.

**`space` 1.9** (2026-12-11): renaming and taking away places: the
`undig` edit, `rename` on `exit`, and `title` on `set` with `here`.
Additions only, a minor version.

**`space` 1.10** (2026-12-11): a thing's own look
(build_looks_content.md §8): `look`, `variant` and `shape` on `facts`,
`look` and `shape` on the `built` entity, and `library` on
`space.building`. Additions only, a minor version.

**`space` 1.11** (2026-12-11): a place's floor and walls
(build_looks_content.md §9): the `surface` and `library` edits, `floor`
and `walls` on the zone, `metres` on a look, and `kind` on a library
entry. Additions only, a minor version.

**`leaf` 1.1** (2026-12-12): a manifest's files say their `level` and
`made` (build_asset_levels.md §6). Additions only, a minor version;
the fork's boards speak it. Its levels were changed the same day, from
3d-light, 3d-standard and 3d-full to `3d` and `3d-low` (decision 3,
revised), before any board's manifest had given one, so 1.1 stayed 1.1.

**`space` 1.12** (2026-12-11): builders' own looks
(build_looks_content.md §10): `uploads` on `space.building` (sent to
`POST /space/library/upload`) and `mine` on a library variant.
Additions only, a minor version.

**`space` 1.13** (2026-12-12): a look's `low`, its board's hand-made
`3d-low` model, which a viewer draws at Low and in place of the look when
a room is more than its Detail draws (build_asset_levels.md §9).
Additions only, a minor version.

**`space` 1.14** (2026-12-12): a look's `low` may also be the hub's own
cut-down copy, where the maker gave no `3d-low` (build_asset_levels.md
§10), and then carries `hub: true`. Additions only, a minor version.

**`space` 1.17** (2026-12-14): `links` filled, a thing's data connection
to its room's node interface (resource_node.md §1.2), with its `zone`,
the `node` driving it (or a node terminal's `nodes`) and how `busy` it
has been lately; a built thing's `node` and `terminal`, set by `facts`.
Additions only, a minor version.

**`space` 1.18** (2026-12-14): a zone's `stations`, those nodes offer
there (resource_node.md §1.2); a built thing's `player` (radio), `on` and
`tuned`; `tune` (on, step), anyone in the room; a link's `of` (whose
node) and `streaming`. **`node` 1.1**: a station among a node's sites,
with its `rooms`, `credit`, `live` and `playing`. Additions only, minor
versions.

**`space` 1.19** (2026-12-15): a built thing's `screen` (rain: glyphs
falling, drawn by the view on its model's part named screen, display or
monitor), set by `facts`; or `node`, the screen a node offers in its room
(a zone's `screens`, each a style and words). **`node` 1.1** gains screens
among a node's sites. Additions only, minor versions.

**`space` 1.21** (2026-12-15): `trace`, a tool kind (the tracer, whose use is
in the views alone), and `interface`, the room's node interface in words.
Additions only.

**`space` 1.20** (2026-12-15): a zone's screen's `values` (the word everyone
sees, a status line) and `compute` (level 0 to 4, rate) where its program
runs on its node; a link's `compute` and `rate`, its wire pulsing with them.
**`node` 1.2**: `watchScreens` (since, wait), answered once a screen's
program has something newer; a screen's `program`. Additions only.

## 3. What's not in it

- **Versions for views** (a deck or another hub's client reading the
  live model): the `space` protocol's version and its lexicons cover
  them; what a view lists as needed and used (vision §8.3) comes with the
  first view that isn't the hub's own.
- **Federation** between hubs (vision §10): its own protocol later, in
  the same manifest.
- **The offer record** (vision §4.1): the manifest goes into it when it
  exists.
- **The place extensions join the hub** (decision 9): built with the first
  extension, from what it needs, and written up then for forks to follow.

