# Build: headed leaves, step 1 (a MUD as a system of its own)

Status: planned 2026-12-05, decision 3 accepted by the owner; **built**
the same day (below, "As built"), **deployed and walked through**
2026-12-06 (below). The first
step of the [headed leaves spec](headed_leaves.md) (§4, step 1). Hub plan
H31.

Today a MUD reaches the space only as part of a board: test2's AwakeMUD
is a `tcpmux` route on test2's tunnel, reached by MUD clients through the
hub's MUD gate (build_mud_clients.md) and from the web by test2's
terminal running a door. This step lets a MUD be **a system in its own
right**: registered by its sysop with its own name, token and tunnel,
listed with a directory slot and a place on the map, moderated as a board
is, and reached by players from MUD clients and from the hub's web
terminal, with no BBS in front of it.

**Done when** (H31): a MUD registered as a leaf of its own has its
directory slot and place on the map, and players reach it from the web
terminal and from MUD clients.

## What there is to build on

- **Leaves have a kind** (`registry.ts`, `bbs` or `node`) and the hub asks
  `isHeaded` where it shows leaves to people. But "headed" is used today
  as "a BBS": the registry's headed filter feeds `get`, `list`,
  `boardsOf` and the boards' own API sign-in, and most of their callers
  assume a BBS's web pages, `/ws` terminal, sign-on, art and presence
  reports.
- **The MUD path works as it is.** A route is a `tcpmux` proxy
  (`mud-<portal>`, routed by the portal's name) recorded while it's open
  (`tunnel_proxy.route`). The gate checks a player's key, then `mudShut`
  (is the system active, does it take MUD clients, is the portal on the
  map, blocks, rooms that keep people out), then dials frps with
  `CONNECT <name>.<domain>:4000` and the portal. Nothing there is BBS-only
  but `mudShut`'s lookups.
- **The frp hook** decides what each kind of leaf may open: a node only
  its `/_node/` path, a board its web paths and, if allowed, `tcpmux`.
- **The node's self-service** ("Your node": apply, approval, token, agent
  config) is the pattern for a system that isn't a board.

## 1. Decisions

1. **The kind is `mud`, and "headed" is split from "a board".** `mud`
   joins `bbs` as a headed kind. Beside `isHeaded` comes `isBoard` (has
   ENiGMA's web pages, terminal, sign-on, art, presence and doors), and
   every place that today assumes a BBS asks it. A MUD shows wherever
   systems are listed (directory, map, admin pages, moderation, usage)
   and nowhere a BBS's own parts are. Its type label, "shadow (MUD)",
   arrives with it (headed_leaves.md §5 waited for a second type).
2. **Registered as a board is.** The same application and approval, the
   same "three systems each" (a MUD counts as one of a sysop's three),
   the same terms. `hubctl add --kind mud` and `hubctl approve`; on the
   web, "Register a system" gains a choice of type. Its token opens
   **only `tcpmux` routes** at its own name, never web paths (the frp hook
   gets a MUD branch, as nodes have one). Approving a MUD lets it take MUD
   clients: that's its whole point, so no separate grant.
3. **Its place on the map: one the hub makes.** A MUD has nothing that
   reports rooms, as a board's ENiGMA does. So the hub gives each MUD one
   place of its own, its entrance, at its spot on the map, with one portal
   inside, named by the sysop when registering (`--portal`; default
   `main`), which is the route its tunnel opens. The entrance's title
   and a short description are the sysop's, set with `hubctl` or on "Your
   system"; the hub checks them as it checks a board's rooms. Several
   portals, or rooms of the MUD's own drawn on the map, come later with
   the world manifest (§3 of the spec).

   *Accepted by the owner* (2026-12-05). **Going in and coming back:** a
   player goes in through the portal and, when they quit or lose the
   connection, is back at the entrance. While they play they stay there in
   the space, shown as in the MUD ("jacked in"), as someone in a board's
   door is shown now; in an immersive view, their avatar sits at the
   entrance while they play.
4. **The web terminal: a bridge in the hub.** The hub's web terminal
   today talks to a BBS's own WebSocket through its tunnel; a MUD has
   none. So the hub gets a **WebSocket-to-MUD bridge**: a signed-in
   player opens the terminal on the MUD's page, and the hub connects it to
   the MUD's route exactly as the gate does (the same `mudShut` checks,
   the same CONNECT through frps), with the web session in place of a
   key. The same limits as the gate: connections per person and per MUD,
   idle and total time, bytes. Telnet's control codes pass through to the
   terminal as they do for a board's door. This is the one new sensitive
   piece; its tests cover a signed-out visitor, a blocked player, a
   suspended MUD, a portal not on the map and the limits.
5. **Up or down from its tunnel.** A MUD is connected while its `tcpmux`
   route is open. The tunnel check lists `tcpmux` proxies whenever any MUD
   is registered, not only when `mudClients` is on, so its route isn't
   tidied away as gone. A deeper check (reaching the MUD itself) waits.
6. **The schema: rebuild the two tables, and drop the kind check.**
   SQLite can't change a `CHECK` in place, so schema 29 rebuilds `bbs`
   and `bbs_application` with foreign keys off for the swap (three tables
   cascade from `bbs`), then checks them again. The new tables leave the
   kind to the code to check, so the next kind (a world, a game server)
   needs no rebuild. A test migrates a schema-28 database and checks that
   nothing cascading from it was lost. The database is backed up first,
   as always.
7. **The trial: test2's MUD as a system of its own.** AwakeMUD already
   runs on the hub's server beside test2, as a test fixture (as test2
   itself is). It is registered again as its own system, `shadow`, with
   its own agent (a second `frpc` container on its relay's network, its
   own token, the one `tcpmux` route). test2's door and its `awakemud`
   portal stay as they are, so both ways in can be compared. On the
   walkthrough: its place and portal on the map, its directory slot,
   MUDBasher through the gate to `shadow`, the web terminal from its
   page, suspending and resuming it, and a blocked account turned away.

