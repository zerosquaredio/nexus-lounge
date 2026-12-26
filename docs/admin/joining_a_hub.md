# Joining a Hub: a Sysop's Guide

How to put your BBS on a Nexus Lounge hub, such as `hub.cyberspace.nexus`,
from nothing to listed: what you need, registering, the tunnel agent, the
board's settings, its own Bluesky account, and leaving again. It is written
for sysops who are at home in a Linux shell and with Docker; it doesn't
assume you've run ENiGMA½ before.

The examples use a board called `coolbbs` on the hub `hub.example`. Put in
your own names; on the public hub that's `coolbbs.hub.cyberspace.nexus`.

> **Before you start:** the public hub registers new boards by arrangement
> with its admin while it is being tested. Its sign-in page says whether
> registration is open. If it isn't, write to the address at the foot of
> its front page.

## 1. What a hub does for you

A hub gives your board a public address, `https://coolbbs.hub.example`,
even when the board runs at home behind a router with no open ports. Your
board runs a small **tunnel agent** that connects *out* to the hub and
carries visitors' connections back in. The hub then:

- serves your board's page at that address, with a **Connect in your
  browser** button (the web terminal, enig-term) and an offline page, with
  your hours, when the board is down;
- answers for the Bluesky handle `@coolbbs.hub.example`, if you want your
  board's own account to have it;
- lists your board in its directory, from the listing your board publishes
  on Bluesky;
- if you and your members want it, shows them in the hub's common space,
  where people from all its boards see each other and chat.

Only web traffic goes through the hub: the terminal's WebSocket, the
sign-in pages, and the art your board offers (`/assets/`). SSH and telnet
don't. If you want those, open them on your
own address as usual.

## 2. What you need

- **A machine to run the board.** A small server, a home VM or a spare
  machine all work, with about 1 GB of memory free. It needn't be up all
  the time: give your hours (§6.3) and the hub shows them while you're
  off.
- **Docker** with Compose (`docker compose`), or Node.js 22 or later to
  run it without Docker.
