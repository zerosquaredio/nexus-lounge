# Hub Development Plan

Status: Draft
Last updated: 2026-11-25

This plan breaks the hub ([hub.md](hub.md)) into features and milestones. The
hub lives in this repo under `hub/` and is independent of the BBS software;
it works with any BBS that serves HTTPS and WebSocket, ENiGMA½ included. The
BBS-side work is in [development_plan.md](development_plan.md).

## 1. Principles

- **Reuse, don't build, the tunnel.** Tunneling is solved networking. Use an
  existing, maintained tunnel server and client, and write only the parts that
  are specific to us: registration, AT identity, routing policy, directory, and
  status.
- **Small, boring deployment.** One VPS, a handful of containers, SQLite until
  proven insufficient.
- **Allowlist by default.** The hub forwards only the BBS endpoints listed in
  [hub.md](hub.md) §4. Everything else is answered by the hub or returns 404.
- **No lock-in.** Nothing a BBS does for the hub prevents it from switching to
  its own tunnel or another hub. The hub software is runnable by anyone.
- **Honest about trust.** TLS terminates at the hub in v1, so the hub operator
  can read traffic. This is stated plainly to sysops and users.
- **AT, not Bluesky.** The hub depends on the AT Protocol, not on Bluesky's
  services: a network without Bluesky should be able to run it, with
  anything Bluesky-specific behind a setting. What still assumes Bluesky,
  and making it optional later: [development plan](development_plan.md)
  §1.5.

## 2. Architecture

```
                          ┌───────────────────────── Hub VPS ─────────────────────────┐
 users ── HTTPS/WSS ──>   │  Edge (Caddy)  ──>  Tunnel server (frps)  <── tunnel ──── │ ── BBS agent (frpc)
 *.hub.cyberspace.nexus   │  on-demand TLS      per-BBS routing                       │    on sysop's machine
                          │  allowlist                │                               │
                          │      │                    │ auth hooks                    │
                          │      └──────>  Control plane (hub app)  <─────────────────┤
                          │                registration, registry, handles,           │
                          │                pages, status, directory                   │
                          │                     │            │                        │
                          └─────────────────────┼────────────┼────────────────────────┘
                                                │            │
                                   AT OAuth (sysops)    Jetstream (directory),
                                                        hub AT account (status)
```

| Component | Role | Implementation |
|---|---|---|
| **Edge** | Public HTTPS on 443; TLS for `*.hub.cyberspace.nexus`; routes by host and path; enforces the endpoint allowlist; rate limits | **Caddy** with **on-demand TLS**: a certificate per BBS subdomain on first use, via HTTP validation, after Caddy asks the control plane whether the name is registered. Needs only a wildcard DNS record, no DNS API. Wildcard certificates (DNS-01) remain an option for hubs whose DNS provider has an API. |
| **Tunnel server** | Accepts outbound tunnels from BBS agents and forwards requests down them | **frp** (`frps`), confirmed by spike H0.2 |
| **Tunnel agent** | Runs next to the BBS; connects out to the hub; forwards to the BBS's local web and WebSocket ports | **frp** (`frpc`) with a generated config |
| **Control plane** | Sysop registration (AT OAuth), BBS registry, tunnel tokens, handle verification, hub pages, observed status, directory, admin tools | **TypeScript** (Node.js), using the official AT libraries |
| **Database** | Registrations, tokens (hashed), status, directory index | **SQLite** |

Since the first slice of the common space (H13 to H19), the control plane
also serves the hub's site, the live model's stream and assets, and a chat
server, **freeq**, runs beside it as its own process on loopback, reached
only through the control plane (H15).

### 2.1 Why these choices

- **TypeScript for the control plane:** it is almost entirely AT work (OAuth,
  Jetstream, writing records), and the official AT libraries are TypeScript.
- **frp for tunnels:** mature, self-hostable, supports subdomain-based HTTP
  routing, path-based routing within a subdomain (`locations`), WebSocket, and
  a **server plugin API** that calls out to our control plane to approve logins
  and proxies. That hook is what lets the control plane enforce "this token
  may only serve this subdomain, with only these paths." Alternatives if the
  spike fails: rathole, chisel, or a custom tunnel over WebSocket.
- **Caddy in front:** keeps TLS and the allowlist in one well-understood
  place, independent of the tunnel software.

### 2.2 Repo layout

```
hub/
  control/    control plane (TypeScript); also generates the Caddy, frps
              and per-BBS agent configs, so they can't drift apart;
              fonts/ holds the VGA web font
  policy/     terms of service and privacy notice
  test/       end-to-end tests
scripts/      deploy.sh: deploy the hub, roll back, build and swap board images
art/          the project's own ANSI art, and the code that draws it
```

## 3. Configuration model

Hub configuration is a JSON file, `hub.json` (decided 2026-11-09: no parser
to depend on). The main settings, with their defaults; all of them, with
comments, are in `hub/control/src/config.ts`:

```jsonc
{
  "domain": "hub.cyberspace.nexus",       // BBSes get <name>.<domain>
  "edge": { "tls": "internal" },          // or "onDemand": public certificates,
                                          // one per registered name (H1)
  "tunnel": { "bindPort": 7000, "heartbeatSeconds": 20, "bandwidthLimit": "1MB" },
  "registration": {
    "open": true,                         // false: only the admin registers BBSes
    "approval": true,                     // the admin approves applications (H9)
    "minAccountAgeDays": 30,
    "maxBbsPerSysop": 3,
    "reservedNames": ["www", "api", "admin", "…"]
  },
  "observedStatus": { "enabled": true },  // from the hub's own AT account (H6)
  "directory": {
    "enabled": true, "scope": "network", "ratings": ["general"],
    "nsidPrefix": "nexus.cyberspace.dev"
  },
  "space": {                              // the common space (H13 to H19)
    "enabled": false, "join": "members", "vouchedFrom": [],
    "chat": { "enabled": false, "room": "#space", "reportMinutes": 5 },
    "live": { "enabled": false }
  },
  "assets": { "library": "" },            // a baked art library to serve (H20)
  "webTerminal": { "root": "", "digest": "" },  // the pinned enig-term release
  "contact": { "abuse": "" },
  "policy": { "operator": "", "minimumAge": 16 }
}
```

- **Secrets aren't in it:** the tunnel server's admin password and the chat
  secret come from the environment; the hub's AT account is connected with
  `hub-account connect` and kept in the registry (H6).
- **The paths forwarded to BBSes** ([hub.md](hub.md) §4) are fixed in the
  code, not a setting: `/ws`, `/_enig/atproto/`, `/_enig/handoff/`,
  `/_enig/signin` and `/_enig/signout` today. `/assets/` (F21), `/peer`
  (F12) and `/_enig/verify/` (F7) are added when those features need them
  (§5.2).
- The public hub runs with `registration.open: false` for now.

BBS side (generated for the sysop at registration): an `frpc` config with the
hub address, the BBS's tunnel token, and its two local targets (ENiGMA½ web
and WebSocket ports; [enigma_integration.md](enigma_integration.md) §6).

## 4. Features

### H0. Groundwork

| | |
|---|---|
| Implements | VPS; DNS records `hub` and `*.hub` → VPS in Gandi LiveDNS for `cyberspace.nexus`; three spikes: **H0.1** Caddy on-demand TLS with an `ask` endpoint; **H0.2** frp evaluation (subdomain and path routing, WebSocket, server plugin hooks able to reject a proxy that claims another subdomain or a disallowed path); **H0.3** Jetstream consumer filtered to our record types |
| Depends on | VPS. Gandi LiveDNS accepts wildcard records and has an API, so DNS-01 wildcard certificates are also possible later. |
| Status | The three spikes are done locally (2026-11-08; results below): frp, Caddy's ask-first certificates, and Jetstream all confirmed. The public server, DNS and real certificates remain |
| Done when | A throwaway test BBS (§6; never the personal dev VM) is reachable at `test.hub.cyberspace.nexus` through frp with a valid certificate; an unregistered name gets no certificate; the frp plugin hook can veto a proxy |

**H0.2 result: frp confirmed** (2026-11-08; frp 0.72.0, run on the dev VM
on its loopback address only, in front of the test ENiGMA½).

What worked:

- **Routing** by subdomain and path, several local targets per BBS (the
  web port and the WebSocket port). Paths not claimed get a 404 from the
  tunnel server without reaching the BBS.
- **A terminal session over WebSocket** through `/ws`, held idle for 100
  seconds without dropping.
- **The approval hook** (frp's server plugin, an HTTP call to the control
  plane on every login and every proxy). A stand-in refused each of: a
  wrong token; another BBS's subdomain; the path `/`; no paths at all; a
  TCP proxy; a custom domain; a path with `..` in it. Nothing was opened
  for any of them.
- **It fails closed:** with the hook unreachable, new agents are refused,
  while tunnels already up keep serving.
- **Recovery:** the agent was back 2 seconds after the tunnel server
  restarted. The hook is told when a BBS's proxies close (for observed
  status, H6): at once for a clean stop or a killed agent, and within
  about 15 seconds for an agent that goes silent.

What frp doesn't do, so the edge (H1) or the generated agent config (H2)
must:

1. **Paths are matched as raw prefixes and passed on unchanged.**
   `/assets/../admin` matched `/assets/` and reached the BBS as written,
   where a web server could resolve it to `/admin`. The edge must refuse
   any path with dot segments, encoded slashes or backslashes before it
   reaches the tunnel. Prefix matching also means `/_enig/signinX` reaches
   the BBS; exact paths are the edge's job too.
2. **A visitor's own `X-Forwarded-For` is kept,** with the tunnel
   server's view appended. The edge must replace it, and the BBS's
   trusted-proxy setting must expect the extra hop (requests arrive from
   the agent on `127.0.0.1`).
3. **`X-Forwarded-Proto` is overwritten with `http`,** since the tunnel
   server speaks plain HTTP behind the edge. ENiGMA½ treats a WebSocket
   connection as secure only when it says `https`, and AT login needs a
   secure connection, so the generated agent config sets it
   (`requestHeaders.set.x-forwarded-proto = "https"`; checked).
4. **No path rewriting.** `/ws` arrives as `/ws`. ENiGMA½'s WebSocket
   server accepts any path, so this needs nothing.
5. **No per-BBS tokens of its own** (its built-in token is one shared
   secret). Each BBS's token travels as client metadata and the hook
   checks it, which works. To do in H2: make sure the agent's connection
   is encrypted and checks the hub's certificate, since the token crosses
   it.

For H2, the hook must allow only: proxy type `http`; no custom domains;
the BBS's own subdomain; a non-empty list of paths, each exactly on the
allowlist; and none of frp's other routing options (groups, routing by
HTTP user, host rewriting).

**H0.1 result: Caddy's ask-first certificates work** (2026-11-08; Caddy
2.11.9 on the dev VM's loopback address, in front of the frp setup above,
with Caddy's own test certificate authority in place of a public one).

- **Certificates only for registered names.** The first request for a
  registered BBS's name got a certificate, after Caddy asked the control
  plane. An unregistered name under the hub's domain, and a foreign
  domain, were both denied: the connection failed and no certificate was
  made. Caddy asks again on every attempt for a denied name (5 attempts,
  5 asks) and never again for a name it holds a certificate for, so the
  ask endpoint must be cheap, and the edge rate limited.
- **The whole chain works:** a browser-style request, and a terminal
  session over `wss://`, through Caddy, the tunnel, and the agent to the
  test BBS.
- **Caddy covers the gaps frp left** (above), with three things to get
  right in H1:
  1. *Odd paths are refused* (400) by a rule on the raw path: dot
     segments, doubled or encoded slashes, backslashes and encoded
     nulls. The query string is left alone, so an OAuth callback's
     encoded `iss` still passes.
  2. *Order matters.* Caddy runs `handle` blocks before a bare
     `respond`, so the rule must itself be the first `handle` block. My
     first attempt put it outside, and it silently never ran: `/assets//x`
     and a path with a backslash went through. H1's tests must include
     these cases, so a mistake like that can't pass unnoticed.
  3. *Forwarded headers.* Caddy drops a visitor's own `X-Forwarded-For`
     and sets the real one. It does not drop `X-Real-IP`, which ENiGMA½
     also reads, so the edge removes it. The BBS then sees the visitor's
     address followed by one hub-internal hop, arriving from the agent on
     loopback, which its trusted-proxy setting must allow for (F10).
- The hub answering `/` and `/.well-known/atproto-did` itself, and exact
  paths (`/_enig/signin` but not `/_enig/signinX`), work as path rules.

Not testable locally: real certificates by HTTP validation, which need
the public server and DNS.

**H0.3 result: Jetstream delivers our records** (2026-11-08). A consumer
subscribed with `wantedCollections=nexus.cyberspace.dev.leaf.*` on a
public Jetstream instance connected in under half a second, and received
the test BBS's status record about 230 ms after the BBS wrote it, with
the record's content. Notes for H7:

- Identity and account events for every account on the network arrive
  whatever the filter (about one every two seconds), and must be ignored.
- Rewriting a record with unchanged content produces no event, as
  expected, so the listing's "only when it changes" rule (F9) costs
  nothing here.
- Jetstream only carries what happens while connected (plus a short
  replay by cursor). For BBSes that published earlier, the relay's
  `com.atproto.sync.listReposByCollection` lists every account holding a
  given record type: asked for the listing type, it returned the test
  BBS. So the directory can fill itself at startup, then follow the
  stream.

**H0 is done as far as it can be locally.** Remaining for the public
server: DNS, and real certificates.

### Progress: HM1 working locally (2026-11-09)

The first code is in [`hub/`](../../hub/README.md): the control plane
(`hub/control/`, TypeScript run directly by Node 24, with Node's own
SQLite: no runtime dependencies) and an end-to-end test (`hub/test/e2e.sh`).
On the dev VM, on `127.0.0.1` with Caddy's test CA, the whole chain works in
front of the test ENiGMA½: Caddy, frps and the agent run from configs the
hub generates, a terminal session opens over `wss://`, and the end-to-end
test's 44 checks pass, including ten dishonest agents. 39 unit tests.

Built: H1 and H2 as specified (with the spike findings above), and H3's
minimal form, the admin command line (`add`, `list`, `show`, `suspend`,
`resume`, `rotate-token`, `set-did`, `remove`, and the generated configs).
Also handle verification (H4's hub side) and connect/disconnect tracking
(the start of H6). Decided or found while building:

- **The hub's config is JSON,** not YAML: no parser to depend on.
- **Suspension** refuses logins, new routes and new certificates at once,
  but can't cut a tunnel that is already open: frp's agents send no
  heartbeats by default, and a dishonest agent could stop them. Restarting
  the tunnel server cuts it (every other BBS is back within seconds). A
  per-request check (frp's `NewWorkConn` hook) would cut it at once, but
  would make every visitor request depend on the control plane; not done.
- **A bug found end to end:** Node closes idle connections after 5
  seconds, while frps reuses them for up to 90, so now and then a hook
  call failed and frps refused an honest agent. The control plane now
  keeps idle connections for 120 seconds.
- **Checks to keep in H1's tests:** the BBS's own rate limits (ENiGMA½
  limits its sign-in page to 20 requests in 10 minutes) can make a
  test pass for the wrong reason; the end-to-end test probes the tunnel
  with `/ws`, which isn't limited.

**H3, self-registration, working locally** (2026-11-09). The hub's own
site (served at the hub's domain, behind the edge): a sysop signs in with
their AT account, registers a BBS by name and local ports, and gets its
token and agent config once; they can make a new token (the old one stops
at once) or remove a BBS, only their own. Tested live: a sysop signed in
with a real Bluesky account through an SSH tunnel, registered
`cyberspacebbs`, made a new token, and the agent config from the page
connected the test ENiGMA½ through the hub. 55 unit tests; the end-to-end
test still passes.

- **Sign-in asks for identity only** (the `atproto` scope), and the hub
  signs the AT session out as soon as it knows the DID, so it holds no AT
  tokens. Its own browser session is a random token, hashed, `HttpOnly`,
  `SameSite=Lax`, for 7 days.
- Forms are accepted only from the site's own origin; sign-in attempts are
  limited per address and changes per sysop; every page is `no-store`
  with a strict content security policy.
- **The registration policy:** `registration.open` (default on);
  `maxBbsPerSysop` (3). Sysop bans and approval come with H8 and H9.
- **Only the loopback client so far.** Signing in at a public `https://`
  address needs the hub's own client metadata and signing key, as the BBS
  has (F3); it comes with the public server, and the site says so plainly
  if configured for it.

**H5, a BBS's page and web terminal, working locally** (2026-11-09). At
`name.<domain>`, the hub serves the BBS's page (online now, or when it was
last seen) with "Connect in your browser", and its own copy of enig-term at
`/_enig/ws-term/`, the same path the BBS uses, so web sign-in's redirect
works through the hub unchanged. enig-term runs in the visitor's browser;
the hub only serves its files, and a `config.json` made per BBS, locked to
`wss://name.<domain>/ws`, which the edge forwards down that BBS's tunnel.
Tested in a browser: the page showed the test BBS online, and the hub's
enig-term connected through the tunnel to its login screen. 65 unit tests.

- **The release is pinned:** the hub reads the files once, serves only
  those, by exact path, and can refuse a copy that doesn't match a
  fingerprint (`webTerminal.digest`, printed by `web-terminal-digest`).
- **Its own security policy,** which the BBS doesn't send: scripts from
  the hub only, plus enig-term's one inline script by hash and
  WebAssembly; connections only to that BBS; no framing. No violations in
  the browser test.
- **Development trick:** a dev hub named `hub.localhost` lets a browser
  reach any `name.hub.localhost` through one SSH tunnel, since browsers
  send all of `*.localhost` to the local machine. The browser was given a
  session that accepts Caddy's test certificate, rather than trusting
  Caddy's test authority system-wide.
- **The description, hours and ways to connect** come from the BBS's
  listing, with the directory (H7). For one-click login through the hub,
  the BBS must know its public address, `https://name.<domain>` (F10).

**H7, the directory, working locally** (2026-11-09). The hub's own page
is now the directory: "BBSes on this hub" first (online or not, with what
their listings say), then "Elsewhere on the network", marked as listed by
their own accounts and not checked by the hub. Each BBS's page shows its
listing too. Tested against the real network: a sweep found the test BBS's
listing in about a second; with the hub running, the BBS republished its
listing and the change arrived through the stream 8 seconds later, linking
it to its registered name. 85 unit tests.

- **Gathering:** a first sweep asks a relay which accounts hold listings
  (`com.atproto.sync.listReposByCollection`), then fetches them a few at
  a time with pauses. After that a Jetstream, filtered to listing and
  status records, brings changes; the hub saves its place and resumes
  there after a restart. It sweeps again daily, and after any absence
  longer than the stream keeps. A sweep still fetches each listing
  (1 to 2 KB); only unchanged ones aren't rewritten.
- **`directory.scope`:** `network` (the default) or `hub`, which fetches
  only the hub's own BBSes' listings and follows only their accounts.
- **Linking a listing to a registered BBS needs both sides:** the sysop
  names the BBS's account (an optional field on registration, or later on
  their page; a handle is checked both ways against its DID document), and
  that account's listing names the BBS's hub address
  (`https://name.<domain>`). A sysop can't claim another BBS's listing,
  and a listing can't claim a hub name.
- **Anyone can publish a listing,** so every field is checked and cut to
  size, only `https`, `wss`, `ssh` and `telnet` addresses are kept,
  everything is escaped, and the admin can hide accounts
  (`directory hide DID`). Only the ratings in `directory.ratings` are
  shown (`general` by default, [hub.md](hub.md) §5.4).
- **Fetching from addresses others choose** (account servers named in DID
  documents, `did:web` hosts, handles): public `https://` servers only,
  checked when connecting, so DNS can't be switched to an internal address
  in between; size and time limited.
- **The hub's own address** now shows the directory; signing in moved to
  `/signin`.
- Not yet: events (the community calendar records), stats, ads, and ANSI
  banners; the API for apps (§5.2); a large hub's `hub` scope (the stream
  is given the accounts in its address, which keeps it to a few hundred).

Still open, for the public server (the first two are requirements for
public launch, §5.2; both done 2026-11-26):

- **The agent's connection.** Agents must use TLS (the tunnel server
  refuses them otherwise, tested), but don't yet check the hub's
  certificate, so the connection is encrypted but not authenticated.
  Options: give frps a real certificate and the agent its name to check;
  or run the tunnel over `wss://` through the edge on port 443, which also
  helps BBSes on networks that block other ports.
- **Cookies for the whole hub domain.** A BBS can send `Set-Cookie` with
  `Domain=hub.example`, which browsers would then send to every other
  BBS's subdomain. Either the hub's domain goes on the Public Suffix List
  (as `github.io` is), so browsers refuse such cookies, or the edge drops
  them.
- ~~**Stale tunnel records.** If frps stops without closing its proxies, the
  registry still shows those BBSes as connected; H6 reconciles with frps's
  own API.~~ Done with H6 (2026-11-17).

### H1. Edge and routing

| | |
|---|---|
| Implements | Caddy with on-demand TLS (certificates only for registered names); host-based routing to frps; the endpoint allowlist from [hub.md](hub.md) §4; WebSocket passthrough with keepalive; per-BBS rate limits; 404 for everything else |
| Depends on | H0 |
| Status | **Working on the public hub** (2026-11-22; locally 2026-11-09), with public certificates made on demand. Cookies a BBS sets keep to its own name (2026-11-26, §5.2) |
| Done when | Allowed paths reach the BBS; all other paths return 404 without touching the tunnel; WebSocket sessions survive idle periods |

### H2. Tunnel server and agent

| | |
|---|---|
| Implements | `frps` with authentication delegated to the control plane through the server plugin (tokens validated, subdomain and paths enforced); `frpc` config templates for ENiGMA½; agent setup script; reconnection behavior |
| Depends on | H0.2 |
| Status | **Working on the public hub** (2026-11-22; locally 2026-11-09), with heartbeats since H8. Agents check the hub's certificate (2026-11-26, §5.2) |
| Done when | A BBS's agent connects with its token, can serve only its own subdomain and allowed paths, and reconnects automatically after network loss or hub restart |

### H3. Sysop registration and BBS registry

| | |
|---|---|
| Implements | Hub web page "Register a BBS": sysop signs in with AT OAuth (base `atproto` scope); chooses a name (reserved-name and format rules); hub stores the registration keyed to the sysop's DID and issues a tunnel token (shown once, stored hashed); token rotation and revocation; admin CLI (list, suspend, delete) |
| Depends on | H2 |
| Status | **Working on the public hub** (2026-11-22; locally 2026-11-09), where registration is closed and the admin registers boards. Stage 1 of how a BBS proves itself (below) only |
| Done when | A sysop can register, receive a working agent config, rotate the token, and delete the BBS; names can't be claimed twice; admin CLI can suspend a BBS |

Note: before H3 exists, HM1 registers BBSes with the admin CLI only.

**How a BBS proves itself to the hub, in stages** (2026-11-08; the
specs described three different ways):

1. **Tunnel token** (HM1, HM2): the sysop registers with their own AT
   login and gets a token; the tunnel presents it. Simple, and enough
   to start.