## 2. Steps

1. **Kinds:** `mud` in `LeafKind`; `isBoard` beside `isHeaded`; every
   BBS-only caller found by the survey moved to `isBoard` (the board
   page, terminal, sign-on, art, presence and door APIs, the boards' own
   API sign-in). The application count that names `'bbs'` alone counts
   every headed kind. Tests: a MUD is listed where systems are and is
   absent where only boards belong; a MUD's token is refused by the
   boards' APIs.
2. **Schema 29:** the rebuild and its test (decision 6).
3. **Registration:** `hubctl add --kind mud --portal NAME`, approval,
   rotate-token and the agent config for a MUD (login lines and its one
   `tcpmux` proxy, as `nodeAgentConfig` is); the frp hook's MUD branch;
   "Register a system" with a type, and "Your system" for a MUD (token,
   agent config, the entrance's title and description).
4. **Its place:** the entrance place and portal made by the hub, on the
   map and in the live model, checked by `portalOf`; the gate's
   `mudShut` finding a MUD's portal there; status from its route.
5. **The web terminal's bridge** (decision 4), on the MUD's page at its
   own name, with its limits and tests.
6. **Docs:** headed_leaves.md (step 1 as built), `hubctl.md`,
   `running_a_hub.md`, a short "Running a MUD on the hub" guide for
   sysops (what to run, the agent config), the terms if what they say of
   systems needs it, and the privacy notice if the bridge keeps anything
   new (it shouldn't: the gate's counts only).
7. **Deploy and walk through** (decision 7), backing up the database
   before the schema bump.

## As built

- **Kinds** (`registry.ts`): `mud` beside `bbs` and `node`, with
  `isBoard`, `KindLabels` and `LeafKinds`. *A departure from step 1:*
  rather than moving BBS-only callers to a new check, `get`, `list`,
  `listForSysop`, `getByDid` and `authenticateBoard` now mean a BBS alone,
  and `system`/`systems` are asked for where systems are listed (Your
  systems, `hubctl list` and `show`, the MUD gate). A place that forgets
  MUDs keeps them out, as nodes were kept out.
- **Schema 29:** `bbs` and `bbs_application` made again without the
  kind's `CHECK` (foreign keys off for the swap, `foreign_key_check`
  before commit; tested on a schema-28 copy with open proxies and a
  node's list kept); `bbs_application.portal`; `mud_entrance` (name,
  portal, title, description). A MUD's own port is kept as its web port
  (`MudPort`, 4000), for its agent config.