- **The tunnel agent:** [frp](https://github.com/fatedier/frp/releases)'s
  `frpc`. The hub is tested with **0.72.0**; use that or later. Only the
  `frpc` binary is needed.
- **Your own Bluesky account,** to sign in to the hub and to your board as
  its sysop. It must be at least 30 days old to register a board (the
  hub's default; the sign-in page says if yours is too new, and when it
  won't be).
- **A second Bluesky account, for the board itself** (§7). It publishes
  the board's listing, so the board speaks for itself rather than through
  your personal account. Any Bluesky account will do, with its own email
  address (with Gmail, `you+coolbbs@gmail.com` counts as a new one).
- **A name** for the board on the hub: 2 to 32 characters, lower-case
  letters, digits and single hyphens, not starting or ending with a
  hyphen. Some names are kept for the hub (`www`, `admin`, `chat`, `test`
  and the like). It becomes part of the address, so choose with care: if
  you remove a board later, its name stays held for 90 days.

## 3. Get ENiGMA½ with AT support

Hub boards run ENiGMA½ from the Cyberspace Framework's fork, branch
`atproto-login`, which adds Bluesky login, the board's own account and the
hub's features. It is published as a ready-made image,
`ghcr.io/zerosquaredio/enigma-bbs:hub`, for ordinary servers and PCs
(amd64) and for a Raspberry Pi 4 or 5 (arm64).

The board and the hub's tunnel agent run side by side from one Compose
file, which comes with the fork. Give the board a folder of its own, put
the Compose file in it, and run the board once, interactively, to write a
starter config (the first run downloads the image):

```sh
sudo mkdir -p /srv/coolbbs && sudo chown "$USER" /srv/coolbbs
cd /srv/coolbbs
curl -fsSLO https://raw.githubusercontent.com/zerosquaredio/enigma-bbs/atproto-login/docker/hub/compose.yml
docker compose run --rm bbs
```

To build the image yourself instead, clone the fork, build it, and tell
Compose to use yours:

```sh
git clone -b atproto-login https://github.com/zerosquaredio/enigma-bbs.git
cd enigma-bbs && docker build -t enigma-bbs:hub -f docker/Dockerfile .
echo 'BBS_IMAGE=enigma-bbs:hub' > /srv/coolbbs/.env
```

It asks for the board's name, its first message area and a few other
basics (`oputil.js config new`), writes `config/config.hjson` and the menu
files under `config/menus/`, and starts the board. Stop it (Ctrl-C) once
it says it's up: the next sections change the config before the board goes
on the hub. The board keeps its `config`, `db` and `logs` folders beside
the Compose file; they belong to the container's user, so use `sudo` to
edit files in them.

Without Docker, follow ENiGMA½'s
[installation docs](https://github.com/zerosquaredio/enigma-bbs/tree/atproto-login/website/src/content/docs/installation)
with the fork's repository in place of upstream's.

> **Keep your art in `config/`.** If you add your own art, keep it under
> the `config` folder (for example `config/art/`) and point the config at
> it. The image's `art/` folder isn't one you keep between versions.

## 4. Register on the hub

1. Open the hub's site and choose **Sign in** (or "Run a BBS? Register it
   on this hub"). Sign in with **your own** Bluesky handle, confirming the
   hub's minimum age and its
   [terms](https://hub.cyberspace.nexus/terms) and
   [privacy notice](https://hub.cyberspace.nexus/privacy). The hub asks
   Bluesky only who you are: it can't post or read anything in your
   account.
2. On **Your systems** (`/bbs`), fill in the form:
   - **Name:** the board's name on the hub (§2).
   - **Ports:** where the agent will find your board on its own machine.
     Leave them at **8080** (web) and **8810** (WebSocket) unless you
     change them in §6.
   - **Your BBS's own Bluesky account:** the board's account (§2), by
     handle or DID. You can leave it empty and set it later on the same
     page.
   - **A note for the admin** (when the hub approves boards by hand):
     anything that helps, such as what the board is about.
   - **The rating:** confirm your board is suitable for the audiences the
     hub lists. The public hub lists all-ages boards only.
3. **Wait for approval.** The page shows your application as waiting, with
   a **Withdraw** button. The hub doesn't email you: check back. If it is
   turned down, the page says why for 30 days, and you may apply again.
4. **Once approved,** your board appears in the table. Press **New token**
   to get its **agent config**.

> **The agent config is shown once.** It holds your board's token, which is
> its password on the hub. Copy it straight away into a file on the
> board's machine, `/srv/coolbbs/agent.toml` (§5), readable only by you. If you lose
> it, press **New token** again: the old token stops working at once.

A sysop may register up to 3 boards on a hub, counting applications still
waiting.

### 4.1 Asking for more

A new board can be listed, reached and shown on the hub's map. What else
it may do there, the hub's admins allow board by board. **Your systems**
shows, under "What your systems may do here", each thing this hub offers
and whether your board has it:
- **rooms** of its own in the hub's world: each waiting for an admin, or
  opening at once, and staying open while the board is offline;
- **live objects**, and object types of its own;
- **sign-on from the hub**, so members who open your board from the hub
  are signed in already;
- **its art on the hub**: its splash screen, emblem, art pieces and, where
  the hub takes them, 3D models. Asking for it, you confirm the board has
  the right to publish what it publishes, as its licences and credits say,
  and lets the hub show it: the hub's terms, section 5a, say what that
  allows and how to take something back;
- **MUD clients, through the hub's gate**, for a MUD behind one of your
  portals (§4.2).

To ask for one, choose it under **Ask for**, add a note for the admins
if it helps (what you'll do with it), and press **Ask**. The page shows
the request as waiting, with a **Withdraw** button. The hub doesn't email
you: the answer shows on the same page.
- **Approved:** your board has it at once (within half a minute); the page
  says when it was approved. An admin may take it back later.
- **Declined:** the page shows the admins' reason, and when you may ask
  for that again (after 7 days, or sooner if the admins invite you to).
- **No answer in 30 days:** the request lapses, and you may ask again.

You may have 10 requests waiting at once, across your boards. Some things
need another first: staying open while offline needs rooms, and object
types need live objects.

**Your mobs.** A place in the hub's world may keep other boards' mobs out
(its `visitors` rule). Under **Where your mobs may go**, Your systems lists
each of your mobs with the places that keep it out: those its record lets
it roam, and, for a mob that may roam anywhere, those that turned it away
in the last week. **Ask to visit** asks that place, with a note if you
like. The hub's admins decide for the hub's places; a board's sysop
decides for its rooms. The same rules hold as for your board's requests
(one at a time per place, 7 days after a decline, lapsing after 30 days,
and counted in your 10), and the page shows the answer. Once let in, your
mob may visit until the place takes that back.

**Mobs asking into your rooms.** If your board has rooms, other boards'
mobs your rooms keep out may ask to visit them. The who panel on the map
says how many are asking, linking to **Mobs asking into your rooms**
(`/space/requests`): let one visit, or decline it with a reason its keeper
sees; take back a mob you let in; or let a declined one ask again sooner.
You get no DM for these.

**Who looks after your rooms** (where the hub has voice; needs a board
image from 2026-12-16 or later, board protocol 1.2). You, and your board's
other sysops (members of its `sysops` group who log in with Bluesky and
are shown on the hub: the board tells the hub privately, in the report of
who is on, nothing published), have the say over your rooms: their sound
(lower everyone's voices, or turn them off), someone's sound off there,
sending someone out of your rooms and keeping them out, and the reports
made in them. You can give others **room rights** in a room, with
`"rights"` beside its `"enter"` in your rooms' settings: sets of people as
`"enter"` takes, such as `[ "did:plc:...", "board:coolbbs?days=90" ]`.
They get its sound, someone's sound off there, and sending someone out;
keeping out and the reports stay with your sysops. Rights are published
in the room's record, like the rest of it, and a change to them doesn't
send the room back to the hub's admin for approval. In the door,
`/roomsound off`, `/roomsound 30` (a percentage) or `/roomsound on`, with
`1h`, `2h` or `1d` if you like, sets the sound of the place one stands in,
for those with the say there; on the web, **Your places** has a panel for
each of your rooms.

**House rules** (board image from 2026-12-18 or later): a room's
`"houseRules"`, text of at most 1,000 letters, are shown at its door on
the hub before anyone goes in. Each person agrees with `/agree` the first
time, and again when the wording changes; you and your sysops aren't
asked. Like the rest, they're published in the room's record:

```json
{ "name": "reading", "title": "The Reading Room", "houseRules": "Quiet voices. No spoilers outside #books." }
```

### 4.2 A MUD, from MUD clients

If your board hosts a MUD behind a portal (a door bridging to it, as in
[build_mud_trial.md](../development/build_mud_trial.md)), players can also
reach it from a MUD client (Mudlet, TinTin++), through the hub's MUD gate.
They make a key on the hub's site, beside your portal, and the gate lets
them through only while your portal's room lets them in. Nothing is opened
on your machine: the gate reaches your MUD through your tunnel agent.

1. Have the hub allow it: ask for "MUD clients" (§4.1).
2. Something on your machine that reaches the MUD: the MUD itself on
   `127.0.0.1`, or, where it runs on a closed network of its own (as in a
   Docker network marked `internal`), a relay to it published to
   `127.0.0.1` only.
3. A proxy in your agent's config, beside the others, routed by the
   portal's name. The hub prints it (the portal's name, then where the MUD
   or relay listens):

   ```sh
   hubctl mud proxy coolbbs awakemud 18820
   ```

   ```toml
   [[proxies]]
   name = "mud-awakemud"
   type = "tcpmux"
   multiplexer = "httpconnect"
   subdomain = "coolbbs"
   routeByHTTPUser = "awakemud"
   localIP = "127.0.0.1"
   localPort = 18820
   ```

   Ask the hub's admin for these lines if you can't run hubctl. Restart
   the agent; its log says the proxy started, or why the hub refused it.

The MUD sees every player coming from your relay's address, as it does
through the door. Its own login, characters and rules stay as they are.

### 4.3 A MUD of its own, with no BBS

A MUD can join the hub as a system in its own right
([build_headed_leaves.md](../development/build_headed_leaves.md)): no
ENiGMA½, no board. The hub gives it an entrance on its map, behind a door
named for it, with one portal; players go through it in their browser
(the hub's web terminal) or from a MUD client (the MUD gate, §4.2's way
in). The hub must have MUD clients on (`mudClients.enabled`).

1. On **Register**, choose **A MUD, on its own**, and give the port your
   MUD listens on (4000 by default) and a name for its portal (`main` by
   default). With approval on, the hub's admin approves it.
2. On **Your systems**, press **New token**. The agent config it gives has
   one proxy, the MUD's route, to `127.0.0.1` and your port: save it and
   run `frpc` with it (§5). Where the MUD runs on a closed network, point
   it at a relay as in §4.2 (`hubctl add … --local-ip` for the admin).
3. On **Your systems**, give the entrance a title and a short description:
   what players see on the map.

Players coming through the hub type into the hub's terminal a line at a
time, as a MUD client does: the hub echoes and edits the line, and stops
echoing while your MUD says it echoes (for a password). Your MUD sees each
of them coming from your agent's address.

## 5. Run the tunnel agent

The agent config tells `frpc` where the hub is, checks the hub's
certificate before sending your token, keeps a heartbeat going (the hub
closes a tunnel without one), and forwards only the paths the hub carries:
`/ws` to the board's WebSocket port, and the sign-in pages and `/assets/`
to its web port. You don't need to change anything in it.

**With the Compose file** (§3), the agent is the `agent` service, frp's
own image (`fatedier/frpc`, the version the hub is tested with). Save the
agent config beside the Compose file, as `/srv/coolbbs/agent.toml`, readable
only by you (`chmod 600 agent.toml`). It shares the board's network, so
the config works as the hub made it, and the board publishes no ports at
all. It starts with the board in §6.4.

**Without Docker,** run `frpc` yourself. Try it by hand first:

```sh
frpc -c coolbbs-agent.toml
```

It should log that it logged in to the server and that the `ws` and `web`
proxies started. Then run it as a service, so it comes back after a
restart. With systemd, as a user of its own:

```ini
#  /etc/systemd/system/coolbbs-agent.service
[Unit]
Description=Tunnel agent (frpc) for coolbbs on the hub
After=network-online.target
Wants=network-online.target

[Service]
User=coolbbs
ExecStart=/usr/local/bin/frpc -c /srv/coolbbs/agent.toml
Restart=always
RestartSec=5
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes

[Install]
WantedBy=multi-user.target
```

```sh
sudo useradd --system --no-create-home coolbbs
sudo install -o coolbbs -m 600 coolbbs-agent.toml /srv/coolbbs/agent.toml
sudo systemctl enable --now coolbbs-agent
```

(Here the file you saved from the hub is `coolbbs-agent.toml`; installed,
it belongs to the agent's own user, and only that user and root can read
it.)

If the hub is down or restarting, the agent keeps trying; it reconnects by
itself. Your board's row on **Your systems** shows **connected** once the
agent is running: with the Compose file, that is after §6.4.

## 6. Set the board up for the hub

One command does this, from the agent config the hub gave you (saved as
`agent.toml`, §5). In `/srv/coolbbs`, with your own Bluesky handle:

```sh
docker compose run --rm -v ./agent.toml:/agent.toml:ro \
  --entrypoint ./oputil.js bbs \
  config hub --agent /agent.toml --sysop you.bsky.social
```

(Without Docker: `./oputil.js config hub --agent coolbbs-agent.toml --sysop
you.bsky.social` in the board's folder.)

It reads the board's name, token and ports from the agent config, then:

- writes the settings below into `config/config.hjson`, keeping your
  comments and everything else;
- keeps the token in `config/security/hub_token`, readable only by the
  board's own user (and root);
- makes your account the board's sysop (`rootDid`, §6.1);
- turns on the menu entries for Bluesky login and the hub (§6.2).

It asks for anything you leave out, including whether to allow **Bluesky
login only**: say no if anyone logs in to the board with a password now,
yourself included. You can run it again at any time, for example after
pressing **New token** on the hub: it sets the same things and leaves the
rest alone. `./oputil.js config hub --help` lists its options.

Then describe your board for the directory (§6.3) and start it (§6.4).

### 6.1 What it sets

For reference, or to set the board up by hand. Each setting is explained
in the fork's
[AT Protocol docs](https://github.com/zerosquaredio/enigma-bbs/blob/atproto-login/website/src/content/docs/servers/contentservers/atproto-handler.md).
Replace `coolbbs`, the hub's address and the DID.

```hjson
contentServers: {
    web: {
        //  the board's address on the hub
        domain: coolbbs.hub.example
        overrideUrlPrefix: "https://coolbbs.hub.example"
        //  connections come through the agent, on this machine
        proxied: true
        http: {
            enabled: true
            port: 8080
        }
        handlers: {
            atProto: {
                enabled: true
            }
        }
    }
}

loginServers: {
    webSocket: {
        //  the hub took the connection over https: it counts as secure
        proxied: true
        ws: {
            enabled: true
            port: 8810
        }
    }
}

//  only when you choose Bluesky login only (--bluesky-only)
users: {
    allowedAuthFactor1Types: [ "atproto" ]
}

atProto: {
    enabled: true
    oauth: {
        //  the board signs its requests with a key of its own, made at
        //  first start; required behind a hub
        clientMode: public
    }
    login: {
        //  your own DID: you become the sysop the first time you log in
        rootDid: "did:plc:your-did-here"
    }
    //  "Connect in your browser" on the hub signs people in on the web
    webSignIn: {
        enabled: true
    }
    hub: {
        //  the hub's own address
        url: "https://hub.example"
        //  "subdomain" and "metadatas.token" in your agent config
        name: coolbbs
        token: "@file:security/hub_token"
        presence: {
            enabled: true
        }
        //  people signed in at the hub are logged in when they open the
        //  board from there, if the hub allows this board (see below)
        signOn: true
    }
    //  the board's own account publishes its listing (§7)
    publishing: {
        enabled: true
    }
}
```

Notes:

- **Your DID** is the permanent ID behind your handle; `--sysop` looks it
  up for you. By hand, open
  `https://bsky.social/xrpc/com.atproto.identity.resolveHandle?handle=you.bsky.social`
  in a browser. Only that DID can become the board's first user, who is
  its sysop. Without `rootDid`, a board that allows Bluesky login only has
  no way to get a sysop.
- **The token** is kept in a file of its own rather than in the config.
  By hand: copy the value of `metadatas.token` from the agent config
  (without the quotes) into `config/security/hub_token`, readable only by
  you. A path after `@file:` is taken from the config's folder. If the
  file can't be read, the board only logs a warning and the hub refuses
  its reports, so check the log after starting (§6.4).
- **Sign-on from the hub** (`signOn`) trusts the hub's word for who
  someone is: when they open your board from the hub, they're logged in
  as the user linked to their Bluesky account, with nothing to type. The
  hub must allow your board too; ask its admin. Without it, people log in
  as usual (once a month with web sign-in). See the fork's docs
  ([Sign-On From the Hub](https://github.com/zerosquaredio/enigma-bbs/blob/atproto-login/website/src/content/docs/servers/contentservers/atproto-handler.md#sign-on-from-the-hub)).
- **Ports:** if you change 8080 or 8810, register the same ones on the hub
  (they're in the agent config it makes).
- **Who may join** once they've logged in with Bluesky is
  `atProto.admission.policy`, which the command leaves alone: by default
  `open`, anyone. The fork's docs describe the others, invites, invite
  codes and sysop approval
  ([Admission](https://github.com/zerosquaredio/enigma-bbs/blob/atproto-login/website/src/content/docs/servers/contentservers/atproto-handler.md#admission)).

### 6.2 The menus

Several of the screens the hub needs are in the menu files but commented
out, so a board offers nothing it isn't set up for. The command turns them
on in `config/menus/` (the files `config new` wrote, named after your
board). By hand:

- **The login menu** (`…-login.hjson`): uncomment the **bluesky login**
  option on the login matrix:

  ```hjson
  {
      text: bluesky login
      data: atproto
  }
  ```

- **The main menu** (`…-main.hjson`): one commented out block holds four
  commands. Uncomment it to get them:
  - `AT`: a member's own Bluesky settings (linking an account);
  - `BA`: the **board account** screen, for sysops (§7);
  - `HP`: **hub presence**, where members choose whether the hub shows
    them;
  - `HS`: the **hub's space** as a door: who is around on the hub, and its
    chat; with places on the hub, its world as a MUD (`/look`, `/go`,
    `/approach` and so on).

  The stock main menu art doesn't name them, so the main menu's prompt
  gains a hint line, "HS who's on  HP show me  AT Bluesky", placed over the
  prompt by configuration (the theme's art is unchanged); `config hub`
  turns it on with the commands, in menu files from the current fork.

### 6.3 Describe the board

What the directory shows about your board comes from its listing, which
you write in `config/config.hjson`:

```hjson
atProto: {
    publishing: {
        listing: {
            description: "Door games and ANSI art since 1994"
            tags: [ "doors", "ansi" ]
            howToJoin: "Log in with Bluesky and apply"
            //  the most mature content anything on the board may have
            rating: general
            //  for a board that isn't always up: the hub shows these
            //  while you're off
            hours: {
                timezone: "America/Los_Angeles"
                weekly: [ { days: [ "fri", "sat" ], from: "19:00", to: "23:00" } ]
                note: "Weekend evenings"
            }
        }
    }
}
```

The rating must be one the hub lists, or the board isn't listed; on the
public hub that's `general`. The board's name is its `general.boardName`.

Give the board rules, if it has none:
[board-rules.txt](../templates/board-rules.txt) is a text to fill in and show
to new users ([policies.md](policies.md)).

### 6.4 Start the board

Start the board and its agent, for good (they come back after a restart):

```sh
docker compose up -d
docker compose logs agent     # "login to server success", two proxies started
```

Check the board's log (`/srv/coolbbs/logs/enigma-bbs.log`, one JSON line per
event) for warnings about the config or the token file. (Without Docker:
start the board as ENiGMA½'s docs say, with its web server on 8080 and
WebSocket on 8810, on this machine only, and the agent as in §5.)

Then open `https://coolbbs.hub.example`: your board's page, marked online.
Press **Connect in your browser**, choose **bluesky login**, enter your
handle and approve in the browser. As `rootDid`, you become user #1, the
sysop. Fill in the application that follows.

## 7. The board's own account

Your board's listing, status and announcements are published from its own
Bluesky account (§2): this is how the hub's directory learns about it. Two
steps tie it in:

1. **Tell the hub which account it is,** on **Your systems** ("Your BBS's
   Bluesky account"), if you didn't when registering.
2. **Connect it to the board.** Logged in as the sysop, open **BA** from
   the main menu, enter the board account's handle and press ENTER, then
   approve in a browser (with the link, or the QR code shown at the bottom
   right, from a phone). Sign in to Bluesky **as the board's account** when
   you approve, not your own.

The board asks only for what it needs: to write its Cyberspace records
(its listing, status, art, live objects and rooms), to post, and to upload
files. Bluesky's approval screen shows the first as one permission,
**"Publish this BBS to Cyberspace hubs"**: the framework's permission set,
`nexus.cyberspace.authBoard`. The set gains new kinds of Cyberspace record
as the framework grows, and the board may use them without asking you
again; each one added is named in the board software's release notes. Once connected it
publishes its listing straight away, and again whenever the config
changes. Your board's row on **Your systems** then shows **listed**; if it
says "not listed yet", the listing doesn't name the board's hub address
yet (check `overrideUrlPrefix`), or the hub hasn't seen it yet (it can take
a few minutes).

From **BA** you can also post an announcement, publish the listing at once,
turn the splash screen on or off, or disconnect the account. The same
things are at the shell, with the board running or not:
`./oputil.js atproto board`, `publish`, `status`, `post`, `splash on|off`
(with the Compose file: `docker compose exec bbs ./oputil.js atproto
board`, in `/srv/coolbbs`).

**Optionally, a handle under the hub,** such as `@coolbbs.hub.example`,
which shows people the account really is the board at that address: see
[A BBS's AT Account and Hub Handle](bbs_account.md) §4.3.

> **If the board asks to be connected again:** a board connected before
> 5 December 2026 was approved for the draft record names
> (`nexus.cyberspace.dev.*`), and **BA** and `./oputil.js atproto board`
> say its account must be connected again for the final ones. Before you
> do, delete its draft records with `./oputil.js atproto drop-drafts`
> (`--dry-run` first counts them), which only the old approval can do.
> Connecting again keeps everything else.

### 7.1 Its splash screen and emblem

With the account connected, the board offers the hub its login screen as a
**splash**, the picture the hub shows for it in the directory and on its
page, and, if you set `atProto.publishing.emblem.art`, a small **emblem**
for the hub's map. Connecting turns the splash on, and the screen says
so; **splash** on **BA** (or `./oputil.js atproto splash off`) turns it
off, and the hub stops showing it within minutes (and deletes its copy
within the hour). **Only offer art that is yours to share.** ENiGMA½'s
stock theme's art belongs to its artists: if your login screen is still
the stock one, turn the splash off until you have art of your own. (The
framework's own free theme, and the board asking again whenever your art
changes, are planned.) See [Where your art lives](../user/where_your_art_lives.md).

The hub shows boards' own art only once its admins have allowed it for
them: ask for **its art on the hub** on **Your systems** (§4.1). On the
public hub this waits for its terms to cover art. Until then it shows a
splash of its own choosing.

### 7.2 A page theme for your board

Your board's own pages on the hub (at `yourboard.hub-domain`) can show its
visitors a page theme of your choosing: its colours, fonts and how art is
drawn. Make one on the hub at **Your profile → Page theme → Make your own
theme**, or pick one someone shared, then choose it under **Page theme for
your systems** on **Your systems** (`/bbs`). Visitors who chose a theme of
their own keep theirs. If the hub's admins stop a shared theme, it's no
longer offered.

### 7.3 A gallery for your models

The hub's **Art** page shows the 3D models your board publishes. To show
them in your own order, under your own headings and with your own titles,
give the board a **gallery**: a `gallery.hjson` file in the folder that
holds your models (folders below it may have their own, included from
it). The format, with a blank template and a worked example, is in the
framework's `docs/templates/gallery.hjson` and
`docs/templates/gallery-example/`; a model's entry names its file by its
path from the gallery's folder.

Then name the top file in the board's settings, from the board's folder
or as a full path:

```hjson
atProto: {
    publishing: {
        gallery: config/models/gallery.hjson
    }
}
```

The board publishes the gallery's files the next time it publishes (on
start, and again whenever it refreshes its records). Only files in that folder are sent; an
include outside it, or a file over 256 KB, is left out. Models the
gallery doesn't list still show, after the rest under "More". Hubs older
than leaf 1.2 ignore the gallery.

### 7.4 Voices for your members

Where the hub speaks typed lines aloud, your members can speak theirs in a
voice your board offers. A voice is a Kokoro voice file (510 rows of 256
numbers, always 522,240 bytes; `.kokoro` by custom). Name each in the
board's settings, as a path from the board's folder or a full one, or with
a name and a credit:

```hjson
atProto: {
    publishing: {
        voices: [
            config/voices/neon-cat.kokoro
            {
                path: config/voices/deep-hum.kokoro
                title: Deep hum
                credit: { text: "By Ana", url: "https://example.org/ana", licence: "CC0-1.0" }
            }
        ]
    }
}
```

At most 50. A file that isn't a voice (the wrong size, or numbers out of
range) is left out, and the board's log says why. Without a title, a voice
is named from its file ("Neon cat"). Members who confirmed your board at
the hub see them on their profile under **Your own**. Everyone who hears
a member fetches the voice from the hub, so offer only voices you may
share, and none made to sound like a real person; the hub's admin may
stop one. Hubs older than leaf 1.3 ignore voices.

## 8. Your members and the hub

- **Logging in.** Members choose **bluesky login** and approve in a
  browser, or press **Connect in your browser** on the board's page, which
  signs them in on the web. Over SSH, after a Bluesky login, they're
  offered the SSH key they connected with, so next time they can skip the
  browser.
- **Being shown on the hub** is each member's choice, off until they turn
  it on with **HP**. You can keep anyone off the hub, whatever they choose:
  `./oputil.js user hub USERNAME withhold` (`allow` undoes it). The board
  tells the hub only which members who chose it are on, by their Bluesky
  ID and user name here; nothing is published.
- **The hub's space** (**HS**) shows who is around on all the hub's boards,
  and its chat. Members who confirmed your board at the hub can talk
  there. The hub's admin moderates it, and members can mute and report
  people from inside it. If the hub has places, the door is its world as
  a MUD: members walk between places, talk in the one they're in, and
  join the hub's channels; that needs a board image from 2026-11-29 or
  later. [The common space](../user/the_common_space.md) is the guide to
  give your members.

## 9. Keeping it running

- **Updating** the board: in `/srv/coolbbs`, `docker compose pull` (or
  build a new image, if you build your own, §3), then `docker compose up
  -d`, which replaces the board's container with one from the new image.
  Your config, database and logs stay in their folders.
- **Back up** `/srv/coolbbs/config` and `/srv/coolbbs/db`. They hold the
  board's signing key (`config/security/atproto_oauth_key.json`), the hub
  token, and the members' sessions: keep them private.
- **A new token:** press **New token** on **Your systems**, put the new
  agent config in place of the old one, run `config hub` again with it
  (§6), and restart the agent and the board.
- **Status for monitors:** `https://hub.example/status.json?bbs=coolbbs`
  answers 200 while the board is connected and 503 when it isn't, for an
  uptime monitor to watch.
- **Limits:** the hub limits each board's traffic (1 MB a second each way
  on the public hub), plenty for terminals.

## 10. If something doesn't work

| Symptom | Likely cause |
|---|---|
| The agent logs a certificate error | The machine's clock is wrong, or its certificate authorities are out of date (`ca-certificates`) |
| The agent logs "token" or login failures | The token in the agent config is old (a new one was made), or the board was suspended (**Your systems** says why) |
| The agent is connected, but the board's page says offline | The board isn't running, or not on the ports in the agent config |
| **bluesky login** says to use a secure connection | `loginServers.webSocket.proxied` isn't `true` |
| Approving in the browser ends on an error page | `overrideUrlPrefix` isn't the board's hub address, or `clientMode` isn't `public` |
| Your first Bluesky login is refused (the log says "Only atProto.login.rootDid may become the first user") | `rootDid` isn't your DID, or you approved as another account |
| The board is "not listed yet" | The board account isn't connected (§7), the listing doesn't name the hub address, or its rating isn't one the hub lists |
| Members don't appear on the hub | They haven't turned it on (**HP**), the token file isn't read (see the board's log), or the hub has no common space |

## 11. Leaving the hub

On **Your systems**, type the board's name and press **Remove**. The tunnel
stops, the hub stops answering for its handle, and its listing leaves the
directory. The name is held for 90 days, so nobody else takes it straight
away; the hub's admin can free it sooner. Stop and remove the agent
yourself.

The board keeps its own Bluesky account and everything published from it.
If it moves to another hub or its own address, change `overrideUrlPrefix`
and the hub settings; with `atProto.publishing.triggers.moved` on, the
board posts its new address for its followers.

A suspended board can't be removed, given a new token or a new account by
its sysop: ask the hub's admin, at the address the page gives.
