# Build: MUD clients over TLS

Status: planned 2026-12-03; decisions accepted the same day (the gate on
the hub, port 4443, and a line in the privacy notice). **Steps 1 to 3
built** the same day (§3, "As built"). **Deployed** 2026-12-03 and
**walked through** on the public hub 2026-12-04 from an iPhone client
(§3, "Walked through"); Mudlet, TinTin++ and GMCP not tried yet. The
second step of
[mud_research.md](mud_research.md)'s direction, after the browser path
([build_mud_trial.md](build_mud_trial.md), done). Hub plan H30.

Today the only way into AwakeMUD is the browser: a portal on the map
opens test2's terminal, and a door bridges to the MUD. Players who use a
MUD client (Mudlet, TinTin++, Blightmud) want to connect from it, with
its maps, triggers and GMCP. This plan gives them that, without opening
the MUD to the internet, and with the same rule as the portal: only the
people the room lets in reach the MUD's login.

## What there is to build on

- **The MUD is closed.** It listens only on test2's internal Docker
  network. Nothing on the host reaches it, and test2's tunnel agent
  (frpc) runs on the host.
- **Boards reach the hub only through frp**, and the hub allows only
  `http` proxies (`frp_plugin.ts`), with no raw ports (`allowPorts = []`).
- **frps can route a TCP stream by an HTTP CONNECT** (`tcpmux`): a client
  sends `CONNECT test2.hub.cyberspace.nexus`, and frps passes the rest of
  the stream to that board's `tcpmux` proxy. MUD clients don't send it,
  but the hub can for them. frps listens for it on `proxyBindAddr`, which
  is `127.0.0.1` on the hub (checked in frp 0.72's source), so only the
  hub can open one.
- **The hub already decides who goes through a portal:** `/signon/<board>`
  checks the room's `enter` list and the portal before anyone goes on.
- **The edge's certificate for the hub's own name** is already copied
  where the hub's group can read it (`/etc/hub/tunnel-tls`, renewed
  daily by `tunnel-cert.sh`).

## 1. Decisions

1. **The hub runs the gate.** A small TLS server in the hub's control
   plane, on a port of its own (**4443**). It ends TLS with the
   hub's own certificate, asks for a **MUD key**, checks it, and then
   connects through frps to the board. Everyone uses one address
   (`hub.cyberspace.nexus:4443`); the key says which MUD. So:
   - boards need no certificates, and nothing depends on whether a client
     sends the name it's connecting to (SNI);
   - the hub sees the game's traffic, as it already sees the browser
     terminal's.

   *The other way*, the gate on the board (in the fork), keeps the hub
   from seeing the game and lets the board's own login and bans decide.
   But it needs a certificate per board and SNI support in every client,
   plus a key menu, a key store and a TLS server in ENiGMA. That can
   come later if a board wants it; the hub's gate doesn't rule it out.
2. **The key is personal, made at the hub, for one MUD.** Someone signed
   in at the hub who may go through the portal (the same check as
   `/signon/<board>?portal=`) can make a key for it on a page linked from
   the portal. The key is shown once; the hub keeps only its hash. It can
   be replaced or removed there, and from `/me`. At most one key per
   person per MUD.