- **Its tunnel** (`frp_plugin.ts`): a MUD's token opens a `tcpmux` proxy
  for its entrance's portal and nothing else; `mudAgentConfig` gives the
  agent that one route. *A departure from decision 5:* a MUD needs
  `mudClients.enabled` (its route goes through the gate's frps port), so
  the tunnel check lists `tcpmux` proxies whenever that's on, as before.
- **Its entrance** (`mud_leaf.ts`, `site.ts`): a place owned by the MUD,
  hung behind a door named for it in the entryway (or where an admin moves
  its door) through the same `setBoard` a board's rooms use; open while
  the MUD is active and rated in; made again from the registry every 30
  seconds and at once when its sysop changes it on the site.
- **Registration:** `hubctl add --kind mud [--portal] [--mud-port]
  [--local-ip]`, `hubctl mud entrance`; on the site, Register offers a
  MUD, Your systems lists it "(MUD)" with its entrance's form, and New
  token gives its agent config; MUD applications wait on the admin page.
- **The web terminal** (`mud_bridge.ts`): *a departure from decision 4:*
  served at the hub's own address, `/mud/play/NAME/` (enig-term's files,
  its `config.json` locked to the bridge), not at the MUD's, since the
  edge sends a system's `/ws` down its tunnel and a MUD has no web server;
  no change to the edge's config. Its WebSocket (`/mud/play/NAME/ws`,
  binary messages, `websocket.ts` gained them) is taken only from the
  hub's pages and signed in, checked with the gate's `mudShut` and limits
  (`maxConnections`, `perKey` a person a MUD), rechecked each minute, and
  dialled through frps as the gate does. enig-term negotiates telnet
  itself but never echoes, so the bridge's `LineEditor` echoes and edits
  a line (backspace, ^U, arrows dropped, 1000 characters) and sends it
  whole, and passes keys straight on, unechoed, while the MUD says WILL
  ECHO.
- **The map:** a MUD's portal opens its terminal while it's connected,
  and "MUD client" beside it opens the key page, as a board's. Its own
  address (`NAME.<domain>/`) is a page of the two ways in.
- **"Jacked in":** for now a player stands by the portal, as for a
  board's MUD; being shown as in the MUD while the bridge or gate holds
  them open is left for later.
- **Policies:** the privacy notice says the web terminal's connections
  are logged as the gate's; the terms say a system is a BBS or a MUD.
- Tests: `mud_leaf.test.ts` (the registry, schema 29, the tunnel, the
  entrance and gate, the terminal and its WebSocket through the site),
  `mud_bridge.test.ts` (the line editor, the bridge's checks and limits),
  `site.test.ts` (registering a MUD on the site).

## Walked through

2026-12-06, on the public hub (`10c339a`, schema 29, then fixes), with
`shadow`: test2's AwakeMUD registered again as a MUD of its own, its own
agent (`shadowmud-agent`) to the same relay, portal `awakemud`, entrance
"Seattle, 2064". test2's door and its own route stay, so both ways in
reach the one game.
- The entrance behind its door in the entryway; its own address,
  `shadow.hub.cyberspace.nexus`, a page of the two ways in.
- **In the browser:** through the portal to AwakeMUD's login; typing
  echoed and edited by the bridge, the password hidden while the MUD
  echoed.
- **From MUDBasher,** through the gate with a key for `shadow`.
- **Suspended** from hubctl: its tunnel cut 12 seconds later, the
  browser session closed, the portal offline and the player moved out to
  the entryway; resumed, its agent connected again by itself.

Found on the way, and fixed:
- The edge was refused a certificate for the MUD's own address:
  `bbsForHost` asked `registry.get`, a BBS alone since the split
  (`cf4d9f4`).
- The browser said "could not connect" though the hub had put the player
  through: enig-term asks for the `telnet` subprotocol, and a browser
  drops a connection whose server doesn't say it back (`ac363ce`). The
  test now asks for it as enig-term does.
- A suspended MUD's players were told "shadow closed the connection":
  the tunnel is cut before the minute's recheck. The bridge now asks the
  hub why when a MUD goes (`e62f2f6`).
- The map had no "MUD client" link by the portal: it asked hub.json and
  grants alone, which the gate didn't; one check, `takesMud`, now serves
  both (`31787c6`).

## 3. Later

- Several portals into one MUD, and its rooms drawn on the map, from the
  world manifest (spec §3).
- **Exits from inside the MUD back to the hub:** a room in the MUD whose
  exit leads to a place in the space, not just quitting to the entrance.
  It needs the MUD's own code to say so, most likely an out-of-band
  message over telnet (GMCP, which many MUDs speak) that the gate and the
  bridge read, "leave to <place>", checked by the hub as any move is.
- A deeper status check, reaching the MUD itself.
- Worlds in 3D and game servers over UDP (spec §4, steps 2 and 3).
- A player's MUD character linked to their hub account (as sign-on does
  for boards), if MUDs want it.
