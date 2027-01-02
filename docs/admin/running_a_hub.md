# Running a Hub

The day-to-day work of a hub's admin: deploying, looking after the BBSes on
it, moderating, the hub's own AT account, and backups. For the hub's
programs and its config file, see the [hub's README](../../hub/README.md);
for why it works this way, the [hub spec](../development/hub.md).

## 1. The admin command line

**Every command, with its options, is in the
[hubctl reference](hubctl.md).** This guide says when you'd use them.

Everything here is done with the control plane's command line, on the hub's
server, as the user the hub runs as, with its config:

```sh
node src/cli.ts --config hub.json help
```

It's worth wrapping that in a short script, which also loads the hub's
secrets (`HUB_FRPS_ADMIN_PASSWORD`, `HUB_CHAT_SECRET`) and tells the
moderation log which admin ran it. The public hub's is
[hub/control/hubctl.sh](../../hub/control/hubctl.sh), installed as
`/usr/local/bin/hubctl`, so it reads as:

```sh
sudo hubctl list
```

The examples below use `hubctl`. Changes take effect at once: the command
line and the running control plane share the same database, so nothing needs
restarting.

### The admin page

What waits for an admin can also be handled in a browser, at `/admin` on
the hub's site ([build_admin_page.md](../development/build_admin_page.md)):
- boards applying;
- boards asking for something (below, "Boards' requests");
- boards' rooms waiting;
- programs and types waiting;
- open reports, both kinds.

Each comes with what you need to decide, and the buttons that approve,
reject, refuse or close it. Each button runs the same code as its `hubctl`
command, and the moderation log records it as `web:` and your DID
(`hubctl space log`).

Three more pages, linked at the top of each:
- **Systems** (`/admin/boards`): each board's state and connection, its
  sysop and account, and what this hub lets it do (rooms, live objects,
  sign-on, art). Suspend and resume; take back what a board was granted on
  request, and let a declined board ask again.
- **Blocks** (`/admin/people`): blocks on people in the common space,
  listings hidden from the directory, blocked art, and accounts whose art
  is refused. Each can be lifted, and new ones added, as `hubctl space
  block`, `directory hide`, `asset block` and `asset refuse` would.
- **Themes** (`/admin/themes`): page themes people made and shared for
  others to use. **Stop sharing it** takes one off the list and away from
  anyone using it (they go back to the hub's); its maker keeps it. **Let it
  be shared again** undoes that. Both are logged (`theme-stop`,
  `theme-allow`). A theme is only colours, a font and how art is drawn, each
  checked for readable text, so what you'd stop one for is usually its name.
- **Log** (`/admin/log`): the moderation log, newest first, 50 at a time
  with a link to older entries, each saying who did it (on this page, with
  hubctl, or the hub itself), as `hubctl space log` shows it; and the
  usage totals of the last two weeks, as `hubctl usage` shows them.
  Read-only.
- **Versions** (`/admin/versions`): the version of each protocol each
  board, node and MUD last spoke, and when, with the counts per version
  and a warning beside any two majors or more behind
  ([build_versioned_interfaces.md](../development/build_versioned_interfaces.md)).
  "0.0" is a program that names no version yet. Read-only for now:
  retiring an old version comes with the first protocol that has one.
  How much notice retiring takes is `protocols` in hub.json
  (`noticeDays`, `reminderDays`, `warningDays`, all 30 by default, and
  `behindMajors`, 2). The protocols themselves are public, at `/protocol`
  and, for programs, `/.well-known/cyberspace`.

Rejecting an application, refusing a room, suspending a board, taking back
a grant and blocking someone for good each ask first. The page won't block or refuse the art of
one of the hub's admins.

```json
"admins": { "root": "did:plc:…", "group": "admins", "moderators": "mods", "page": true, "freshHours": 12 }
```

- **Who:** the root admin and the `admins` group alone. Anyone else gets
  "Not found". Admins find it linked from their profile (`/me`).
- **Off by default** (`admins.page`).
- **A fresh sign-in:** the page wants a sign-in from the last
  `freshHours` (12 by default). An older one gets "Sign in again".
- **Forms only from the hub's own pages.** Nothing changes from a link.
- **SSH only:** adding or removing boards, tokens, bans, the hub's
  account, generated configs and `hub.json`, including who is an admin.
  The page names the command where one helps, such as checking a
  program's source or blocking someone reported.
- **The DMs** say "Or on your hub's admin page" when it's on. They still
  carry no link.

## 2. Deploying

`scripts/deploy.sh`, at the root of the repo, updates the hub from a
checkout on your own machine, over SSH, as a user with sudo on the server:

```sh
export HUB_SSH=admin@hub.example
scripts/deploy.sh status         # services, the deployed revision, the BBSes
scripts/deploy.sh hub            # deploy the hub's code at HEAD (or a commit)
scripts/deploy.sh rollback       # put back the code from before
scripts/deploy.sh configs        # regenerate frps's and Caddy's configs
```

- **`hub`** installs the new code beside the running one, swaps it in and
  restarts the control plane. If it doesn't answer its health check within
  30 seconds, the old code goes back by itself. Only committed code is
  deployed. The restart takes a few seconds; tunnels stay up.
- **`rollback`** puts back the previous version, for when a deploy came up
  healthy but is wrong.
- **`configs`** is needed when a change affects the generated configs: the
  release notes or the commit will say so. It restarts frps or Caddy only if
  its config actually changed. Restarting frps drops every tunnel for a few
  seconds, and the agents reconnect by themselves.

### The tunnel's certificate

Agents check the tunnel server's certificate before sending their token
(the hub's README, "Agents check the hub's certificate"). frps uses the
certificate Caddy already has for the hub's own name, copied over by
`scripts/tunnel-cert.sh`, which checks it and restarts frps when it has
changed. Caddy renews it every couple of months; frps reads it only when it
starts, so the script runs daily. Set it up once, as root:

```sh
install -m 755 scripts/tunnel-cert.sh /usr/local/sbin/hub-tunnel-cert
hub-tunnel-cert hub.example          # copies it to /etc/hub/tunnel-tls/
```

with these two units in `/etc/systemd/system/`, then
`systemctl enable --now hub-tunnel-cert.timer`:

```ini
# hub-tunnel-cert.service
[Unit]
Description=Hub: give the tunnel server the edge's certificate
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/hub-tunnel-cert hub.example

# hub-tunnel-cert.timer
[Unit]
Description=Hub: check the tunnel's certificate daily
[Timer]
OnCalendar=daily
RandomizedDelaySec=1h
Persistent=true
[Install]
WantedBy=timers.target
```

Then set `tunnel.tlsCertFile` to `/etc/hub/tunnel-tls/tunnel.crt` and
`tunnel.tlsKeyFile` to `/etc/hub/tunnel-tls/tunnel.key` in the hub's config,
run `scripts/deploy.sh configs`. Agent configs made from then on check the
certificate. Configs made before need two lines, after
`transport.tls.enable = true` (the hub's domain in place of `hub.example`):

```toml
transport.tls.serverName = "hub.example"
transport.tls.useSystemCa = true
```

An agent without them still connects, but can't tell the hub from an
impostor. Tell the sysops of existing BBSes.

If the certificate can't be copied (Caddy has none yet, it is about to
expire, or it doesn't match its key), the script says so and leaves frps
as it was: check `journalctl -u hub-tunnel-cert`.

The script expects the layout described in the hub's README (code in
`/srv/hub/control`, run by the `hub` user as `hub-control`); settings in the
script's header change each part. For test boards the hub runs itself in
Docker, `board-image` and `board` build and swap an ENiGMA½ image.

## 3. BBSes

### Registering

Sysops register on the hub's site, signing in with their AT account, and get
their agent's config there, once. While `registration.open` is `false`, only
the admin registers BBSes:

```sh
sudo hubctl add coolbbs --sysop did:plc:... --out coolbbs-agent.toml
```

The token is printed once and only a hash is kept: send the output to the
sysop privately, or to `/dev/null` if the config file is all they need. The
sysop runs `frpc -c coolbbs-agent.toml` next to their BBS.

### Approving new BBSes

With `registration.open` on, two settings decide who gets in from the site:

- **`registration.approval`** (on by default): registering sends an
  application, with a note from the sysop about their BBS, and holds its
  name. You decide:

  ```sh
  sudo hubctl applications          # those waiting, oldest first
  sudo hubctl approve coolbbs
  sudo hubctl reject coolbbs --reason "tell us more about it"
  ```

  An approved BBS is registered at once; its sysop gets the agent config from
  their page on the site (**New token**). A rejected one shows the sysop
  your reason for 30 days, and they may apply again. Applications count
  toward the per-sysop limit, and sysops can withdraw their own. The hub
  sends no email, so the sysop finds out only by looking: `approve` and
  `reject` end with a reminder to tell them, with the handle their account
  names.
- **`registration.minAccountAgeDays`** (30 by default): a sysop's AT account
  must be this old, from when the PLC directory first recorded its DID. A
  `did:web` account records no such date: with approval on, it may still
  apply (`applications` marks it), and without approval it can't register.
  Set it to `0` for any age.

These are what make a ban stick: someone banned can make a new account, but
it has to wait out the age, and get past you. Approvals and rejections go in
the moderation log.

### Boards' requests

What a board may do beyond being listed (rooms in the world, live objects
and types of its own, sign-on, its art) is set in `hub.json`, or granted
when its sysop asks for it on the site
([build_access_requests.md](../development/build_access_requests.md)).
A request shows on the admin page (What waits), with the board, its
sysop, its listing and rating, how long it has been on the hub, and its
note; the DMs count it with the other things waiting. Approve it or
decline it, with a reason the sysop sees:

```sh
sudo hubctl requests                  # those waiting, oldest first
sudo hubctl requests approve 4
sudo hubctl requests decline 5 --reason "publish a listing first"
sudo hubctl grants                    # what was granted, by number
sudo hubctl grants revoke 2
```

- **A grant adds to `hub.json`, never takes away.** What `hub.json` grants
  holds whatever is decided here, and is changed only there. `hubctl
  compute board` still has the last word on live objects and types.
- **No restart.** An approval, or taking one back, reaches the running hub
  within half a minute, and what it concerns (the board's rooms, art,
  models or objects) is read again then.
- **Against floods:** only a board's sysop asks; one request per board and
  thing at a time (asking again changes nothing); after a decline, 7 days
  before asking for it again, unless you invite them (**Let it ask again**
  on the Systems page, or `hubctl requests invite`); a request nobody
  answers lapses after 30 days; at most 10 waiting per sysop.
- **Logged:** each request, decision, invitation and grant taken back is
  in the moderation log, with who did it.
- **Removing a board** removes its requests and grants: a new board under
  the same name starts with nothing.

**Mobs asking a place** (stage 2): a place's `mobs.visitors` rule may
keep other boards' mobs out. A mob's keeper (its board's sysop) may ask a
place to let it visit, from Your systems. You decide for the hub's places:
the request shows under What waits ("…, coolbbs's mob, asks to visit the
Garden"), is counted in the DMs, and `hubctl requests` lists it. A
board's sysop decides for its own rooms on `/space/requests`, and those
don't come to you, though `hubctl requests` shows them and can decide
them. A grant lets that one mob (by its board and record key) into that
place until it's taken back; the place's count of visitors still holds,
and a shut room still takes none. The same rules against floods apply,
per mob and place.

A BBS's own AT account, for its handle under the hub, is set with
`hubctl set-did coolbbs did:plc:...` or by the sysop on the site. The steps
are in [bbs_account.md](bbs_account.md).

### Seeing what's there

```sh
sudo hubctl list                 # every BBS: state, and whether connected
sudo hubctl show coolbbs         # one BBS in full
```

### Suspending (probation)

```sh
sudo hubctl suspend coolbbs --reason "reports of spam; write to us to sort it out"
sudo hubctl resume coolbbs
```

A suspension is probation while a problem is worked out: the BBS stays
registered, and its sysop sees the reason on their page on the hub, with
the abuse address to write to. Resuming it reinstates it. If it can't be
worked out, ban its sysop (below), which removes it for good.

Suspending a BBS takes effect at once for anything new: its agent can't log
in or open routes, no certificate is made for its name, its page on the hub
says it isn't available, and its handle stops working. An open tunnel, with
every session in it, is cut within a minute (in practice within about 20
seconds), when its next heartbeat is refused.

That relies on agents sending heartbeats. Configs the hub generates include
them; **a config written or kept from before needs these two lines**, or
frps closes its tunnel every minute:

```toml
transport.heartbeatInterval = 20
transport.heartbeatTimeout = 60
```

(The numbers follow `tunnel.heartbeatSeconds` in the hub's config.)

### Limits

Each BBS's traffic is capped by the tunnel server, which the BBS can't get
around: `tunnel.bandwidthLimit` in the hub's config, `1MB` a second by
default (in and out together), for its web pages and again for its terminal
connections. A BBS may ask for less in its agent's config, never more. Set
it to `""` for no limit; a change applies as each BBS's tunnel next
connects (restart frps to apply it to all at once).

Other limits in the config: how many BBSes one sysop may register
(`registration.maxBbsPerSysop`, 3), and how many chat connections one
person may have open (`space.chat.maxConnections`).

### Tokens

```sh
sudo hubctl rotate-token coolbbs --out coolbbs-agent.toml
```

The old token stops working at once, and the agent still using it is cut
within a minute, as with a suspension. The sysop can do the same on the site
("New token"); either way, the agent needs the new config. If the BBS also
reports presence to the hub, its copy of the token has to change too.

### Removing

`hubctl remove coolbbs` deletes the BBS; its name is held for 90 days
(below). Its observed status record is taken down. To keep someone from coming back, ban them
first (below).

### Terms, age and ratings

A hub comes with standard terms of service and a privacy notice, for one run
as a hobby, served at `/terms` and `/privacy`. They use what you set:
`policy.operator` (who runs it), `contact.abuse` (where to write),
`policy.minimumAge`, `directory.ratings`, and `policy.law` (a state or
country whose law they're under; left out, they name none). To use your own
instead, give HTML files in `policy.termsFile` and `policy.privacyFile` (the
public hub's are in `hub/policy/`); [policies.md](policies.md) says when
you'd want to. People confirm the hub's
minimum age (`policy.minimumAge`, 16 by default) and agree to those terms
before signing in; sysops confirm their BBS's rating before registering.
The age has to fit the ratings the directory lists (`directory.ratings`): 16
or more for `mature`, 18 or more for `adult`. `policy.operator` names who
runs the hub, at the foot of its front page.

When a BBS is removed, its name is held for 90 days;
`hubctl release NAME` frees it early.

### Signing in, and signing in to boards

The sign-in page has a **Sign in with Bluesky** button that needs no
handle: it starts at `site.signInServer` (`https://bsky.social` by
default). The first time in a browser, Bluesky's sign-in page asks for
the password; after that it remembers the account there, and people only
approve. (Being signed in to the Bluesky app doesn't count: the app keeps
its own sign-in, which other sites can't use.)
People on other AT servers type their handle as before. `""` removes the
button.

Someone signed in at the hub can also be signed in at a board when they
open it from the hub (the map, a portal, `/enter`, or "Connect in your
browser" on the board's page), with no handle and no approval page
([build_hub_sign_on.md](../development/build_hub_sign_on.md)). The hub
gives a one-minute, single-use ticket that the board sends back with its
tunnel token, to learn who it is. From anywhere but the hub's own pages (a
link in a message, the board's own front page), the hub asks once first,
"Continue as @handle", as the board then learns who they are. Three switches must all be on:

- **`signOn.enabled`** in hub.json, the hub's own switch (off by
  default);
- **`signOn.boards`**, the boards whose sysops may use it: `"all"`, or a
  list of names (none by default);
- **`atProto.hub.signOn`** on the board, the sysop's choice. The board
  says so in its presence reports, so it also needs
  `atProto.hub.presence`.

```json
"signOn": { "enabled": true, "boards": ["test2"] }
```

`hubctl show NAME` gives a board's state, allowed or not and taken or not,
and the hub's log has a line each time a board starts or stops taking it,
and for each sign-on (the DID and the board). Each person may turn it
off on their `/me` page. A ticket names only the person's DID and handle,
which is what the board would learn if they signed in there themselves.

### MUD clients

A board that hosts a MUD behind a portal can let players in from a MUD
client (Mudlet, TinTin++) as well as the browser
([build_mud_clients.md](../development/build_mud_clients.md)). They connect
to the hub's **MUD gate**, a TLS port of its own; it asks for a key the
player made on the hub's site, beside the portal, and checks at every
connection (and every minute after) that they may still go through that
portal: its room's `enter` list, the board's blocks and the hub's. Then it
passes the connection, untouched, through frps to the board's MUD. The MUD
keeps its own login.

```json
"mudClients": { "enabled": true, "bindAddr": "::", "port": 4443, "boards": ["test2"] }
```

- **`boards`**: those that may take MUD clients, `"all"` or names; others
  may ask for it on **Your systems** (Boards' requests).
- **The certificate** is the tunnel's (`tunnel.tlsCertFile`, for the
  hub's own name), which players connect to. Without one the gate stays
  off. The gate reads it again within ten minutes of its renewal.
- **frps** gets `tcpmuxHTTPConnectPort` (`mudClients.connectPort`, 7480
  by default) on `127.0.0.1`, where only the gate reaches boards' MUDs:
  regenerate `frps.toml` with `hubctl frps-config` and restart frps.
- **The firewall** opens the gate's port: `ufw allow 4443/tcp comment
  "hub MUD gate"`.
- **Limits:** `maxConnections` (200) through the gate at once, `perKey`
  (3) on one key; 10 wrong keys from one address in 10 minutes make it
  wait; 20 new connections a minute from one address.
- **TLS only:** a client that connects without TLS, sending plain text
  or waiting 1.5 seconds for the server to speak first, is told in plain
  text to turn TLS on, and closed. Clients that guess whether a server
  takes TLS, with no setting to choose it, often pick plain text: they
  can't use the gate.

**MUDs of their own** (`hubctl add NAME --sysop DID --kind mud`, or
**Register** on the site; [build_headed_leaves.md](../development/build_headed_leaves.md))
need `mudClients.enabled`, and need nothing in `boards`: they take MUD
clients by being MUDs. Each has an entrance on the map, behind a door in
the entryway (an admin moves it as a board's, `hubctl world door`), with
its one portal; its token opens that one `tcpmux` route and nothing else.
Players reach it from MUD clients through the gate, and in the browser
through the hub's web terminal at `/mud/play/NAME/`, which the hub
connects to the same route with the same checks and limits as the gate
(signed in, not blocked, the MUD active; rechecked every minute), echoing
and editing lines as a MUD client would. Both are logged alike.
`hubctl mud entrance NAME` shows or sets its entrance's title and
description.

A board takes part with a `tcpmux` proxy in its agent, routed by its
portal's name (`hubctl mud proxy BOARD PORTAL PORT` prints the lines), to
its MUD or a relay to it. `hubctl mud keys` lists players' keys and
`hubctl mud revoke ID` takes one back. The hub logs each connection
through the gate (the DID, the board and portal, and the address) and
each refusal.

## 4. Moderation

The hub has two kinds of moderation, for two different things: bans of
BBSes, and looking after the common space, where people also look after
it from inside (below, "Who may do what in the common space"). Space bans
reach voice in places too: the hub takes a banned person out of any voice
room within seconds ([voice_server.md](voice_server.md) §3).

### BBSes: bans

```sh
sudo hubctl ban did:plc:... --reason "what it was for"
sudo hubctl bans
sudo hubctl unban did:plc:...
```

A ban is for good, and on a DID. It removes every BBS that DID runs as sysop,
or whose own account it is, so their tunnels drop within a minute and their
names are held for 90 days; and it refuses that DID registering another BBS,
as sysop or as a BBS's account. The DID stays on the ban list until you
`unban` it, which lets it register again but brings nothing back.

A ban stops an account, not a person: someone banned can make a new AT
account and try again. While registration is by arrangement with the admin
(`registration.open` is `false`), that's caught at the door; once it's open,
approval and the minimum account age (above) are.

### Abuse reports

Anyone can report a BBS, or the hub itself, at `/report` on the hub's site,
signed in or not; the directory and every BBS's page link to it. A report
says what it's about, what kind of problem (illegal content, harassment,
spam or scams, someone's private information, copyright, a security
problem, or something else), what's wrong, and, if they like, how to reach
them. One address can send 5 an hour, and the hub takes 200 a day at most.

```sh
sudo hubctl abuse reports        # the open ones
sudo hubctl abuse report ID      # one in full
sudo hubctl abuse close ID --outcome "suspended coolbbs"
```

Closing a report deletes what it said, how to reply, and who sent it; what
it was about, its kind and the outcome stay. Set the address people can
write to instead in the config, `contact.abuse` (shown on the report page);
make sure mail to it reaches you.

### The common space: bans and reports

The common space (its map, presence, chat and voice) has its own bans,
which take effect within seconds. The commands use Resonite's words (its
servers' `kick`, `ban`, `silence`, `respawn`, `users`); the older
`space block`, `unblock`, `blocks` and `--room` still work:

```sh
sudo hubctl space users                                     # who is in the space, and where
sudo hubctl space kick @someone.bsky.social                 # to the entryway
sudo hubctl space ban did:plc:... --reason "..."            # from the whole space
sudo hubctl space ban did:plc:... --chat --for 7d           # only its chat, for a week
sudo hubctl space ban alice@coolbbs                         # a BBS member without an AT account
sudo hubctl space ban '*@coolbbs'                           # everyone from that BBS
sudo hubctl space bans
sudo hubctl space unban @someone.bsky.social                # or by its ID
sudo hubctl space silence @someone.bsky.social --for 1d     # their sound off on the hub
sudo hubctl space unsilence @someone.bsky.social
sudo hubctl space respawn @someone.bsky.social              # back where one comes in
```

People are told it was the hub's admin, and the reason given. Banning a
BBS (`hubctl ban`) doesn't keep anyone out of the space, and a space ban
doesn't touch anyone's BBS: for someone causing trouble in both, do both.

Anyone in the space can report someone from the map or the chat page. A
report carries what was said in the room in the minutes before it
(`space.chat.reportMinutes`), and nothing else is kept of the room:

```sh
sudo hubctl space reports        # the open ones
sudo hubctl space report ID      # one, with what was said
sudo hubctl space close ID --outcome "banned for a week"
```

Closing a report lets go of what was said in it.

### Who may do what in the common space

Besides you at the command line, people look after the space from inside
it, each where they have the say. They act from a person's card (click
their name on the map or in the chat) or by typing, in the hub's chat (or,
for a board's own rooms, its door), with the same words as `hubctl` (Resonite's):

| Type | Does |
|---|---|
| `/kick NAME` | out of the place: to the entryway, or out of a board's rooms by its door |
| `/ban NAME [30m\|12h\|7d\|forever] [why]` | keep them out (where depends on who types it, below); for good unless a time is given, or as long as the one typing may |
| `/unban NAME` | let them back in |
| `/silence NAME [1h\|1d\|forever] [why]` | their sound off; they still hear, type and read |
| `/unsilence NAME` | their sound back on |
| `/respawn NAME` | back where one comes in, in the place they're in (for someone stuck) |
| `/silence NAME soft [time] [why]` | (the hub's) they **start silenced** in each place, where its owners or moderators may let them be heard with `/unsilence` |
| `/role NAME spectator [time] [why]` | a **spectator**: may look and play, not build or draft (on the whole hub for its moderators, who may ban; in all their places for an owner); `/role NAME guest` lifts it |
| `/role NAME builder` or `moderator` | (a place's owners, standing in it) one of its builders or moderators; `guest` takes that away too |
| `/moderators WHO` | (a place's owners) name its moderators, sets of people; `none` for nobody |
| `/users` | who is where (as `/who`) |

NAME is a name as shown (with or without the @), or for someone not
there an @handle that has signed in here, or a DID. Who may do what:

| Who | Where | Kick and respawn | Silence | Ban | Named by |
|---|---|---|---|---|---|
| **The hub's admins** | the whole hub | yes | for good | from the whole space, for good | the root admin (group `admins`) |
| **The hub's moderators**, and those `space.moderation.hubWide` names | the whole hub | as it says | up to its limit | from the whole space, up to its limit | you: the `mods` group by default, a week's bans, silence for good |
| **A board's sysops** | its rooms | yes | yes | from its rooms | the board |
| **Those a board's room gives room rights** | that board's rooms | yes | yes | no | the board's room records |
| **A place's owners** | their place | yes | there, or in all their places | from all their places (never the entryway) | you (`hubctl world owners`, the admin page's **Places**) |
| **A place's moderators** | that place | yes | there | no | its owners (`/moderators`, `hubctl world moderators`, **Places**) |

- **Nobody acts on someone above them:** only an admin acts on an admin
  or on anyone with hub-wide powers; a place's moderator never on its
  owners or another moderator; an owner never on another owner.
- **Where one acts:** on the whole hub where one has that power; else in
  the place one stands in, where one has the say there.
- **Through a board, only in that board's rooms.** A board speaks for its
  members by its own token, and the hub can't tell whether the member
  asked. So in a board's door everyone, you included, is an ordinary
  member, but for the board's sysops and those its rooms give room
  rights, in that board's own rooms. The hub's admins and moderators, and
  places' owners, moderators and named builders, use their say on the
  hub's own pages. A place can let a board's people act through it by
  naming the board (`board:NAME`, or `board:NAME/sysop`) among its owners,
  moderators or builders.
- **A hub admin isn't a board's owner.** Its rooms are its sysops' to
  build and look after, and its objects its sysop's, unless the admin is
  one of them or is named by them. An admin still moderates people
  anywhere on the hub, and decides whether a board's rooms are open.
- **People are told** who did it and why, at the door or when they speak.
- **Every act is logged** with who did it (`hubctl space log`, the admin
  page's **Log**).
- **House rules** (H48 step 7): a place's owners set them with
  `/houserules TEXT` (a board's rooms, in their records). Everyone else
  is stopped at its door and shown them, and goes in after `/agree`,
  again whenever the wording changes; who agreed to which wording is kept
  (`house_rules_agreed`, schema 53), and goes when they delete their
  profile.
- **Steps short of a ban** (H48 step 6): a spectator may still walk,
  talk and play (carry, sit, use things), only not build; starting
  silenced keeps someone quiet until a place's owners or moderators judge
  they may be heard there. Both are logged and lifted as the rest are.
- **Owners and moderators** have **In your places** on a person's card,
  as the hub's moderators have their own section, each with only their
  own powers.

**Who may act on the whole hub, and how far,** is yours to choose, in `space.moderation.hubWide`: a list of sets of people (named
as builders and owners are: `group:NAME`, `board:NAME/sysop`, a DID; never
a Bluesky list), each with a title shown on their card, and what it gives
them: `kick` (send to the entryway, and respawn), `ban` (from the whole
common space) and `silence` (sound off on the whole hub), each the longest
it may last (`"30m"`, `"12h"`, `"7d"`, `"forever"`) or `false`. Someone in
several gets them all, the longest of each. Without it, the moderators'
group as above:

```json
"space": {
  "moderation": {
    "hubWide": [
      { "title": "moderator", "who": ["group:mods"], "kick": true, "ban": "7d", "silence": "forever" },
      { "title": "sysop", "who": ["board:coolbbs/sysop", "board:otherbbs/sysop"], "kick": true, "ban": "1d" },
      { "title": "event staff", "who": ["group:event-staff"], "kick": true, "silence": "2h" }
    ]
  }
}
```

The admins may do all of it, for good. Nobody listed acts on an admin or
on anyone else listed (ask an admin); a ban or silence past their limit
is refused, and typed without a time it lasts as long as they may. Anyone
listed gets **All places** and **Everyone**; those who may silence also
set any place's sound. Restart the hub after changing it.

### Voices: a room's sound, sound off, and moderators

Where the hub has voice, moderating sound is its own set of tools,
described in [voice_server.md](voice_server.md) §11 to §13:

- **A room's own sound:** its owners (and you) lower everyone's voices
  there or turn voices off, for a time or until changed.
- **Someone's sound off:** in a place, in all of an owner's places, or on
  the whole hub (the admins and moderators); they still hear and type.
- **Moderators** (the `mods` group, named by the root admin, and those
  `space.moderation.hubWide` names; above): sound on the hub, sending to
  the entryway, and banning from the space, each as far as they may.
- **Pages:** **Your places** for owners (**All places** for admins and
  moderators) and **Everyone**, with who is where and these controls.

Every act is in the moderation log (`hubctl space log`, and the admin
page's **Log**) with who did it.

### Places in the common space

**Physics, height and gates** (since 2026-12-06,
[build_places_physics.md](../development/build_places_physics.md)): a
place may say how things move there, how high it is, and its gates:

```json
{ "id": "void", "title": "The Void", "height": 30,
  "physics": { "mode": "weightless", "damping": 0.8 },
  "gates": [ { "name": "ring", "title": "a shimmering ring", "wall": "north", "at": -4,
               "width": 3, "to": { "place": "garden", "gate": "ring" } } ] }
```

- `physics.mode`: `gravity` (the default: `g`, and `bounce` and `bounces`
  for thrown things; `"fly": true` lets people rise and sink) or
  `weightless` (`damping`: a thing thrown at v glides v / damping metres).
- `height`: the ceiling, 2 to 200 m (10 by default).
- `shape` (since 2026-12-22): `rectangle` (the default), `octagon`,
  `round` or `round8`, fitting the place's `size`. An octagon's corners
  are cut at 45° by the same amount, from the shorter side (a square
  place gives a regular octagon), giving it eight walls: `north`,
  `northeast`, `east`, `southeast`, `south`, `southwest`, `west` and
  `northwest`. A round place's wall is a circle, or an oval if not
  square: `round` in four arcs of 90°, named as a rectangle's walls (so a
  rectangle made round keeps its gates), `round8` in eight of 45°, named
  as an octagon's. `sphere` and `sphere8`: a ball as wide as the place
  (its size the same across and deep, 4 to 400 m), its middle at the
  floor's level, where its outline is a round place's (four walls or
  eight, for gates and doors); its height is set to its radius. Weightless,
  it has no floor and people float anywhere in it, down to its bottom;
  under gravity, a glass floor crosses its middle.
- `grid` (since 2026-12-22): `false` draws no grid in the place in 3D
  (the floor's lines, the walls' edges, a sphere's lines of latitude and
  longitude); left out, it's drawn. Builders set it with `/grid off` and
  `/grid on`, or **Grid** in **Floor & walls**.
- `solids` (since 2026-12-25): what of the place can't be walked into
  besides its walls and what's built in it, for a place whose own model has
  buildings: up to 100 rectangles on its floor, each
  `{ "from": [x, z], "to": [x, z], "height": 1.3 }`, two opposite corners in
  metres from its middle. Its height is left out for one as high as the
  place; one under 3 m is looked over by the 3D view's camera. Nobody comes
  nearer one than 0.3 m, so a way between two is best 1.2 m wide or more.
- `tint` (since 2026-12-22): `false` leaves the walls' faint see-through
  panes clear in 3D (in a sphere they're all round one, so they tint the
  whole view); left out, they're tinted. `/tint off|on`, or **Wall tint**
  in **Floor & walls**.
- `gates`: up to 8, each on a wall the place's shape has (a rectangle's
  or a `round` place's `north`, `east`, `south` or `west`; an octagon's or
  a `round8` place's eight), `at` metres along it from its middle (towards the east, or the
  south on the east and west walls), `width` (2) and `height` (2.5), the
  whole gate on its wall (a round place's arcs are short, each an eighth
  of its wall), joined `to` a gate of a place
  that names it back. Going through is leaving by an exit, with its
  checks; thrown things go through too.
- A gate's `see` (since 2026-12-22): `true` makes it an opening one sees
  through, an archway or an open door: the 3D view draws the place it's
  joined to in it, with its people and things, as from where one stands
  (a place shut to someone shows them a frosted pane). `"pass": false`
  with it makes a window: seen through, never gone through, by people,
  mobs or thrown things, and no way between places for reaching them.
  Both gates of a pair say the same.

People move with keys and game controllers on the map (their bindings on
**Controls**, `/me/controls`, kept on their profile), jump (`/jump`), and
fly where a place lets them; the map shows heights on an altimeter.

**Satellites in their real orbits** (since 2026-12-22, H50 step 2): a
built thing that is a globe of the Earth (`globe: earth`) can show the
satellites round it, where they really are, at true scale. Their orbits
come from [CelesTrak](https://celestrak.org), an outside service, so this
is **off** until you turn it on in `hub.json`:

```json
"space": { "orbits": { "enabled": true, "groups": ["stations", "gps-ops", "weather", "geo"], "everyHours": 6 } }
```

- `groups`: which to follow, of `stations` (the ISS, Tiangong and
  others), `gps-ops`, `weather`, `geo` (geostationary) and `starlink`
  (about 9,000: a big file for every viewer). The four shown are the
  default.
- `everyHours`: how often each group is fetched again, 2 to 72 (6 by
  default). CelesTrak asks that a group be fetched no more than once
  every two hours, and the hub never does, whatever this says.
- The hub asks `celestrak.org` for each group as a plain client, naming
  no one and sending nothing about the hub's people; it keeps what it got
  in `orbits/` beside the database, so a restart doesn't ask again, and
  keeps the last it had when a fetch fails. Its log says each fetch.
- Views read them from `/space/orbits.json` and work each satellite's
  place out themselves, so nothing more goes to anyone as they move.
  `/orbits` in text says where the space stations are; `/orbits NAME`,
  a satellite by name. A globe showing them is wired to the hub's node
  in Wires and Debug.
- A globe shows them only once its **data input** is connected to the
  hub (since 2026-12-22): `/connect THING to hub`, or Wiring, Data input
  in its build panel. A globe made before then, or from a kit, isn't
  connected until someone does.

**The Earth's real clouds** (since 2026-12-22): NASA's EPIC camera, on
DSCOVR between the Earth and the sun, photographs the whole sunlit side
about every two hours, public domain. With this on, the hub keeps four
of the newest day's pictures, spread over it, and a globe connected to
the hub lays them over its day side, so its clouds and weather are real,
a day or two old (NASA posts them a day or two after they're taken). It's
an outside service too, so **off** until you turn it on:

```json
"space": { "epic": { "enabled": true, "everyHours": 3 } }
```

- `everyHours`: how often the hub reads NASA's list, 1 to 24 (3 by
  default); it fetches only pictures it doesn't have, each once (a JPEG
  of about 260 KB; four kept, about 1 MB, in `epic/` beside the
  database, older ones deleted).
- The hub asks `epic.gsfc.nasa.gov` as a plain client, naming no one.
  Views read `/space/epic.json` and `/space/epic/<name>.jpg` from the hub,
  never NASA. Its log says each day's pictures fetched.

Turning either on needs a restart (`sudo systemctl restart hub-control`).

The common space can be several places joined by exits, each with its own
chat room, so what is said is heard only in the place it's said in; and
global channels, heard from anywhere ([build_places.md](../development/build_places.md)).
Without any set, there is one place, the lounge, with the room
(`space.chat.room`) as before.

**Where places live** (since H36's step 1, 2026-12-10): the hub keeps
its places in its **world store**, in the registry's database, each
change kept as a version. A new hub, or one upgrading, takes the
`space.places` below into the store when it first starts; after that,
change places with `hubctl world export` and `hubctl world import` (the
same JSON as the `places` list below) and restart the hub, and take
`space.places` out of `hub.json`, since the store is what's used (the
hub's log says so while they differ). `hubctl world history` and
`hubctl world revert` show and undo changes ([hubctl.md](hubctl.md)).

**Who builds where** (H36 step 2): each of the hub's places may have
`owners` and `build` (builders), sets of people, kept with it in the
store. The hub's admins own every place; they name a place's owners
(`hubctl world owners`, or the admin page's **Places**), and its owners
name its builders (`hubctl world builders`; in the world, when building
in text comes). A board's rooms are its sysop's. `space.building` in
`hub.json` says whom owners may make builders at all, and the limits on
building, which owners may narrow but never widen:

```json
"space": {
  "building": {
    "builders": ["group:signed-in"],
    "limits": { "thingsPerPlace": 200, "placesPerBuilder": 10, "thingsPerBuilder": 500, "editsPerMinute": 60, "drafts": 20, "draftsOnHub": 500 }
  }
}
```

These are the defaults. `drafts` is how many drafts one person may have
open at once; `draftsOnHub` is how many the hub holds for everyone in
all. When that's reached, no one can start a new draft (the map's Build
button shows greyed, saying why) until some are published or discarded;
later, people's nodes will hold their drafts instead. Neither owners, builders nor `builders` take a
Bluesky list: a person's list never gives power over the hub's places.

**Looks at each level** (build_asset_levels.md): a board's manifest may
give a look a file for each level it's made for: `3d` (a model's one
full version), `3d-low` (a lighter one made by hand for phones and
standalone headsets), or the map's. How much a 3D view draws (its
**Detail**: Low, Medium, High, Ultra) is each viewer's own setting, not a
level. The hub measures each file against its level's budget, showing
it on the board's page and telling you once of what's over (not
refused, for now), except a model's file size, `fileBytes`: a model
over its level's is refused, as one over `maxBytes` is. `3d` is the most
the hub sends everyone, `3d-low` what suits a phone. The budgets are
yours, in `hub.json`; these are the defaults, provisional until measured
on real devices (32 MB for `3d` until the hub compresses models, which
would bring one at that budget to about 10 to 20 MB):

```json
"assets": {
  "levels": {
    "budgets": {
      "3d": { "person": 150000, "object": 50000, "room": 300000, "textureSide": 4096, "fileBytes": 33554432 },
      "3d-low": { "person": 10000, "object": 5000, "room": 30000, "textureSide": 1024, "fileBytes": 8388608 },
      "map": { "iconSide": 128, "sheetSide": 2048 },
      "ansi": { "columns": 80 }
    },
    "fill": { "enabled": true, "seconds": 120 }
  }
}
```

**The hub's own lighter copies** (`fill`, build_asset_levels.md decision
10): where a model is over `3d-low`'s budget for what it is (a person, an
object, a room) and its maker gave no `3d-low` of their own, the hub
makes one the first time the look is given out: its triangles simplified
toward the share, its pictures made no larger than `textureSide` and
compressed for the graphics card (KTX2). Viewers at Low then draw that,
and viewers at Medium and High see it first, while the better one comes.
A file over 1 MB gets one too, however few its triangles, and a second
copy for **Medium**: the model as made, its pictures compressed and at
most 2048 a side (not for people's looks), given three times as long.
Each copy is also kept packed (gzip) and sent that way. One at a time, in the background, in a worker thread ended after
`seconds` (5 to 3600); a few seconds a model is usual. Each is checked as
the hub's own before it's kept, in `hub-cuts/` beside the database, not
counted against any board's quota, and kept until its model has gone and
nobody has wanted it for a week. What became of each (made, already
light enough, or failed and why) is kept there too, so nothing is made
twice; a failure is in the log as `looks: no 3d-low copy of …` (or
`3d-mid`), and is
tried again only if you change the budget. `"enabled": false` makes
none, and viewers draw each look's own file at every Detail.

Textures people copy from the library's models with a paint gun's eyedropper
are taken out of the model's file the same way, and kept in `hub-textures/`
beside the database: 512 MB at most, the longest unwanted let go first. They
go when their model does, and each is taken again when next wanted, so the
folder needs no backup.

**Your rules for boards' looks** (`rules`, build_asset_levels.md decision
7): which levels each board's look must have (`required`: `text`, `ansi`,
`map`, `3d`, `3d-low`; `text` counts as met for now, since every slot has
words of its own), what happens to a look without them (`missing`:
`fill`, the hub drawing a lower level of the same family or its own look,
or `refuse`), and to one over its level's budget (`overBudget`: `report`
or `refuse`). `shared` gives stricter ones for the looks seen in your
common places (people's looks, a board's door and stand), so building in
a board's own rooms isn't held to them. A refused look isn't drawn (your
own look shows instead); its board's page and your notices say why, and
the preview page shows it to its sysop all the same. The rules are in
your public manifest and on `/protocol`, for sysops to read before they
join. The default is lenient:

```json
"assets": { "levels": { "rules": { "required": ["text"], "missing": "fill", "overBudget": "report" } } }
```

Stricter in the common places, for example:

```json
"rules": { "required": ["text"], "missing": "fill", "overBudget": "report",
           "shared": { "required": ["text", "map"], "overBudget": "refuse" } }
```

**Pictures for the map:** the starter library and figures come with
icons (`looks/library/icons/`, `looks/figures/icons/`), set by `hubctl
library import looks/library/library.json` and `hubctl look import
looks/figures/figures.json`; set your own looks' with `hubctl look icon`
and `hubctl library icon`. The 2D map draws them in place of shapes.
Running `library import` again also puts right any starter model whose
file changed (in 2026-12, 24 outdoor models that drew nothing in 3D).

**The library's folders** (2026-12-21): one gallery tree sorts the whole
library into folders, a folder each gallery file it includes (`objects/`
holding `furniture/`, `decor/` holding `statues/`, and so on), each
model named by reference (`library:NAME#N`, nothing copied). Its folders
lay out `/space/library`, the build panel's Look list, `/me/deck` and
`/me/look`, and the **hub's library** drive on any node terminal opening
the hub's node: anyone may browse it there and open each model in the
viewer (`/space/library/model/<sha256>`). A model no gallery lists shows
under Unsorted, floors' and walls' pictures under Surfaces, looks to wear
under Avatars; an empty folder doesn't show. Keep one top gallery (on the
public hub, `/srv/hub/library-extra/gallery.hjson`, kept as `library`):
add a model to a folder's `gallery.hjson` and run `hubctl gallery import`
on the top file again. Galleries kept separately as well show their
models twice.

**The preview** (`/looks/preview`): builders and boards' sysops may try a
model there before using it: the hub checks it, measures it against
your budgets and makes its copy as above, one at a time across the hub
(four may wait; past that, "busy"), within the same `seconds`. The file
and copy are held in memory for the one who sent it, half an hour, eight
at most; nothing is kept on disk or shown to others. Each try is logged
(`preview: <did> tried a … model`).

**Builders' own looks** (build_looks_content.md decision 5): anyone who
builds in one of the hub's places may upload a model for things (a
`.glb`) or a picture for floors and walls (PNG or JPEG), from the map in
build mode (**Upload a look**), saying whose it is and its licence. It's
theirs to use at once; with `"uploads": "approve"` (the default) others
may choose it once a curator has reviewed it on `/space/library` (the
admin page's **Waiting** counts them); with `"open"`, everyone may at
once; with `"off"`, the hub takes none. Each builder may have
`uploadQuota` bytes up, all together `uploadTotal` (the same file twice
counted once; what's withdrawn not counted). The curators are the
admins and those `curators` names (sets of people, as `builders`); a
curator's own uploads join the library as they come. A file can be
reported (the report form) and blocked by its hash (`hubctl asset
block`), and then no one is offered it:

```json
"space": {
  "building": {
    "uploads": "approve",
    "uploadQuota": 20971520,
    "uploadTotal": 524288000,
    "curators": []
  }
}
```
Their shape, as in the config:

```json
"space": {
  "places": [
    { "id": "entry", "title": "The Entryway", "description": "A wide hall.",
      "exits": [{ "name": "north", "to": "garden", "back": "south" }] },
    { "id": "garden", "title": "The Garden", "description": "Paths between tall hedges." }
  ],
  "channels": [{ "room": "#trade", "title": "Trading" }]
}
```

- The first place is the **entryway**: where everyone arrives, and where
  the boards are. It keeps `space.chat.room` as its room; the others get
  `#p-<id>` unless you give a `room`.
- An exit's `back` adds the way back, so a pair is written once. Every
  place must be reachable from the entryway; the hub won't start
  otherwise, and says why.
- Up to 50 places, 12 exits each, and 10 channels; a title is up to 60
  characters, a description up to 1000.
- Changing places means restarting the hub. Where people stand is only in
  its memory: after a restart everyone arrives at the entryway again.
- **Where exactly** ([build_places.md](../development/build_places.md)
  §6): each place is 30 by 20 metres unless you give a `size`
  (`[across, deep]`, 4 to 500 each). Positions follow Minecraft's frame:
  the middle of the place is 0, 0, x runs east and z south, in metres. The
  hub puts each door on the wall its name says (north, south-east, up
  and down near the top and bottom; other names in spare spots) and the
  boards round the middle, and picks a free spot for each person and mob
  beside what they step up to. To put a door or board somewhere else:
  `"spots": { "exit:the stairs": [-12, 0], "leaf:coolbbs": [8, -6] }`.
  People walk at `space.walkSpeed` (4 metres a second); no mob goes faster
  than `space.maxSpeed` (30, a cheetah's sprint; up to 100). Someone is
  "by" something within `space.nearBy` metres of it (2), and stays by it
  until it is more than `space.nearUntil` away (3). Each mob's
  owner sets how fast it goes; this only caps it. A calmer hub may want it
  lower.

Someone is in the world while they have the chat open, on the hub's page or
through their BBS's door; they move by an exit, or step up to someone or
something in their place. To move someone yourself (they are told a
moderator did):

```sh
sudo hubctl space move did:plc:... garden          # to a place
sudo hubctl space move did:plc:... --near exit:north   # within theirs
```

The running hub acts on it within seconds; its log says whether it did.
A block from the room (`--room`) is a block from all the talk: every
place's room and every channel. A report carries what was said in the
rooms the person reporting was in.

### Groups of people

Settings that name people (who may look after a mob, which visiting mobs
a place takes, and more as they come) take a list of up to 10 **sets**,
written the same way everywhere ([build_groups.md](../development/build_groups.md)):

| Set | Who |
|---|---|
| `did:plc:...` | one person (a handle given in a setting is kept as its DID) |
| `group:everyone`, `group:signed-in`, `group:guests` | anyone in the world; those with an AT account; those without one, shown through a board you vouch for (`space.vouchedFrom`) |
| `group:sysops`, `group:moderators` | the sysops of active boards; the hub's admins (`admins.root` and the `admins` group; without a root, `notices.dmTo`) |
| `board:coolbbs`, `board:coolbbs/sysop` | a board's members, as its reports say (unless they said they aren't); its sysop |
| `group:NAME` | a group of your own (below) |

Any of them but one person can take conditions on time, against
throwaway accounts: `group:signed-in?accountDays=30&hubDays=7` is anyone
whose AT account is a month old and who first came here a week ago;
`board:coolbbs?memberDays=30` is those coolbbs says joined it a month
ago. An account's age is looked up in the background the first time it's
asked about, so the first check of someone new says no.

Your own groups:

```sh
sudo hubctl group add friends @ana.example.com did:plc:... --note "people I trust"
sudo hubctl group list
sudo hubctl group show friends
sudo hubctl group remove friends @ana.example.com
sudo hubctl group delete friends              # not while a setting names it
sudo hubctl group check 'board:coolbbs?memberDays=30' @ana.example.com
```

Up to 50 groups of 500 people each; each change is in `space log`, with
who made it. `group check` says whether someone is in a set as the hub
sees it now. Bluesky lists (`list:at://...`) come later; until then a
list holds no one.

### Art

The art on the hub, the hub's own library and what it took from BBSes
(their splash screens, emblems and published pieces), by whose it is:

```sh
sudo hubctl assets
```

To take a piece down, block one of its files by its hash (the whole
64 digits, or the first 12 or more, as the gallery's links and reports
show them). The hub stops showing it and serving any of its files
everywhere within half a minute, and refuses the same bytes if any BBS
offers them again:

```sh
sudo hubctl asset block 1c300dbb83be --reason "not theirs to share"
sudo hubctl asset unblock 1c300dbb83be
```

To take no art at all from an account (a BBS's own account), and let go of
everything taken from it, its splash screen and emblem too:

```sh
sudo hubctl asset refuse did:plc:... --reason "keeps posting others' art"
sudo hubctl asset accept did:plc:...
```

**People's pictures on the map** are moderated the same way. `hubctl
assets` lists them by account; blocking a picture's hash stops it being
shown or served; `asset refuse` with a person's DID means they get no
picture at all (a dot instead). A profile that labels itself with content
the hub's directory doesn't list (the labels Bluesky accounts put on
themselves: nudity, graphic media, and so on) gets no picture either, with
nothing for you to do.

Anyone can report a piece from the gallery (its **Report** link), as "Art
on the hub" or "Art copied without permission"; `hubctl abuse report ID`
then shows its hash. Art a BBS withdraws (stops publishing or offering, or
replaces) is let go of on its own, files and all.

**What sysops agree to.** The terms' section 5a says what a system's art,
models and programs on the hub allow: that its sysop has the right to
publish them, that the hub may fetch, keep, convert and show them (and run
programs), how they're withdrawn, and that the hub may refuse or remove
any. A sysop confirms this when asking for art on the site; for a board
you add to `assets.boardArt` yourself, make sure its sysop has read it.

**3D models** BBSes publish are off until you turn them on, and then come
only from the BBSes in `assets.boardArt`:

```json
"assets": { "boardArt": ["coolbbs"], "models": { "enabled": true } }
```

with `maxBytes` (the largest model file, 32 MB, and never more than
3D's `fileBytes` below), `perBoard` (5) and `totalBytes` (200 MB for all
of them) beside `enabled` if you want others. A model's record is small
and lives on the BBS's account; its files come only from the BBS itself,
as it serves them through its manifest, never from the account's blob
storage. The hub checks each model and its preview picture, keeps cleaned copies in
`board-models/` beside the database, lists them in the gallery by their
picture, and gives each a page (`/art/` and the first 12 digits of its
hash) where people can turn it and play its animations. `hubctl assets`
lists models with the rest, and `asset block`, `asset refuse` and reports
work on them as on art. Keep them off for BBSes other than your own until
your terms cover them.

**Members' portraits** (a board's pictures of its members, for the map)
are off until you turn them on, and then come only from the BBSes the hub
takes art from (`assets.boardArt`, and those granted art on request):

```json
"assets": { "boardArt": ["coolbbs"], "members": { "enabled": true } }
```

with `maxFiles` (500) and `maxBytes` (20 MB) beside `enabled`: how many
files, and bytes, each BBS may have kept here. A board names each
member's portrait in its presence report; the hub fetches it through the
tunnel, draws ANSI art as a picture (a PNG it takes as it is, up to 256 KB
and 512 by 512), keeps it in `member-assets/` beside the database and
serves it with people's pictures. Someone shown on the board's word
("ana via coolbbs") is drawn with it; someone shown as their own account
only once they choose it on their profile page. A claim the board's next
report leaves out ends at once, and its file goes within a minute or two.
`hubctl assets` lists them by board; blocking a portrait's hash, or
refusing a member's DID, works as for pictures; refusing the board's
account ends all its claims. The answer to a board's report says which
claims were refused and why, so its sysop can see.

**Boards' own files.** A board publishes a manifest (a small record on its
account) naming every file of what it needs the hub to set up: its art,
models and their pictures, programs and their sources. The hub fetches
each file from the board itself, through its tunnel, while the board is
connected, and keeps a copy in `board-files/` beside the database; the
readers of art, models and programs take a file from there before
looking for it on the board's account. How much it keeps is yours to
set:

```json
"assets": { "boardFiles": { "totalBytes": 104857600, "maxFiles": 500, "keepDays": 30,
                            "maxBytes": { "model": 33554432, "sound": 4194304 } } }
```

`totalBytes` (100 MB) and `maxFiles` (500) are for each board; a file two
boards name is kept once and counted against each. `maxBytes` is the
largest file of each kind (`model` 32 MB, `sound` 4 MB, `picture` 2 MB,
`ansi` 64 KB, `program` 1 MB, `source` 256 KB, `type` 16 KB); name only
the kinds you change. A model is also held to its level's `fileBytes`
(below, under looks at each level): 32 MB for `3d`, 8 MB for `3d-low`. What's over a limit isn't fetched, and the board's
sysop sees which and why under **Your systems**; you see it with
`sudo hubctl files [NAME]`, and in the DMs below (once for each file and
reason). A board's files go when
it's removed, or `keepDays` after it was last connected. These limits are
published on `/protocol` and in `/.well-known/cyberspace`, so a sysop can
see them before registering. Raise them as boards bring larger models.

### Accounts that aren't active

When a BBS's account (or anyone's whose art or picture the hub shows) is
deactivated, taken down, suspended or deleted, the hub stops showing
anything of it, as AT asks: its listing leaves the directory, and its art,
models, live objects and picture are let go at their next reading, as when
you refuse an account. The hub hears of it from the network's stream, and
asks each account's host hourly in case it missed it; the log says
`accounts: <did> is not active (<why>)`. A deleted account's listing is
deleted. When an account is active again, all of it comes back by itself
within the hour.

### Live objects

A **live object** is something a BBS publishes that the hub keeps up to
date by running a small program, such as the weather in a town. The program
is a WebAssembly module the BBS publishes with its source. The object names
the program and gives it its input, such as a place. The hub shows each
object as a badge by its BBS on the map, as a line in the BBS door's map,
and on a page of its own (`/objects/<bbs>/<name>`) with its readings, its
credits, its program and its source. (See the build spec,
[build_live_object_slice.md](../development/build_live_object_slice.md),
and [compute.md](../development/compute.md) for the design.)

What an object reports has a **value type**: the weather, a counter ("42
players online"), a status line ("Server up", coloured by how it stands),
a gauge (a value in a range, drawn as a bar), a price, or a game of chess
(a board people play on). An object can
have more than one. The hub drops any value outside its type's limits, so
the badge only ever shows what fits. (See
[build_value_types.md](../development/build_value_types.md).)

**Chess in 3D.** The 3D view draws a chessboard object as a real set on a
table, played by clicking, when its look is a chess set: a model with a
part named `board` and one of each piece named
`piece_<king|queen|rook|bishop|knight|pawn>_<white|black>`, white along
its -z side. Give every chessboard on the hub that look with

    hubctl look set object:chess chess-set.glb --name "chess set" \
      --credit "Chess Set, Poly Haven" --licence CC0 \
      --url https://polyhaven.com/a/chess_set

(a board's own `object:chess` look takes its place on that board's
objects). Without one, or with a model that isn't a set, a chessboard is
a screen on a post, as any object is. The set is always drawn in full, not
as its low copy, which would join its pieces into one.
Builders may also put a chessboard on a thing of their own (its "Holds a
game", the `game` fact: the object's id, `object:did:…/rkey`), drawn at the
thing's size, a giant board on a floor pad; standing by the thing counts as
standing by the chessboard for its actions.
A seat may also be a player's place at a game (its `plays` fact: the
game's object id, and `playsAs`, the side): sitting in it before the
game starts calls the game's `sit` with that side for the one sitting,
standing up its `stand`, each checked as if they'd asked; such a seat
counts as near its game, and the live model wires it to what holds the
game (a `seat` link, drawn gold).

They are **off** until you turn them on, and then the hub runs only:

- objects from the BBSes you list;
- programs you have vetted, by the SHA-256 hash of their module;
- fetches to sites that both the program's manifest and your `fetch` list
  allow.

```json
"compute": {
  "enabled": true,
  "owners": ["test2"],
  "programs": ["a37a816ebddd31c0a301c58a8e2531c3097ef0cd4e8468e3bb4f6a2c6530869e"],
  "fetch": ["api.open-meteo.com", "geocoding-api.open-meteo.com"]
}
```

Restart the hub after changing it (`sudo systemctl restart hub-control`).
`"owners": "registered"` takes objects from every BBS registered here. Keep
to your own BBSes until the program runner has had an outside security
review and your terms cover objects.

**Changing these without a restart.** `hubctl compute` sets which BBSes'
objects the hub takes and which may use types of their own, and approves
programs and types, kept in the hub's database and taken up within half a
minute ([build_compute_grants.md](../development/build_compute_grants.md)).
What `hub.json` says stays the base: a BBS's setting with `hubctl`
overrides it either way until you reset it, and what you approve with
`hubctl` adds to `hub.json`'s lists.

```sh
sudo hubctl compute                                  # every BBS's settings, and what is approved, from where
sudo hubctl compute board coolbbs --objects on --types approve --note "trial"
sudo hubctl compute board coolbbs --reset            # back to hub.json
sudo hubctl compute waiting                          # programs and types BBSes name that wait for you
sudo hubctl program check 41340577f7a7 --bbs coolbbs # check a program's source first
sudo hubctl compute approve program 41340577f7a7     # by its first 12 digits, or whole
sudo hubctl compute unapprove program 41340577f7a7
```

Each change goes in the moderation log. A program or type approved in
`hub.json` is taken off there (and the hub restarted).

**The hub's admins.** The root admin is named in `hub.json`; it adds
others to the hub group `admins` (as any group, below), and takes them
out again. Admins are the hub's moderators (`group:moderators`): they
may always join the common space, member of a board or not, and see
boards' rooms that aren't open yet. From the map or chat, clicking
someone, an admin may also send them to the entryway, ban them from
the common space for an hour, a day, a week or for good, and unban
them: the same as `hubctl space kick` and `space ban`, in the
moderation log with which admin did it. Never another admin. The same
may be typed in the hub's chat (`/kick`, `/ban`, ...; not in a board's door): §4,
"Who may do what in the common space".

**The hub's moderators** (below the admins; build_voice.md §2f part 5).
The root admin names them, in the admin page's **People** (by DID, or the
@handle of someone who has signed in here) or with `hubctl group add mods
@handle`; the group is `admins.moderators` (`mods` by default; the
built-in `group:moderators` still means the admins). A moderator may turn
someone's sound off on the whole hub, set any place's sound, send someone
to the entryway, and keep them out of the common space for an hour, a day
or a week (not for good), from a person's card or the **All places** and
**Everyone** pages (`/space/places`, `/space/everyone`); never on an admin
or another moderator, and nothing else an admin does. Each act is in the
moderation log with who did it. Owners of places get **Your places**
(`/space/places`) for their own.

Others may be given some of a moderator's powers on the whole hub, each
as far as you say (`space.moderation.hubWide`): see §4, "Who may do what
in the common space".

```json
"admins": { "root": "you.bsky.social" }
```

```sh
sudo hubctl group add admins @other-admin.bsky.social
sudo hubctl group remove admins @other-admin.bsky.social
```

Without a root, those `notices.dmTo` names are the admins, as before;
with one, `notices.dmTo` only says who gets the DMs below.

**A DM when something waits.** List the admins' handles in `hub.json` and
the hub sends each a Bluesky direct message, from its own account, when a
program or type newly waits, or a board's file is over the limits above: once per item, at most one message every 10
minutes, with no links (approving stays `hubctl`)
([build_admin_notices.md](../development/build_admin_notices.md)).
Someone who should only hear of it, not approve, can be listed without
any access to the server.

```json
"notices": { "dmTo": ["you.bsky.social", "other-admin.bsky.social"] }
```

Restart the hub, then connect the hub account again
(`hubctl hub-account connect ...`, below) to approve its chat permission,
allow DMs from the hub's account in your Bluesky chat settings, and check:

```sh
sudo hubctl notices          # on, to whom, the permission asked for and granted
sudo hubctl notices test     # a test DM to each, now
```

The hub asks only for the two chat calls it makes. Should Bluesky refuse
that narrow permission, set `"chatScope": "transition"` in `notices` (all
of the account's chats), restart, and connect again.

**More than one admin.** Approving, like every admin change, is `hubctl`
over SSH: there is no admin web page
([build_compute_grants.md](../development/build_compute_grants.md),
decision 5). Give each admin their own login and key, never a shared one,
so one can be removed without touching the others, and let them run
`hubctl` and nothing else as root:

```sh
sudo adduser --disabled-password --gecos '' alex
sudo install -d -m 700 -o alex -g alex /home/alex/.ssh
sudo install -m 600 -o alex -g alex alex.pub /home/alex/.ssh/authorized_keys
echo 'alex ALL=(root) NOPASSWD: /usr/local/bin/hubctl' | sudo tee /etc/sudoers.d/hubctl-alex
sudo chmod 440 /etc/sudoers.d/hubctl-alex && sudo visudo -c
```

Alex then runs `sudo hubctl ...` as you do, but can't read the hub's
secrets, change `hub.json`, or deploy. Each change goes in the moderation
log with who made it (`hubctl space log` shows "by hubctl:alex"). To
remove an admin: `sudo rm /etc/sudoers.d/hubctl-alex && sudo deluser
--remove-home alex`.

**Types of a BBS's own.** A BBS may publish a value type of its own (a
fishing pond's catch, say) and run objects of it
([build_board_types.md](../development/build_board_types.md)). None may
until you say which, each `approve` (you approve each type by the SHA-256
of its file, in `types`, as you vet programs) or `free`:

```json
"compute": {
  "boardTypes": { "test2": "free", "coolbbs": "approve" },
  "types": ["41340577f7a79e380d5822ac4fe9446f653d1d62e1a86b163eca3ecc35f01d32"]
}
```

A type waiting for you is in the log, with its hash: "its type (…) waits
for the admin's approval (compute.types)". The hub keeps a copy of each
type in use, so its objects keep working if its author deletes it. A type
is blocked as any asset is, by its hash (`hubctl asset block`), which
takes its objects off the hub; so does a rating above what the hub shows.

**The limits.** Each is a default you can change, beside the settings
above:

| Setting | Default | What it limits |
|---|---|---|
| `minInterval` | 600 | The fewest seconds between an object's updates (60 to 86400). |
| `maxObjects` | 50 | Objects in all (0 to 10000). |
| `perOwner.objects` | 3 | Objects from one BBS (0 to 1000). |
| `perOwner.actions` | 120 | Actions people may use a minute on one BBS's objects, in all (0 to 100000). |
| `perPerson.actions` | 20 | Actions one person may use a minute, on any objects (0 to 10000). |
| `minWake` | 5 | The fewest seconds before a program that asks to be run again is (1 to 3600). |
| `perOwner.wakes` | 60 | Runs a minute that the programs of one BBS's objects may ask for, in all (0 to 100000); those over it wait. |
| `perOwner.types` | 20 | Types of its own one BBS's objects may use (0 to 1000). |
| `perStep.fuel` | 50000000 | Instructions in one step of a program, counted as it runs. |
| `perStep.memoryPages` | 16 | A program's memory, in 64 KB pages (1 MB). |
| `perStep.ms` | 2000 | The time one step may take, as a backstop to fuel. |
| `perStep.fetches` | 2 | The fetches one step may ask for (0 to 8). |
| `perStep.fetchBytes` | 16384 | The largest reply a program is given. |
| `compilers` | `["assemblyscript@0.28.20"]` | The compilers the hub may build programs' sources with, when you check one (below). The hub has only this one; take it off the list to check nothing. |

For example, `"perOwner": { "objects": 5 }` lets each BBS have five.

**Vetting a program.** When an object names a program you haven't listed,
the hub doesn't fetch it, and logs once an hour:

```
board objects: test2's Weather in Berlin runs a program the hub hasn't vetted (<hash>)
```

The object is still shown, **static**: its look frozen, with no reading,
nothing to use, and a note saying why ("its program isn't approved
here"). Once you vet the program, it runs.

**Where an object runs.** A board's object may say where its program
should run, in order (its record's `run`): `own`, the board's own
compute (a node), and `hub`, this hub. With `["own", "hub"]` it runs on
its board's node, falling back to this hub if you've vetted the program;
with `["own"]` it never runs here; with none given it runs here, as
before. Boards can't offer their own compute yet, so an object asking
only for `own` is shown "waiting for its board's compute", and one
asking for both runs here if it may.

To vet it:

1. **Check that its source builds into it:**

   ```
   hubctl program check <hash> --bbs <name>
   ```

   with the hash and the BBS from the log line. The hub fetches the
   program's source (not the program, and keeping nothing), builds it as
   its manifest says, and tells you whether that gives exactly the module
   named: **built from its source**, **DOESN'T MATCH its source**, or that
   it couldn't be built, with what the compiler said. It builds only with
   a compiler it has (`compilers`, above) and only the compiler's own
   options, in a process of its own that may read nothing but the
   compiler and write nothing, for at most a minute. Once the program is
   on the hub, `hubctl programs` lists it with the result, and the
   object's page says it too. A program whose manifest doesn't say how
   it's built can't be checked: its source is then its author's word.
2. Read its source: the object's page shows it, once vetted, and so does
   the BBS's own copy. A program that doesn't match its source isn't
   necessarily harmful, but what you read isn't what would run.
3. Check the sites its manifest reaches and the terms of their services.
   Open-Meteo, for example, is free for non-commercial use only, and wants
   its credit shown next to its data.
4. Add its hash to `programs`, and the sites you allow to `fetch`, then
   restart.

Before you allow a new site, think about what the hub's address asks it.
Every object's input goes to the sites its program reaches, from the hub.
Name the service in the privacy notice (§8) as Open-Meteo is.

**Watching them.** The hub reads objects within half a minute of starting
and then every hour, and sooner when a BBS publishes a change. Each runs at
its own interval, but only while someone is in its room (the entryway, by
its board) or has had its page open in the last five minutes. While its
room is empty it waits, and it runs at once when someone comes. Runs a
program asks for itself still happen, so a chess clock runs out with
nobody watching. An object whose record says `keepRunning` (a board's
`keepRunning: true`), such as a counter or a log, runs all the time, and
so does a mob. An object's page shows its last reading, when it was
updated, and its last log lines. One that misses three updates in a row is
shown as **not updated lately**, in grey on the map, keeping its last
reading. Fetches and refusals show in the hub's log, under `live objects:`
and `board objects:`. The hub keeps everything under `board-objects/`
beside the database: programs' files, the objects it took, and each
object's last state (`running/state.json`).

**Taking one down.** Programs are moderated as art is:

- `hubctl assets` lists them.
- `hubctl asset block <hash>` on a program's module (or its source) stops
  every object that runs it, on every BBS.
- `hubctl asset refuse <did>` takes no objects or programs from that
  account.
- To stop one BBS's objects, take its name out of `owners` and restart.
- To stop them all, set `enabled` to `false` and restart.

Objects a BBS takes off its list are let go of on their own.

### Mobs: objects that move

A **mob** is a live object whose record gives it a home place, the
places it may roam, a line for a room and a description
([build_mobs.md](../development/build_mobs.md)): a robot dog that wanders
the garden, comes when called and fetches. Its program moves it, by the
exits or to stand by someone, and emotes ("The robot dog wags its tail
at @ana."); the hub checks every move. It goes into a place only when:

1. its record lets it roam there;
2. the place takes it: each place's `mobs` says which visiting mobs it
   takes, `none`, `own` (the default), `any`, or a list of sets of people
   whose mobs it takes (`["board:coolbbs/sysop", "group:pet-keepers"]`:
   a mob whose keeper is in one; DIDs, not handles), and how many at once
   (`max`, 5 by default);
3. its host may run it there: on the hub, its board's grant holds in
   every place.

```json
"space": {
  "ownMobsFrom": ["test2"],
  "places": [
    { "id": "garden", "title": "The Garden", "mobs": { "visitors": "own", "max": 3 } }
  ]
}
```

`ownMobsFrom` names the boards whose mobs count as the hub's own: only
their mobs live in a place that takes its own, and only they may live
where visitors are `none`. No board's are by default, so no mob is in the
world until you name its board (or a place takes `any`). A mob whose home
won't take it is left out of the world.

Limits: a mob changes rooms at most once a minute, emotes once a minute,
and a place hears at most six emotes a minute from all its mobs. Its
runs count against its board's wakes, and it against its objects, as any
object.

```sh
sudo hubctl space mobs              # the mobs: where each is, its keeper and host
sudo hubctl space send-home test2/dog   # sent home, in the log
```

Its keeper (its board's sysop), the people its record names as its
handlers, and you may send it home, send it to a place, or reset it
(`/use dog home`, `/use dog go place=garden`, `/use dog reset`); each
is said in its place.

**The hub's own mobs.** A mascot the hub keeps itself, not a board: list
it in `hub.json`, naming a program you approved (`hubctl compute approve`)
by its module's hash and the account that publishes it, as a board's
object does:

```json
"space": {
  "mobs": [
    {
      "name": "mascot",
      "title": "The hub cat",
      "program": { "sha256": "fbac35bf…", "did": "did:plc:…" },
      "input": {},
      "interval": 300,
      "mob": { "home": "entry", "roams": ["entry", "garden"],
               "short": "A grey cat naps on the windowsill.",
               "long": "…" }
    }
  ]
}
```

Restart the hub. It is kept as `hub/NAME` (`hubctl space mobs`), its
page at `/objects/hub/NAME`; places count it as their own (`own`), and
you and the other admins are its owner and handlers. Up to 20; with
live objects on (`compute.enabled`). Taking one out of the list lets it
go.

### Boards' rooms

A board may add rooms of its own to the hub, if you let it
([build_board_places.md](../development/build_board_places.md)): it
publishes each room as a record from its account (its config's
`atProto.publishing.places`), and the hub hosts them as places behind
one door, the board's, in the entryway. Its rooms have their own talk,
and its mobs may live there.

```json
"space": {
  "boardPlaces": { "test2": { "rooms": "approve", "whileOffline": false } },
  "boardPlaceLimits": { "rooms": 12, "title": 80, "description": 1000, "exits": 10 }
}
```

- `rooms`: `approve` has each new or changed room wait for you; `free`
  opens them at once. A board not named adds none.
- `whileOffline`: keep its rooms open while the board is offline, or
  shut them (those inside go out by its door) until it is back.
- `max` (optional): its own number of rooms, in place of
  `boardPlaceLimits.rooms`.

A room may have its own **model** and **sound**, files the board serves
and lists in its manifest, kept under the board's file limits
(`assets.boardFiles`). Each is checked as the hub's own looks are, the
first time it's worn: a model within the 3D budget (its cleaned copy
kept), a sound Ogg Vorbis or Opus of at most ten minutes. A room's own
model is drawn at its own size in place of the floor and walls, over
the board's and the hub's `room` look; its sound plays, quietly and
looped, for those who turn sound on in the 3D view. A credit the board gives for either (as a licence such as CC BY asks) is shown with the room's description, linked, and in the 3D view while the sound plays. One that fails is
logged, and the board's or hub's look is used. A room given a new model
or sound is a changed room: with `approve`, it waits for you again.

A room waiting, or suspended, is open to the hub's admins alone (those
in `admins`, above): go through its door from the map or chat to look
round before you approve it. Everyone else sees neither its door, its
title nor who is in it.

```sh
sudo hubctl world rooms                    # every board's rooms, with their say-so
sudo hubctl world approve test2.reading    # open to everyone
sudo hubctl world refuse test2.reading     # not shown, until the board changes it
sudo hubctl world suspend test2.reading    # shut: it breaks the hub's rules
sudo hubctl world restore test2.reading
sudo hubctl world door test2 garden        # the door in another place (entry: back)
```

The running hub does each within seconds, and says so in its log.
Taking a board out of `boardPlaces` (and restarting) shuts all its rooms.
A board's rooms show only where its rating may be shown, as its listing.

A room may also have **portals** into the board's text worlds (a MUD it
runs, say): marked on the map, and `/enter NAME` in the chat; going
through opens the board's terminal in a new window, while the person is
shown standing by the portal. Closed while the board is offline.

A room's record may say who may go in (`enter`: up to 10 sets of
people, such as `board:test2` or the board's own Bluesky list); others
find its door shut, but its sysop and you always may.

**Its sysop** owns its rooms, under your rules. Clicking someone on the
map or in the chat, the sysop may send them out of the board's rooms, keep
them out for an hour, a day, a week or for good, and let them back in;
never one of the hub's admins. Each is in the moderation log
(`room-out`, `room-block`, `room-unblock`; `sudo hubctl space log`).
Reports about someone in a board's room come to you, with what was said
there, as any report, and say where (`hubctl space report ID`). The
board's sysop sees them too, at `/space/reports` (linked from the
panel): who was reported, what for, and what was said in its rooms; not
who reported, and never a report about the sysop themselves. Closing one
stays yours.
A board publishing rooms needs its board account connected again once,
from its board account menu, to allow the new record type.

### The record

Bans and unbans, suspensions and resumptions, blocks and unblocks (of
people and of art), and reports of both kinds as they come in and are
closed all go in the moderation log (by number, never what they say):

```sh
sudo hubctl space log --limit 50
```

### The directory

The hub's front page lists BBSes from the AT network. To keep an account's
listing off it:

```sh
sudo hubctl directory hide did:plc:... --reason "..."
sudo hubctl directory hidden
sudo hubctl directory unhide did:plc:...
```

## 5. The hub's own AT account

The hub publishes whether each BBS's tunnel is up (observed status), as
public records from an AT account of its own, such as a Bluesky account made
for the hub. Connect it once:

```sh
sudo hubctl hub-account connect hubaccount.bsky.social
```

It prints a link. Open it, within 10 minutes, in a browser signed in as that
account, and approve; the browser lands on the hub's site, which says
"Hub account connected". The account is asked only to write its own observed
status records. On a hub with a public `https://` address the session lasts;
if the account is ever disconnected (`hubctl hub-account show` says so),
connect it again the same way.

```sh
sudo hubctl observed             # each BBS: what the hub sees, and what it published
```

A change is published once it has held for 20 seconds, so brief drops don't
show. Records are kept in the account's AT repository, where anyone can read
them; the hub takes down the record of a BBS that's removed. Publishing is
`observedStatus.enabled` in the config.

## 6. Watching the hub

### Status, for monitors

`https://hub.example/status.json` says whether the hub is working, for a
monitoring service outside the hub to check every few minutes and tell you
when it isn't:

```json
{ "ok": true, "tunnels": "ok", "chat": "ok", "bbses": { "coolbbs": "connected", "other": "disconnected" } }
```

It answers 200 when the hub can carry tunnels and chat, and 503 when the
tunnel server or the chat server is down (or the hub itself doesn't answer
at all). A BBS being offline doesn't count against the hub, since boards
come and go; to watch one BBS, check `status.json?bbs=coolbbs`, which
answers 503 while that BBS is offline. A sysop can watch their own board
the same way. Suspended BBSes aren't listed.

Any uptime monitor that checks a URL's status code will do, such as a free
plan of a hosted one; use two checks, the hub's and, if you like, each
board you care about.

### Usage

The hub keeps a summary for the long view, one row a day, kept after the
logs are gone:

```sh
sudo hubctl usage --days 30
sudo hubctl usage --days 365 --json
```

For the hub: BBSes registered, active and the most connected at once;
people with a profile, shown in the space, and signed in that day; the
most watching the map and in the chat at once; reports and blocks. For each
BBS, by name: hours connected, traffic in and out through its tunnel, and
the most connections at once. Totals only: no DIDs, nothing anyone said, no
addresses. It's counted while the control plane runs (traffic needs the
tunnel check, so `HUB_FRPS_ADMIN_PASSWORD` set), and it's in the database,
so it's in every backup.

## 7. Logs

The hub's programs log what happened, never what anyone said:

| Program | Logs |
|---|---|
| Control plane | Starts and stops; each BBS's agent logging in and opening routes, and refusals; certificates asked for; sign-ins, registrations and changes on the site, by DID; people's chat connections closed and why; reports filed (by number, not what they say); connections through the MUD gate (the DID, the board's MUD, and the address), and those it kept out; once a minute, counts of how connections failed before a key (TLS failing, plain text, no key, a wrong key, turned away), without addresses |
| frps (tunnel server) | Warnings only: refused agents, and requests for paths a BBS doesn't serve (the path, never the request's content) |
| Caddy (edge) | Its own certificates and errors; no access log |
| freeq (chat) | Connections and sign-ins, by DID; never messages |

Tokens and secrets are never logged, nor is the text of messages or
reports; tests check this. What was said in the room is kept only in a
report, in the database, until the report is closed.

The logs do hold DIDs, BBS names, and the addresses of agents that are
refused. How long they're kept is set by the server's journal (systemd's
default keeps them until they reach a size limit, which can be many months).
Set a limit that matches the hub's privacy notice, for example in
`/etc/systemd/journald.conf.d/retention.conf`:

```ini
[Journal]
MaxRetentionSec=3month
```

then `systemctl restart systemd-journald`. BBSes run in Docker on the hub's
server keep their own logs, under their own rules.

## 8. Backups

What a hub can't make again is small:

| What | Where (as in the hub's README) |
|---|---|
| The database: BBSes, sessions, profiles, moderation | `data/hub.sqlite` |
| The sign-in client's private key | `data/oauth_signing_key.json` |
| The chat server's keys | `data/chat/` |
| The config | `hub.json` |
| The secrets | the environment file holding `HUB_FRPS_ADMIN_PASSWORD` and `HUB_CHAT_SECRET` |

Certificates are made again on demand, and the chat room keeps no messages.

Copy the database with `sqlite3 data/hub.sqlite ".backup out.sqlite"` (and
`PRAGMA integrity_check` on the copy), not by copying the file, which can
catch it mid-write. Keep backups off the server, and make sure whatever
pulls them can't do anything else there.

To restore: stop the control plane, frps and the chat server; put the files
back, removing any `hub.sqlite-wal` and `hub.sqlite-shm` left beside the
database; give them back to the hub's user (the signing key readable by it
only); start everything again. BBSes' agents reconnect by themselves, and
people stay signed in. A hub older than the backup's code upgrades the
database when it starts. Right after a restore, `list` may show BBSes as
connected from when the backup was made; the control plane corrects that
from frps within seconds.

To test a backup, restore it somewhere private (on `127.0.0.1` only) with
`observedStatus`, `directory` and the chat turned off in its config. Above
all, a copy must never use the hub's own AT account while the real hub
runs: renewing the account's session there would end the real hub's.

To move the hub to another server, restore there, then point the DNS names
(the hub's name and the wildcard under it) at the new address.