2. **The BBS's own DID** (with H4): the registration also records the
   BBS account's DID, and the tunnel additionally proves it with AT
   service auth, so the hub knows the BBS itself, not only its sysop
   ([vision](https://github.com/zerosquaredio/cyberspace-framework/blob/main/docs/vision.md)
   §6.1). Needs the board account to hold a permission for it
   ([development_plan.md](development_plan.md) §6).
3. **Published agreements** (later): the hub's offer and the BBS's
   request and agreement records (vision §4.1) replace the hub's
   private registration as the public statement of the relationship.

### H4. Handle verification

| | |
|---|---|
| Implements | `/.well-known/atproto-did` answered by the hub for each subdomain from the registry ([hub.md](hub.md) §4.1); registering the BBS's own AT account DID |
| Depends on | H3 |
| Done when | A BBS account can set its handle to `name.hub.cyberspace.nexus` and Bluesky verifies it; deleting the registration stops verification immediately |
| Status | **Working on the public hub** (2026-11-23): the test board's own account (`did:plc:athcomsj45k5rxjm7zjavta6`, made for it) took the handle `test.hub.cyberspace.nexus` through Bluesky's "No DNS panel" check, answered by the hub; Bluesky, the public AppView and the PLC directory all show it. Clearing the board's DID (`hubctl set-did test clear`) made the hub answer 404 at once; restored straight after |

### H5. Hub-served pages

| | |
|---|---|
| Implements | Per-BBS info page at `/` (name, description, status, connect button); pinned enig-term release served by the hub and pointed at `wss://name.hub.cyberspace.nexus/ws`; offline page when the tunnel is down, showing when the BBS was last seen and its regular hours (listing `hours`), since part-time boards are normal ([hub.md](hub.md) §6) |
| Depends on | H1, H3; H6 for live status |
| Status | **Working on the public hub** (2026-11-22; locally 2026-11-09): both test boards are used through the hub's web terminal, from PCs and phones |
| Done when | Users can open `https://name.hub.cyberspace.nexus`, see the BBS, and connect in the browser; enig-term files match the pinned SHA-256 |

Coordinate with BBS-side F14 (web sign-in, built 2026-11-07): the sign-in
callback and cookie belong to the BBS, so the info page links to the BBS's
own sign-in route, `/_enig/signin` (with `/_enig/signout`), now on the
allowlist. After signing in, the BBS sends the browser to
`/_enig/ws-term/`; the hub answers that path with its own enig-term
(decided and built 2026-11-09), so the BBS needs no change.

### H6. Observed status

| | |
|---|---|
| Implements | Track agent connect and disconnect (frp server plugin events or frps admin API); publish `observedStatus` records from the hub's AT account ([publishing.md](publishing.md) §3.3); feed the offline page |
| Depends on | H2; hub AT account; record type names (`nexus.cyberspace.*`) |
| Done when | Stopping a BBS's agent updates its observed status within a minute, publicly readable on AT |
| Status | **Working on the public hub** (2026-11-25; locally 2026-11-17), with the hub's account `cyberspacehub.bsky.social` |

**How it works.** frp's hooks already report agents coming and going (a
killed agent's close arrives within a millisecond), so H6 adds three things:

- **The hub's own AT account.** The admin connects it once with `hub-account
  connect HANDLE`. On a public `https://` address it is a public OAuth client
  of its own (metadata at `/oauth/hub-account/client-metadata.json`, the
  browser coming back to `/oauth/hub-account/callback`, signed with sign-in's
  key), so its session lasts; on `127.0.0.1` it is a loopback client, whose
  sessions are short. It asks only for the base scope and
  `repo:nexus.cyberspace.dev.hub.observedStatus`. Its session is stored apart
  from sign-in's, which gives its sessions straight back.
- **Checking frps's own view** every 15 seconds, through frps's admin API
  (on 127.0.0.1, its password from `HUB_FRPS_ADMIN_PASSWORD`, given to both
  programs and kept out of the generated config). It forgets proxies frps no
  longer has, apart from any opened in the last 10 seconds, which frps may
  not list yet; with nothing listening, no BBS is connected. This closes the
  stale tunnel records gap (H0 results).
- **Publishing** one record per BBS with a DID, its key the DID, when its
  state has changed and held for 20 seconds; at most 10 writes a run, and a
  rate limit ends the run. Records of BBSes removed, or whose DID changed,
  are deleted. The `observed` command shows each BBS's state and what was
  published.

**Tested live** (2026-11-17), the test board behind the dev hub on the VM:

| Case | Public record changed after |
|---|---|
| Agent stopped | 33 s |
| Agent started | 32 s |
| frps killed (`kill -9`, so no close was sent) | 36 s |
| frps back; the agent reconnected by itself | 29 s |

Starting the control plane also cleared a stale "connected" left from
before the VM restarted. 14 new tests (99 in all); the end-to-end test
passes (44 checks).

**Tested on the public hub** (2026-11-25), `hub.cyberspace.nexus` with its
two test boards, the account connected as a public client: both boards were
published as connected when it was turned on; stopping board 2's agent
changed its record to disconnected after 34 s, and starting it again changed
it back after 28 s. 2 new tests for the public client.

### H7. Directory

| | |
|---|---|
| Implements | Jetstream consumer indexing BBS listing, status, and event records; directory web page (search, tags, status, upcoming events); later, the same data as XRPC methods under the hub's `did:web` ([hub.md](hub.md) §5) |
| Depends on | H0.3; BBS-side F9 publishing listings |
| Status | **Working on the public hub** (seen 2026-11-25: both test boards listed from their own accounts' records; locally 2026-11-09). Not yet: events, which no BBS publishes (F9), search and tags, and the XRPC methods |
| Done when | A BBS that publishes a listing appears in the directory within minutes, with current status and events |

### H8. Operations and moderation

| | |
|---|---|
| Implements | Abuse reporting form and contact; suspend BBS and ban sysop DID; quotas and bandwidth limits; logging without content; metrics and alerting; database backups; terms of service and privacy notice (including the TLS-termination disclosure) |
| Depends on | H3 |
| Done when | Required before public launch: an abusive BBS can be suspended within minutes, logs contain no message content, and backups restore cleanly |
| Status | **Done** (2026-11-25), on the public hub. Suspension (probation, with a reason for the sysop) cuts an open tunnel within a minute, and bans remove a DID's BBSes for good; logs audited for content and kept 3 months; nightly backups to the dev VM and the NAS, restored and checked; a deploy script with rollback; bandwidth limited per BBS; usage trends and a status for monitors; an abuse report form for anyone; terms of service and privacy notice, with age and rating confirmations. Left to the operator, outside development: the abuse address's mail forward and an uptime monitor on `/status.json`. Legal considerations before HM4 (a lawyer's review of the terms, and whether to register a DMCA agent) are tracked by the operator, not here |

**Suspension and bans** (2026-11-25). frp only checks heartbeats when its
connections aren't multiplexed, so a suspended BBS's open tunnel stayed up
until frps restarted. Agents now send one every `tunnel.heartbeatSeconds`
(20) and frps closes a tunnel with none accepted for three times that; the
control plane refuses a suspended BBS's, as it already did. `ban DID`
suspends every BBS the DID runs or is, and refuses it another; bans,
suspensions and resumptions go in the moderation log. Later the same day,
on the user's direction, a suspension became probation, with a reason shown
to the sysop, and a ban became for good: it removes the DID's BBSes, holding
their names, and keeps the DID on the ban list. Banned people can make new
AT accounts; H9's approval queue and a minimum account age (from the PLC
directory's record of when a DID was made) are the answer to that. **Tested on the public
hub**: with both boards' agent configs given the heartbeat lines, both stayed
connected past the timeout; suspending test2 cut its tunnel after 19 s (the
agent drops the connection itself when its heartbeat is refused, and can't
log in again), and resuming it brought it back after 12 s. 2 new tests (204
in all).

**Logging audit** (2026-11-25), of the code and of the public hub's logs
since it started: no message text, report text or secret in any of them.
The control plane logs names, DIDs and fixed reasons; freeq logs connections
and sign-ins; Caddy has no access log; frps logs agents and routes. One path
could have leaked: a hook request frps sent that wasn't JSON would have been
logged with the parse error, which quotes the body and its token; it's now
logged as "not JSON". frps now logs warnings only (two thirds of its log was
the control plane's own polling, and the control plane logs every login and
route). Tests check that tokens, the chat secret, what was said and what a
report says never reach the logs. The public hub keeps its logs 3 months
(`MaxRetentionSec=3month` for the journal), for looking into reports.

**Restore test** (2026-11-25). The newest nightly backup, taken from the
NAS, restored into a scratch hub on the dev VM (on 127.0.0.1 only, with
observed status, the directory and chat off, so it reached nothing and
never touched the hub's AT account): the database passed its integrity
check and upgraded from schema 6 to 7 at start; both BBSes kept their
sysops and DIDs, and the hub answered their handles; each board's agent
token, from its own config in the same backup, still logged in, and a wrong
one was refused; the hub account, profiles, sessions and published records
were all there; the signing key, chat keys and secrets were present; both
boards' databases passed their checks; and the hub's site answered.

**Usage trends and monitoring** (2026-11-25). Logs go after 3 months, so
for the long view the hub keeps a summary in its database, one row a day
for the hub (BBSes registered, active and most connected; people with a
profile, shown and signed in; the most on the map and in the chat at once;
reports and blocks) and one a day for each BBS by name (hours connected,
traffic in and out, most connections at once). It's counted from the
tunnel check every 15 seconds: frps's own counters for each proxy, adding
how much each grew, so frps restarting or its day turning loses nothing.
Totals only: no DIDs, nothing said, no addresses. `hubctl usage` shows it.
Publishing any of it, and naming BBSes in public, waits for the terms of
service. For alerts, `/status.json` on the hub's site answers 503 when the
tunnel server or chat is down, or with `?bbs=NAME`, when that BBS is
offline, for an outside monitoring service to watch. 6 new tests (214 in
all).

### H9. Sysop admission requirements

| | |
|---|---|
| Implements | Optional verification before a sysop may register (approval queue, payment), reusing the attestation model ([attestation.md](attestation.md)) |
| Depends on | H3 |
| Done when | The hub operator can require approval or verification for new registrations |
| Status | **Done** (2026-11-25): an approval queue and a minimum account age; payment and attestation-based verification left for later |

**How it works.** With `registration.approval` on (the default), registering
on the site files an application (the name, ports, the BBS's account, and a
note from the sysop) that holds the name and counts toward the sysop's
limit. The admin approves (`hubctl approve`), which registers the BBS with a
token nobody has, so its sysop makes one on the site ("New token"); or
rejects, with a reason the sysop sees for 30 days. With
`registration.minAccountAgeDays` (30 by default), the site checks when the
sysop's DID first appeared in the PLC directory (`/log/audit`) and turns
away newer accounts; a `did:web` has no such date, so it may only apply
where the admin approves. Together these answer a banned sysop making a new
account. The public hub keeps registration closed for now, so neither is
seen there yet. 7 new tests (235 in all); the age lookup was checked against
the real PLC directory.

### H10. End-to-end privacy (later)

TLS passthrough by SNI, or end-to-end encryption inside the tunnel, so the hub
can't read traffic ([hub.md](hub.md) §7). Research item.

### H11. Hosted accounts (later)

A PDS running beside the hub to create BBS AT accounts automatically at
registration ([hub.md](hub.md) §1.2, [publishing.md](publishing.md) §7).
The same PDS can create **user** accounts, so "sign up at the hub" gives
someone a real, portable AT account (handle like `alice.hub.example`)
without going to Bluesky
([vision](https://github.com/zerosquaredio/cyberspace-framework/blob/main/docs/vision.md)
§6.3). Sysops of hosted BBS accounts still hold their DID's rotation key
(vision §6.1).

Open question (2026-11-23): today every name under the hub's domain is a
BBS, and the hub answers handle checks for registered BBSes only. People's
handles there would share those names (a person `test` against the BBS
`test`). Either one registry of names for both, or people under their own
label (such as `alice.people.hub.example`, which needs its own wildcard DNS
and certificates).

### H12. User profiles and vouched identities (split, 2026-11-08)

Now part of the first slice of the common space: profiles are H13, and
vouched identities are part of H14. The original notes are kept below.

- **Profiles:** a small hub profile per user, keyed by DID and created at
  first AT login. No separate hub registration and no passwords.
- **Leaf-vouched identities:** accept short-lived statements signed by a
  registered BBS's DID ("this session is user 42, `alice`, on coolbbs"), and
  show those users as `alice@coolbbs`, so password-only users can take part
  in the common space in a limited way (vision §6.4). Opt-in on both sides:
  the sysop chooses whether their BBS vouches at all, and the hub admin
  chooses which BBSes' vouched users to accept and what they may do, per
  feature (for example chat but not voice). Needs a small BBS-side piece to
  issue the statements, off by default.

Groundwork for the common space (vision stage 2); scheduled with it.

### The common space, first slice (H13 to H18)

Decided 2026-11-08
([vision](https://github.com/zerosquaredio/cyberspace-framework/blob/main/docs/vision.md)
§3.2): after the directory and tunnels, the next thing built is a small
2D common space, before any 3D. Each service is a switch in the hub's
config, off by default; they run as their own processes beside the
control plane, behind the same edge. The BBS side is F18 and F19
([development_plan.md](development_plan.md)).

All of it runs on the public hub since 2026-11-24 (HM5). The statuses below
record how each part was first built and tested.

### H13. User sign-in and profiles

| | |
|---|---|
| Implements | People (not only sysops) sign in to the hub with AT OAuth, identity scope only; a small profile keyed by DID, created at first sign-in, with their presence setting (off by default). No separate registration, no passwords. Signing in alone doesn't open the common space: by default that needs membership of a connected BBS (H14, vision §8.7) |
| Depends on | H3 (the hub's OAuth client) |
| Done when | A person signs in, sees their profile, and can turn presence on and off |
| Status | **Working locally** (2026-11-17): `space.enabled` (off by default); a profile per DID at `/me` (handle, first sign-in, presence off until turned on), made at sign-in while the space is on; removing it also signs the person out everywhere. Signing in no longer assumes a sysop: it leads to `/me` while the space is on. Registry schema 5. 7 new tests; unit-tested only (the AT step is the existing sign-in, H3) |

### H14. Presence

| | |
|---|---|
| Implements | Who is on the hub and on which leaf, from two sources (vision §8.6): the hub's own pages (a signed-in person opening a BBS from them), and reports from BBSes (F18), signed as the BBS, including vouched users without AT accounts (`alice@coolbbs`) where the hub admin accepts them from that BBS. Reports arriving through a BBS are shown as such (`alice via coolbbs`) until the person confirms that BBS at the hub. Consent: shown only with the person's setting on; the rating rule ([hub.md](hub.md) §5.4). **Who may join the common space** (vision §8.7): by default only members of a connected BBS, known from the BBS's signed statement (F18); hub settings for letting in anyone with an AT account, which BBSes count, and a waiting period |
| Depends on | H13; F18 for reports; a way for a BBS to prove itself (H3's stages: the tunnel's own channel first) |
| Done when | Someone who opened a board from the hub page, and someone who connected to a board by SSH, both appear, and disappear when they leave or turn presence off; a BBS can't report a user as on another BBS; someone signed in to the hub who is a member of no BBS can't join the space unless the hub is set to allow it |
| Status | **BBS reports working locally** (2026-11-17). `POST /api/bbs/presence` on the hub's own address takes a BBS's report with its tunnel token (stage 1 of how a BBS proves itself, above): every member who chose to be shown, by DID or local user name, when they joined, and whether they are on. Each report replaces the last and speaks only for the BBS whose token sent it. Who is shown is worked out when asked: on only while the BBS's tunnel is up and it reported in the last `space.reportTimeoutSeconds` (180); the rating rule; a profile with presence off hides them (the stricter setting wins); `alice via coolbbs` until the person confirms that BBS at `/me` (or denies it, and it is ignored); members with no AT account only from BBSes in `space.vouchedFrom`, as `alice@coolbbs`. Who may join: `space.join` (`members`, the default, or `anyone`), `memberDays`, `excludeOpenBbses`. A plain list at `/space` until the map (H17). 19 new tests. **Tested live** on the VM with the test board (F18) behind the dev hub: a member logging in by SSH appeared within seconds and was gone seconds after leaving; cutting the tunnel hid them at once and they came back with it; withholding them on the board removed their membership at the next report, and with it their way in. The first source, someone opening a board from the hub's page, is part of the map (H17) |

### H15. Chat

| | |
|---|---|
| Implements | One room for the hub, text only, ephemeral: a short scrollback, nothing stored; a rolling in-memory buffer of a few minutes so a report can carry what was just said (vision §8). Runs on [freeq](https://github.com/freeq-irc/freeq), an MIT-licensed IRC server that knows people by DID, kept private behind the hub |
| Depends on | H13, H14 |
| Done when | People from a browser and from a BBS (F19) talk in the same room; restarting the service leaves no history |
| Decision | **freeq, from a spike** (2026-11-18), over Ergo (IRC names can't hold a DID or handle, and it has no AT identity) and MRC, which ENiGMA½ already includes (no board authentication, ASCII only, sender names taken from the client). Other AT chat projects keep messages as public or durable records, which doesn't fit an ephemeral room. Built from commit `f59840eb`: freeq has no releases yet |
| Status | **Hub side working locally** (2026-11-18), `space.chat`, off by default. freeq listens on 127.0.0.1 with no database, no guests, and only identities under `chat.<domain>`, which the hub issues (`chat-command`). The hub's own connection takes the room as its operator before anyone is let in, and again after any restart, because freeq forgets rooms and gives a new one to whoever enters first. `POST /space/chat/token` gives someone allowed by the join rule a single-use login. `/chat/irc` joins a signed-in browser to freeq through the hub, which holds the connection and closes it when the person signs out, stops being allowed, or the hub loses the room: freeq has no command for that. 19 new tests. **Tested live** on the VM with the real freeq and edge, over WebSocket, with sessions made directly in place of AT sign-in: two people talking; refused without a session, from another site, for non-members, for a reused login, and for a valid AT key the hub didn't issue; connections closed on losing access and on signing out; the room retaken after freeq restarted, with no history. The page at `/space/chat` shows each message under the name of the DID freeq attaches to it, not the nick a client picks. Tested in a real browser against the real freeq, with sessions made directly: two people talking, names staying true when a client calls itself someone else, markup shown as plain text, non-ASCII text, a phone-sized screen, losing access, and reconnecting after freeq restarted. **Still to do:** people from a BBS (F19). Before going public: whether members may open rooms of their own, which freeq allows. The buffer for reports belongs to this too: freeq keeps the last 100 messages per room, not a span of time |

### H16. The live model

| | |
|---|---|
| Implements | The core live model (vision §8.3) as a WebSocket stream: entities (people, BBSes, the room), presence, groups, links. A first draft of its schema under the development names (`nexus.cyberspace.dev.space.*`), versioned; the hub's services and model version listed in its offer record later. Only what each viewer may see is sent to them |
| Depends on | H14, H15; H6 and H7 for BBSes and their status |
| Done when | A client that connects gets the current state, then changes as they happen; a person with presence off never appears in it |
| Status | **Working locally** (2026-11-18), `space.live`, off by default. A WebSocket at `/space/live` on the hub's own address, for signed-in people the join rule lets in, closed (4403) when that ends; the hub's own small WebSocket server (`websocket.ts`), so nothing is added. Version 1 of the schema is drafted in [live_model.md](live_model.md): entities (people, leaves, the room), presence, groups (who is in the room), links (reserved); a snapshot, then changes. People appear by the presence rules of H14; people in the chat room appear with their hub presence on. 12 new tests. **Tested in a real browser** with the real hub and freeq: the snapshot, someone joining the room and appearing, someone with presence off joining and not appearing, turning presence off removing them, refusal for a non-member, and the stream closed on losing access. **Still to do:** the hub-page presence source of H14 (someone opening a board from the hub's page), which belongs with the page that does it (H17); presence from a live BBS was unit-tested only here |

### H17. First views

| | |
|---|---|
| Implements | A 2D map on the hub's web page, drawn from the live model: BBSes (connected or not), who is around, who is talking; and the hub's side of the ANSI view that BBSes show as a door (F19) |
| Depends on | H16 |
| Done when | Two people using different BBSes see each other on the map and chat, one from a browser and one from inside a BBS terminal |
| Status | **Map working locally** (2026-11-18), with `space.live` on. `/space` becomes a map drawn from the live stream: the chat room in the middle, the hub's BBSes around it (offline ones dashed), a dot and a name for each person at each place, and a line between the places of someone in two at once. The same is listed as text below it, and the plain list stays for browsers without scripts. The page may connect only to the hub's own stream. **Hub-page presence (H14's first source):** opening a board from the map opens its web terminal in a new window and tells the hub, which shows that person there while the window and the map stay open, with their presence on, at a board that is online. It is the person's own word; the hub can't see the terminal's connection, which goes straight to the BBS. 5 new tests. **Tested in a real browser** with the real hub and freeq (a stand-in page for the terminal, whose address doesn't resolve on the test machine): someone opening a board appearing on another's map, and going when they closed the board or the map; someone with presence off never appearing; someone in the chat and on a board, shown in both, linked; a non-member getting no map; the map stopping when access ended; a phone-sized screen. **The door's side** (with F19, 2026-11-18): a BBS can open the same stream for one of its members (`/api/bbs/live`, with its tunnel token, naming the member by DID or user name as in its reports), and the room (`/api/bbs/chat`, with a login from `/api/bbs/chat/token`): for members it reported, while it is live and shown here, who may join (or whose BBS this hub takes members without AT accounts from), closed when that ends. Only members who confirmed that BBS at the hub can chat from it, so a BBS can never speak as an account on its word alone. Never from a web page. 6 new tests. **Done** with F19's live test: two people on different BBSes saw each other and chatted, one in a browser and one in a BBS terminal |

### H18. Blocking and moderation of the common space

| | |
|---|---|
| Implements | The basics (vision §8.7): muting someone for yourself; the hub admin blocking an AT user by DID, a vouched user, or all of a BBS's vouched users, for a room or the whole space, for a time or for good; a BBS withholding its own members (F18); reports that carry the rolling buffer; a record of moderation actions. The first moderation model is hub-moderated; shared and each-leaf-its-own come after |
| Depends on | H14, H15; H8 for the reporting form and admin tools |
| Done when | A blocked person can't appear or speak in the space however they connect, and is told who blocked them; a muted person disappears only for whoever muted them |
| Status | **Working locally** (2026-11-19), with the space on (`moderation.ts`, registry schema 6). **Blocks**, by the hub's admin from the command line (`space block WHO [--room] [--for 30m\|12h\|7d] [--reason TEXT]`, `unblock`, `blocks`): an AT account by DID, however it connects (its own sign-in, a BBS's report of it, confirmed or not, a door, the room); a BBS member without an AT account (`alice@coolbbs`); or all of a BBS's (`*@coolbbs`). For the whole space or only its room, for a time or for good. The running hub acts on a block within seconds: the person drops out of everyone's view, their streams, door and chat close, and they are told it was the hub's admin, with the reason (on its pages, in the chat, on the map, and in the door). **Mutes**, by anyone in the space, for themselves only: from a panel on the map and chat pages, or `/mute` in the door (members who confirmed that BBS); the muted person is left out of what the hub sends that one viewer, and their chat hides that person's messages. Listed and undone at `/me`, or `/mutes` and `/unmute`. **Reports**, from the same panel or `/report` in the door, carry what was said in the room in the last `space.chat.reportMinutes` (5): the hub's own connection to the room keeps that much, in memory only. The admin reads them (`space reports`, `space report ID`, shown without control codes) and closes them (`space close ID`), which lets what was said go. `space log` is the record of what was done. **Also closes F19's gap**: the hub reads what each chat connection sends freeq and closes it if its sign-in names anyone but the person it was let in for, so a BBS can't use one member's chat login on another's door. A BBS still holds back its own members by leaving them out of its reports (F18). 22 new tests. **Tested live** on the VM with the real freeq, the test board's door and a browser: the hub taking the room with the new capabilities; chat both ways through the sign-in check; a report from the browser and one from the door, each with the room's last lines and the DIDs freeq attached; muting from each side hiding the other from that side only, and unmuting; a block from the command line closing the door's map and chat within five seconds with the admin's reason, which was shown again on reopening; a room-only block shown on the chat page while the map kept working; a space block closing the map; and a browser connection that signed in with another DID closed at once. **Not yet**: an admin page (H8); shared and per-leaf moderation |

### H19. Keeping members' boards awake

| | |
|---|---|
| Implements | A member who has their board open and turns to the hub (its map, its chat, or another board's door) is idle to their board, which logs them off after its idle limit (found on the public hub, 2026-11-23). The hub's answer to each presence report (F18) lists which of that board's reported members are in the common space now, each with one time: their last action there (connecting, speaking in the room, opening a board from the map). The board uses it to keep them on (F20). Being on the board is never needed to take part in the hub: a member the board vouches for joins from the browser alone |
| Depends on | H14, H15, H16 |
| Privacy | The board learns only that its own member, who chose to be shown from it, is in the hub's space, and when they last did something there: not what they said, nor where they were |
| Done when | A member with the board open, chatting on the hub's page, isn't logged off the board while they keep chatting, and is after the board's limit once they stop or leave |
| Status | **Working** (2026-11-23), on the public hub. The answer to `POST /api/bbs/presence` gains `active`: `{ did, activeAt }` for each member the report named by DID who has the hub's map open or is connected to the room (from the browser or a door), who may join and hasn't turned presence off. `activeAt` is the latest of connecting, opening a board from the map, and speaking in the room (the hub's own connection hears each message with its DID). 2 new tests. **Tested live** with F20 on `hub.cyberspace.nexus`: a member who left the test board at its main menu and chatted on the hub's page was still on the board nine and a half minutes later, where its 6-minute limit had logged them off before |

### H20. Art on the hub: ANSI, first slice

| | |
|---|---|
| Implements | The first slice of the [assets spec](assets.md) (its §11, step 1), starting with ANSI art. **The baker** (`npm run bake`): ANSI files in; out, named by the SHA-256 of their bytes, the art cleaned (written out again from a grid of characters, so nothing but characters, colours and line ends survives), a PNG drawn with the web terminal's VGA font, a half-size one, its plain text, and a catalogue of asset records in the spec's draft shapes. **The hub** (`assets.library`): loads a baked library and checks every file again (its hash, its size, its format, ANSI clean by the spec's rule rather than by matching our own writer, versions of kinds it doesn't serve passed over, so art from any version of the baker or another tool is taken alike; assets spec §3.5) before serving any of it at `/assets/<sha256>`; a gallery at `/art` with credit and licence; and art in the chat: an **Art** button and `/art NAME` share a piece, which every browser in the room draws, and a door shows as text. Each person chooses how they see art (**Art as**: pictures, ANSI drawn as coloured characters, or text, its description with the art's text on request), remembered in their browser. **Views** ([assets spec](assets.md) §3.6): a **View** menu in every page's header (a form, so it works without scripts, kept in a cookie) restyles the whole hub from data, colours for its slots, fonts, how art is drawn and ANSI colours, never from a leaf's CSS, with text that must pass WCAG's contrast ratio, on every page (sign-in, token and report pages too, since 2026-11-26) and on BBSes' own pages at their addresses. The hub's own views: Hub, BBS (black, VGA font, ANSI art) and Pink and white (ANSI art recoloured as it's drawn); leaves' views come with F21. These are the levels of [One World at Every Level](https://github.com/zerosquaredio/cyberspace-framework/blob/main/docs/world.md) in miniature, each made from one of the baked versions. **Art BBSes publish** (2026-11-26, with F21; **working on the public hub**, test2's two pieces; a piece's record now wins over a splash of the same art, found live): for BBSes in `assets.boardArt` linked here, the hub reads their `asset.item` records every ten minutes, fetches new files from their accounts' hosts (`getBlob`, guarded), checks and bakes them as their records say, and shows them in the gallery, under each BBS, and in the chat's Art picker. **Emblems on the map** (2026-11-26, with F21; **working on the public hub**, test2's taken from the board): the live model's leaves carry an `emblem` (from the BBS, or the admin's `assets.emblems`), and the map draws it in the BBS's box (picture views; not in text). `assets.boardSplashes` became `assets.boardArt`, as it covers both. **BBSes' own splash screens** (2026-11-26, with F21; **working on the public hub**, from test2): a BBS names its splash in its listing and serves it through its tunnel at `/assets/<sha256>` (now among the agent config's paths); the hub fetches it, checks its hash, bakes it (menu codes blanked, credit from SAUCE), keeps it in `board-art/`, and shows it in place of the admin's choice; only from BBSes in `assets.boardArt` until the terms cover assets. 8 new tests. Found deploying, and fixed: the directory kept a listing again only when its record changed, so the new `splash` field stayed missing from listings stored before; it now also rewrites when what it keeps differs, and a sweep (`hubctl directory sweep`) brings old listings up to date. **Splash screens** (2026-11-26): each BBS on the directory with its splash screen, small, and full size on its own page, drawn as the viewer's view says (the hub draws ANSI as coloured characters itself, so the pages need no scripts); chosen from the hub's art by its admin (`assets.splashes`) until BBSes publish their own. **Then:** a BBS's emblem and splash from its listing (F21) through Jetstream, in place of the library |
| Depends on | H15 (chat), H17 (map); F21 for emblems |
| Privacy | Art and its records are public; sharing a piece in the chat is a message like any other |
| Done when | A BBS publishes its ANSI logo and the hub's map draws its board with it; until then, art from a library can be shared in the chat |
| Status | **Working on the public hub for its test boards** (2026-11-26): BBSes' splash screens, emblems and published art, with blocking, reports, withdrawal and a cap, art records followed live, and people's pictures on the map (see Implements, and what remains below); other boards' art waits for the terms (§5.2 item 9). The "Done when" is met for test2. *Before that:* **proof of concept working** (2026-11-25), on a scratch hub. Baked from ENiGMA½'s own art: the Mystery Skulls theme by Luciano Ayres of Blocktronics, and a welcome screen by dangermouse. SAUCE names almost nobody in these files, so credit comes from whoever bakes a pack; ENiGMA½'s theme screens hold its menu codes (`%TL1` and the like), which the baker blanks (`--mci`). All 157 of ENiGMA½'s ANSI files come out clean, with and without that. The hub's check caught a real fault on the first try (the parser and the writer disagreeing about blanks at the ends of rows), fixed with a test. **Tested in a real browser** with the real chat server: the gallery; two people sharing pieces by the picker and by `/art`, each seeing the other's drawn with its credit; text that only looks like a reference staying text; one person seeing art as ANSI and then as text while the other kept pictures, and the choice surviving a reload; a phone-sized page. The ANSI view draws in the IBM VGA web font, which the hub serves (VileR's, CC BY-SA 4.0, unchanged, as ENiGMA½'s own website uses it). Of ENiGMA½'s 157 ANSI files, 43 are clean as they ship and would be taken without baking at all. Views tried in a real browser too: each across the chat and the gallery, with the VGA font, and at phone size. 21 new tests in all. Not on the public hub: the art's licence isn't settled (it ships with ENiGMA½, but the artists haven't been asked), and nothing is published to AT yet |

**What remains for boards' own art** (2026-11-25; the proof of concept
serves a library baked by the admin):

- ~~Following asset records as the directory follows listings (H7): the
  sweep and the stream gain the asset types, kept only for accounts whose
  listings the hub shows.~~ **Done** (2026-11-26): the stream asks for
  `asset.item` records too, and a change from a BBS the hub takes art from
  has that BBS's art read again a few seconds later (once for a burst of
  changes); the reading every ten minutes becomes hourly, a fallback.
- Fetching blobs from account servers and files from boards
  (`/assets/<sha256>` through the tunnel, a path to add, §5.2), with the
  directory's guarded fetcher, then the checks the library already gets.
  A board's splash comes raw, as its login menu shows it, and the hub
  bakes it on arrival (development plan F21).
- ~~Caps and quotas for each publisher, and withdrawal when a record goes
  ([assets spec](assets.md) §6.3, §6.5).~~ **Done** (2026-11-26): up to
  `assets.boardPieces` pieces from each BBS (50; each piece is already
  capped at 64 KB of ANSI), and art withdrawn (a record gone, a splash or
  emblem no longer offered or replaced, a BBS no longer taken from or
  removed) is let go of, with the files nothing else uses.
- ~~Moderation before any of it is public: `hubctl asset block`, `hubctl
  assets`, and the report kinds for an asset and for a copy (spec §9).~~
  **Done** (2026-11-26): `hubctl assets` lists the art by whose it is;
  `hubctl asset block|unblock` by hash (or its first 12 digits), in the
  moderation log and in force within half a minute, hiding the piece and
  every file of it everywhere, and refusing the same bytes again; the
  report form gains "Art on the hub" and "Art copied without permission",
  with a **Report** link on each piece in the gallery that names it by
  hash (registry schema 13). `hubctl asset refuse|accept DID` takes no art
  at all from an account, and lets go of what it took (schema 14).
- ~~The live model's `look` for an entity (spec §12), and the map drawing a
  board with its emblem and a person with their Bluesky picture.~~
  **Done** (2026-11-26) as far as the first slice goes: boards carry their
  `emblem`, and people shown as their own account their `picture`: the
  avatar of their public Bluesky profile, fetched from their account's
  host, checked (JPEG or PNG, up to 1 MB and 2048 px) and served by the
  hub at `/pictures/<sha256>` (`pictures.ts`), read again every few hours,
  deleted when they turn it off on `/me` (on by default), remove their
  profile, or haven't been shown for a week (registry schema 15). The map
  draws them as a small round picture. The full `look` (versions,
  classes, the identity marks of §8.2) waits for people's own looks.
- The terms of service need their section on assets before the public hub
  shows boards' art (spec §10). The project's own art (`art/`, CC BY 4.0)
  can be shown there before that.

### H21. Resource nodes (later)

| | |
|---|---|
| Implements | The hub's side of the [resource node spec](resource_node.md): leaves with no front end, run by sysops or anyone, offering storage, compute and agents to their owner and whoever they allow. Registration of kind `node`, with its token and tunnel and no session routing; its assets taken like any leaf's; object backends relayed through the live model; the admin's rules for what nodes may offer; reports, suspension and bans as for boards |
| Depends on | H3, H8; H20 and H22 for storage; objects and their WebAssembly rules (after H23) for compute |
| Done when | A node's owner sees files from their own machine in the space, served through the hub (spec §9, step 1) |
| Status | Ideas (2026-11-25). Step 1 **done** (2026-12-04): [build_resource_nodes.md](build_resource_nodes.md). Built, deployed to the public hub with nodes turned on, and walked through with a real node on the owner's PC: its files shown beside them on the map and in a panel, cached on the hub as they're used, and another account seeing no mark and getting 404 for a file's address. Step 2a, the owner's sites, **done** (2026-12-05): [build_resource_nodes_2.md](build_resource_nodes_2.md), deployed and walked through with a feed and a webcam in the node's panel. Step 2b, the owner's accounts, **done** (2026-12-05): Dropbox through the node's settings page (its own folder, or chosen folders of all of it, read-only), the hub's limits for nodes on the admin page and `hubctl node limits`, and the accounts' state in the panel; deployed and walked through with both kinds. Spec §9 steps 3 to 5 (sharing, compute, agents) remain |

### H22. Members' assets, looks and remixing (later)

| | |
|---|---|
| Implements | The [assets spec](assets.md)'s steps 2 to 4 (its §11). **Members' assets** (§5): claims in a BBS's presence report, each file fetched through its tunnel and used only while the claim holds (`always`, `on-leaf`, `in-space`); with F23. **People's own looks** (§3.4, §8): `actor.looks`, signature looks and their marks, and "Your assets" on the hub. **Catalogues, permissions and remixing** (§3.3, §7): the hub's tools obeying each author's permissions, exact copies refused, near-copies flagged, and credit carried |
| Depends on | H20 complete (boards' own art); H14; F23 |
| Done when | Step by step, as the spec's §11 has it; first, a member's portrait from their board shows on the map |
| Status | Step 1 (members' portraits, with F23) built and deployed 2026-12-06, hub and fork: [build_members_assets.md](build_members_assets.md); **walked through** 2026-12-07 |

### H23. Places and the MUD view (later)

| | |
|---|---|
| Implements | The world beyond one room ([One World at Every Level](https://github.com/zerosquaredio/cyberspace-framework/blob/main/docs/world.md) §3, §4, §9 step 2): places, exits and descriptions in the live model; a chat room per place; the map drawing places; and the hub's side of the text level (`look`, `go`, `say`, `emote`), for the door (F24) and the web. Building (step 3) and object rules in WebAssembly follow, and with them the compute side of resource nodes (H21) |
| Depends on | H16, H17, H18; the world model's shape (world.md §10) |
| Done when | Two people in different places don't hear each other, walk to the same one, and do; one of them in a terminal |
| Status | Ideas (2026-11-25). **Designed** (2026-11-29, from the owner's decisions): [build_places.md](build_places.md). In stages: places set by the hub's admin, each its own map, talk by place plus global channels, people standing near what they approach; then boards adding rooms with a permission the hub gives them, their doors appearing in the entryway; then boards bringing whole MUDs. **Stage 1 built** (2026-11-29; hub `8965ff0`, `46e71fe`, `5d4c401`; fork `6a2cfc84`): places and channels in the settings, who stands where (`world.ts`), moving on the live stream, chat moving people between places' rooms, the map one place at a time with its doors, the chat page's and the door's commands, `hubctl space move`. Tried in a browser on a local hub (doors, walking up to someone); not yet deployed, nor tried with a real freeq and door. **Stage 3 (physics modes and gates) built** (2026-12-06): [build_places_physics.md](build_places_physics.md): gravity and weightless places, jumps, a real thrown ball for the dog, keys and game controllers (Controls on the profile, schema 30), height and the altimeter, gates; **deployed** 2026-12-06 (hub `63d774d`, The Void and a ring gate from the Garden) and **walked through** 2026-12-07 by the owner with keys and a controller from two browsers, with seven fixes deployed the same night (steering's own message allowance, gates with the use button, a line saying what one stands by and gates' heights, controllers only in the focused window, the Controls page's script) (build_places_physics.md, "Walkthrough"). **Physics beyond level 1** (the owner's, 2026-12-11; build_places.md §6.3, "The engine, and degrading"): walls (level 2) and things colliding (level 3) use an existing engine, **Rapier** (Rust, Apache-2.0, WebAssembly, deterministic across platforms; Jolt Physics second), not more of our own; first for throws worked out in the hub against furniture and sent as sampled paths, then live. **Levels vary by what a hub can do:** the lowest of its admin's ceiling, each place's choice and what load allows (a physics time budget, a cap on moving things, stepping down and back up after a wait); decided by the hub per throw, so still shared; every level kept sensible (things never left inside furniture); places needing a level say so; people told; heavier physics later on resource nodes |

### H25. Models on the hub: the first 3D slice

| | |
|---|---|
| Implements | [build_3d_slice.md](build_3d_slice.md): BBSes publish 3D models (binary glTF, class `light`) with a preview picture; the hub checks and measures them with its own checker (`gltf.ts`), keeps and serves the cleaned file, lists them in the gallery by their preview, and shows each on a page of its own with a viewer (a pinned three.js, served by the hub) that plays its animations; blocking, reports, withdrawal, refusal and caps as for ANSI art (H20). `assets.models` (off by default) |
| Depends on | H20; F21 for the fork's publishing |
| Done when | A board publishes a model from its own account and someone turns it and plays its animation on the hub's page, in a browser, with nothing fetched from anywhere but the hub |
| Status | **Working on the public hub for test2** (2026-11-27): all three stages built ([build_3d_slice.md](build_3d_slice.md) §6). test2 publishes five models from its own account; the hub checks them, lists them in the gallery and shows each on its own page with a viewer (Reset view, Full screen), with blocking and withdrawal tried live. `assets.models` is on for test2 alone until the terms cover other boards' models (decision 8). Left: the trials after stage 3 (quotas against the hub's disk and memory, stripping textures' metadata) ([trials.md](trials.md) §2) |

### H26. Signed in at the hub, signed in at its boards

| | |
|---|---|
| Implements | [build_hub_sign_on.md](build_hub_sign_on.md): someone signed in at the hub opens a board's terminal and is logged in at once, with a single-use ticket the hub makes and the board redeems with its tunnel token; the hub turns it on (`signOn.enabled`) and allows boards (`signOn.boards`), whose sysops then choose to take it (`atProto.hub.signOn`); people can turn it off; and a "Sign in with Bluesky" button that needs no handle, on the hub and on boards' own sign-in pages |
| Depends on | H3 (sign-in), H5 (the web terminal), H17 (the map); F18's presence reports |
| Done when | Someone signed in at the hub opens test2 from the map for the first time and is at test2's logged-in menus without typing anything, while a planted or replayed ticket gets only the normal login |
| Status | **Working on the public hub for test2** (2026-12-02, deployed and walked through; [build_hub_sign_on.md](build_hub_sign_on.md)). Since 2026-12-03 a ticket can carry the portal someone came through (H28) |

### H27. The admin page

| | |
|---|---|
| Implements | [build_admin_page.md](build_admin_page.md): the hub's admins see what waits (applications, rooms, programs and types, reports) and act on it from `/admin`, signed in at the hub within the last 12 hours; the same actions as `hubctl`, logged as `web:<DID>`; keys, removals, bans and settings stay SSH-only. `admins.page`, off by default |
| Depends on | H8 (applications), H18 (moderation), H23 (rooms), H24's waiting list; the admins group |
| Done when | An admin approves a room and closes a report from a browser, and both show in the moderation log under their DID |
| Status | Planned (2026-12-02); **stage 1 built, deployed and walked through** the same day (what waits, and acting on it); **stage 2 built, deployed and walked through** the same day (boards: suspend and resume; blocks on people, listings and art); **stage 3 built** 2026-12-03 (the moderation log and usage totals, `/admin/log`) |

### H28. A MUD through a portal (trial)

| | |
|---|---|
| Implements | [build_mud_trial.md](build_mud_trial.md): AwakeMUD CE beside test2, reachable only from test2's container; a `telnet_bridge` door on test2; a portal whose sign-on ticket names it, so the board goes straight to the MUD's door; the MUD's own login and characters untouched |
| Depends on | H23 (rooms and portals), H26 (sign-on) |
| Done when | cnx-tester1 goes through the portal on the map, straight to AwakeMUD's login, makes a character, plays, and quits back to test2; someone not let in can't |
| Status | **Done** (2026-12-03): walked through as cnx-tester1, straight from the portal to AwakeMUD's login and back to test2. Open to test2's members (`board:test2`, door `GM[users]`); in the nightly backup. Someone outside the room's list gets a page saying the room is for test2's members, with test2's front door (a portal's `outsiders: join`). Also from it: the bridge's `localEcho` (fork `4b651539`), and two hub fixes (`9265ef8`, `8e43cf5`). Next, when wanted: MUD clients over TLS (H30) |

### H30. MUD clients over TLS

| | |
|---|---|
| Implements | [build_mud_clients.md](build_mud_clients.md): a TLS gate on the hub, on a port of its own, that asks for a personal MUD key made at the hub and checks the room's `enter` list at every connection, then passes the stream untouched through frps (`tcpmux`) to the board's relay to the MUD; a board opts in, and the hub agrees (`hub.json` or a request) |
| Depends on | H28 (the MUD through a portal), H29 (access requests) |
| Done when | cnx-tester1 makes a key and plays AwakeMUD from Mudlet and TinTin++, with GMCP working; a replaced key fails; someone the room keeps out can't make one |
| Status | Planned (2026-12-03); decisions accepted: the gate on the hub, port 4443, a line in the privacy notice. **Built** (2026-12-03): the gate (`mud_gate.ts`), keys (`mud_keys.ts`, schema 23), the frp hook's `tcpmux` proxies, the key page and `/me`, the map's link, the "MUD clients" ask, `hubctl mud`, test2's relay; tests and `e2e_mud.sh`. **Deployed** (2026-12-03) and **walked through** (2026-12-04) from MUDBasher on an iPhone: a key made, AwakeMUD reached through the gate, a new key cutting the old connection, a non-member refused. Five fixes on the way (the tunnel check forgetting `tcpmux` proxies, the map's link, failure counts in the log, telnet go ahead, plain-text clients told to use TLS). Still to try: Mudlet, TinTin++, GMCP |

### H29. Access requests

| | |
|---|---|
| Implements | [build_access_requests.md](build_access_requests.md): a board asks the hub for what `hub.json` grants it today (rooms, live objects, its own types, sign-on, art), and later a mob asks a place to let it visit; the area's admins approve or decline from a page; approvals kept as data with who and when, revocable, over the files' defaults; the agreed rules against floods |
| Depends on | H27 (the admin page), build_groups.md (sets of people) |
| Done when | test2's sysop asks for sign-on from `/bbs`, an admin approves it on the admin page and it works without editing `hub.json`; a decline makes them wait a week unless invited |
| Status | Planned (2026-12-03). **Stage 1 built** (2026-12-03): requests and grants (`access.ts`, schema 22), the flood rules and lapsing; each setting's check takes grants too (rooms, art and models, live objects and types, sign-on); asking on `/bbs`; "Boards asking" on the admin page, grants and invitations on its Boards page; `hubctl requests` and `grants`; the DMs; the log. **Stage 1 done** (2026-12-03): deployed and walked through on the public hub; test2's sign-on now comes from an approved request. **Stage 2 done** (2026-12-05): a mob's keeper asks a place its rule keeps the mob out of, from `/bbs`; the hub's admins decide for its places, a board's sysop for its rooms on `/space/requests`; a grant lets the mob in (schema 26). Deployed and walked through: test2's robot dog asked into the entryway, was declined, invited, approved, and came in when called |

### H31. Headed leaves (later)

| | |
|---|---|
| Implements | [headed_leaves.md](headed_leaves.md): leaves with a head of their own (interface and logins) besides BBSes, run on their owners' hardware as programs of their own, never on a resource node: a MUD leaf first (the MUD gate and the web terminal to its route), then worlds in 3D from a world manifest, then game servers over UDP. Listed, registered and moderated as boards are |
| Depends on | H21 step 1 (leaves have a type), H30 (the MUD gate); H23 and H24 for worlds in 3D |
| Done when | A MUD registered as a leaf of its own has its directory slot and place on the map, and players reach it from the web terminal and from MUD clients |
| Status | Ideas (2026-12-04). Step 1, a MUD as a system of its own, **done** (2026-12-06): [build_headed_leaves.md](build_headed_leaves.md). Built, deployed (registry schema 29) and walked through with `shadow`, test2's AwakeMUD registered in its own right: its entrance and portal on the map, played in the browser through the hub's bridge and from MUDBasher through the gate, suspended and resumed. Worlds in 3D (step 2) and game servers over UDP (step 3) remain |

### H32. The first 3D view (Doom-style)

| | |
|---|---|
| Implements | [build_3d_view.md](build_3d_view.md): the Doom-style preset of [One World at Every Level](https://github.com/zerosquaredio/cyberspace-framework/blob/main/docs/world.md) §2.2, simple 3D raised from each place's plan with people as sprites, drawn from the live model as the map is, beside the chat; brought forward by the owner (2026-12-07) ahead of building and the baker |
| Depends on | H16 (the live model), H23 (places, physics and gates), H25 (three.js on the hub) |
| Done when | Two people walk around the garden and the Void in 3D from two browsers, each seeing the other move as the map shows it, and go through doors and the ring, on a phone too |
| Status | Drafted 2026-12-07, decisions accepted; **built** the same day (the 2D / 3D switch, `web/space_3d.js` on the map's stream); **deployed** the same day (`f5fd5c0`); **walked through** the same day (phone, about 60 fps; two browsers), with a nearer camera, looking up and down, full screen and clicks past the camera's near side added. **Facing** (2026-12-08, [facing.md](facing.md)): people and mobs face a way, shown in 3D and on the map; turning on the spot (Q and R, `/face`), strafing keeps one's facing, walking up to someone faces them; mobs' programs may turn them. Then **go and use**, after Minecraft (same day): one faces where one looks, keys move without turning one, a quick click or tap turns one and walks there, and a held click or finger, right-click or E uses what it's on (a board, a mob's panel, a portal), in 2D and 3D alike |

### H33. Versioned interfaces and a manifest

| | |
|---|---|
| Implements | [build_versioned_interfaces.md](build_versioned_interfaces.md): item 10 of §5.2, the direction of [resource_node.md](resource_node.md) §3.1 and vision §8.3 |
| Depends on | Nothing new; touches the fork (F-side calls) and the node program |
| Done when | Every call between the hub and a board, node, tunnel agent or program carries its protocol's version; the hub publishes its manifest; a version it doesn't speak is refused with the reason and the manifest's address; our boards and node on 1.0 and the unversioned paths gone |
| Status | Drafted 2026-12-07; decisions 1 to 10 accepted the same day (protocols building on a `leaf` base; retiring old versions the admin's call, with a Versions dashboard; extensions packaged to move into core). **Step 1 built** the same day (the manifest, the header read and remembered, the Versions page; registry schema 33), **deployed** (`ed3297a`); **step 2 built** (the lexicons, drafts in the vision repo, and the hub's and node's tests checking real calls and messages against them; a bad member refused alone), **deployed** (`c386ffd`); **step 3 built** (the board's calls by their XRPC names, errors in AT's shape, versions the hub doesn't speak refused), **deployed** (`d49491c`); **step 4 built** (the fork, the node and the agent configs speaking 1.0 by the new names; the tunnel's and programs' versions checked), **deployed** (every board, node and agent at 1.0); **step 5 built** (the old paths gone, naming no version refused) |

### H34. A board's manifest, its files from the board

| | |
|---|---|
| Implements | [build_board_manifest.md](build_board_manifest.md): a board gives the hub everything it needs in the world without a node |
| Depends on | H33 (`leaf.getFile`, the hub's public manifest); H24 for objects run on a board's own compute |
| Done when | Our boards publish a manifest and serve their own files; the hub keeps copies under its admin's limits; no board file relies on AT blob storage; a live object whose program isn't approved shows static with a note |
| Status | Drafted 2026-12-07 from the owner's idea and their worries about relying on AT hosts' free storage; all decisions settled the same day; **step 1 built** (the hub's file store, its limits in `hub.json` and in the public manifest), **step 2 built** (the lexicon), **step 3 built** (the fork publishes the manifest and serves its files; fork `750c1fbb`), **step 4 built** (the hub reads manifests, fetches boards' files into its store, and its readers take files from there first; live on the public hub 2026-12-08), **step 5 built** (the slots and the hub's own looks with `hubctl look`; boards' looks over the hub's in the 3D view; a person's look chosen on `/me`; live 2026-12-08, the starter looks set), **step 6 built and live** (blobs optional in the asset lexicon; the fork uploads none by default; the hub reads records without them; test2 checked offline), **step 7 built** (rooms' own model and sound, the `audio` form, the 3D view's Sound button), **step 8 built** (objects' `run`; objects not run here shown static or waiting, with why), **step 9 walked through** on the public hub 2026-12-08 (a room's own model and credited sound, a board's door and members' look, a robot cat static then approved) |

### H35. Looks at every level, made by people

| | |
|---|---|
| Implements | [build_asset_levels.md](build_asset_levels.md): world.md §2.2, 2.3, 6 and 7, with the owner's change of 2026-12-08 |
| Depends on | H34 (manifests, slots and layers) |
| Done when | A board's manifest says each look's level and whether a person made or checked it; the hub measures each against its level's budget and the record's size, applies its own rules (required levels, refuse or fill), and fills gaps within 3D only; authors see every level on the hub's preview page; viewers choose by level |
| Status | Drafted 2026-12-08 from the owner's discussion: people make and check each level, the hub fills only what's missing, each hub sets its strictness. Decisions 3 to 11 accepted the same day; drafts (12) the owner's: a workshop folder on a node, watched, Blender or VS Code saving straight into the world |

### H36. Building from inside the world

| | |
|---|---|
| Implements | [build_building.md](build_building.md): world.md §5 and §9 step 3, vision §8.1 and §8.4 |
| Depends on | Places stages 1 and 2, groups (built); H35's drafts for looks; H24 for programs from drafts |
| Done when | A place's owner gives people the right to build; they make places, exits and things in text, on the map and in 3D, as drafts they publish (or publish as they go), with versions, undo and revert; boards' rooms edited from the world are written by the board |
| Status | Drafted 2026-12-08 at the owner's request; all decisions settled 2026-12-09 (types as a tree with instances; edits at each level's precision, by placement rules, kits and named features). **Step 1 built** 2026-12-10 (the world store, schema 35: the hub's places imported from hub.json and changed with `hubctl world export`/`import`, versions and revert; boards' doors, MUDs' entrances, objects and mobs as instances); **step 2 built** the same day (owners and builders on each place, `space.building`, `hubctl world owners`/`builders`, the admin page's Places); **step 3a built** the same day (building in text, publishing as you go: `/make`, `/move`, `/dig` and the rest, read by the hub; placement rules and features; places changing while the hub runs; built things on the map and in 3D); **3c** (the door; the hub publishes its command list, which the chat page and door forward) and **3b** (drafts in place, schema 36: seen only by their builder and those they share with, published as one version) the same day; **step 4 built and live** the same day (building on the map: the edit API, `space` 1.1, with its lexicons; the hub's build mode told to every view; folding a run of edits into one version; room notices; doors along walls, named spots, resizing, Share, Team, Conflicts and Publish on the map; tried on a phone). **Step 5a built** the same day (build mode in 3D: the same bar and panel, a camera round the room, handles to move, turn and raise). **Step 5b built** the same day (a thing's size, front, seats, hand holds and lean: `space` 1.2, Shape in 3D, the panel, `/size` and `/tilt`). **Step 5c built** 2026-12-11 (kits, schema 37, and each place's rules for typing: `space` 1.3). **10a built** the same day (carrying: picking up, holding, putting down, sending home, where things lie kept, schema 38; `space` 1.4). **10b built** the same day (the play layer, schema 39; a thing's weight, bounce and drag; throwing; `space` 1.5). **10c built** the same day (resets, now and by schedule, schema 40; boards' room records' `items`, `mobs` and `reset`; `space` 1.6). **10d built** the same day (tools: paint gun, inflator, grabber, in play and in build mode; colour; `space` 1.7). **10e built** the same day (reactions without code, using things by hand, paper-plane flights; `space` 1.8; programs answering events, and the dog fetching built things, wait for programs from drafts). **10f built** the same day (the Workshop, made by `hubctl world apply` from `examples/workshop.json`). **The Workshop made on the public hub** the same day. **Next:** looks and content ([build_looks_content.md](build_looks_content.md): the plan, its decisions with the owner) |

### H42. A view host: views anyone can make and share

| | |
|---|---|
| Implements | [vision](https://github.com/zerosquaredio/cyberspace-framework/blob/main/docs/vision.md) §8.3 and §8.4: views as renderers of the one live model, packaged with their own code, models and assets, exchanged and rated like any asset |
| Depends on | H33 (the `space` protocol, versioned, with lexicons); H34 (files from boards and nodes, the hub's store) for view packages; H36 step 4's edit API |
| Done when | A view someone else made, a package of a manifest and files, runs in the browser in a sandbox on its own origin, sees only the live model as its viewer would, sends only the messages its manifest declares (the hub checking them as always), and is shared and rated like a look; the hub's own map and 3D view run on the same host API |
| Design | [build_view_host.md](build_view_host.md) (a draft for review, 2026-12-21): views in a sandboxed frame with an opaque origin and no network, given the live model as their viewer has it over a message channel (the `view` protocol), sending only their viewer's acts that their manifest declares; packages (`view.json` and files by hash) from the library, boards and nodes; trying free, offering reviewed; the hub's own views on the same API in the page; chat, cards, blocking and reporting always the host's; eight decisions for the owner |
| Status | Agreed in outline 2026-12-10, from the owner's question on whether the original vision of views still works and what it means for the choice of engine; **written up 2026-12-21** (build_view_host.md), before the engine trial; **its eight decisions the owner's the same day** (§7): no-origin sandbox; no network for now (declared addresses later, opt-in); any declared act of the viewer's own, building included; offering reviewed, trying free; the hub's own views in the page; chat, cards, blocking, reporting and the build panel always the host's, styled by a view's page theme while in use; 64 MB packages; `view`, `view.json`, `/view/<hash>/`, and page themes' code renamed from "views". **Two kinds of shareable view:** *full views* (code and graphics), which run wherever a browser sandbox does (the browser, and a desktop shell around it, Tauri or Electron); and *data views* (style sheets, vision §8.8; models; scripts in an interpreter the hub approves), which any client can apply, a native one included. Native code can't be sandboxed as a browser frame can, so a native client runs no one else's full views. **What it means for engines:** in the browser the engine is chosen per view (three.js, Babylon, Bevy built to WebAssembly all run in a frame, with WebGPU and WebXR), so Bevy for the web is one view among others; for the desktop, a shell around web views keeps the whole vision, and a native Bevy client would be a first-party view beside it, not in place of it. Models and textures stay glTF, usable in any engine |

### H37. Voice at every level

| | |
|---|---|
| Implements | [build_voice.md](build_voice.md): hub.md §8.1's voice, with speech at every level (world.md §3) |
| Depends on | Places (built); H34 and H35 for the voice slot |
| Done when | People talk in places with positional voice; what's said aloud is printed in the text views (on the speaker's side, the hub as an opt-in fallback); text users choose text, audio or both; what's typed is spoken by the typist's figure in their chosen voice |
| Status | Drafted 2026-12-09 from the owner's direction (Resonite review, Babbelite): speech in both directions, transcribed by default with notice (option a); decisions 3 to 10 accepted the same day. **The next focus** (the owner's, 2026-12-15), after six open items: live deck screens, wires around furniture, the `/art` dark/light switch, a node's models as a gallery, a room's last approved version kept open, default looks (resource_node.md, build_board_manifest.md, build_looks_content.md §18). **Step 1 live** 2026-12-15 (LiveKit on the VPS, rooms kept by the hub, hold to talk); **step 2 live** 2026-12-15 (spoken lines written in the speaker's browser, build_voice.md §2b; tiny and base installed); **step 3 live** 2026-12-16 (the listening page for the door and the chat, `/voice` and `/listen` in the door, board 1.1, §2c; the test board on the fork's `9ec7986f` the same day); **devices and a mic test** on `/me` live 2026-12-16 (§2d); **step 4 (typed lines spoken) and sound moderation drafted** 2026-12-16 and settled with the owner (§2e, §2f): sound moderation first; **its part 1 live** 2026-12-16 (muting their sound only, the limiter; schema 43); **part 2 live** (the people panel, person cards, per-person volume; schema 44); **part 3 live** (a room's own sound: lowered or off, told to all; schema 45, space 1.23); **part 4 live** (someone's sound off, here, in an owner's places or on the hub; schema 46). **Step 4, typed lines spoken, done 2026-12-18** (build_voice.md §2e): parts 1 and 2 (the map, 3D and the listening page; `/voice spoken`) built 2026-12-16 and 17; **voice files of one's own** (decision 4.4) from one's node (`.kokoro`) or a board one confirmed (leaf 1.3, kind `voice`), chosen on `/me`, served to listeners, stopped by the admin (`hubctl voice stop`; schema 51); lines from guests without an AT account need nothing (door chat needs an account). Left for later: other languages (4.10). **Step 6, mouths moving, built 2026-12-18** (§2g): VRM looks' mouth shapes (and VRChat mouth keys) from a typed line's sounds and from a live voice's loudness and brightness, worked out in each listener's browser; one's own from one's mic. Left: a lip-sync model on the speaker's side, the map's talking sprite |

### H38. Easy setups, and schemas for config files

| | |
|---|---|
| Implements | [build_easy_setup.md](build_easy_setup.md): from the Resonite review §13 |
| Depends on | Resource nodes (built) |
| Done when | A node starts from one download and a double-click, with its config from `/me`, and starts its own tunnel agent; `hub.json` and `node.json` have schemas editors check, kept in agreement with the programs by tests |
| Status | Drafted 2026-12-09 at the owner's request; decisions accepted the same day |

### H39. The hub's words in other languages

| | |
|---|---|
| Implements | [build_languages.md](build_languages.md): from the Resonite review §14; answers settings_ui.md §11's question on word order |
| Depends on | Nothing |
| Done when | The hub's own words are in one file per language (ICU MessageFormat), English the fallback, chosen from the browser or `/me`; quantities shown in each person's units; every page and view uses them; a first other language contributed |
| Status | Drafted 2026-12-09 at the owner's request; decisions settled the same day; **step 1 built** (strings.ts, locales/en.json: the formatter, choosing a language, units; the header, frame and not-found pages converted) |

### H40. Download what this hub holds about you

| | |
|---|---|
| Implements | [build_your_data.md](build_your_data.md): from the Resonite review §16 |
| Depends on | Nothing |
| Done when | A signed-in person downloads, from `/me`, a ZIP of everything the hub keeps about them (no one else's data, no secrets), and can have what may be deleted at once forgotten |
| Status | Drafted 2026-12-09 at the owner's request; decisions accepted the same day. **Built 2026-12-18** (build_your_data.md §3): `/me/data`, a ZIP of eight JSON files and a README, once an hour; every table naming someone decided on (`PersonTables`, held by a test); removing a profile deletes what is theirs, and keeps bans, silences, keep-outs, spectator holds and reports (the owner's). Log lines are asked for, not in the ZIP |

### H41. Badges on name tags, pride flags first

| | |
|---|---|
| Implements | [build_badges.md](build_badges.md): Resonite's CC0 pride flags, from the review §16 |
| Depends on | H34 (the hub's looks); H35 for ANSI versions |
| Done when | People choose up to three badges on `/me` and wear them by their name in chat, on name tags in the map and 3D, and in ANSI in the text views; the pride flags are every hub's first set |
| Status | Drafted 2026-12-09 at the owner's request; decisions accepted the same day |

### H43. Avatars: a person's look as a body

| | |
|---|---|
| Implements | [build_avatars.md](build_avatars.md): from reading Resonite's avatar construct (2026-12-12); avatars as things one stands up, edits and puts on: [build_inspect.md](build_inspect.md) §4 |
| Depends on | H34 and H35 (people's looks, the checker, levels); H37 for mouth shapes from voice; a VR view for phase 3 |
| Done when | Phase 1: a VRM 1.0 look's humanoid bone map and licence are read and kept (and MToon, its toon material), things held sit in its hands and clips are shared between avatars; then expressions, a look's options and attachments, and face tracking by webcam (opt-in, ARKit's names) (phase 2); and bodies in VR (phase 3) |
| Status | Noted 2026-12-12 at the owner's request; the direction (VRM) the owner's. **Phase 1 built 2026-12-12 and 13** ([build_avatars.md](build_avatars.md), its "As built" sections: VRM checked and drawn, shared clips, held things, sitting, terms, the lighter copy). **A look's options, 2026-12-17** (the owner's): options a look's file offers its wearer (shape keys and parts), each person's choices kept (schema 49) and sent with their look (space 1.28), chosen on `/me/look`'s stage; Revali made again from its 1.5 model in two colourings, dusk and pearl, each with nine options (builds, bust, fluff, lashes, claws, teeth, tails, wings). Later: options through the lighter copy, the hair feathers, the dress, harness and warmers. **Phase 2 begun 2026-12-18** (build_avatars.md, faces, the wheel and the keys): mouths moving with speech (build_voice.md §2g), blinking, faces and emoji (space 1.29, a wheel on R, keys 0 to 5 and Shift+F1 to F6, `/mood`, `/emoji`), and the default keys matched to VRChat's and Resonite's where a browser allows. Later, opt-in: people programming their own face and avatar controls (the owner's) |

### H44. A design pass over every page and control

| | |
|---|---|
| Implements | The owner's request (2026-12-16): the pages and the controls on the map and in 3D have grown piece by piece and feel janky; a comprehensive look at the interfaces to make them polished and intuitive |
| Depends on | Best after the voice and moderation work (H37 §2f) settles, so it isn't redone; small shared pieces can start sooner |
| Done when | Every page and view audited (screenshots at phone, tablet and desktop sizes, each theme, keyboard and screen reader); a small design system written down and used everywhere (type scale, spacing, colours from the palette, buttons, panels, lists, forms, notices, the bars on the map and in 3D); the worst flows redone (joining voice, muting, building, choosing looks); checked again the same way |
| Status | Noted 2026-12-16 at the owner's request. **Audited 2026-12-17** ([ui_audit.md](ui_audit.md): 114 screenshots, three sizes, both schemes). **Step 1, the design system, built 2026-12-17** (html.ts): colour roles a page theme may set (`--surface`, `--on-accent`, `--ok`, `--caution`, `--danger`, `--board`, `--person`, `--person-2`; views.ts checks each for contrast), the Hub theme's dark accent the house mint #00ff9f (light: #00704a), a type scale (`--t-xs` to `--t-2xl`) and spacing (`--s1` to `--s6`), h3 styled, one look for every field (selects, numbers, sliders by `accent-color`), buttons with no outer margin and `primary`, `subtle`, `danger` and `small` kinds (a pressed switch filled), `.notice` (`ok`, `bad`, `caution`) for how things went everywhere, `.panel`, a skip link, the header out of `main`, long words wrapping; the map's build, caution and problem colours from the theme; admin pages named (`Admin: People`) with a `<nav>`; destructive buttons marked. **Step 2, `/space`'s layout, built 2026-12-17** (map_page.ts `mapPane`, `WorldCss`): one frame, `#world`, which is what goes full screen (the browser's own, else fixed over the window; **F** in either view), holding a bar (the place as a drop-down of places, a 2D/3D switch, Voice and Mic, Build, and a **Menu** pull-down), the view, and the **text panel** (who is here, the person card, the place's text, objects, and on `/space` the chat, its input always in sight in a box). The Menu: the text panel on or off, the map beside the 3D view (the 2D map moved into the panel), **Over the view (HUD)** (the panel see-through over the view's right side; on a phone, in full screen only), Full screen, the 3D view's buttons (moved off the view), Room sound, How to move, and the chat in its own window. Nothing over the view but the build bar; Back to me and Shape in it. Kept per device (`hub-world-layout`). The map no longer pops out of `/space` (it is the page); `/space/map` uses the same frame. **Left for later:** the text panel's filter (spoken lines and chat off, events kept); 3D name tags sized on screen (audit §2 item 6); the 3D backdrop following a dark scheme (item 8); the 2D map's text on phones (item 5); the bar's status line long in build mode (it repeats the build bar; done in step 3). **Step 3, the worst flows, built 2026-12-17:** a person's card (moderation_page.ts) opens by the name pressed (a sheet along the bottom on a phone), in the world's frame so in full screen too, focus back on the name when closed; grouped by whom it touches (For you: volume, Mute their sound, Hide them (was Mute); For everyone: sound off; a board's rooms; as the hub's admin or moderator; Report, folded), each reply green or red, and what reaches others asking for a second press. Build mode: the bar in groups (Add, Tools, Change, then Undo and a primary **Done building**), Floor & walls and Upload a look opening under the view instead of in the bar, Back to me and Shape by Undo in 3D, the status line just "Building"; the thing's panel in sections that stay as left (Name and words, Look, Size and place, Physics and flight, Seats and hand holds, Reactions, Who may change it, Kit) with a footer kept in sight (Save, Close, Remove apart). Voice: joining, on and failed shown (space_voice.js `state`): a failed join unpresses Voice, says why in red, with Try again; Mic and "or hold Z to talk" only once on. 3D on phones: the tools already in the menu (step 2); name tags and labels capped at 22 px on the screen (`capTags`). **Left for later:** the thing panel scrolled into sight in 2D (it opens under the map); the person card's volume and mutes as toggles showing their state; one room-sound control shared by the map and Your places (audit, voice bar item 3). Tools: the browser here for screenshots and accessibility checks at each size and theme; mock-ups as private artifacts on claude.ai only if the owner opts in (an outside service) **Step 4, keyboard and screen readers, built 2026-12-17** (map_page.ts, moderation_page.ts, chooser_page.ts, space_3d.js), checked by tabbing through every page in a browser: focus kept through the map's, room list's, build bar's and thing panel's redraws (the item drawn again takes it back, else the map); build mode reached from the keyboard (focus into Add on coming in and back to Build on leaving; Escape a step back each time: the tool, the thing picked, build mode; things on the map focusable and picked with Enter, their panel then focused; Enter on the map places what's picked where one stands); the map and the 3D view `role="application"` (they take keys); the room list no longer a live region, comings and goings said instead (`#space-news`); a visible accent glow on the map's focused items; the thing panel's unnamed fields named (its front, a new reaction's three fields, the variant); headings in order (hidden h2s over the Menu, the text panel and a chooser's strip); no empty ids. Users' guide: the_common_space.md, With a keyboard or a screen reader. **Step 5, people's own themes, built 2026-12-17** (themes.ts, theme_page.ts, web/theme_edit.js, views.ts; schema 50: `theme`, `theme_choice`, `theme_board`): the choice kept with the person (and the cookie); `/me/theme` lists one's own (up to 10) and those shared, and the editor sets each colour role, the text and heading fonts (VGA, Plain, Serif, Monospace, Atkinson Hyperlegible, the last served by the hub, SIL OFL), how art is drawn and the ANSI colours (worked out from the theme's: `ansiFrom`, or one's own 16), with a live preview and the checks said as they're broken (the editor's sums held to the hub's by a test); every theme checked on saving (`themeProblems`: real colours, text 4.5:1, lines 1.25:1, ok, caution and danger apart); shared themes on the hub only, stopped or allowed on `/admin/themes` (logged); a board's owner offers one on its own pages (Your systems), shown unless the visitor chose theirs; the calm built-in theme; removing a profile removes its themes. Users' guide: page_themes.md; sysops: joining_a_hub.md §7.2; admins: running_a_hub.md. Later: AT records for shared themes. **Labels in the views (2026-12-18, the owner's: door labels hard to read in 3D):** every 3D label on a near-opaque dark plate, bold and outlined, its text moved towards white until it reads at 7:1 on the plate at its lightest (light themes had drawn dark text on the dark plate); drawn after High's effects on a layer of their own, so their tone mapping and corner shadows don't grey them; kept between a least and a most size on the screen (Small, Medium, Large, in the Menu); and a label mode, All, Nearby (3D: within 10 m), People only, Off, in turn with the new `labels` key (L, on the Controls page) or the Menu, said aloud and kept in the browser, the 2D map following it (Nearby there: all), all shown while building. Users' guide: the_common_space.md, Labels. **Step 6, the check again and the leftovers, 2026-12-18; H44 done** ([ui_audit.md](ui_audit.md) §8: 288 screenshots, four themes, three sizes, with automatic checks; no page errors, no sideways scrolling, no unnamed controls): the text panel's **Events only** filter (what people say and type hidden, the place's lines kept); the 2D map's words scaled up as the map is drawn smaller (a phone, the map beside 3D); a thing's panel brought into sight when picked; the person card's Mute their sound and Hide them as toggles showing their state (`GET /space/mutes`); one room-sound control (room_sound.ts) on the Menu and All places; checkboxes and radios larger; the card's name a heading. The 3D backdrop already followed the page. Left: the map beside 3D is an overview, its words a little under 10 px on tablets and desktops. |

**The order, and `/space`'s layout** (the owner's, 2026-12-17, after the
audit, [ui_audit.md](ui_audit.md)): first the design system on the existing
page themes (page_themes.ts); then `/space` redone with **toggles**: a **HUD** with
the text panel and the map over or beside the view, and a **full full-screen**
mode; and **the buttons off the view**, into a pull-down (or another menu)
rather than bars over the scene; then the worst flows (the person card by
the name, the build panel, voice's failures, the 3D tools on phones); then
keyboard and screen reader; then people's own themes.

**Themes** (the owner's, 2026-12-17): the design system built on named
values (colour roles, fonts, spacing) that every page uses, so a theme is
only a set of values. The current black-and-green "hacker" look as the
default theme, then a calm one and a light one, chosen in the header's view
picker and on `/me`, kept with the profile. Later **people's own themes**
(chosen colours and a font from a short list, each checked: a real colour,
text readable on its background) and **shared themes**, as looks are shared.
Values only, never custom stylesheets (they could hide or fake parts of a
page, or break accessibility).

**Step 5, people's own themes: the owner's decisions** (2026-12-17): the
choice kept with the profile (the cookie for those not signed in); a page
to make one's own (each colour role, a font, how art is drawn, a live
preview), every theme checked (real colours, text at 4.5:1, controls and
focus seen, ok, caution and danger told apart); **shared themes served
from the hub only for now** (AT records later), named under the usual
name rules; **the 16 ANSI colours worked out from a theme's own, with
hand-tuning**; **fonts: VGA, a sans, a serif, a monospace and Atkinson
Hyperlegible**, free licences, served by the hub; **a board may offer its
own theme** to its visitors on its pages, unless they've chosen one; a
theme applies everywhere (the pages, `/space`'s frame, the map, the 3D
view's labels and buttons, ANSI art); and the calm built-in theme.

**The text panel beside the views** (the owner's, 2026-12-16): the text
view (the MUD view: the place's description, what happens there, what's
said) and the text box in a panel of their own, **at the bottom or the side
of the screen in 2D and 3D alike, the full-screen 3D view included**, so
people see both and can always type a line, a slash command or an emote
(`/me waves`, custom emotes) while moving in 3D. Today `/space` has the map
and the chat side by side (popping out into windows), but the 3D view
covers it and the chat isn't the place's text view. **A filter** in the
panel: spoken lines and chat off, leaving the place's events and notices
alone (arrivals, things used, room notices). **In VR:** a pop-up panel
showing the same and taking text (the headset's keyboard, or voice).

**Storage sized for production** (the owner's, 2026-12-17: more rooms of about a cyberpunk room's size, 110 MB, are coming, from boards and perhaps from people; a larger server likely once in production). Now, for testing: the hub's copies of board models 2 GB for all boards together and 100 models a board, a board's files 500 MB, builders' uploads 20 MB each (500 MB in all), nodes' cache 2 GB; the server 38 GB, 30 free. **For production:** a limit on all boards' files together (today only each board's); a limit on the lighter copies (`hub-cuts`, about a third of the models' size, oldest let go first, as they can be made again); builders' uploads sized for whole rooms if people may bring them (the owner's decision: say 200 MB each, curator-approved); a rule of thumb for sizing the server, about 150 MB of its disk for each room hosted (the hub's copy and its lighter copy; a board on the same server twice that); and the choice of server, or an added storage disk, against the rooms expected.

**The hub's own library, a budget** (the owner's, 2026-12-17: a selection of high-quality models, decks and looks for everyone's defaults, without filling the server's disk): a size budget for the hub's own library (say 500 MB of models, the admin's to set), `hubctl library import` and `library list` saying how much is used, and an import refused past it; builders' uploads keep their own quota. Today the library is about 30 MB (the decks 23 MB). **And board images built off the server** (2026-12-17): each test board update builds its image on the server, leaving the image and its build cache (61 images and 11 GB of cache by then, pruned by hand); build elsewhere and copy the image up, or prune old images after each update, keeping the one running and the one before.

### H47. Galleries: one index format for every gallery

| | |
|---|---|
| Implements | The owner's request (2026-12-17): a standard index for library and gallery pages (the models listed and their order, each one's size and how it's shown: backdrop, glow and so on, one model several times with different options), used by the hub for every library page and written by boards and people for their own; editable by hand with headings and comments; a blank template; galleries including one another (a top index and one per category folder, or one big file), as each owner likes |
| Design | [build_galleries.md](build_galleries.md) (a draft for review): `gallery.hjson` files; items in order, each a heading, a model or an include; `show` settings at four levels; a model's entry (file, title, words, what it's for, picture, height, facing, options set by label, credit, tags, rating, id); includes nested 6 deep, 64 files, 2,000 items; paths held to the gallery's root; the AT catalogue record naming a top index by hash. The template: [docs/templates/gallery.hjson](../templates/gallery.hjson); a worked example: [docs/templates/gallery-example/](../templates/gallery-example/) |
| Replaces | The hub library's `library.json`, the offered looks' `figures.json`, a board's one record per model, a node's bare listing (each kept as a fallback, with a converter) |
| Status | Drafted 2026-12-17. **Step 1 built 2026-12-17** (build_galleries.md §11): the hub reads a gallery tree and imports its own library from it (`hubctl gallery check\|import\|convert\|remove`, `hubctl galleries`), keeping each gallery for the pages. **Step 2 built 2026-12-17** (§12): `/me/deck` and `/me/look` in gallery order under its headings, one tile an entry, the stage following its `show` and starting from its options. **Then (2026-12-17)** `/space/library`'s Browse the library, laid out by the galleries, and the build panel's Look list in their order. **Then** a node's own gallery laying out `/me/models` (only what's shared with the one looking). **Then** boards' galleries (§13, leaf 1.2): a board names its top `gallery.hjson` (`atProto.publishing.gallery`), publishes it and its includes with their paths, and `/art` lays out its models by it. Next: a board's gallery including a node's; ratings people can ask to see; backdrop pictures. **The owner's decisions (2026-12-17, §9):** HJSON, to see how it goes; ratings carried but not relied on (hidden unless asked for, the hub's admins and moderators may set them over the owner's, reports may name a wrong one); a board's gallery may include a person's node gallery, whose items just don't show while the node is away or hasn't shared them |

### H45. Flipbook screens: a model's screen that plays a short video

| | |
|---|---|
| Implements | The owner's request (2026-12-16), from the radiola TV of "The Matrix White Room" model (commonfactory, CC BY 4.0), whose screen plays a 200-frame video as 200 stacked planes slid forward in turn (200 animated tracks, over the checker's 64) |
| Design | One picture area instead: the frames laid out as a grid in one image, the screen's own material marked in its glTF `extras` (`hubFlipbook`: frames, columns, rows, fps, and the order of frames where some repeat), and the 3D view stepping the texture through the grid (offset and repeat) at that rate. One draw call and one texture; within the checker's limits; the lighter copy (`3d-low`) keeps it at its smaller size. Any model may use it (laptop and deck screens later) |
| What plays | The owner's choice (2026-12-16): public-domain "human civilisation" footage made to look worn, spliced with static and a rolling picture between clips. The first: six clips of "Third Avenue El" (ca. 1950s, public domain, Prelinger Archives, archive.org), 114 frames at 10 a second in a 12 × 10 grid of 256 × 192 frames (art-drafts/packs/prepared/matrix-room). "The City, Part II" (1939) and "Give Yourself the Green Light" (1954), also marked public domain, to add when archive.org's servers answer. The White Room model's own frames (the film's) aren't used |
| Status | **Built 2026-12-16** in the 3D view (space_3d.js: `flipbooksOf`, `flipFrame`, stepped each frame); the radiola (Sirenko, CC BY 4.0) given a flipbook screen; tried on a scratch hub: the screen shows one frame at a time, changing. Not yet in the art pages' viewers (model_viewer.js, look_preview.js), nor tried at Detail Low (the hub's lighter copy keeps materials and their extras, its grid smaller) |

### H46. Scale: everything in metres, and how tall a look is drawn

| | |
|---|---|
| Implements | The owner's (2026-12-16): Revali looked as small as the chibi figures, and the robot pets small too. The yardstick: a door, 2.3 m. Revali a little under a door (2.0 m), the chibi figures two thirds of that (1.35 m), the pets larger |
| Built 2026-12-16 | **A height for one's look** on `/me` (profiles.ts `lookHeight`, centimetres, schema 47; `POST /me/height`; the look's `heightCm`, space 1.24), drawn at that height whatever the file (VRM or not), the name tag above it; **plain person figures** drawn 1.35 m tall by height, no longer squeezed by their width into the person's box (they came out 0.7 to 1.05 m); **test2's robot dog and cat** made 1.6 times larger in their files (0.8 m and 0.58 m tall; the originals kept as `.pre-scale-20261216`) |
| Built 2026-12-17 | **The rest:** a library model's height (`heightCm` on the variant: `hubctl library add --height M`, `library height NAME N M\|none`, a list's `height` on import, changed on each import; its look carries it, a person's own height over it); a board's object record's `heightCm` (the vision repo's world/object lexicon; the fork's `"height"` in metres beside `"model"`), carried on the mob's or object's look; the 3D view drawing mobs and objects at their look's height, the name tag above (things keep their builders' size); the look's `heightCm` 10 to 1000 (space 1.27); the preview standing a model beside a 2.3 m door outline, with a **Height** to try and how tall it's drawn |
| Status | Built and tried on a scratch hub (a figure set to 2.0 m beside one at 1.35 m); the pets live on test2. The rest tried in the preview (the radiola at 1.8 m beside the door) |

### H48. Moderation in Resonite's words, and who may do what

| | |
|---|---|
| Implements | The owner's request (2026-12-18): look at how Resonite, whose people run their own servers, moderates, and use the same commands, at the server and in the world, so they are the same words for people who use both. The findings: [resonite_review.md](resonite_review.md) §21 |
| 1. Their words | `kick` (out of the place, to the entryway; from a board's room, out by its door), `ban` and `unban` (`--for`, `--reason`; **`--chat`** for the hub's chat only, the old `--room` kept as its alias, since "room" now reads as a board's room), `bans`, `silence` and `unsilence` (sound off and back), `respawn` (to the place's entrance; new, for someone stuck), `users` (who is in the space). In `hubctl space`, our present names (`block`, `unblock`, `blocks`, `move`) kept as aliases. `unban` takes a handle or DID, not only a block's number |
| 2. In the world | The same as slash commands on the chat page and in a board's door (`/kick Ana`, `/silence Ana 1h noise`, `/respawn Ana`, `/ban Ana 7d reason`), each acting where the one typing has the say, as the person card does: the hub's admins and moderators anywhere; a place's owners in their places; a board's sysops (and those its rooms give rights) in its rooms. Also a way to moderate by keyboard, screen reader or from a door |
| 3. Who may ban from the whole space (the owner's, 2026-12-18) | The hub's admin's to choose, in `hub.json`: which sets of people (as builders and owners are named: `group:mods`, `board:NAME/sysop`, `group:event-staff`, a DID) may ban, silence and kick on the whole hub, and for how long at most each (say sysops a day, mods a week); for good, admins alone. Never on an admin, nor on anyone of the same or a higher standing; every act logged with who. By default as today: admins, and `mods` up to a week |
| 4. A place's moderators | A role beside owners and builders: those a place's owners name may kick, silence and respawn there without building or owning (`role NAME moderator`, as Resonite's) |
| 5. Owners keeping someone out | A place's owners keep someone out of their own places (Resonite's "ban from my hosted sessions"), as boards already can for their rooms |
| 6. Steps short of a ban | As Resonite's platform has: **can't build** (their Spectator ban) and **starts silenced** on the whole hub (their mute ban, which a place's moderators may lift there); beside today's sound off and chat-only ban |
| 7. Rules before going in | A place's or board's rules shown at its door, before one enters (their issue 1452: rules seen only after joining) |
| 8. Shared ban lists (later, opt-in) | A hub or board following another's published list of bans, as Bluesky's moderation lists; off by default, each following chosen by its admin. Resonite has none: each account's bans are its own |
| Order | 1 and 2 first (small; the consistency asked for), then 3, 4 and 5, then 6 and 7; 8 later |
| Status | Planned 2026-12-18. **1 and 2 built 2026-12-18:** `hubctl space users\|kick\|ban\|unban\|bans\|silence\|unsilence\|respawn` (the old names kept; `unban` by who; `--chat`; `users` from `space-now.json`, which the running hub writes beside its database; kick and respawn left in the log for the running hub, as `move` is); the same typed on the chat page (`/space/moderate`) and in a board's door (`board.moderate`, board 1.4), read by the hub (moderate_command.ts) and done by the card's own acts, by the typer's say (hub-wide; a board's rooms; a place's owners: kick, silence, respawn); `world.respawn`; `/users` for `/who`. A place's owners keeping someone out waits for 5. **3 built 2026-12-18:** `space.moderation.hubWide` (hub_powers.ts): sets of people each with a title, `kick`, the longest `ban` and `silence`; the union for someone in several; by default the moderators' group as before (kick, ban a week, silence for good); admins everything. The card shows only one's powers (in the new words: Kick to the entryway, Respawn, Ban from the space, Unban; the times up to one's limit); typed commands use a hub power where one has it, else one's say where one stands, and default to one's limit; nobody listed acts on another listed. **4 and 5 built 2026-12-18:** a place's `mods` (world store; `/moderators`, `hubctl world moderators`, the admin page's Places; space 1.30's edit op), who kick, silence (and set its sound) and respawn there, never on its owners or each other; an owner's `/ban` keeps someone out of all their places (Resonite's ban from my hosted sessions), the entryway never, the hub's staff never, told at the door who asked and why; kept with sound bans as one PlaceBans of a kind (`sound_ban.kind`, schema 52); the card's In your places. **6 built 2026-12-18:** Resonite's `/role NAME spectator|guest|builder|moderator` (a spectator may look and play, not build or draft: on the hub for those who may ban, up to their limit; in all an owner's places for an owner; building's `spectator` check; builder and moderator an owner's, standing in the place; guest lifting them) and `/silence NAME soft` (starts silenced in each place, a place's owners or moderators letting them be heard there with `/unsilence`), both kinds of PlaceBans (`build`, `soft`, `heard`), on the card, in `hubctl space role` and `silence --soft`, and the door. **7 built 2026-12-18:** a place's house rules (`/houserules`, its owners'; a board's room record's `houseRules`, world.place; space 1.31), shown at the door to anyone who hasn't agreed to that wording (not its owners or sysops, the admins, or anyone inside), `/agree` recording it (`house_rules_agreed`, schema 53) and walking them in. Left: 8, shared ban lists (later, opt-in); and an Agree button on the map beside the notice |

### H49. Chess in 3D

| | |
|---|---|
| Implements | The owner's request (2026-12-21): the chess object (H24's `chess` type, `programs/chess`), drawn today as a grid on the map and the object's page and not at all in 3D, drawn in 3D with a real set, and played there |
| The set | Poly Haven's [Chess Set](https://polyhaven.com/a/chess_set) (CC0): a marble board 55 cm across, pieces up to 11 cm, at real size; prepared as the board and one piece of each kind and colour (12), named parts (`piece_<kind>_<colour>_01`, `board`), the other 20 left out as the view places copies; 37k triangles, 5.5 MB (`art-drafts/packs/prepared/chess-set.glb`). To go in the hub's library (`hubctl library import`, the owner's approval), so every chess object can use it |
| Size (the owner's, 2026-12-21) | **Both, the place chooses:** real size by default, standing on a table (clicking it to play brings the camera in over the board, and back after); a place's builder may make one **giant**, a walk-on board a few metres across |
| Drawing | Where a chess object stands, the 3D view draws the board, the pieces on their squares from the position (its FEN), the clocks above it; a move animated once the program takes it; captured pieces beside the board |
| Playing | Click a piece, then a square (squares lit as one picks): the same move the map's drag sends (the object's `use`), checked by the program as always; by keys too, as the map's board is |
| Players' chairs | **Built 2026-12-21** (the owner's request): a seat may be a player's place at a game (`plays`, `playsAs`); sitting in it before the game starts takes that side's seat (the game's `sit`), standing up gives it back (`stand`); such a seat counts as near the game; the live model wires it to what holds the game (`seat` links, gold in 3D and, since 2026-12-21, on the map); a seat's window says who sits in it; a game held by a thing in its room is drawn there alone, its stand a sign. On the public hub: the Entryway's chess corner, a Chinese tea table (Poly Haven, CC0) holding test2's chessboard between two chesterfield chairs, white to the north |
| Status | **Step 1 built 2026-12-21:** the set at real size on a plain table before the object's post (its screen above saying whose move and the clocks), drawn from the position, the last move lit; click a piece of one's own (lifted, its square lit) then its square, sent as the panel's move (`web/space_chess.js`; view API 1.1's `gridOf` and `playMove`); the camera over the board from one's side until one clicks off it or walks away; walking up to a board's object now stands one at its post (the hub's spot for it was the board's). The set is the hub's look for `object:chess` (`hubctl look set`), a board's own over it; a model without the named parts is worn as any object's. The board's model is turned a quarter, as made its dark corner and its king and queen are mirrored. **Step 2 built 2026-12-21:** moves glide (an arc, eased; at once for less motion); the men taken stand beside the board, by side; the held piece hovers under the pointer, its square pink, the square under it blue where it may go and pink where not (the owner's), from a move checker in the browser (`web/chess_moves.js`, only a guide; the game decides); the board looked at as a seated player sees it (the owner's: **Board** or **B**, from one's own colour's side, ~1.4 board widths away and 38° down, the same for a giant board so all of it shows), then dragged round and zoomed; keys (arrows, Enter, Escape) with words for screen readers; anyone standing on the board hidden from the one looking; and the giant board: a builder's thing holds a chessboard (the `game` fact, "Holds a game" in the build panel), the set fitted to its top, and standing by the thing counts as near the game for its actions. **Step 3 built 2026-12-21** (the owner's): E (use) looks at the board, and leaves; a secondary use for every thing, **F** ("configure", a key and a controller button of its own, a right-click in 3D the same), its status and settings in its window; full screen moved to **V** (view), first person to **P**; **N** turns the board; the sign above the set dropped for a label (whose move, the clocks), the rest in the window; "show where a held piece may go" a viewer's own choice (on by default, as Chess.com; off, as tournaments ask); the program (`653a2be3…`): moving a side's piece takes its free seat (a game alone by moving both), a side that has moved keeps its player until the game ends or is reset (no standing up, no idle seat), `swap` and `random` sides before the first move (greyed after), and anyone may reset a game left half an hour. The rules checked (FIDE): checkmate and stalemate end the game at once, noticed or not; announcing check isn't required (its etiquette is not to). **Later:** promotion's choice in 3D (a queen unless the panel says otherwise); a check lit on the king; the move checker from the game's program itself (the program telling the hub its legal moves), so any variant's rules are its own |

### H50. A space room: the Earth, and satellites in their real orbits

| | |
|---|---|
| Implements | The owner's request (2026-12-22): a room in space with a floating Earth and the real, live orbits of space stations and satellites |
| The room | A place with weightless physics (as the Void) and a sky of real stars: `/sky stars` beside `/sky COLOUR`, the stars drawn by the 3D view from the Yale Bright Star Catalogue (public domain; stars to magnitude 6, about 5,000, kept as a small file in `looks/`), each at its right ascension and declination, so the sky is the sky the Earth turns under |
| The frame | The room's frame is the Earth's inertial one (ECI): the Earth's axis up, the stars fixed, the Earth turning beneath them by sidereal time from the hub's clock, the sun where it really is. So the globe, the stars, the sun and (step 2) each satellite's position come from one time and agree in every view, as walks and flights do (decision 5): nothing streamed |
| The globe | A builder's thing that is a globe (`globe: earth`, as `game` holds a chessboard), drawn by the 3D view in its size: NASA's Blue Marble (day, with relief and seas) and Black Marble (city lights at night), both public domain, in `looks/globe/` at 2k (Low) and 4k (Medium, High), its own shader lighting it from the real sun's direction (a soft terminator, lights on the night side) whatever the room's light. 8k, or the library's levels, if a bigger globe asks (the texture detail rule) |
| Orbits (step 2) | Each satellite's published elements (OMM or TLE, CelesTrak), fetched by the hub a few times a day by group (stations, GPS, weather, geostationary; Starlink a choice), cached, and handed to views; each view works positions out with SGP4 (satellite.js, MIT) from the hub's clock. CelesTrak is an outside service: **off by default**, turned on by the hub's admin, its terms kept (a group at most once every two hours). The hub works the same out for text (`/look globe`: "the ISS is over the South Pacific, 418 km up") |
| Scale (decided: true scale, the owner, 2026-12-22) | At true scale a 4 m Earth puts the ISS 13 cm above it and geostationary satellites 13 m out. Earth Orbit on the public hub: a 100 m sphere, a 12 m Earth, geostationary 39.7 m from the middle. *A switch to raise them* (the owner's, 2026-12-22): each height h drawn as GEO's height times the square root of h over GEO's (so geostationary stays where it is and nothing leaves the room: the ISS 0.4 m up becomes about 3.6 m on a 12 m Earth, GPS a little lower than true). Decided: a shared view, everyone there seeing the same; the control on the globe, which anyone switches by using it (`/touch`, or **Raise satellites** / **True heights** in its panel), kept in play; its builders set where it starts (`/heights THING true|raised`, **Satellite heights** in Look). **Built 2026-12-22** (space 1.36) |
| Wiring (the owner's question, 2026-12-22) | The globe is wired like any thing a node drives (resource_node.md §1.2): its orbits a data link from the room's node interface, the hub's node by default (the hub fetching them, the wire in the hub's mint), shown in Wires and Debug, in `/wires`, and how busy as each refresh comes. Or a node its builder wires it to (`node` in its facts) that offers an orbit feed, so a person's or a board's node can feed it in place of the hub, and the hub need not call CelesTrak at all. Step 1's globe has no wire: its pictures and the stars are files, as a model's look is, and the sun and the turning are worked out from the clock, so no data flows |
| Step 3 | Groups as a choice, each satellite a labelled dot with a fading trail; pointing at one (E, F) its name, height and speed and its whole orbit; on the map, the globe with the ISS's ground track; in Debug and Wires, the data's wire from the room's node interface. *Clicking a satellite* (the owner's question, 2026-12-22): the nearest dot within a few pixels of the pointer (the dots are too small to hit as they are), showing what the feed already has — its name, catalogue number, launch year (from its international designator), group, height, speed, period, inclination, what it's over — and drawing its whole orbit while it's picked; the same reachable without a mouse by `/orbits NAME`. What it's *for* and who runs it (communications, SES) isn't in the orbit feed: CelesTrak's satellite catalogue (owner, launch date, kind of object) would be a second fetch of the same opt-in feed; a purpose-and-operator list (such as UCS's) a separate outside source, to ask about. **Built 2026-12-22**: `web/sat_facts.js`, shared by the hub and the 3D view (where, how high and fast, period, inclination, catalogue number, launch year); a click or E near a dot (within 12 pixels, 24 for a finger) picks it, its name hung over it, its whole orbit drawn, its details said (and `/orbits NAME` says the same); the ISS and Tiangong named, with ten-minute fading trails (the stations group also holds the craft docked at them, so not every one is named); a globe's `satellites` (`/satellites THING GROUPS|all|none`, the **Satellites** boxes in Look). **The ground track built** the same day: the globe's panel (beside both views) shows the Earth laid flat (the day picture), the night side shaded (`web/sky_math.js`, the sun's sums now shared by the globe and the map page), and the ISS and Tiangong with their tracks from half an orbit back to one ahead, in words below, redrawn every five seconds while it's open. **Also built** the same day: a satellite picked in 3D drawn on the flat map in its colour (view API 1.6's `showSatellite`); `/look` at a globe in text runs `/orbits`, which now begins with where the sun is overhead. **Place names built** the same day: `looks/globe/places.json` (about 50 KB), what lies under each half degree, made by `looks/tools/make_places.py` from Natural Earth's countries (1:110m, their everyday English names, a few shortened) and seas (1:50m; sea the outlines leave out named after the nearest sea; the Pacific and Atlantic North or South), public domain; read by the hub and both views through `web/sat_facts.js` (`placeAt`, `overPlace`), so `/orbits`, the sun's line, the click line and the world map say "over the South Pacific (12°S 160°W)". Coasts are right to about half a degree. Not yet: owner and purpose (above) |
| A globe as a whole kit (the owner's, 2026-12-22) | *Decided:* a kit holds everything a globe needs, so someone making one from it only makes it, then connects its data input to their node, board or hub, and sets it up only to change its defaults. So: (1) a kit keeps the globe's facts (that it's a globe, its heights, its groups) and its files as its own parts, each with its path, SHA-256, size and credit (the day and night pictures, the place names; the stars are the sky's) — **built 2026-12-22** (a kit made of a globe before then kept none of it); (2) a globe has one data input, not connected when made: it shows no satellites (nor, later, EPIC's pictures) until it's connected to a source offering them (`/connect THING to hub`, or **Data input** in its panel; the hub for now, the one source offering orbits); the wire is the thing's own, not its kit's, so each copy is connected by whoever makes it — **built 2026-12-22** (`/connect`, `/disconnect`, Wiring in the build panel, a note in its panel while unconnected; the globe's wire in Wires and Debug now follows its input; Earth Orbit's globe connected to the hub on the public hub at deploy). *Not yet:* nodes and boards offering an orbit feed (their side: a node fetching CelesTrak, or passing on one it's given), and a kit carried to another hub (now general, for any thing: H51) |
| EPIC's pictures (the owner's question, 2026-12-22) | NASA's EPIC camera on DSCOVR, at L1 between the Earth and the sun, photographs the whole sunlit disc about every two hours (11 a day, checked 2026-12-22), public domain, listed at `epic.gsfc.nasa.gov/api/natural` (no key) with each picture's moment, the spacecraft's and the sun's positions and the disc's centre; each JPEG about 260 KB (PNG about 3.5 MB). Not live: the newest was two days old when checked. *How it would go on the globe:* the disc is a view from one direction, not a flat map, so the globe's shader would project it onto the side facing where DSCOVR was (from the listed positions, turned for the picture's moment so its clouds sit on the right ground), fading towards the disc's edge (stretched there) into the Blue Marble, which still covers the rest and the night side's city lights; the globe's own lighting from the sun now on top. *Fetching:* an outside service, so off by default and turned on by the hub's admin, as the orbits are: the hub fetches the newest picture a few times a day, keeps the last few (about 1 MB, capped), and serves them; views never ask NASA. Its wire from the room's node, as the orbits'. Later: a day's pictures in a loop. **Built 2026-12-22** (the owner's go-ahead, "let's try it and see how that looks"): `src/epic.ts` (`space.epic`, off by default, `everyHours` 1 to 24): NASA's list read, four of the newest day's pictures kept spread over it (so the whole globe turns under one or another), each fetched once, checked as JPEG, older ones deleted, served at `/space/epic.json` and `/space/epic/<name>.jpg`; its fetch, keeping and timer now shared with the orbit feed (`src/feed.ts`). A globe connected to the hub carries the newest's moment (`epic`) and its shader lays each picture on the side it was taken from, placed by NASA's centre point (my own sums from DSCOVR's position were 0.7° out: the Earth's axis has moved since 2000), sized by DSCOVR's distance (EPIC's view measured on its pictures: 0.311° half across), faded out towards each disc's edge into the Blue Marble, lit by now's sun. Tried locally on a day's real pictures (asked of NASA once, by hand): the Pacific's clouds with California clear at its edge |
| Status | Planned 2026-12-22, from the owner's go-ahead. **Step 1 built** 2026-12-22: `/sky stars` (and **stars** in Floor & walls), the Yale catalogue's 5,080 stars drawn round the camera; a thing's `globe: earth` (the build panel's "A globe"), drawn by `web/space_globe.js` from the hub's clock (view API 1.5's `hubNow`): sidereal time, the sun's place (tested against 2024's equinox and solstices), its own shader (day, dusk, city lights, the air's edge); the Earth's pictures from Wikimedia Commons' copies of NASA's (its own server didn't answer), 2k and 4k. The sky's mix-up fixed: the place's sky colour and the outdoor light's picture shared one name in the 3D view, so a coloured sky outdoors was handed to three.js as light and the light's picture was dropped. Tried locally: a weightless room, the stars, a 4 m Earth lit for the hour. Not yet: 8k pictures, the globe on the 2D map and in text, the day side tested by eye against a live map. **Step 2 built** 2026-12-22 (space 1.35): `src/orbits.ts` (`space.orbits`, off by default: groups, `everyHours` 2 to 72; each group fetched from CelesTrak's GP API as OMM JSON no more than every two hours, checked field by field, kept in `orbits/` beside the database, the last kept when a fetch fails), served at `/space/orbits.json`; satellite.js 7.2.0's SGP4 copied to `vendor/satellite/` (MIT; its README records the tarball and each file), used by both the hub and the 3D view; a globe (`web/space_globe.js` `Satellites`) draws each satellite as a dot in the stars' frame at true scale, moved on each second, a colour to each group, the stations bigger; a globe showing them carries the feed's `orbits` (when fetched, how many) and is wired to the hub's node (or to the node its builder named); `/orbits [name]` in text (where the space stations are: over which latitude and longitude, how high, how fast). Tried locally with made-up elements (nothing asked of CelesTrak): the geostationary ring, GPS, weather satellites and the stations round a 2 m Earth, the wire in the hub's mint, `/orbits`. Not yet: a node of a person's or a board's offering the feed in place of the hub (a wire to it is drawn, but the orbits still come from the hub); place names in `/orbits` (latitude and longitude for now) |

### H51. Kits: how any thing is carried to another hub

| | |
|---|---|
| Implements | The owner's go-ahead (2026-12-22), after the globe kit (H50): the kit is the one way any thing leaves a hub, not just a globe. Kits today (build_building.md §9.4, decision 12) copy only within one hub. |
| What a kit carries | The thing's look and facts (its type, settings, what it says and does), and its files as parts, each with its path, SHA-256, size and credit, as a globe's are today (`model_files.ts`'s `Part`); other things (models, textures, sounds) fill in their parts the same way. |
| What stays behind | Anything tied to a place or to the person who made it: its wiring (a data input, a screen's source, a door's far side), its home spot, who owns it. Whoever makes a copy connects and places it, and changes its settings only to move off the defaults (the owner's rule for the globe, 2026-12-22). |
| On the way in | The receiving hub fetches each file wherever it's offered (the sending hub, the maker's node) and keeps it only if its SHA-256 matches; one that doesn't is refused, and the kit with it. |
| To decide | (1) **Licences:** each part carries its licence beside its credit, and export refuses or warns on files that may not travel (CC BY-NC models stay gallery-only, never in someone's kit library). (2) **Where files live:** by the standing rules, files stay on nodes, boards or the hub's capped cache, never AT blobs; an exported kit is then a small record naming its files by hash. (3) **Format and transport:** a file to download and upload, a record another hub fetches, or both. (4) **Things with behaviour:** a kit whose thing needs code or a program the receiving hub may not have (the chessboard's `programs/chess`, the tools, a globe's orbit feed) says what it needs, and the receiving hub says whether it has it before the kit is made there. |
| Status | Planned 2026-12-22; the four questions above first. Built so far, for globes only (H50): parts with hashes and credits in kits, `/kit NAME` listing them, and the data input left unconnected in each copy. |

### Ideas from the reviews, not yet planned

- **Wires on the 2D map** (the owner's, 2026-12-21): **built** the same day. The map's Menu has **Wires** and **Debug**, the 3D view's own settings (Debug its Detail: Debug), so both views and the map beside the 3D view follow either: a line from each wired thing to the room's node interface (a dot on its wall), or to what it's wired to (a person's deck, a game's table), in its node's colour, seats gold; Debug names each line. Colours, the interface's place and the ways through are one module for both views (`web/wire_plan.js`), the 3D wires drawn from it.
- **Room shapes: rectangle, octagon, round** (the owner's questions, 2026-12-22, with the space room in mind). A place gains a `shape`: `rectangle` (today's, the default), `octagon` or `round`, each fitting the place's x by z size. *Walls by eight names:* an octagon has the four walls of today plus `northeast`, `southeast`, `southwest` and `northwest`, its corners cut at 45° (the same cut on all four, from the shorter side, so a square place gives a regular octagon); a round place's wall is a circle (an ellipse if not square) drawn smooth, but split into the same eight named arcs, so doors, gates and the node interface say `wall` and `at` alike in all three shapes (the owner's eight-walls idea, kept as names rather than as eight drawn walls). *One outline class* (rectangle, octagon and round kinds) answers everything that today assumes four walls: keeping one inside (`inside()` in `space.ts`), a wall's length and a spot on it, the frame at a spot (its outward normal and tangent, for `throughGate`, gate validation and placing on walls), the 3D walls and floor (panes per wall; a many-segment cylinder and disc for round, a gate cut as a flat opening), the map's outline and gates, the wires' interface on the nearest wall, and the text room's wall names. Wanted in both the hub's TypeScript and the browser (like `wire_plan.js`). Places that say nothing stay rectangles; a rectangle refuses the diagonal walls. **Built 2026-12-22** (space 1.33): `web/room_shape.js` (the `Outline` class, shared by the hub, the 3D view, the map and the wires; its types in `room_shape.d.ts`), a place's `shape` setting carried in its layout's `size`, `/shape here rectangle|octagon|round` and **Shape** in **Floor & walls** (gates first moved off walls a new shape hasn't room for), flights, headings and keeping-in by the outline (a round place's as a 64-sided polygon, its walls facing out from the true curve), doors named for corners by an octagon's cut walls, the 3D walls as one strip round the outline with its picture running round it, the floor and grid cut to the shape, and `/debug` naming the shape. Not yet: a gate cut out of a wall's picture (gates are drawn on the walls, as before); a round place's doors and gates drawn curved. Round with four walls or eight (the owner's, 2026-12-22): `round` in four arcs of 90° named as a rectangle's walls (so a rectangle made round keeps its gates), `round8` in eight named as an octagon's (`/shape here round 8`).
- **Seeing from room to room** (the owner's question, 2026-12-22: open doors, archways, walls one sees through). Each place is its own scene today, so an opening shows a glowing disc, not what's beyond. Proposed: *openings are gates that show the far side*. A gate gains `see` (an archway or open door: one sees through and walks through) and a gate with `pass: false` is a window (one sees through, can't walk through); the pair's mapping (`throughGate`, already exact for any two walls and shapes) places the far room behind the opening. *Drawing it* (3D): the far place's room built as now into a group of its own, drawn through the opening by a second camera placed where the far gate's mapping puts ours, into a texture shown on the opening (the usual portal: it works with every material as it is; the camera's near plane cut at the far wall so nothing behind it shows); one level deep (no opening seen through another), its resolution by Detail (Low: a soft haze of the far room's colours, Debug: its wires and labels too). *What the hub sends*: the far place's things and people to those who may see into it, under the same rules as being there (a place kept closed to someone shows them a frosted pane), so the live state's view of a place takes its see-through neighbours too. *The map*: the far room drawn faintly past the opening. *Text*: `/look through the archway` says who and what is there. *Sound and chat* stay each place's own unless decided otherwise (hearing through an open door is a question for the owner). *Within one place*: rooms that are really one space (an archway between two halves of a hall) are better one place with partition walls, built things that block walking, so no portal is needed; a partition kind of thing would come with it. *Decided (the owner, 2026-12-22):* sound and chat stay each place's own for now; see-through gates first, then internal walls, partitions and archways within a place. **Partitions built 2026-12-23** (space 1.40): a built thing of kind `partition` (`web/partition.js`, shared by the hub and both views): a wall standing on the floor, its size its length, height and thickness, its length across its facing; its `openings` (a `facts` edit; `/doorway`, `/window`, `/openings THING none`; **Openings** in its build panel), each `{at, width, height, sill}`, an opening on the floor 1.8 m tall or more a doorway, the rest windows. The hub stops walking at its solid stretches, 0.3 m off them (`World.blocksIn`, set by `Building.blocksIn`; `headNow` and `standingOn`, so keys, clicks and mobs alike), and lets one through its doorways; 3D draws its pieces (whole, sills, lintels), the map a bar with gaps and lighter windows; `/look` says "…, with a doorway and a window". *Not yet:* thrown things and jumps through partitions (physics.ts's flights know only the room's walls); `approach` (walking up to a thing) still goes straight, through a partition; a click-walk across one stops at it rather than going round by a doorway (`floor_way.js` could route it); an opening's frame (an arch, a door that slides: the gate's look, below, for partitions' openings too); a partition's look (the room's wall picture, or a library look tiled on it); the 3D build handles for its ends and openings (dragging a doorway along it). **See-through gates built 2026-12-22** (space 1.37): a gate's `see` and `pass: false` (a window: refused to people, mobs and throws, and no way between places), both gates of a pair alike; the 3D view's portals (`syncPortals`, `drawPortals`: the far place's room built for a scene of its own, its people and things by the same code as here into a movers map of its own, its own sky, the stars too; a camera carried through the pair by `gateMatrix`, drawn into a picture the opening's pane shows by its place on the screen; only openings in view, at half the view's resolution below High; Low a haze, a place shut to one frosted); the map draws windows dashed; the chat page's `/look` says who and what is seen through each. Not yet: the map drawing the far room past an opening; the door's text (the fork's) saying what's seen through; things in the far room clickable; an opening's own far side drawing nothing (one level deep); a gate within one place seen through (its own room drawn, but none of its people). *Later (the owner's, 2026-12-22):* a cross-fade as one comes close to an open gate, the far place's sound and chat coming in as this one's goes.
- **A room's grid, on or off** (the owner's, 2026-12-22: "turning the grid off should be a standard room setting"). **Built 2026-12-22** (space 1.38): a place's `grid: false`, `/grid off|on` and **Grid** in Floor & walls; the 3D view draws none of its lines (the floor's grid, the walls' edges, a sphere's latitude and longitude, a flying place's top), here and through see-through gates. With it, the dark disc under someone off the floor is no longer drawn where there's no floor (a weightless sphere), where it showed as a shadow hanging in space. Not yet: the 2D map's grid (kept, as it's how one reads distances there). **The walls' tint** (the owner's, the same day: the sphere's green overlay, a control of its own): a place's `tint: false`, `/tint off|on`, **Wall tint** in Floor & walls (space 1.39), the walls' see-through panes left clear. **Names over avatars** (the owner's, the same day): people's names drawn at 0.8 of other labels' size on the screen, and one's own shown only with all labels on.
- **Arced walls** (the owner's idea, 2026-12-22, for a movie screen, say): any one wall of a rectangle or an octagon curved, as a place's `curves` (`{ "south": 2 }`: the south wall bowed 2 m out at its middle, an arc through its two ends). `room_shape.js` already keeps each wall as a run of short pieces (a round place's arcs), so a curved wall is that wall's run made an arc, and gates, signs and `at` along it work as on a round place's. Bowed *out* keeps the outline convex, which keeping-in, flights and the grid rely on, so that comes first; bowed *in* (a wall curving into the room) needs the outline's tests made for a shape not convex, a later step. For a screen alone, a curved screen as a thing against a flat wall may serve, without changing the room: to weigh against this when the screen comes.
- **A spherical room** (the owner's idea, 2026-12-22, for the space room): a place shaped as a ball, its size its diameter (across, deep and high alike, so at most 400 m, its radius the 200 m height limit), drawn in 3D as a see-through sphere with lines of latitude and longitude, the stars all round it, the map a circle with the altimeter beside it. Needs: bounds in three dimensions (keeping in, a glide or a throw meeting the sphere, a quadratic along a straight glide, stepped along a fall's arc; headings out to it in any direction), its walls for gates and signs as a band round its middle (four or eight, named as a round place's), and the view's camera kept inside. **Built 2026-12-22** (space 1.34): `sphere` and `sphere8`; the box's `low` (a weightless sphere's bottom), glides and headings meeting the ball in three dimensions, a fall's arc stepped to the dome, keeping-in closer in above and below its middle, the 3D view's see-through ball with lines of latitude and longitude and the camera kept in it, the map's height gauge down to its bottom. *Decided (the owner, 2026-12-22):* weightless, no floor (people float anywhere in the ball); under gravity, a glass floor across its middle. *The Earth room:* a weightless sphere, the Earth and its satellites at true scale (H50 step 2's scale question: true heights, so the room is sized to hold the orbits wanted), reached for now by a glowing gate off the Workshop.
- **A MUD debug view** (the owner's, 2026-12-21): **built** 2026-12-22. The owner's decisions: ids and nodes shown to everyone; who sits where in a chair's and a person's description. The hub reads `/debug [NAME]` (the place's things, objects, creatures and people, each with its id, where it stands and faces, its node, who sits in it and its model's credit, then the wires; or one of them with its own wires) and `/wires [NAME]` (the wires alone: each one's ends, its node and how busy it has been lately in words, idle to streaming, and a program's work), for anyone, from the asker's own view of the world (`debug_text.ts`), a line a notice; published in the stream's `commands`, so the chat page and the door forward them. `/look` on a seat says who sits in it, and on a person, and the room's list, what they sit on (chat page; door, fork `5c4889e3`). Rather than a `/debug on|off` that changes `/look`, a command of its own, so neither client keeps a setting. English only for now: the lines aren't in the locale files yet.

- **The hub's own areas** (the owner's vision, 2026-12-23): a seamless white spherical entryway, a half-rendered 1950s outdoor space with a rocket to Earth Orbit, and a cyberpunk city with stalls and rooms off it. Under discussion: [build_hub_areas.md](build_hub_areas.md).
- **A gate's look: a portal, a door or an arch round the opening** (from the owner's search for models, 2026-12-22; shortlist in media_sources.md §3.1d). A gate today is an opening drawn the same everywhere (a glowing disc, or the far room when `see`). Proposed: a gate may name a model as its frame (`look`, as a built thing's), fitted to the gate's width and height and set into its wall, the opening still the gate's own; a door's leaves opening as one comes near (a model's own opening animation if it has one, or the leaves swung or slid by the view), and shut again; a portal's glow or animation kept running. To decide: whether the frame is the gate's own field or a built thing standing at the gate (a door is then a thing like any other, kit and all, H51), and who may set it (the place's owners, as the gate). *Decided (the owner, 2026-12-23):* the frame is the gate's own setting, one for each side; someone who builds in one place may make a gate to another, at once if they build there too, else once that place's owner or an admin accepts it; the far side starts as the near side's twin, or small and plain where that doesn't fit, and is the far place's to change; and what fills the opening has a colour, a transparency, a picture or a moving picture of its own, with a hole in the wall for portals that reach back behind it. **Built 2026-12-23** (space 1.41): `/gate`, `/gates`, **Gates** in build mode's bar and a gate's panel (`Building.gateEdit`, `gatesEdit`; `gates.ts`: where one fits, the far side, and requests in the `gate_ask` table, 5 a person, 30 days); a gate's `frame`, `inset`, `round` and `fill` (`{colour, opacity, picture, moves, effect}`, effects swirl, ripple, mist and stars); `web/space_gates.js` fits the frame and draws the fill. A frame model may say where it's open in its extras (`opening`, set by `fit_model.ts --opening`), so the fill stays inside a ring on a plinth and a tunnel sets itself back; one that doesn't is fitted by its whole size. What's behind the wall is drawn by a second pass into the opening's pane (`drawBehind`), only in the opening, over the far place where the gate is seen through. A door opens for whoever is near either side. *Not yet:* frames on partitions' doorways (the same settings, on an opening); locks (a door only some may open); openings set on the rest of the node's frame models; more frame models in the hub's own library (CC0 and CC BY only; the airlock door, torii gate, desert portal and wormhole were added 2026-12-23); a gate taking its frame's proportions, so a wide arch isn't drawn narrow; at Low, what's behind the wall isn't drawn (a plain haze); gates changed in a draft rather than live.
- **A fantasy collection beside the cyberpunk one** (the owner's, 2026-12-22: "if models are cool, I don't mind starting a fantasy world collection as well"; later). Models gathered by theme on the owner's node as now (`objects/creatures/` started with Broken Sky's Driftstone). A source to come back to: World of Oldcraft: The Broken Sky's Unreal content, CC BY, exported from Unreal 5.9 model by model (media_sources.md, sites); and gliding, its hero's glide clips retargeted, for a fantasy place or a sky (a person gliding from a height).
- **Broken Sky's people as looks, dressed cyberpunk** (the owner's, 2026-12-22: "their character models seem useable, they could be outfitted with cyberpunk clothes"). Its townspeople and wardens of each race (human, orc, light and dark elf, draconid, more), CC BY ("made with Tripo AI" where so), on a Mixamo-named skeleton (Hips, Spine1, LeftUpLeg, fingers) with cloak, hair and tail bones, so make_vrm.ts can make them VRM looks with the hub's shared clips; their armour already swaps piece by piece. Steps: (1) the bodies out of Unreal: `get_assets.py` (4.3 GB), Unreal 5.9 on the owner's PC, one Python script in the editor (its Python plugin is on) exporting every character's skeletal mesh to FBX; first one body (the human warden) to judge the quality; (2) FBX to VRM, checked in the viewer; (3) cyberpunk clothes fitted to their bodies, found (CC BY or CC0) or made, as worn items; (4) each checked for Warcraft likeness.
- **Gliding as a way to move where there's no floor** (the owner's, 2026-12-22): in a weightless place (Earth Orbit) a person now walks in the air; instead, a glide pose and its banks (Broken Sky's hero clips, CC BY, in `avatars/animations/broken-sky/`, retargeted to the hub's humanoid first) chosen by how one moves: glide forward, bank left and right on turns, dive going down, flare stopping. To try: whether the poses read as floating in space or as falling; a swim might suit better (the same file has swims).
- **The rigged robot dog, better over time** (the owner's, 2026-12-22: "some deformations in the model for certain animations, but we can work with that"). Renata Mishra's Robot Dog (Tripo, one solid shell) rigged by `looks/tools/rig_to.py` to Broken Sky's farm-dog skeleton; on the owner's node (`objects/robots/robot-dog.glb`), a candidate for the hub's greeter. Its weights are by nearest bone segment, two bones a vertex, so a plate near a joint bends with it. To try, in order: (1) rigid plates: each piece of armour wholly on one bone (its connected parts found in the mesh, or by where its middle is), the bending left to the joints between; (2) the joints placed by eye on more of the skeleton (the elbows, the hocks, the neck's base), as the ears, shoulders and hind feet were; (3) a falloff by bone length (short bones, the toes, pulling less far); (4) clips made for it (a robot's stiffer gait) where the farm dog's don't suit. And as a trial before the library: the greeter wearing it, the library unchanged.
- **Retargeting clips between skeletons** (2026-12-22): a tool mapping one skeleton's bones onto another's by name and pose (`looks/tools`), so a clip library serves looks it wasn't made for: the hero's glide onto the hub's humanoid; Broken Sky's quadruped clips (one shared 36-bone skeleton, 125 clips) onto other four-legged creatures, and a quadruped skeleton of our own for creature looks.
- **A Broken Sky realm as a board** (the owner's question, 2026-12-22). The game (Unreal 5.9, Windows client from itch.io, a dedicated Unreal server and an accounts service in Python with PostgreSQL; code MIT, art CC BY, its name and logo not given: "give your own game its own name", so its maker's OK or a name of our own) could run as a realm of our own, but its public-host scripts aren't in the repo and the hub's VPS is too small: on the owner's PC or a rented Windows server. Joined to the world in steps: (1) a door: a board for it, a gate whose panel says what it is, who's on and how to join, its HTML wiki served by the board; (2) a bridge: the game server reporting who's on and where, and its chat joined to the place's channel (code in the game, MIT; accounts linked to AT logins); (3) at most later, the game on a screen in the world by Unreal's Pixel Streaming (a GPU a player). To decide: whether to run it, where, and under what name. *Parked (the owner, 2026-12-22):* the sticking point is its separate client; if ever, the game would be built into our own desktop client rather than a download of its own, and that client (a shell around web views at first, build_3d_view.md) is too much work for now.
- **Building tutorial rooms** (the owner's, 2026-12-21): places that teach building by doing, a step at a time (a sign or a screen saying what to try, the thing to try it on beside it), with the chessboard (H49) as a worked example: a table built, a board's chessboard set on it, then made giant on a floor pad (once H49's giant board is built). To decide: the rooms' steps, whether they're the hub's own places (kept as `hubctl world` exports, set up again on a fresh hub) or a kit anyone can copy into their own place, and how a step knows it's done (or doesn't, and just shows).
- **Worn items** (the owner's, 2026-12-17): things worn over a look (a visor, VR headset, glasses, a mask), each a small model fixed to the look's head (its head bone, or a VRM's), chosen on `/me/look` beside the look's options, from the library's or one's own; people could use them as their model's clothes. Candidates: media_sources.md §3.1c. **The owner's, 2026-12-20:** filed on their node by what they cover, `avatars/worn/eyewear/` (visors, goggles, VR headsets, glasses) and `avatars/worn/masks/`; front-only by default, since a strap over or round the head won't fit every look's head and hair: each strap made a part of its own and a look option, Strap, Off at first (`fit_model.ts --strap-behind Z`, `--strap-above Y`). To build: fixing one at the point between a VRM's eye bones (`leftEye`, `rightEye`), sized to their spacing; a look without eye bones by its head's top and front; and a per-look adjustment on `/me/look` (forward and back, size), as its height is, for noses and muzzles that differ.
- **Jacking in** (the owner's, 2026-12-17): an action that sits a person down (on a seat, or on the floor where there is none), puts a headset or visor on them (a worn item, or one the action brings), and plays a jacking-in clip (sit, reach up, headset on, slump), perhaps as the way into a board's terminal or portal. Needs sitting on the floor (today's sitting is on seats), clips named for it (`jack_in`, `jacked`), and Mixamo's or our own animations for looks that have none.

From the Resonite and Vircadia reviews (2026-12-09 and 10). Each lesson
that belongs to a design is in that design (H35, H36, H37, H38, H39,
build_3d_view.md §4, build_places.md §8); these have no plan yet:

- **Plain endpoints for Resonite builders** ([resonite_review.md](resonite_review.md)
  §6): a place's people, its recent chat, a board's status, as plain text
  or one value at a time, since ProtoFlux can't read JSON; a window onto
  our world from inside theirs.
- **Linking a Resonite account** (§6, §16): their OAuth, once finished,
  to show a checked Resonite name on a profile; an outside service,
  opt-in and off by default.
- **A door in Resonite to the hub** (the owner's, 2026-12-26): an object there
  with a [Hyperlink](https://wiki.resonite.com/Component:Hyperlink), which asks
  the person and then opens the hub in their browser. Works today for anyone
  with an AT account. For the rest, signing in with Resonite's own OpenID
  Connect service (needs their staff to register the hub: `resonite` in
  [attestation.md](attestation.md) §8), coming in as a guest, `name@resonite`,
  as a vouched board's guests do; bans by their Resonite user ID. Guests from
  the web are new: today `/space` sends anyone not signed in to `/signin`.
  Opt-in, off by default.
- **A bridge from Resonite worlds** (§3, §6): a tool on the person's own
  machine reading a Resonite world through ResoniteLink and writing glTF
  and our records, under the content's licences; and, much later if at
  all, a live bridge between a hub place and a Resonite session.
- **Sharing a program's sound into a place** from one's node (§17,
  ApplicationLoopback): music, a game.
- **A place's colour grading as a LUT** (§17, ColorLUT), for the hub's
  style (world.md §8).
- **AI characters** (vircadia_review.md §2): inference as an outside
  service, opt-in and off by default, if ever.
- **From Freenet 1.0** (raised by the owner, looked at 2026-12-28; its
  [announcement](https://freenet.org/about/news/freenet-1-0/),
  [whitepaper](https://freenet.org/whitepaper/); not tried). Not to build on:
  it needs a program installed (no phones), promises no lasting storage (what
  nobody uses may vanish), has a 50 MiB limit on a state, public data, and
  can't refuse one of two conflicting changes, which ownership, places and
  scores need. It spreads and merges state; it doesn't share out computing.
  Its core is AGPL. Three ideas to take, none agreed:
  - **Merging rules for what may change in any order** (guestbooks, chat
    kept by several hubs, collections, tags): a program says how two copies
    become one, so copies on nodes and hubs can meet later without a judge.
    For hub federation and nodes that were away.
  - **Summary, then only what's missing** when two copies meet.
  - **A thing's popular files passed on by those who have them**, as its
    hosts grow with demand; with the hub or the owner's node always keeping
    one. For the transport itself, iroh (transport.md §6) is the piece.
- **Connecting to Overte** (vircadia_review.md §1): not planned; the 3D is
  our own (overte_evaluation.md §8).

### H52. A text-only page, for Lynx and any browser without scripts (idea)

| | |
|---|---|
| Implements | The owner's idea (2026-12-23): someone who comes with the Lynx browser is given a text-only page, the world as a MUD shows it |
| What it is | The text way of seeing, in a plain page the hub makes itself: where one is, what and who is there and the ways out, as the hub's sentences already say it (`/look`), the last lines said, and one box to type in (`/go`, `/look`, say). No scripts and no live connection: each command sends the form and gives the page anew, with a link to look again (perhaps a slow refresh by itself, switched off by a link, as it interrupts screen readers) |
| Who gets it | Any browser that runs no scripts: a link in the map page's `<noscript>`, and `/space/text` for anyone who'd rather have it (screen readers, slow lines). Lynx, w3m and Links sent there by name too, as a convenience only: a name is easily changed, so nothing else rests on it |
| What works now | Most of the hub's pages already do without scripts; the map, chat, places' controls and listening pages don't |
| The hard part | Signing in: the AT account's own sign-in page may need scripts, which the hub can't change. To try first. If it does, a one-time code made on another device and typed here, or looking round without speaking where a hub lets visitors in |

### H53. Moving at once, however far the hub

| | |
|---|---|
| Implements | The owner's report (2026-12-24): seconds between a key and moving, and running sideways after a turn; and their question, how others deal with it |
| What was wrong | Every change of way had the hub work the whole world out again before anyone saw it, 250 to 340 ms on the public hub: each thing's sentence read every thing in its place from the database again (so the cost grew with the square of a place's things, and the Old Street added a big one), and each look's light copies were looked for on the disk (twice as many since the Medium copies). Turning asks for up to ten a second, so they queued |
| Fixed | Each place read once a round (`Building.featuresOnce`), copies looked for once a minute (`HubCuts.isThere`): 744 ms to 45 over the same walk on the test hub. A round over 150 ms is logged |
| How others do it | Games keep the server in charge, and hide the wait: **one's own moves are drawn at once** and put right when the server's word comes, each move numbered so the page knows which the answer covers (client-side prediction and reconciliation: Gambetta's "Fast-Paced Multiplayer", Valve's Source engine); **others** are drawn a little behind and smoothed; only **what changed** is sent (Source's delta snapshots); and each person gets only **what's near them** (areas of interest; Second Life's regions) |
| What we have | The hub in charge; only changes sent; others smooth, since a walk is a line and a speed every view works out alike, not a stream of positions |
| To build, in order | 1. **One's own moves at once**: the page works out the walk as the hub will (the same formula; walls and partitions too), numbers it, and eases to the hub's answer where they differ. Then neither a slow hub nor a long line is felt. 2. **A step changes only its walker**: the hub brings up to date that one person, not the world; the whole round stays every two seconds and for edits. 3. **Only what's near**: each viewer sent their place, those seen through its gates, and the map's outline of the rest, once there are enough people or places to matter. 4. **Let go of places left** (the owner's question, 2026-12-24: zones, as in EverQuest or WoW?). Each place is a zone already: the 3D view builds only the one one is in and those seen through its gates. But a model read stays in memory until the view is closed, so memory grows with each place visited. Keep the last place or two for a quick way back, and beyond a limit for the device's Detail give back the models longest unused (as `letGoSpare` does the light copies). 5. **A crowd, tried before it comes** (the owner's, 2026-12-24: smooth alone, but with other people and mobs?): made-up people running and turning, and mobs, in the Old Street on the test hub, 5, 10, 20 and 40 of them; measured: the hub's time a round, messages a second to each viewer, and the 3D view's frames. Do this first: it says how soon step 2 is needed, as every change of way by anyone still works the whole world out again |
| The crowd, tried | 2026-12-24, on the owner's PC: made-up people running, turning and standing in the Old Street, with 6 mobs. Moves answered (middle, and 95 in 100) and frames a second: 5 people, 8 to 17 ms and 21 to 39 ms, 60; 10 people, 15 to 22 and 56 to 65 ms, 60; 20 people, 55 and 154 ms, 52; 40 people, 420 and 580 ms, 46, the hub's one processor full with 75 rounds a second of 11 ms. The public hub's round takes about nine times as long as the PC's, so it would likely fill at 3 to 8 people moving at once (an estimate, not measured there): **step 2 comes first**. **With step 2 built** (the same PC): 10 people, 2 and 7 ms; 20, 6 and 19 ms; 40, 4 and 19 ms, the processor at 20% (each was measured as the work went on; 40 last), and the whole round about once a second, not 75 times. In the page, more time went on redrawing the flat map beside the 3D view (1.4 s of 5) than on drawing 3D (1.2 s). A crowd in detailed avatars: next row |
| The crowd, in detailed avatars | 2026-12-25, the same PC, the Old Street, 14 different avatars of 3,300 to 135,000 triangles. **Medium, chosen:** 5, 20 and 40 people, all 60 frames a second, the page's own work 3, 7 and 11 ms a frame; **no Detail chosen:** 20 and 40, 60. The hub answered moves in 4 ms (middle) and 17 ms (95 in 100) at 40. Four faults found and mended (**live on the public hub** the same day): **the whole street was rebuilt every 8 s at Medium**, crowd or none, as a redraw forgot which looks the room's total had lowered (now kept, and each swapped in its place: `lighten`); **any real glass in view drew the scene twice** and held up the first arrivals 1.4 s (now 0.2 s; glass is plain see-through below High: `plainGlass`); lowering took tiny looks and the place's own ground and sky too (now only what saves 1% of the limit, and not where the person chose the Detail); **an avatar's Low copy flew apart as it moved** where its folded bones were bound half a turn apart (Astra Lumen; its skin is now bound anew, `CopierVersion` 5, which makes again only copies whose bones were folded). **Arrivals** (live 2026-12-25): each wearer of an avatar is made from the first one's read, with its pictures and shapes (`anotherOf` in `model_load.js`), its movements and arm fit worked out once. Old and new one after the other, while a game used the PC: 20 more people in avatars already here dressed in 2.2 s, not 13.8, and 557 pictures on the card at 40 people, not 807; the first 20, in 14 avatars new to the page, 8.7 s, not 10.2. **Light copies first for people too** (live 2026-12-25): someone in an avatar new to the page is shown in its Low copy, then in the full one where they look large enough from here, as things are, and what they were doing goes on (`carryOn`). The PC free, Medium: the first 20 all dressed in 2.2 to 2.5 s and the near ones in full by 6.2 to 6.8 s; 20 more in 2.0 s. High: dressed in 2.6 s, not 7.3, but the last of the full ones in at 14.4 s, as they come two at a time. **High with a crowd** (measured 2026-12-25, the PC free): 20 people 52 to 55 frames a second, page work 16 ms; 40 people 30, page work 28 ms. **Later:** the first arrivals still hold up a frame by 0.35 to 0.6 s; High's own work with a crowd (1,379 draw calls at 20); a phone |
| Memory, measured | 2026-12-25, on the owner's PC and a test hub: every texture and mesh given to the graphics card counted; textures in MB (about 95% of it). **Before step 4**, walking entryway, Old Street, Garden, Earth Orbit, Workshop, Studio, Old Street, entryway: Low 108, 126, 137, 168, 156, 145, 150, 160; Medium 180, 460, 469, 473, 456, 444, 475, 459; High 410, 1,166, 1,175, 1,212, 1,283, 1,272, 1,304, 1,287. **With step 4**, 17 s in each (no Earth Orbit): entryway, street, Garden, Workshop, Studio, street, entryway: Low 108, 37, 134, 131, 5, 38, 136; Medium 180, 460, 366, 282, 169, 444, 305; High 410, 1,166, 607, 687, 399, 1,165, 684. A place gone back to looks the same, and in a normal browser its files come from the browser's own store, not the network. **The first figures were wrong for Medium** (914 in the street, eight times Low's): the test hub hadn't finished making its Medium copies, so the originals were counted. Of the 460 now, about 200 is the street's own, 110 the Earth seen through the rocket's gate, 134 the entryway, kept for the way back. Not measured: a phone |
| Step 4, built | **live on the public hub** (2026-12-25): a model nothing here, or in a place seen through a gate, shows any more is let go of after 10 s, those unused longest first, until no more than 48 MB (Low), 160 (Medium) or 320 (High) of such is kept (`toLetGo`, `KeepSpare` in `detail_guess.js`; `letGoIdle` in `space_wear.js`); the Earth's day and night pictures go with the last globe showing them. **Later, if wanted:** the 2k Earth, not the 4k (85 MB), for one seen through a gate; a Medium copy for models whose file is under 1 MB but whose pictures unpack large (8 to 16 MB each); packed pictures' bytes let go from the page's own memory once on the card (about 200 MB on Medium in the street) |
| The round, made lighter | 2026-12-28, on the test hub: the public hub's log said 150 to 200 ms for a round (said once in ten minutes at most, so it may well be more of them), with 183 things; and 0.6 to 0.97 s about 11 s after each restart. What was worked out again each round for the same answer is now kept: what each thing stands by and faces (`Building.wordsFor`, while it and its place's features are unchanged), a language's units, the library's order for the decks people carry, and each item's text for the comparison (`textOf`); a node's files are read only where its sites' pictures are wanted. A warm round: 10.3 ms to 5.2 on the owner's PC. On the server's processor the sorting and the units alone were timed at 70 to 80 ms a round, now about 3. The log line now says how much is the built things'. Live since 2026-12-28: in the first 25 minutes one round was said to be slow after the restart's own, 162 ms, only 26 of it the built things', so most of what's left is elsewhere (first to look at: whether each copy on disk is still there, asked again for all of them once a minute, `HubCuts.isThere`; then the boards' looks); the processor's use overall hardly changed. Later, if the log still says so: a place unchanged in the database not read again, and the first round after a restart worked out before anyone comes |
| Status | **Step 2 live on the public hub** (2026-12-24): a step, a turn or a mob's walk brings up to date only that one's own entry, for each who sees it (`live.ts`, `stepped`); a change of place, sitting, or what one carries still has the whole round. Tried by 600 moves at random, each viewer's world held against a fresh one (`live_step.test.ts`). **Step 1 live on the public hub** (2026-12-24, space 1.45): `web/own_walk.js`, whose `headingOf` the hub uses too; `head` and `stop` carry a `step`, given back on the presence that answers it. With 150 ms each way to the hub, a key moves one within a frame or two. **Turning by mouse** smoothed with it: 64 ways to walk, not 16 (running while turning, one's way bent 22 degrees at a time); pictures and shaders given to the graphics card ahead, those of places seen through gates too (`warm`: the first look round stopped for 230 ms, now under 20); the camera by a wall eased, not jumping. **Stops lost** (running on to the wall): a turn sent after a stop took its place, and over 600 moves a minute the stop was ignored with the rest; both fixed |

### H54. The code reviewed: faults, speed and shape

| | |
|---|---|
| Implements | The owner's request (2026-12-24): the whole hub looked over for speed, repeated code, classes and inheritance, and safety. Read by five reviewers; the findings are theirs, checked by reading, and each is proved before it is changed |
| Small faults | **Fixed 2026-12-24** (live the same day): a text world's portal goes on to its terminal; a key let go while the line is down is told once it's back; an avatar drawn with an outline can be cleared away, with all its pictures; a model whose reading failed is tried again; the warm-up covers places seen through gates; a framed view's "open"; `/take`, then walking elsewhere, takes nothing; replies on sitting; a dropped board's gallery let go; a damaged index file set aside (`kept_files.ts`), not stopping the hub; shadows, tags, flipbooks and wakers let go (to and fro three times leaves the same count); the pages' scripts sent again only when changed. The hub waits on a question it asked a node to hold for as long as it asked, and then the usual 15 s: before, it gave up at 15 of 25, noticed changed files up to 10 s late, and filled its log (fixed 2026-12-24, live the same day) |
| Speed, the hub | **Built 2026-12-24**: standing places written together every two seconds (`standings.ts`); prepared statements kept (`kept_statements.ts`: a third of the hub's work with 40 people); H53's step 2. Left, for the whole round, which is now about once a second: one shared comparer for sorting decks; what's watched, and nodes' file lists, not read again each time; rounds asked for together made one; layouts, kits and people read once a round; one difference for all who see the same |
| Speed, the page | **Built 2026-12-24**: the flat map not redrawn while hidden, and six or seven times a second beside 3D; messages that come together drawn once a frame; people's size, for their decks, taken once a second, not on every step. With 40 people walking on the owner's PC the map's share went from 1.4 s of 5 to under 0.2, at 50 frames a second. Left, in order: an avatar read and fitted once for all its wearers; far and unseen people moved less often; lowering one look rebuilds only its wearers; models counted and let go (H53's step 4). The map's script (270 KB) kept by the browser |
| Shape, the hub | **Built 2026-12-24**: `site.ts` (8,440 lines) now 1,950, with its pages by subject (`site_*.ts`, sharing one `SiteContext`) and its addresses in groups (`Visit`); `building.ts` (6,500) now 1,200, with its parts in `building_*.ts`; the pages' scripts in `web/pages/`, not strings; one `Limiter`; one fetch through a tunnel, one way to a MUD (`mud_connect.ts`); one base for the sign-in clients (`OAuthClient`) and one for the readers of boards' records (`BoardReader`). Left, in order: the wiring in `createSite` and a table of routes; building's facts in one table, and one "go there, then act"; moderation's acts as a class; one store of files kept by hash; one base for what follows nodes; the config's checks as a table; `hubctl`'s commands in files; a test that the hub's and the node's address checks agree |
| Shape, the page | **Built 2026-12-24**: `space_3d.js` (7,200 lines) now 2,200, with its parts in `web/space_*.js` (wearing, room, gateways, people, decks, chess, building, bench); the flat map's script in nine files, joined into one for the page (`MapFiles`). Left: a base class for whatever moves, with people, built things and boards from it |
| Boards and their members' powers | **Built** (the owner's decision, 2026-12-24): through a board, everyone is an ordinary member but in that board's own rooms, where its sysops and those they name have their say; a hub admin isn't a board's owner unless they own it or are named (`through_board.ts`, asked wherever a right is). A place may give a board's people a say through it by naming the board |
| Left as they are | The database stores, `Poller`, `PlaceBans`, and published programs: sound, or fixed by their hashes |
| Smaller safety items | **Built 2026-12-24**: signing in to a board goes straight on only from the hub's own pages; models from outside checked in a thread of their own (`model_check.ts`), with a time limit; a copy sent to a node given to that node alone; views closed if they go on to another page; limits on programs' tables; text from outside cleaned by one function (`input.ts`, `plain`). Left: the looks boards give in their manifests are still checked on the hub's own thread, once each |
| The ENiGMA½ fork | Synced with upstream (25 commits) and **reviewed 2026-12-24**: sign-in, publishing and shape, by three reviewers; reports kept privately. **Fixed in the fork 2026-12-24**, and live on both test boards the same day: the faults in sign-in and safety; publishing that keeps what's listed when a step fails, one pass at a time, tried again soon after a failure; reports and connections that end cleanly; shared pieces (publishing helpers, records, one hub client and connection) and more of the fork's code out of upstream's files. The hub sets its sign-on cookies under their new names as well as the old, so older boards go on working; left: once every board is updated, drop the old names (`site_signon.ts`, `signOnHandOff()`). Its tests pass on Windows and Linux; those fixes are on a branch of their own (`fix/tests-on-windows`), offered upstream as [#1442](https://github.com/NuSkooler/enigma-bbs/pull/1442) |
| Status | Reviewed 2026-12-24. The first fixes (sign-in, fetching, limits, boards' powers, the portal) live on the public hub the same day, and the rest marked built that evening; what each row says is left is to do |

### H55. Your node's page: learn, install, and see your files (idea)

| | |
|---|---|
| Implements | The owner's idea (2026-12-24): the hub's "Your node" page (`/node`) is where one learns what a node is, installs it, and looks after what's on it |
| The page | At the top, in a few words and a picture, what a node does, with links to more. Then a button to install it. Once it's connected: its state, and its files as folders to open, with uploading |
| Installing | Builds on H38 ([build_easy_setup.md](build_easy_setup.md), steps 2 and 3: one download, the node starting its own tunnel agent). A web page can't install by itself: the button downloads an installer, which one opens. To offer in it: which folder; starting with the computer; a drive letter |
| Starting with Windows | Proposed: start when its owner signs in, as that user, which needs no administrator. A true Windows service (runs with nobody signed in) as a later choice: it needs an administrator, and under another account can't open the sign-ins sealed for the owner (DPAPI) nor give them a drive letter |
| Drive letter | `subst`, made again by the node at each start: per user, no administrator. Off unless chosen; only a free letter |
| Uploading | Browser to hub to node, by the way copies already reach the inbox (`inbox.ts`: size and hash checked, nothing overwritten). Only to folders the owner marks for it: until now a node only reads its folders, but for the inbox. Needs the node connected. Moving and deleting from the page later, deleted files kept in a bin on the node |
| Organising | Proposed: done by the node, not the page, so files dropped in through Explorer or the drive letter are treated alike. Kind, size, triangles, animations and the credit inside a model read from the file; tags suggested from those, its name and its folder; the owner corrects them, and their words are never overwritten. Files stay where they were put unless the owner accepts a move |
| Organising, built | **2026-12-25**, live the same day (the node's `about.ts`, `tag_words.ts`, `credits.ts`; the hub's `node_about.ts`; node 1.8). Each file's title, maker, licence, triangles and movements, from its folder's `CREDITS.md`, then the file; tags from folders, name, title and kind; kept by the file's hash, told with the list. `/node` shows them, with the commonest tags and a search over every folder. On the owner's node: 104 models read in 0.2 s, 101 with a maker and licence. **Left:** tags for files shared with others; Dropbox's files; the same search in the world |
| The owner's corrections | **Built 2026-12-25**, live the same day (the node's `corrections.ts`, the hub's `node_describe.ts`; node 1.9: `describeFile`, `hideTag`). From `/node`, on any device: a file's title, maker, licence and tags, and a tag hidden everywhere. Kept on the node in `corrections.json`, over what it works out; by the file's place and hash, so it follows a move, a new name or a newer version; a damaged file is left to be mended, not written over. The hub sends only what was changed on the form. Tags for many files and whole folders at once, **built 2026-12-25** (node 1.11: `tagFiles`), live the same day. **Left:** the same from the node's own settings page; Dropbox's files |
| Moving, renaming, deleting | **Built 2026-12-25**, live the same day (the node's `manage.ts`, `place.ts`; the hub's `node_arrange.ts`; node 1.10: `arrangeFiles`). In folders allowed for it one by one, on the node only, apart from uploads. New folders, move, rename, delete to a bin (`.node-bin` in the shared folder), put back; many at once. Never replaces; keeps a name's ending; no links gone through; the hub can't empty the bin. Credits and corrections follow a file. A plain page of forms, so it works on any device and without scripts. A model's picture goes with it, **built 2026-12-25** (node 1.11), live the same day. **Left:** pages and galleries that name a file by its path (`gallery.hjson`) aren't changed when it moves; undo in one press |
| Its user guide | Written 2026-12-25: [your_node.md](../user/your_node.md). Linked from `/node`, under More about nodes |
| Register and New token | **Built 2026-12-25**, live the same day: where nodes connect by themselves, the token as a file of its own (`node-token.txt`) and a `node.json` that names it, with the tunnel agent's config folded away; a node that has run is told only to change its token |
| The Windows installer, a trial | **Built 2026-12-25**, tried on the owner's PC only (`node/windows/installer/`: `node.iss` for Inno Setup, `Launcher.cs`, `build.ts`; the node's `setup.ts`). 24 MB, no administrator; its own Node.js, held to nodejs.org's hash. Takes New token's two files (of `node.json` only who the node is and its hub), a folder, starting at sign-in, a drive letter. An icon by the clock in place of the window: starts the node again after a fault, and the node stops if the launcher goes. **Tried:** a wrong token (nothing installed), install, a killed node, a killed launcher, a reinstall over a running one, uninstalling; Defender's scan finds nothing. **On a clean Windows 11** (Windows Sandbox, no Node.js there): installs, runs, reaches the public hub (refused, its token being made up), gives the drive letter and goes away cleanly; starts at a real sign-in on the owner's PC. **Downloaded and unsigned,** SmartScreen stops it: "Windows protected your PC", with only Don't run until one presses More info, then Run anyway. When the hub refuses its token, the icon says so and the settings page takes a new one (2026-12-25). **Left:** that warning: a Microsoft Store package is a future task, by the owner's decision (2026-12-25: not ready to submit to a store; see Signing); a download from `/node`; the icon starting again after a silent update; finding out about and fetching a newer version; one file, or a sign-in, in place of the two; moving a node set up by hand to it, in the installer itself (done by copying its files for the owner's own node, which runs this way since 2026-12-25) |
| Descriptions, and one file a folder for them | **Built** (2026-12-26, node 1.12). Folder words are the paragraph beginning `Description:` before the table. Then, the same day: the credit and description of a file shown to whoever may see it, with its folders' words; tags stay its owner's. Then a link to the work and to its licence, and what was changed, as CC BY asks (node 1.13), and without Markdown's marks (node 1.13.1). Then a link to every work, for a file made from several (a projector with another's globe; node 1.14, `sources`). Later: a folder described from the page, not only in its file.  The owner's idea (2026-12-26): a standard file in each folder for descriptions and credits, which the node reads, and its owner's own words over it. The file is the `CREDITS.md` most folders have already, so there's one to keep, readable by people too. Added to it: text before the table describes the folder; a `Description` column describes a file; **any** kind of file is credited, not only `.glb` and `.vrm` (`credits.ts`: a font isn't, 2026-12-26). What counts, first to last: what the owner wrote on the page (`corrections.ts`, which gains a description), the folder's `CREDITS.md`, what the file says of itself. Not in `node.json`: that is the node's settings, and what's said of a file should move with it. Shown on the node's page and searched; then to whoever may see the file, as a maker's credit should be. Alongside, mended: a tag came out as "utilitie". |
| Models by their pictures | **Built 2026-12-25**, live the same day, the owner's idea: a model in the list shows the picture beside it (`x.glb`, `x.png`), which has then no line of its own; pressed, a small window under it has the model in 3D (`web/pages/node_models.js`, the hub's own viewer), one at a time. The same on a file's own page. **Later:** a picture made from the 3D window for a model that has none |
| An Explorer-like view (later) | The owner's suggestion (2026-12-25): a ready-made one over our own calls. There is no standard interface; the standard protocol is WebDAV (RFC 4918). All MIT and kept up, looked at on npm that day: SVAR File Manager (Svelte, React, Vue), VueFinder (needs Vue and 20 or so packages), @cubone/react-file-manager (needs React). **Best fit: SVAR's Svelte one**, compiled to plain script, so no framework is loaded. elFinder isn't: jQuery, and holes that let strangers run programs found in it in 2026. To settle in a trial: its size, phones, keyboard and screen readers, our themes, the page's strict script rules, a build step (the hub has none), and tags, credits and the bin beside it. The plain page stays under it |
| The node as a network drive (later) | WebDAV from the node, on the owner's own computer or home network, so other programs open it as a drive. Not through the hub to begin with: a sign-in those programs can use would be needed |
| The hard part | Trust. Microsoft Defender blocks `frpc` as a possibly unwanted program, and Windows warns of an installer that isn't signed. Proposed: look first at the node making its own connection to the hub in place of `frpc`; signing costs money or an application to a free scheme for open source, for the owner to decide |
| Signing, looked into | 2026-12-24, from [Microsoft](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options) and [SignPath](https://signpath.org/terms). **A signature alone doesn't stop Windows' warning** for a new program: that wears off with downloads (weeks, hundreds of installs); a dearer EV certificate no longer helps. **Microsoft Store, as an MSIX package**: free, signed by Microsoft, no warning. To prove: our node in such a package, starting at sign-in, the drive letter, and the Store's review. **Azure Artifact Signing**: about $10 a month, people in the USA and Canada; the certificate shows one's legal name, city and state to everyone. **SignPath Foundation**: free for open source, its own name shown; needs the source public, builds made automatically from it, a release already out, and nothing "potentially unwanted". **No signature, or a script**: a plain script for testers, needing no administrator; never one that loosens Defender. All of them want `frpc` gone first |
| The page, built | **2026-12-25** (UTC), live the same day: `/node` for anyone, signed in or not (`node_page.ts`): the picture and what a node is, for whoever has none yet; then its files as folders, a link to its own settings, its token, and questions answered. No scripts |
| Settings on one's own computer | The owner's (2026-12-25): the hub's page links to a page the node itself serves, to set its folders, sharing and compute, kept in a config file beside the program and read when it starts or is told to look again. The node has such a page already (`localhost:8831`, `settings.ts`), for Dropbox only, the rest in `node.json`. Proposed: (1) the page changes `node.json` itself: folders, who may read each, the inbox, what may run there; checked as at start, the last one kept, taken up without a restart where it can be. (2) The link from the hub works: today the page opens only by a link the node prints, new at each start, which keeps other pages and programs out; a shortcut the node makes, or its tray icon, opens it, and that browser is remembered over restarts. The hub is never given the key, and can't change these settings. (3) Compute: settings for what's built only (screens' programs, how much they may use), the rest as it comes ([compute.md](compute.md)) |
| Uploading, built | **2026-12-25**, live the same day (`node_upload.ts`, the node's `inbox.ts` put; node 1.7). For reaching one's node from any device: at its own computer files are simply copied into its folders. Browser to hub (in memory only), then the node fetches it by a link made for that one file and says where it's kept. Held in: folders allow it one by one, on the node only; the node checks that it's its owner's, the folder (no links on the way, none made), the kind (what the hub opens, models' and animations' source files, objects' `.wasm`, `.ts` and `.json`; nothing the system runs, no archives), the size and hash, and the disk's free space (2 GB kept); nothing replaced; marked as from the internet on Windows. On the hub: its own page's posts only, one at a time a person and three in all, `nodes.uploadMB` (64; 0 is off) and `nodes.uploadDayMB` (4096). **Left:** asking for a fresh sign-in before adding, if wanted; what was added lately, on the node's page; moving, renaming and deleting (to a bin on the node); new folders; larger files, in pieces |
| Later: the hub helping with a node's files | The owner's idea (2026-12-25), for the future: the hub takes a more active part in managing what's on people's nodes, and prepares models for them so they work in the world (sizes, textures, lighter copies, rigs: the tools used by hand for our own models). To settle then: it runs untrusted files on the hub's machine or the owner's own node (compute), at whose cost; the result beside the original, never in its place; licences kept with what's made from a file |
| The settings page's first part | **Built 2026-12-25** (`settings_config.ts`, `config_file.ts`, `browsers.ts`, `people.ts` in the node). It changes `node.json`: folders (its own chooser, as a web page isn't told a path), who can see each (people by handle, kept by DID), the inbox, and which screens' programs run and how often; taken up at once, checked as at start, the last file kept, with an undo. A browser that has opened the node's link once is remembered for a month, and `open-settings.html` among the node's files opens it. Folders holding the node's own files, whole drives and whole homes are refused. **Left:** sites and stations on the page (now only in the file, needing a restart); a Start menu or tray shortcut, with the installer; changing a folder's name; a cookie on `localhost` is sent to every program serving there, so one of the owner's own could take it (as with other programs' local pages): a name of its own, or the tray opening it each time, would end that |
| Order | 1. The page's words, picture and file view (no installer needed). 2. Uploading, then tags. 3. The tunnel question, then the Windows installer with starting at sign-in and the drive letter. 4. Signing; a service; other systems |
| Without `frpc` | **A prototype built and tried 2026-12-24** (`node_lines.ts`, the node's `line.ts`), off unless `nodes.direct` is on, as it is on the public hub for the trial. The node makes one https request to the hub's site with its token, and the hub then asks over that connection in HTTP/2, Node's own. Boards, and nodes that use `frpc`, are as they were. **Tried on the owner's PC** with the hub, the node and the public hub's version of Caddy: files listed and read; a file added seen within 5 s; back by itself after Caddy or the hub is stopped; cut on a new token or a suspension; held to `tunnel.bandwidthLimit`. Over a made-up line of 100 ms there and back, 8 MB took 1.2 s with no limit, 7.2 s at the usual 1 MB a second, and small questions meanwhile about 125 ms. **Found:** Caddy keeps the hub's side open when a node dies suddenly, so a crash shows after about 80 s of missed heartbeats (one that stops says so, and is gone at once). **Tried on the public hub 2026-12-25** (UTC), from the owner's PC, 19 ms away: connected in 0.1 s, 30 files read within 7 s, an added one fetched in about 5; a killed node gone after 76 s. It showed a fault: when the hub cut a suspended node, Caddy left the node's end half open and the node's program stopped with an error; the hub's half could have done the same. Fixed in both, with a test. The fix is live there, and the suspension tried again: cut in 17 s, both ends carrying on. **Left:** `/node` giving the token in a file for it; its traffic in the usage trends; whether Defender leaves it alone, once packaged; a hub behind a proxy that passes only WebSockets (Cloudflare's) can't use it |
| Status | Noted 2026-12-24. The connection without `frpc` is live on the public hub, on trial; so is the page (2026-12-25). The settings page's first part is built |

### H56. VR in our own view, by WebXR (a trial; agreed in outline)

| | |
|---|---|
| Implements | The owner's question (2026-12-28), whether Overte or another project would serve better: none would (overte_evaluation.md §8), so VR is tried in our own three.js view |
| The trial | On the test hub: enter a room, look round, teleport, point at things. Built with an emulator; then speed and comfort measured on a real headset, which decides the rest. The owner has a Quest 2 |
| Parts to use | Meta's [Immersive Web SDK](https://github.com/meta/immersive-web-sdk) (MIT, made on three.js): `@iwsdk/locomotor` (moving, teleporting) and `@iwsdk/xr-input` (controllers, hands) install by themselves, without the rest. Not tried yet |
| Where it works | [A survey of November 2026](https://turbl.dev/blog/webxr-browser-support): the Quest's own browser, with hands; Chrome and Edge on Windows with a headset connected. Not on iPhones, whose browser has no WebXR. Whether Electron, so our client, has it is to be tried |
| To build ourselves | The wheels, panels, chat and build handles as things in the world: a page's own controls aren't seen in a headset |
| If it's too slow | A native client on the hub's own protocol: Basis or Godot to compare |
| First part, as built | [space_vr.js](../../hub/control/web/space_vr.js), with three.js's own WebXR and nothing more (the Immersive Web SDK's parts weren't needed). **Enter VR**, shown where the browser has a headset. The trigger goes where one points, up to 12 m, through a blink, or uses what's there (a door, a seat); one's figure walks there after, and where it's stopped or taken elsewhere, one is put with it. The grip takes hold of what one points at or touches, and lets it go or throws it by the hand's own swing; the stick turns one by 30 degrees, or what one holds, and takes that nearer or farther. A step in one's own room is a step there. Words show before one's eyes. Medium at most, and Low on a headset by itself unless the person chose; far places through gates and mirrored floors aren't drawn, as those pictures are for one eye. Names moved off layers 1 and 2, which are the eyes' |
| Tried | With Meta's emulator (iwer, MIT, not shipped) as a Quest 2, at Low and Medium, another watching: moving, grabbing, throwing, a seat, a door, a hand lost, leaving. On the owner's PC a frame's own work is 1 to 2 ms. On the Long Street 358 draws and 406,000 triangles at Low, 587 and 855,000 at Medium, for each eye: likely heavy for a Quest 2 by itself |
| Later | Tried on the real headset, for speed and comfort. Wheels, panels, chat, boards and build mode in the world; walking by the stick for those who like it; hands without controllers; one's hands and head seen by others; leaning what's held; both hands at once; gates seen through and mirrored floors for two eyes |
| Status | First part live 2026-12-28, as a trial; tried on a real Quest 2 on 2026-12-29 and mended, live 2026-12-29; moving smoothly live 2026-12-29 |

**First run on a real headset (2026-12-29, Quest 2 by Link, Chrome 159 on
Windows; on the test hub):** Enter VR showed Chrome's "This page isn't
responding". three.js had taken projection layers (`createProjectionLayer`),
which Chrome accepts there and then never asks for a frame, on a bare page
too. The older `XRWebGLLayer` works, at a steady 72 frames a second, so
`space_vr.js` always uses it. Found and mended on the same run: each frame
drawn twice as VR starts; a door dead to one standing right up to it; name
labels turning with the head; the detail dropped to Low by the page's own
measure of slow frames.

- Later: projection layers tried again when Chrome changes, or when sharp
  panels of text in VR are wanted (quad layers need them).

**Second run (2026-12-29):** smooth, and the view follows the head. Two things
came of it, both live 2026-12-29:

- **Moving smoothly.** With Link's cable one turns mostly by the stick, and
  jumps and turns of 30 degrees are felt as jerks. **VR moves**, a button by
  Enter VR, changes between jumps (as it starts) and smooth; kept on the device. The left stick glides one along with one's
  figure, forward being where one looks, and pressed in one runs;
  the right one turns one, up to 90 degrees a second. One's eyes never slip back with a small mending of
  where one's figure stopped. View API 1.15: `steerBy`, `vrMoves`, `setVrMoves`.
- **The fish tank.** Slow only when pointed at: three.js works out every corner
  of a model moved by bones each time it's asked what a ray is on, 160 ms for
  the tank's 248,000 triangles, some eight times a second for each hand. A
  moving model over 3,000 triangles is now felt by a box round what each bone
  moves ([bone_pick.js](../../hub/control/web/bone_pick.js)): about 2 ms for
  the whole room. The mouse gains too, and for detailed avatars.

**Third run (2026-12-29):** smooth, the tank too. Mended after it, live
2026-12-29:

- **Gentler.** Gliding seemed a little fast, and to start suddenly: 3 m/s at
  most now (three quarters of walking), up to it over 0.4 s, one's eyes easing
  after one's figure as it starts and stops (0.13 s), and turning eased (0.08 s).
- **The dark edges taken out:** they didn't help the owner, so VR moves is
  jumps or smooth alone.
- **Two pink fish** swam backwards and upside down: turned, in both versions of
  the tank (`art-drafts/apartment/tools/aquarium_turn.py`).
- **Fish left out of a close look:** three.js works out where a model moved by
  bones is once, as it's first drawn, so one that had swum off since wasn't
  drawn where it was now. `bone_pick.js` looks again five times a second.

- Later: turning by steps while gliding, for who'd like that; the speed one's
  own to choose; going up and down by the stick where there's no weight.

**The wheels in the headset (live 2026-12-30).** The
owner would like menus and building controls to be Resonite's where possible,
so that both are worked much the same.

- **Two wheels, as on the page:** one for being in the world, one for building;
  Build mode, a choice on one's own wheel, says which. What's on each depends on
  what one points at or holds, and on what one may do there.
- **Opened** by B or Y (Y opens Resonite's on a Quest), just ahead of that hand:
  the wheel of what it points at, or one's own.
- **Chosen from** by pointing with either hand, or with the opening hand's
  stick, then the trigger. It closes at the button again, at its middle, or when
  the hand is taken away. Resonite's wiki doesn't say how a choice is made there
  in VR, so this part is ours until compared.
- **One's own** has faces, Build, how one moves (Locomotion) and Leave VR.
- **Building:** the trigger selects a thing, or places what's being added. Copy,
  turn, remove, undo, redo and add work from the wheel.
- **Greyed for now**, being on the page: Inspect, Play, Watch, Open, Colours, and
  a board object's choices that ask for words.
- **How:** the page makes the wheels as before and hands them to the view
  (`inHeadset`, view API 1.16); [space_wheel.js](../../hub/control/web/space_wheel.js)
  draws them and says what was chosen.
- **Tried** with the emulated Quest 2 only, at Medium in the arcade.

- Later: Inspect's panel as a thing in the world, to be held and moved; built
  things moved by the grip and by handles in build mode; words typed; compared
  with Resonite's own wheel in VR (a picture of it, and how a choice is made).

**Fourth run (2026-12-30):** good, the wheels too. Changed after it, live
2026-12-30 (view API 1.17):

- **How high one is.** The view was the headset's own height, so low for one
  sitting at a desk. One's eyes are now lifted to 1.6 m at least (1.2 m in a
  seat there); one who stands taller stays so, and bending down still works.
  **Height** on one's own wheel goes up and down by 5 cm, kept on the device,
  or measures again.
- **The sticks with something held** are one's own still, to turn and move by.
  With the holding hand's trigger held too, that hand's stick turns the thing or
  takes it nearer or farther (the owner's idea).
- **The drinks carts** on the Long Street made two thirds of their size: the
  counter was 1.55 m up, now 1.03 m (`art-drafts/city/small-cart.json`).
- Later: what's held turned up and down too, by the left hand (the owner's
  idea). The hub keeps only which way a carried thing faces, and it lands
  upright, so this goes with the dev tool, where a built thing's lean is kept.

**The dev tool, step 1 (live 2026-12-30; space 1.67, view API 1.18).** Build mode as something one holds, as Resonite's:

- **Dev tool** on one's own wheel takes it out in the hand that opened it. That
  hand's trigger selects and places, and its wheel is the building one; the
  other hand's trigger, grip and wheel go on as before. **Put away** ends build
  mode. Chosen by the other hand, the tool changes hands. **Change** on a
  thing's wheel takes it out with that selected.
- Gone into VR while building, it's in the right hand; in the other when that
  controller sleeps.
- **Others see it** in the figure's right hand, and "(building)" by the name on
  the 2D map and in the chat's list: a person's `building`. It says only that
  they're in build mode, and gives no permission.
- **How:** [space_tool.js](../../hub/control/web/space_tool.js) makes and draws
  it; space_vr.js says which hand has it.
- **Tried** with the emulated Quest 2, another person watching.
- Later: someone who builds while something's in the same hand holds both, drawn
  over each other.

**The dev tool, step 2 (live 2026-12-30):** built things moved by hand.

- **The tool hand's grip** takes hold of any thing built, or all those selected
  if it's one of them: what it points at, or what it touches (small things
  only, as one may stand inside a house). It stays where it's let go, in the air
  too; within 8 cm of the floor, or of the height it was at, it goes to that.
- **With its trigger held too,** the stick turns it by 15 degrees a step, or
  takes it nearer or farther. It doesn't turn with the hand, so it stays square
  to the room.
- **The other hand's trigger and stick** lean it by 5 degrees a step, away from
  one, toward one or to the side (the owner's idea). One thing at a time only.
  Without that trigger, that stick still moves one.
- **One edit** as it's let go, so one Undo puts it all back. Others see it move
  then, not on the way, as when it's moved on the page.
- **Mended with it:** with several things selected in a headset the view failed
  each frame (it looked for the turning knob, not drawn there).
- Later: handles to pull in VR; doors, gates and named spots moved by hand;
  others shown a built thing on its way.

**The dev tool, step 3 (live 2026-12-30; view API 1.19):** Inspect as a
panel in the world, after Resonite's mirror settings (the owner's screenshots):
rows of large buttons, the choice in force filled in.

- **Inspect** on the building wheel stands it beside the thing, about 0.9 m from
  one's eyes, on the side away from the tool's hand, with a line to its thing.
  Either hand presses it by its trigger.
- **On it:** the thing's name and description, to read; its position, angle and
  size by minus and plus, a trigger held going on, in steps of 1, 10 or 50 cm
  (1, 5 or 15 degrees); the whole of it smaller or larger; each put back;
  its colour (a model's by all its materials at once); solid or not; who may pick
  it up; Undo and Redo.
- **The grip** of either hand carries it, and that hand's trigger and stick take it
  nearer or farther. It turns to face one who goes round it.
- **One at a time:** another thing selected, it's that one's, where it stands. It
  closes at its cross, with its thing gone, in another place, or with the tool
  put away.
- Presses close together are sent as one change, so one Undo puts them back, and
  the hub's limit of 60 a minute isn't met.
- What the hub refuses while one builds is now said in the headset; before, only
  the page's bar said it.
- **How:** [map_inspect.js](../../hub/control/web/pages/map_inspect.js) says what's
  on it, [space_slate.js](../../hub/control/web/space_slate.js) draws it and is
  pointed at. Seen by oneself alone, over whatever is in front of it.
- **Tried** with the emulated Quest 2 only, at Medium in the arcade.
- Later: words typed there; pinned, several at once; parts, materials one by one,
  look, seats and the rest of the page's panel; for several things selected; for
  doors and gates.

**Typing in a headset (researched 2026-12-30; step 1 built and live that
day; the owner's: as SteamVR and others do it, and no code written twice):**

- **What others do.** Resonite's opens in front of one as a text field is chosen, a
  whole keyboard with the text above it, Enter or its cross closing it; its
  owner may put another in its place. Meta's has the text above the keys,
  suggestions and dictation, keys pointed at or touched. SteamVR's users
  long complained of keys lost or doubled when both hands type.
- **Borrowed keyboards.** SteamVR's is for programs that talk to OpenVR, so not for
  a web page. The Quest's own comes to a web page as a text field gets the focus,
  where the session says `isSystemKeyboardSupported`: in the headset's browser;
  by Link in Chrome not known, to be tried on the owner's.
- **Ready-made ones for three.js:** XRKeys (MIT) is small, English only, its keys in
  a model file. Not worth taking in: our Inspect panel draws, points at and
  carries rows of buttons already.
- **Step 1, as built** (view API 1.20; [map_typing.js](../../hub/control/web/pages/map_typing.js),
  on Inspect's kind of panel, [space_slate.js](../../hub/control/web/space_slate.js)):
  **Name**, **Description** and, for a sign, **What it reads** on Inspect's panel
  open a keyboard below one's eyes, the text above its keys. Either hand's
  trigger types, each press counted as it goes down, whatever the other hand
  does. Laid out as a real one, US (the owner's, 2026-12-30): Shift both sides,
  held by one hand while the other types, or tapped for one letter; Caps Lock;
  both signs on a key; Enter, Back, Del, Home, End and the arrows, up and down by
  the lines as shown; Esc. Back, Del, space and the arrows repeat, held. **Done**
  saves, the cross leaves it as it was; the grip carries it; a real keyboard
  types into it too. It closes with Inspect's panel. Checked in an emulated
  Quest 2, not yet on the owner's.
- **Later on it:** Tab, Ctrl, Alt and the function keys where they do something
  (boards' terminals, games); copy, paste and undo; signs a US one hasn't (€, £, é).
- **Next:** step 2, chat, and
  the wheel's choices that ask for words. Step 3, the Quest's own where there is one; keys
  touched by the hand; dictation by the hub's own Whisper (build_voice.md);
  other languages' keys from simple-keyboard-layouts (MIT, 46 files).

**One tree of what's in a place (the owner's, 2026-12-30; steps 1 and 2 agreed to be built
and designed that day):**
in Resonite everything is a slot in one tree: a name, a parent, a place, turn
and size measured from that parent, and components that make it do things. Its
inspector shows the tree, goes up a level (Root Up) or to the whole object
(Object Root), and puts one thing under another by dragging.

- **Ours now:** a flat list of things in each place (`world_instance`), and under
  each only its model's own parts, as the file has them, kept as a list of changes.
  Several things can be moved as one, but nothing remembers they belong together.
- **Step 1, the tree shown:** place, things, parts, in Inspect on the page and in
  a headset; up and down it; what's picked there selected in the world. Nothing
  new is stored. **Built, live 2026-12-30**
  ([map_tree.js](../../hub/control/web/pages/map_tree.js)): a **Tree** section and a
  line saying where one is in the page's panel, which stays where it stands as
  another thing is chosen; in a headset, a level at a time on Inspect's panel, and a
  part's own panel there (moved, turned, sized, hidden, taken off). Later: doors,
  gates and spots in it; a part's material in a headset; several chosen in it.
- **Step 2, things under things** (designed, and its
  questions answered by the owner 2026-12-30: [build_tree.md](build_tree.md); the hub's
  part of it, and the page's and the headset's, live that day, with
  Recently removed; dragged and carried as one, live that day too; picked up, thrown
  and sent home as one outside build mode, live that day): a thing may have a parent in the same place, its
  place and turn measured from that; moved, copied, removed or put away together;
  put under another or taken out, staying where it stands; an empty one to hold
  several. A grab takes the whole, the tree a piece. To settle: no loops, how
  deep, what's picked up or has fallen, who may change it, undo, versions, kits, export.
- **Step 3, parts as things:** a model's part taken out to be a thing of its own,
  with its own behaviour, or put into another.
- **Number keys** as Resonite's (1 puts the tool away, 2 the dev tool, 3 ProtoFlux,
  4 material, 5 shape, 6 light, 7 grabbable, 8 character collider, 9 microphone,
  0 glue). **1 and 2 built, live 2026-12-30**, for those who may build
  there: 2 takes out the dev tool (build mode) or puts it away; 1 puts away what's
  picked to add, else the tool. With Shift they're still the faces (happy, sad), as
  Shift and F1 to F6 are. 0 and 3 to 5 stay faces till they have a tool. Later: these
  two on the Controls page.

- **The view while building** (the owner's, 2026-12-30: one's figure walked while the
  view stayed in the middle of the room): one's own, as outside build mode, first person
  too; **Fly** (G) takes it off by itself, one's figure staying put
  ([space_fly.js](../../hub/control/web/space_fly.js); view API 1.23). **Built, live
  2026-12-31.** A plain drag moves only what's selected, since much of what one sees at
  eye level is things. The speed suits the owner, who needs no circling round a thing
  (2026-12-31). Later: a controller's button for Fly.
- **What stands on a thing goes with it** (the owner's, 2026-12-31: the workshop's coffee
  table moved, its mug stayed in the air). **Live, 2026-12-31**
  ([build_tree.md](build_tree.md) §6, piece 5): something set down on a table, a desk or a
  shelf while building goes under it by itself, and is said to; put elsewhere, it comes
  off again. What was placed before that was joined by hand in the live workshop, 2026-12-31:
  the mug, the planes, the radio, the laptop, the tracer, and the three tools on the tool
  rack. No other place has anything standing on another built thing. Later:
  several things carried at once set down on a top too (now they keep the grid's heights),
  and what's inflated in play.
- **What's in a hand turns with its holder** (the user's find, 2027-01-01): it was drawn facing
  the way it did where it was picked up; now as the holder faces, its grip in the palm (live
  2027-01-01). Later: a grabber's catch, held out in front, keeps its own way.
- **A model for the tracer** (the user's ask, 2027-01-01): a handheld scanner (Sketchfab, CC BY,
  made with AI and said so), its screen our own picture, a green fan whose blips are joined by
  lines (the user's wish for a sweep); live 2027-01-01. Later, maybe: the sweep moving, as
  the animated signs do, or showing what's really traced.
- **The paint gun's colours, and models for the hand-held tools** (2026-12-31, the user's idea;
  live the same day). Holding the paint gun, its wheel has the colour in it in
  the middle, the common colours round that, the last ten used (this browser's own list) and
  any other: mixed in a small window, or typed as `#d33b3b` or `211, 59, 59`. In a headset the
  list and the mixer are panels by the hand. A colour chosen is the gun's own until it goes
  home, so everyone sees it in the cup (a model's material named "own colour" is drawn in the
  thing's colour: `looks/tools/own_colour.ts` makes one), and each thing clicked is painted
  until one stops or puts it down. Typed: `/paint red` puts red in the gun. The workshop's
  tools get models (a paint sprayer, a ray gun as the inflator, a sci-fi rifle as the grabber;
  all CC BY 4.0) on a trestle table in place of the shelf, whose ends they hung past. Mended
  with it: walking up to something on a table or a wall left one standing at its height, in
  the air. Later: new tools made at the models' sizes.
- **Painting models, and an eyedropper** (2026-12-31, talked through with the user; step 1
  built, live 2026-12-31).
  Paint on something drawn as a model shows on it: the part clicked (one of its materials),
  tinted, its pattern kept, as an avatar's parts are; on the wheel's **How it paints**, the whole
  thing, **Solid** (the pattern covered, bumps and shine kept) and removing the paint (typed:
  `/paint THING off`). From the 2D map, the whole thing. Paint put on in play goes when a
  builder changes the thing's colour or look. The build bar's Paint colours the part clicked
  too, for good. Only what "Painted in play by" allows can be painted; a builder is told where
  to set it. The **eyedropper** (the
  user's idea) in steps: (1) the colour pointed at goes in the gun (built, in 3D and VR); (2) the surface's
  settings too (metal, roughness, glow, clearness): live 2026-12-31; it stays in the
  gun as other colours are chosen, till dropped on How it paints, and goes on plain shapes too; (3) its pictures, put on something else.
  For (3): a picture drawn to fit one model comes out scrambled on another, so it suits
  repeating ones (wood, brick, cloth); and it takes its maker's credit and licence along.
  Whatever detail the painter sees, it's the full model's pictures that are meant (the
  user's, 2026-12-31): the paint keeps which model and which material, not the pixels seen;
  the hub takes that material's pictures out of the full file once, in a few sizes, and each
  viewer gets the size their detail asks for, without the rest of the model. Till then the
  eyedropper's colour and finish are read from the copy the painter sees: at Low, a light
  copy's, which may differ a little; to be read from the full file too.
  Step 3's design: [build_textures.md](build_textures.md), agreed 2026-12-31. Its step A,
  the library's repeating textures, is live 2026-12-31; step B, a model's own repeating
  textures taken with the eyedropper, is live 2027-01-01 (space 1.74); step C, a patch of
  those that don't repeat, is on the test hub 2027-01-01 (space 1.75); their speed on a real
  phone and a Quest is still to be tried.

**Later, from the owner's Resonite screenshots (2026-12-30, agreed as ideas):**

- **Places as orbs:** each place one may go to as a small globe with its picture,
  name and maker, on a table or a shelf; taken or used, one goes there, its
  loading shown as it comes. The crystal ball is a first one.
- **A mirror's own settings,** on a small panel at its foot: how sharp it is, its
  shape, a mirror or a camera's view, and closed.

### H57. More realistic physics (agreed in outline)

| | |
|---|---|
| Implements | The owner's wish (2026-12-28); designed 2026-12-11 in [build_places.md](build_places.md) §6.3 |
| Step 1 | A throw worked out once by an engine in the hub, against the room and what's in it: it bounces off tables, rolls and tumbles. Sent as a path, so views still simulate nothing. Rapier, after a short comparison with Jolt |
| Step 2 | Physics for looks alone, on each viewer's own computer: hanging signs, cloth, hair, debris. Two people may see it a little differently |
| Step 3 | Live, in places that ask for it: pushing, stacking, catching. Either the hub runs the room and streams it, or whoever touches a thing has it for the moment (as in [this research for VR](https://gafferongames.com/post/networked_physics_in_virtual_reality/)), the hub checking. Designed together with H56, where hands matter most |
| Step 4 | Ragdolls, vehicles, large piles: perhaps on someone's node (§6.4 there) |
| Limits | The server is small (2 processors, 4 GB): a cap on moving things, and stepping down under load. Each thing needs a simple shape to collide by: its box now, an outline made from its model later |
| Step 1, as built | [throwing.ts](../../hub/control/src/throwing.ts), space 1.61, on the test hub 2026-12-28. Rapier's deterministic build (0.21.0, Apache-2.0): in our trial slower a throw than Jolt (about 8 ms to 3) but well under half the memory (55 MB to 133), and loaded only once something is picked up. Things meet the real shapes of the models there, cut to about 2,000 triangles in a worker (`shapes.ts`), a box till that's read; partitions with their openings; the walls, and out by the gates. A throw at a spot tries several speeds. The formula still flies what's weightless, in a sphere, or lifted (a paper plane), and everything once the engine has worked 1.5 s in a minute |
| Step 1, later | A room model's own shape, and boards' furniture, aren't met yet, nor people; the hub's own ball still flies by formula; "it lands on the desk" rather than by it; pushing over what's hit (step 3); the engine in a worker, if those times are ever felt |
| Step 1, falling | What a thrown thing lies on moved, taken, resized or removed: it falls (live 2026-12-28). Each change to what's built is compared with what stood in the place; what lay near it is let go in the engine, and stays if it's held up still. Only what was thrown there: what a builder put in the air stays. Later: what changes while the hub is stopped (`hubctl world apply`) |
| Putting down on things | **Put down**, then where: on a table, the floor, a seat, within 3 m (walking over first), up to 2.2 m high; pressed again, at one's feet; `/drop on desk` (space 1.62, view API 1.12; live 2026-12-28). It stands on what's there, or at the nearest spot within 25 cm where it stands by itself. A click on a thing now aims a throw too: before, in 3D, only the floor did. Later: a ghost of it under the pointer; turning it before letting go |
| Grabbing with the right button | The owner's (2026-12-28), as Resonite's; space 1.63, live 2026-12-28. In 3D, outside build mode, a thing its builder lets one pick up is dragged through the air with the right button ([space_grab.js](../../hub/control/web/space_grab.js)), from up to 12 m, the wheel taking it nearer or farther; it stops at what's under the pointer, and let go it falls, or comes out toward one from inside something. A press that doesn't move is a right-click as before. The hub holds it out as a grabber does (`take` and `drop` with `out`), so one keeps what's in one's hand. **Send home**, on the wheel too, is now for whoever may pick the thing up. Later: grabbed on the 2D map |
| Carried in sight, and swung | Space 1.64, view API 1.13; live 2026-12-28. While it's held, its holder's view says where it is ten times a second (`hold`, passed on as `holding`, kept nowhere, checked against who holds it and their reach), and the others there draw it moving so, about a fifth of a second behind; on their 2D map too. Let go while the pointer swings, it's thrown from there (`drop` with `swing`), at 0.4 of the pointer's speed out there, no harder than one throws a thing of its weight; swung up, it goes away from one too, as a pointer can't be pushed forward. Later: how hard, as a setting, if it feels wrong; for a moment, now and then, others may see it slip a few centimetres (seen once or twice at High; cause not found) |
| Turned while held | Space 1.65, view API 1.14; live 2026-12-28. Shift and the mouse wheel turn what's held to the next 15 degrees, with Alt too by one; the others there see it turn. Let go no more than 40 cm above where it stands by itself, it settles upright facing so, rather than toppling. Later: leaning it, and turning it by keys |
| Grabbing with a finger | Live 2026-12-28; tested with simulated touches only. In 3D, a finger held on a thing one may pick up lifts it a little after 0.45 seconds; dragged then, it's held as with the right button, and let go or thrown as the finger lifts. A finger that moves sooner looks round as before, and one lifted without moving opens the thing's panel. A second finger twisted turns it by 15 degrees; spread, it comes nearer, and pinched, it goes farther. Also mended: the holder's own view drew a thing just grabbed facing south until it was turned. Later: tried on a real phone; finer turning by touch |
| Status | Step 1 live 2026-12-28. On the server, in a room of 35 models of 2,000 triangles, a throw takes about 35 ms (one took 262), one at a spot about 95, and making the room ready 0.4 s, once, after something is picked up |

### H24. Compute (later)

| | |
|---|---|
| Implements | The [compute spec](compute.md): driven models and object state in the live model; WebAssembly programs run by the hub within its admin's limits (`compute.*`), with fuel metering; capacity reports from BBSes and resource nodes; placement in a configurable order (the hub first, then the owner's own compute, their group, their BBS, a node) and moving programs between places; trust in shared results |
| Depends on | H16 (live model), H20 and the first 3D slice (H25); H21 for nodes; F18's reports for capacity |
| Done when | A 3D object driven by a streaming feed moves for everyone looking at it, its program running on the hub until the hub's budget is full, then on its owner's node, without the viewers noticing the move |
| Status | Ideas (2026-11-26), from looking at live 3D explainers (an animated mechanical watch) and real-time 3D infographics. **First slice specified** (2026-11-27, decisions accepted): [build_live_object_slice.md](build_live_object_slice.md), a weather object whose own program fetches from Open-Meteo, run on the hub. The compute spec gained, from the owner's description: objects' own APIs, switching looks, moving, raising events, zones as separate spaces that can be owned and run on leaves, and looking inside and remixing objects (compute §1.2, §2.4–2.6, §4.4, §5.4). **First slice working on the public hub for test2** (2026-11-27): test2 publishes the weather program and an object, "Weather in Berlin"; the hub runs it every 10 minutes with `compute` on for test2 alone, and shows it as a badge on the map, a line in the door and a page of its own. Before other boards: an outside security review of the program runner, and the terms. **Value types** (2026-11-28): four more shared types (`counter`, `status`, `gauge`, `price`) and objects of several types built, on the map, the object page and the door; types boards define designed ([build_value_types.md](build_value_types.md)). The first program of a new type, `programs/status` (is a web page up?), is built and tested, and test2 publishes it, checking a GitHub page (2026-11-29). **Actions** designed (2026-11-29): people acting on objects, with a chessboard as the first example ([build_object_actions.md](build_object_actions.md)); **stage 1 built in the hub** (2026-11-29): actions in programs' manifests, the live stream's `use`, the hub's checks of who may and of the arguments, the `refuse` import, objects that run only on actions, forms on the object's page and `/use` on the chat page, tested with `programs/counter`, deployed (2026-11-29); **stage 2 built** (2026-11-29): the `chess` shared type and `programs/chess`, every rule of chess, the board on the object's page, deployed and the program vetted (2026-11-29); **stage 3 built** (2026-11-29): the grid look, a chessboard drawn on the map and played on by dragging, objects' actions beside the map, and the board as text in the door, deployed, with test2 publishing a chessboard and a counter; **actions' lines and limits built** (2026-11-29): a line said in the place when an action is done, and actions a minute per person and per board |

## 5. Milestones

| Milestone | Features | Outcome |
|---|---|---|
| **HM0** Groundwork | H0 | Domain, VPS, and spikes done; tunnel choice confirmed |
| **HM1** Reachable | H1, H2, minimal H3 (admin CLI) | A throwaway test ENiGMA½ (§6; never the personal dev VM) is reachable at `test.hub.cyberspace.nexus`, with AT login working through the hub. **Working on the public hub** (2026-11-22; locally 2026-11-09) |
| **HM2** Self-service | H3, H4, H5 | Sysops register themselves, get handles, and users connect in the browser. **Working on the public hub**: H3 and H5 (2026-11-22, registration by the admin for now), H4 (2026-11-23) |
| **HM3** Discovery | H6, H7 | Observed status and a public directory. **Working locally**: H7 (2026-11-09), H6 (2026-11-17). **Working on the public hub**: H6 and H7 (2026-11-25) |
| **HM4** Public launch | H8, H9 | Operations and moderation in place; open to outside sysops. H8 and H9 done (2026-11-25); before opening, the requirements of §5.2 |
| **HM5** Common space, first slice | H13 to H19 | Sign-in, presence, one chat room, the live model, a 2D map and an ANSI view, with basic blocking. Built on the test hub; needs HM3, not HM4, but must be in place (with H18) before a public hub turns it on. **Working locally** (2026-11-19): H13 to H18 all done on the test hub. **Working on the public hub** (2026-11-24), H13 to H19, with two people and two boards with different sysops: each sysop sees only their own board; both people see each other in the room and at the board one is logged in to (shown in two places at once, from the hub's page and the board's report); boards open from the map; chat works both ways |
| **HM6** Assets, first slice | H20 (with F21) | BBSes' ANSI art on the hub: emblems on the map, and art shared in the chat ([assets spec](assets.md)). **Working on the public hub for its test boards** (2026-11-26; other boards' art waits for the terms, §5.2). Before that, proof of concept working (2026-11-25): a baked library, checked and served, shared in the chat |
| **HM7** Resource nodes | H21 (with F22) | Leaves with no front end: storage first, then the owner's accounts and sites, sharing, compute and agents ([resource node spec](resource_node.md) §9) |
| After HM6 | H22, H23 | Members' assets, looks and remixing; places and the MUD view; then building, the baker and the higher levels, in the order of [One World at Every Level](https://github.com/zerosquaredio/cyberspace-framework/blob/main/docs/world.md) §9. Voice has no place in this order yet |
| After building (owner's order, 2026-12-10) | H36 step 5, H35, H42 | Building in 3D; then carrying, throwing and resets (build_building.md §10, added 2026-12-11); then looks and content (models and textures making the current level look as good as it can, H35's core and H36 step 6); then the view host written up and built (H42), so the choice of engine is made against it; then a trial of Bevy as a view in the host; then a desktop client, starting as a shell around web views |
| Later still | H24 | Compute: live objects' programs placed between the hub and people's own machines, driven 3D models, feeds and live events ([compute spec](compute.md)); after the first 3D slice and resource nodes |
| Later | H10, H11 | End-to-end privacy, hosted accounts; payment and attestation checks for sysops (the rest of H9) |

### 5.1 Dependencies on the BBS plan

| Hub milestone | Needs from [development_plan.md](development_plan.md) |
|---|---|
| HM1 | F3 (AT login) and F10 (running behind a tunnel) to demonstrate end to end; reachability alone needs neither |
| HM2 | F9 (BBS account) for handles; F14 routes for web sign-in |
| HM3 | F9 listing and status records; record type names |
| HM5 | F18 (presence reports), F19 (the ANSI view) and F20 (staying on while busy on the hub) |
| HM6 | F21 (a board's art, emblem and view), after its first step: the board account's permissions and `/assets/` through the tunnel |
| HM7 | F22 (the settings screen), only for a node beside a BBS |

### 5.2 Before public launch (HM4)

Gathered 2026-11-25, reviewing the plans. Opening registration to outside
sysops waits for all of these. The first four are faults or gaps; the rest
are things far cheaper to settle while every board is ours.

1. ~~**Cookies for the whole hub domain.**~~ **Done** (2026-11-26): the
   edge strips the `Domain` attribute from every cookie a BBS sets, so
   each stays with that BBS's own name. Tested with real Caddy (three
   spellings of the attribute stripped, the rest of each cookie kept) and
   live on the public hub.
2. ~~**The agent checks the hub's certificate.**~~ **Done** (2026-11-26):
   frps presents the edge's Let's Encrypt certificate for the hub's name
   (`tunnel.tlsCertFile`, copied daily by `scripts/tunnel-cert.sh`, which
   restarts frps when it renews), and agent configs check it against the
   system's authorities before sending their token. Tested with real frp:
   refused for a self-made certificate, another name, or an unknown
   authority. Both public test boards' agents check it.
3. ~~**A sysop's guide to joining**~~ **Done** (2026-11-26):
   [Joining a Hub](../admin/joining_a_hub.md) (development plan F17, first
   part).
4. **The operator's list:** a lawyer's review of the terms, the abuse
   address (`contact.abuse`) and an uptime monitor.
5. ~~**Record names:**~~ **Done** (2026-12-05): [record_names.md](record_names.md). The schemas published to the project account, and the public hub and both test boards switched to the final names under the permission sets. The final names are the default in the fork and the hub, and the docs name them.
6. ~~**The board account's permission list,**~~ **Done** (2026-11-26, with
   F21): listing, status, posts, the asset records (`asset.item`,
   `asset.catalogue`, `asset.view`) and blobs. Final record names (item 5)
   will still mean connecting again.
7. ~~**The agent config's paths,**~~ **Done** (2026-11-26): `/assets/`
   added. `/peer` and `/_enig/verify/` are allowed by the hub but not yet in
   the config it makes; they join it with the features that use them.
8. ~~**Chat beyond the one room**~~ **Done** (2026-11-26): the hub's relay
   passed every line but the sign-in on to freeq, so other rooms, private
   messages, topics, and edits and reactions by tags were all open. It now
   takes only what its chat page and BBS doors send, the one room's
   messages and the sign-in, and closes a connection that sends anything
   else. Tested with the real freeq: two people still talking, and a
   tampered browser cut off for joining another room, a private message,
   or a tagged reaction. More rooms, or private messages, come later as
   features the hub's moderation covers.
9. ~~**Boards' art stays off** until the terms have their section on assets
   (H20).~~ **Done** (2026-12-05): the terms' section 5a, on what a system
   publishes for the hub (the right to publish it, what the hub may do with
   it, withdrawal, refusal, no uploads), and a sysop asking for art on the
   site confirms it. Outside boards may ask for art as for anything else.
10. ~~**Versioned interfaces and a manifest**~~ (added 2026-12-06): **done**,
    H33 steps 1 to 5 built and on the hub
    ([build_versioned_interfaces.md](build_versioned_interfaces.md)). As
    planned then: outside
    sysops may run board or node programs of their own, so what the hub
    expects of them must be published and versioned before they connect
    ([resource_node.md](resource_node.md) §3.1; vision §8.3, §8.9). The
    hub's interfaces had no versions: boards' presence reports and
    their other calls under `/api/bbs/`, node registration and reports,
    and the tunnel's paths. To do:
    - a version on every call, sent by the board or node and answered by
      the hub with the version in use; the fork and the node send it;
    - a public manifest at a fixed address on the hub: the core versions
      it speaks, any extensions, and links to each one's schema and
      docs;
    - the request shapes written down as schemas, beside the record
      schemas already published (item 5);
    - a refusal that names the reason and links to the manifest, for a
      version the hub doesn't speak.

    Cheap now, while every board and node is ours; costly once outside
    programs depend on the unversioned shapes.

## 6. Testing

- **Local:** control plane unit tests; frps and frpc in containers on the VM
  with Caddy's internal CA instead of public certificates.
- **Staging:** the real domain on the VPS. The personal dev VM is never
  exposed to the internet, not even through a tunnel, so the test BBSes
  are:
  - **hosted:** an ENiGMA½ container on the VPS (the F10 test board);
  - **home-based:** an ENiGMA½ in a throwaway VM or container, used for
    nothing else, that only connects outward to the hub. Later, the
    ready-made images (development plan F17).

  End-to-end tests: connect through enig-term, AT login, allowlist
  enforcement, agent reconnect, status changes, and a part-time board:
  stop the home-based board's agent and check its page still exists,
  shows it offline with when it was last seen, and its hours.
- **Security tests:** an agent trying to claim another subdomain or a
  disallowed path is refused; non-allowlisted paths never reach a BBS.

## 7. Deployment

As built (2026-11-22 to 25); day-to-day use is in
[running_a_hub.md](../admin/running_a_hub.md).

- One small VPS. Caddy, frps, freeq and the control plane run as system
  services, not containers: the control plane needs only Node, and the
  others are single programs. Test boards run as Docker containers built
  from the fork.
- `scripts/deploy.sh` deploys a revision of the hub and rolls it back, and
  builds and swaps board images. The server itself was set up by hand, not by
  a script.
- SQLite on disk, backed up nightly off the server and restored as a test
  (H8). Logs kept 3 months.
- Ports: 443 and 80 (users, and certificate validation), the frps bind
  port (agents), SSH for administration.
- Terminal traffic is light, so a modest VPS should carry many BBSes;
  bandwidth limits protect against file-transfer-heavy boards.

## 8. Open questions

- ~~**Tunnel software.**~~ frp, confirmed by spike H0.2 (2026-11-08): its
  hooks can enforce subdomain and path ownership. Path clean-up and the
  forwarded headers are the edge's job (H0, result).
- ~~**Public domain.**~~ The hub uses `hub.cyberspace.nexus` (decided
  2026-11-06, before any BBS has a handle). BBS handles
  (`name.hub.cyberspace.nexus`) depend on the hub domain, so it should not
  change once BBSes register.
- **Hub as OAuth client for BBSes**, instead of each BBS having its own
  ([hub.md](hub.md) §9). Currently assumed no.
- **SSH through the hub** (not in v1; frp can forward TCP, but it needs a
  port per BBS or SNI-style routing).
- **Multiple hubs:** whether hubs federate (shared directory) or stay
  independent. Direction in the vision, §10.
- **The common space beyond the first slice:** assets are H20 and H22,
  and places H23, in the order of
  [One World at Every Level](https://github.com/zerosquaredio/cyberspace-framework/blob/main/docs/world.md) §9
  (revised 2026-11-25). Voice and the other moderation models have
  no features here yet. (3D is our own web views: H56.)
- ~~**Ratings**~~ ([hub.md](hub.md) §5.4): the directory shows only the
  ratings in `directory.ratings`, by the higher of a listing's rating and
  its self-labels (H7, F9).
- **Resource nodes and registration** (H21): nodes need names under the
  hub's domain, and the rules for sysops (approval, account age, three
  each) weren't made for "anyone" ([resource_node.md](resource_node.md)
  §10).
- **An admin page** for moderation, in place of the command line (H18).
- **Access requests, approved where they land** (raised 2026-12-02, a
  later stage). Today what an object or a board wants from the hub is
  said in files: `hub.json` (which boards may add rooms or run objects,
  places' `mobs.visitors`), and approvals from the command line
  (`hubctl compute approve`, `hubctl world approve`). Instead: an object,
  or its keeper, **asks** to be let into an area (the hub, a board, a
  room: to run there, to visit, to carry things in), and that area's
  admins (the hub's admins; a board's sysop; a room's owner) **receive
  the request**, see what it is and who keeps it, and **approve or
  decline from a page**, without editing anything. Approvals are kept
  as data with who gave them, can be taken back, and the files stay as
  defaults. The pieces already exist in small: programs and types
  waiting for the admin, noted and DMed (`compute waiting`,
  build_admin_notices.md), and rooms waiting (build_board_places.md).
  This generalises them: one kind of request, one inbox per area, and
  each area's admins deciding for it. Wants the admin page above, and
  sets of people (build_groups.md) for whom an approval covers.
  **Against floods** (agreed 2026-12-02): a request goes out only with
  its object's owner's say (its program may suggest one, never send
  it); one open request per object per area, asking again while one is
  open changing nothing; after a decline, a wait (a week, say) before
  that object asks that area again, unless the area's admins invite it;
  an unanswered request lapses after 30 days; and a cap on the open
  requests one owner has across all their objects. **Planned** as H29,
  [build_access_requests.md](build_access_requests.md) (2026-12-03);
  stage 1 (boards asking the hub) built the same day.
- **Cost model:** free for all, donation-supported, or paid tiers for heavy
  use.
