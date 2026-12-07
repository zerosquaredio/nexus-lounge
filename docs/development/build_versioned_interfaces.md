# Build: versioned interfaces and a manifest

Status: drafted 2026-12-07, for the owner's decisions. Hub plan H33; item
10 of the list before public launch (hub_development_plan.md §5.2).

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
| 1 | **What gets a version** | Each interface above is a **protocol** with its own version: `leaf` (board calls, chat and board files), `space` (the live model), `node`, `tunnel`, `program` and `mud`. Records keep their lexicon names. One version for everything would make a change to nodes look like a change to boards |
| 2 | **What a version is** | **Major.minor** per protocol, starting at **1.0**. A minor adds (a new call, an optional field); a major is anything an older program would get wrong. Everything today becomes 1.0 as it is, so nothing connected breaks |
| 3 | **How calls are named** | Board calls move to **XRPC**, AT's way of naming calls: `/xrpc/nexus.cyberspace.leaf.reportPresence`, `.signOn`, `.getChatTicket`, ... each with a **lexicon** of kind query or procedure, so the shapes are published and resolved as the records' are, and AT's tools can make a client from them. The old `/api/bbs/` paths keep working as version **0** until our boards have moved, then go. The node's files move the same way, on the node (`/xrpc/nexus.cyberspace.node.listFiles`, ...). The WebSockets keep their paths (XRPC's streams are binary), with their messages written as lexicon types |
| 4 | **Saying the version** | A header on every call both ways, `Cyberspace-Protocol: leaf=1.0` (a program that speaks two majors sends both). The hub answers with the one it uses. On the WebSockets, on the request that opens them; on the tunnel, in the agent config the hub writes (a `protocol` line, which `oputil config hub` reads); a program declares it with an exported number (`cyberspace_abi`), none meaning 1 |
| 5 | **The manifest** | A public JSON at **`/.well-known/cyberspace`** on the hub, and a page for people at `/protocol` drawn from it: each protocol's versions spoken, the current one, any older major still served and **until when**, its lexicons and docs; the hub's extensions (none yet); the record types it reads. It goes into the hub's offer record when there is one (vision §4.1) |
| 6 | **Old versions** | An older major is served for **six months** after a new one, the date in the manifest; the sysops whose boards use it are told on their page and by DM when the date is set and a month before |
| 7 | **Refusing** | A version the hub doesn't speak is refused before anything else, with AT's error shape: HTTP 400, `{"error": "UnsupportedProtocol", "message": "...", "manifest": "https://hub.../.well-known/cyberspace"}`; a WebSocket refused at its opening the same way; frp's login refused with the reason and the address; a program refused when it's vetted, a node marked "needs an update" on its owner's panel |
| 8 | **Unknown fields** | Ignored, never an error, in every protocol, as decided. The two safety checks stay (frp's proxy settings, a program's imports) and the manifest says so. A presence report with a bad member refuses that member, not the report |
| 9 | **Core and extensions** | Everything the hub has today is **core**. A hub's additions go under its admin's own names (`org.somehub.…`) and are listed in the manifest; a program that doesn't know one doesn't use it. Nothing of ours is an extension yet |
| 10 | **Keeping the schemas true** | The lexicons live in the vision repo with the records' (`lexicons/nexus/cyberspace/leaf/`, `node/`, `space/`), checked by its tool. The hub's tests check real requests and answers against them, so code and schema can't drift apart. Publishing them to the project account is a step the owner approves, as the records' were |

## 2. Steps

1. **The manifest.** The protocols and their versions as constants in
   the hub; `/.well-known/cyberspace` and `/protocol`; the header read and
   answered on every board call and node read, nothing refused yet. No
   change for anyone connected.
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

## 3. What's not in it

- **Versions for views** (a deck or another hub's client reading the
  live model): the `space` protocol's version and its lexicons cover
  them; what a view lists as needed and used (vision §8.3) comes with the
  first view that isn't the hub's own.
- **Federation** between hubs (vision §10): its own protocol later, in
  the same manifest.
- **The offer record** (vision §4.1): the manifest goes into it when it
  exists.

## 4. Open questions

- Whether the protocols should be named after the framework's words for
  what connects (`leaf`, `node`) or for the calls (`board`, `files`).
- Whether a hub should also answer a version it's dropping with a
  warning header for its last month, so a sysop's logs show it.