3. **Checked at every connection, not only when made.** The gate lets a
   key through only while:
   - the person may still enter the room (its `enter` list, so leaving
     test2's members shuts them out);
   - they aren't blocked or suspended at the hub, and the board isn't
     suspended;
   - the board still lists the portal, and its MUD proxy is up.
4. **The connection passes through untouched** once the key is right.
   The gate says one plain line ("MUD key:") and reads one line, sending
   no telnet negotiation of its own. Anything the client negotiates
   before the key (telnet's IAC sequences) is held and passed to the MUD
   first, so GMCP and the rest still work. A wrong key, or none within
   30 seconds, closes the connection.
5. **The MUD sees its own login.** Characters and passwords stay the
   MUD's, as in the browser. The MUD isn't told who connected (it sees
   the board's relay, as with the door today).
6. **A board opts in, and the hub agrees.**
   - On the board: a relay that reaches the MUD (for test2, a small
     container on the MUD's network, published to `127.0.0.1` only), and
     a `tcpmux` proxy in its agent, named after the portal.
   - On the hub: `hub.json` `mudClients` (`enabled`, `port`, and `boards`,
     like `signOn.boards`), and a new thing a board can ask for on `/bbs`:
     "MUD clients" (the access requests from H29).
   - The frp hook lets a `tcpmux` proxy through only for a board allowed
     MUD clients, with the board's own subdomain and a portal's name to
     route by (`routeByHTTPUser`), and nothing else.
7. **Limits against abuse:** at most 3 connections at once per key; 10
   wrong keys from one address in 10 minutes, then that address waits;
   a cap on all gate connections (proposed: 200). The board's tunnel
   keeps its bandwidth limit.
8. **Kept, and said in the privacy notice.** The hub keeps each key's
   hash, when it was made and last used, and logs each connection (who,
   which MUD, when, from what address) for the usual three months. The
   privacy notice gets a line saying so. It's a change to the legal
   pages, so it's yours to check before it goes up.

## 2. What's added

**In the hub:**
- `mud_gate.ts`: the TLS server; the key prompt and the hold for telnet
  negotiation; the checks; CONNECT through frps; the limits. It reloads
  the certificate when the file changes.
- Keys in the registry (a schema bump): `mud_key` (hash, DID, board,
  portal, made, last used).
- The frp hook: `tcpmux` proxies, as decision 6 says. The frps config
  gets `tcpmuxHTTPConnectPort` (on `127.0.0.1`, as the other vhosts).
- The key page (`/mud/<board>/<portal>`): the address, the key (once),
  Replace and Remove, and how to set up Mudlet and TinTin++. A link to it
  beside the portal on the map, shown only when the MUD takes clients.
  Keys on `/me`.
- "MUD clients" as a thing a board may ask for (`access.ts`).
- `hubctl mud keys [BOARD]` and `hubctl mud revoke ID`; the log.
- Docs: running_a_hub.md (the port, the firewall), hubctl.md,
  joining_a_hub.md (a board's relay and proxy), and a page for players.

**On test2** (its config and the server, not the fork):
- The relay container, started by `mud.sh`.
- The `tcpmux` proxy in `/srv/test2bbs/agent.toml`.

**On the server:** the firewall opens the gate's port.

## 3. Steps

1. The frp side: the hook and frps config, with tests that a `tcpmux`
   proxy is refused unless allowed, and the end-to-end test
   (`hub/test/e2e.sh`) with a real frps and frpc and a stand-in MUD.
2. Keys and the gate, with tests: the right key passes and the stream is
   untouched; telnet negotiation before the key reaches the MUD; a wrong
   key, a slow one, a revoked one, someone no longer allowed into the
   room, and the limits.
3. The key page, the map's link, `/me`, the ask on `/bbs`, hubctl, docs.
4. Deploy (schema bump, database backed up first; the firewall; frps
   restarted with the new config; test2's relay and proxy).
5. Walk through as cnx-tester1: make a key, connect from Mudlet and from
   TinTin++, log in, check that GMCP works (Mudlet's map or its GMCP
   panel). Replace the key, and the old one fails. zerosquaredio, not a
   test2 member, can't make one.

### As built (steps 1 to 3)

- **The hub:** `mud_gate.ts` (the gate: `KeyReader` holds the client's
  telnet negotiation and reads the key's line; the checks, the CONNECT
  through frps, the limits, and a check every minute of those through);
  `mud_keys.ts` (registry schema 23: `mud_key`, and `tunnel_proxy.route`,
  the portal a MUD proxy serves). `hub.json`'s `mudClients`. The gate
  starts with the control plane when it's on and the tunnel has a
  certificate, and reads the certificate again within ten minutes of it
  changing.
- **The frp hook** takes a `tcpmux` proxy only from a board allowed MUD
  clients (`takesMudClients`: `mudClients.boards`, or a grant of the new
  ask "mud-clients"), with multiplexer `httpconnect`, its own subdomain and
  a portal's name in `routeByHTTPUser`; nothing else (no passwords, custom
  domains or locations). frps gets `tcpmuxHTTPConnectPort` when the gate is
  on.
- **The site:** `mudShut` (the gate's check, shared with the key page:
  the board active and allowed, the portal on the map, no space block, and
  the room's list, with `portalShut` now built on the same
  `roomKeepsOut`); the key page at `/mud?bbs=&portal=` (the key shown once,
  `no-store`; Replace, Remove); "Your MUD keys" on `/me`; removing a profile
  removes its keys. The map shows "MUD client" under a portal whose board
  takes MUD clients and whose MUD proxy is up.
- **hubctl:** `mud keys [BOARD]`, `mud revoke ID` (logged as
  `mud-key-revoke`), and `mud proxy BOARD PORTAL PORT` (the agent's lines).
- **test2's side:** `mud.sh` starts a relay (socat, `test2mud-relay`) on
  the MUD's network and its own, published at `127.0.0.1:18820` only.
- **Tests:** `test/mud_clients.test.ts` (the hook, settings, keys, the
  key reader, the gate against a stand-in frps and MUD, the key page), and
  `hub/test/e2e_mud.sh` with real frps and frpc (22 checks, passed on the
  dev VM): a CONNECT reaches only that board's portal, the gate's TLS and
  key prompt in the running hub, and five dishonest MUD proxies refused.
- **Departures:** the key page is `/mud?bbs=&portal=` rather than a path
  (portal names may have spaces). The gate also limits new connections to
  20 a minute from one address. The privacy notice's draft is in
  `hub/policy/privacy.html`, to be read before it goes up.

### Walked through (2026-12-03 and 4)

On the public hub (`f361a0b`, then the fixes below), as cnx-tester1 from
MUDBasher on an iPhone:

- test2 asked for "MUD clients" on `/bbs`; zerosquaredio approved it. The
  hub took test2's MUD proxy (`mud-awakemud`, route `awakemud`) and the
  map showed "MUD client" in the Shadowrun room.
- cnx-tester1 made a key on the key page, connected to
  `hub.cyberspace.nexus:4443` over TLS, gave the key, and reached
  AwakeMUD's login.
- Making a new key cut the open connection at once ("Your MUD key was
  replaced or removed").
- zerosquaredio, not a test2 member, was refused a key, and has none on
  `/me`.

Found and fixed on the way:

- **The hub forgot MUD proxies** (`93c8c85`): its tunnel check every 15
  seconds asked frps only for `http` proxies, so it closed the `tcpmux`
  one moments after approving it. It now asks for both kinds when the
  gate is on.
- **The map's link was cut off** (`c8aef52`) below a portal by the map's
  bottom edge; it goes above the portal there.
- **What fails before a key is logged** (`7e7e3c5`, `97d29fc`): once a
  minute, counts by kind, without addresses (TLS failing and why, no key,
  an empty line, a line that isn't a key, a key not known here, turned
  away).
- **The prompt ends with telnet's go ahead** (`97d29fc`), since it has no
  newline.
- **A client that doesn't start TLS is told to** (`09ce1d9`): the port
  looks at the first byte; plain text, or nothing for 1.5 seconds, gets a
  plain line saying the gate takes secure connections only. TLS then runs
  over a stream that gives back the byte read (TLS over the socket itself
  misses it).

Notes:

- **MUDBasher** guesses whether a server takes TLS. With autoconnect on it
  kept picking plain text and hung at "Connecting..."; with autoconnect
  off it connected over TLS. Its probes also try SSL and TLS 1.0 and 1.1,
  which the gate refuses (TLS 1.2 and up).
- **A pasted key that misses `mud_`** (32 characters, not 36) is an easy
  slip on a phone; the gate says it isn't a key.
- **Not yet checked live:** Mudlet and TinTin++, GMCP, and an old key
  refused after replacing (the tests cover it). The privacy notice with
  the MUD gate's paragraph isn't on the server yet.

## 4. Later

- The gate on the board instead (decision 1's other way), if a board
  wants the hub out of its game's traffic.
- A board's own MUD on its own machine: the same relay and proxy, with
  the MUD on `127.0.0.1` there.
- Telling the MUD who connected (for example, a line the MUD can read
  before its login), if a MUD wants to use the hub's identity.
