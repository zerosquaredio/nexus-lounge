# hubctl: the command reference

`hubctl` is the hub's admin command line. On the hub's server, run it with
`sudo`:

```sh
sudo hubctl COMMAND [ARGUMENTS] [--OPTIONS]
sudo hubctl help        # the short list, as below
```

It is a wrapper (`hub/control/hubctl.sh`, installed as `/usr/local/bin/hubctl`)
that runs the hub's own CLI (`hub/control/src/cli.ts`) as the `hub` user,
with the hub's settings (`/srv/hub/hub.json`) and secrets. What you do is
kept in the moderation log under your own login (`hubctl:<you>`).

This page lists every command. [running_a_hub.md](running_a_hub.md) says
when you would use them; the short list is `hubctl help`. A test keeps the
two in step: a command added to `hubctl help` and not here fails it.

## Conventions

- **Who:** a DID (`did:plc:…`), or an `@handle` where a command says so
  (it is looked up then, and kept as the DID). `user@bbs` is a BBS member
  without an AT account; `*@bbs` is all of that BBS's members without one.
- **Hashes:** a file, program or type is named by its SHA-256, or by its
  first 12 or more digits, as the gallery, reports and logs show them.
- **Times:** `--for 30m`, `12h`, `7d` (up to four digits, then `m`, `h` or
  `d`), or `forever`.
- **Text options** (`--reason`, `--note`, `--outcome`) take one quoted
  argument: `--reason "spam in the garden"`. A reason given to a block or a
  suspension is shown to the one it is about.
- **When it takes effect:** most commands change the database, which the
  running hub reads again every few seconds (moderation) or half a minute
  (art, compute). Those that ask the running hub to act (moving someone,
  boards' rooms, a mob sent home) say so, and the hub's log
  (`journalctl -u hub-control`) says whether it did. A change to `hub.json`
  itself needs a restart (`sudo systemctl restart hub-control`).
- **Errors** print one line and exit 1.
- **The admin page** (`admins.page`) does the approving, rejecting,
  refusing and closing of what waits from a browser, with the same code
  as these commands. It also suspends and resumes boards, and adds and
  lifts blocks: `space block`, `directory hide`, `asset block` and `asset
  refuse`. Its Log page shows what `space log` and `usage` do. Its changes
  show in `hubctl space log` as `web:` and the admin's DID ([running_a_hub.md](running_a_hub.md) §1). `directory hide`
  and `unhide` are logged there now too, from either.

## BBSes

| Command | What it does |
|---|---|
| `hubctl add NAME --sysop DID [--did BBS_DID] [--out FILE]` | Register a BBS. Prints its token once (keep it: it isn't shown again) and writes its agent config to `FILE`, or prints it. `--did` is the BBS's own AT account, if it has one. |
| `hubctl add NAME --sysop DID --kind mud [--portal NAME] [--mud-port PORT] [--local-ip IP] [--out FILE]` | Register a MUD as a system of its own ([build_headed_leaves.md](../development/build_headed_leaves.md)): its entrance on the map, with one portal (`main` unless named), and its agent config with that one MUD route, to its MUD (or a relay to it) at IP:PORT, 127.0.0.1:4000 unless given. The port is kept for its later configs. It needs `mudClients.enabled`: players reach it through the MUD gate and the web terminal. |
| `hubctl list` | All systems (BBSes and MUDs), with their kind, state and whether each is connected. |
| `hubctl show NAME` | One system in full; for a MUD, its entrance and portal. With `signOn.enabled`, also whether this hub allows it sign-on from the hub and whether it takes it ([running_a_hub.md](running_a_hub.md) §3). |
| `hubctl suspend NAME [--reason TEXT]` | Probation: its tunnel is cut within a minute and new ones refused, until resumed. Its sysop sees the reason. |
| `hubctl resume NAME` | Lift a suspension. |
| `hubctl rotate-token NAME [--out FILE] [--mud-port PORT] [--local-ip IP]` | A new token (the old one stops working at once) and a new agent config; for a MUD, its one MUD route. |
| `hubctl set-did NAME DID\|clear` | Set or clear the BBS's own AT account, for its handle. |
| `hubctl remove NAME` | Delete everything of it. Its name is held for 90 days so nobody else takes it at once. |
| `hubctl release NAME` | Free a removed BBS's name early. |

```sh
sudo hubctl add coolbbs --sysop did:plc:abc… --out /tmp/coolbbs-agent.toml
sudo hubctl suspend coolbbs --reason "Spam from its members; write to abuse@"
```

## Applications

When `registration.approval` is on, sysops apply on the hub's site.

| Command | What it does |
|---|---|
| `hubctl applications [--all]` | Applications waiting, oldest first. `--all`: rejected ones too. |
| `hubctl approve NAME` | Register it; its sysop gets the agent config on the site. |
| `hubctl reject NAME [--reason TEXT]` | Turn it down; the sysop sees the reason for 30 days. |
| `hubctl ban DID [--reason TEXT]` | For good: remove every BBS the DID runs (or is), and refuse it registering another, as sysop or as BBS account. Also on the admin page's people page, which asks first and names what it removes. |
| `hubctl unban DID` | Take it off the ban list (its BBSes stay removed). Also on the admin page. |
| `hubctl bans` | The DIDs banned. |

## Generated configs

Each prints a file for the tunnel server, the edge or a BBS's agent; the
deploy script (`scripts/deploy.sh configs`) uses them.

| Command | What it does |
|---|---|
| `hubctl agent-config NAME --token TOKEN [--web-port N] [--ws-port N]` | A BBS's tunnel agent config. |
| `hubctl frps-config` | The tunnel server's config. |
| `hubctl caddyfile` | The edge's (Caddy's) config. |
| `hubctl chat-command [--binary PATH]` | How to start the chat server (freeq); it needs `HUB_CHAT_SECRET` set, as the control plane does. |
| `hubctl web-terminal-digest` | The fingerprint of `webTerminal.root`, to pin it in `hub.json`. |

## The directory

| Command | What it does |
|---|---|
| `hubctl directory list` | Every listing the hub holds, and whose BBS it is. |
| `hubctl directory hide DID [--reason TEXT]` | Keep an account's listing out of the directory. |
| `hubctl directory unhide DID` | Show it again. |
| `hubctl directory hidden` | The accounts hidden. |
| `hubctl directory sweep` | Fetch every listing now (the hub also does this daily). |

## The hub's own AT account

The hub publishes the status it observes from its own account.

| Command | What it does |
|---|---|
| `hubctl hub-account connect HANDLE` | Prints a link to approve in a browser, then waits for the browser to come back (to the hub's site on an https:// address, else to 127.0.0.1). |
| `hubctl hub-account show` | The account connected: its handle, its DID, and when. |
| `hubctl hub-account disconnect` | Give the session back and forget the account. |
| `hubctl observed` | Each BBS: what the hub sees, and what it published. |
| `hubctl observed drop-drafts [--dry-run]` | At the switch to the final record names: delete the hub account's records under the draft names, so each BBS is published again under the final ones. Only once `directory.nsidPrefix` is `nexus.cyberspace`, before the hub account is connected again. `--dry-run` counts them. |

## DMs to the admins

Set up with `notices.dmTo` in `hub.json` (and the hub account connected
again, for its chat permission).

| Command | What it does |
|---|---|
| `hubctl notices` | Whether DMs are on, to whom, the chat permission asked for and granted, and how many items are untold. |
| `hubctl notices test` | Send each admin a test DM now. |

## Art

Takes effect within half a minute.

| Command | What it does |
|---|---|
| `hubctl assets` | The art on the hub: the hub's library, what it took from BBSes and whose it is, people's pictures on the map, and what is blocked. |
| `hubctl asset block SHA256 [--reason TEXT]` | Stop showing and serving a file, and the piece it belongs to, anywhere on the hub, and refuse it if offered again. |
| `hubctl asset unblock SHA256` | Lift that. |
| `hubctl asset refuse DID [--reason TEXT]` | Take no art from that account at all, and let go of what was taken (a BBS's splash, emblem and art; a person's picture on the map). |
| `hubctl asset accept DID` | Take its art again. |
| `hubctl files [NAME]` | Boards' files the hub keeps from their manifests: how many and how much each, and what it won't keep and why. |

## The hub's looks

Everything in the world is drawn from a slot (`door`, `portal`, `board`,
`person`, `floor` and the rest; `hubctl looks` lists them). The hub's own
look for a slot goes over the built-in shape, and boards' looks go over the
hub's in their own rooms. Takes effect within seconds. Starter models are
in `hub/looks/` (made by `hub/control/test/starter_looks.ts`).

| Command | What it does |
|---|---|
| `hubctl looks` | Every slot and what fills it here, and the looks offered to people. |
| `hubctl look set SLOT FILE [--name TEXT]` | The hub's own look for a slot: a `.glb` model, or for `floor` and `wall` a PNG or JPEG, for `sound` an Ogg file. Checked as boards' files are, under the same size limits (`assets.boardFiles.maxBytes`). |
| `hubctl look clear SLOT` | Back to the built-in shape. |
| `hubctl look offer FILE --title TEXT --credit TEXT --licence ID [--url URL] [--licence-url URL]` | A look (a `.glb`) people may choose for themselves on `/me`, with whose it is and its licence (any words: a model's own terms, say, as "free, non-commercial"), shown beside it there and carried with it in the world. At most 24. |
| `hubctl look withdraw SHA256` | Take an offered look back; its first 12 digits do. |
| `hubctl look import FILE` | People's figures from a list, `{ "figures": [ { "file", "title", "icon", "credit": { "text", "licence", "url", "licenceUrl" } } ] }` (as `looks/figures/figures.json`), the files beside `FILE`: each offered that isn't yet, and its credit and picture for the map set where they're given (on those offered already too). |
| `hubctl look icon SLOT [FILE]`, `hubctl look icon --offered SHA256 [FILE]` | A look's picture for the 2D map (a PNG or JPEG, checked as a `map` picture), drawn there in place of a shape: the hub's own look for a slot, or one offered (its first 12 digits do). Without `FILE`, taken away. |
| `hubctl library` | The hub's library of named looks (build_looks_content.md decisions 4 and 11): each name, what it suits, and its numbered variants, with which is the default, whether each is reviewed, proposed or withdrawn, its size, credit and licence. |
| `hubctl library add NAME FILE --words TEXT --credit TEXT --licence ID` | A variant added to `NAME` (made, the first time, with `--suits`: decoration, seat, sign, light, tool, floor, wall, room; and `--about`), reviewed, as the admin adds it. Also `--url`, `--licence-url`, `--colour #rrggbb` (its colour on the map), `--tags`, and for a floor's or a wall's picture `--metres M` (how much of the floor or wall one copy covers as it repeats; 1 where it isn't said); for a model `--height M` (how tall it's drawn, 0.1 to 10 metres, whatever its file says: a figure, a mob, an object; things keep the size their builders give them); `--level` (3d, 3d-low, or map for a picture; its kind's where it isn't said) and `--made` (hand or checked). A `.glb` is checked by the model checker; for floors and walls, a PNG or JPEG. |
| `hubctl library import FILE` | Many at once from a list, `{ "names": [ { "name", "about", "suits", "variants": [ { "file", "words", "colour", "metres", "level", "made", "credit": { "text", "licence", "url" } } ] } ] }`, the files beside `FILE`; a credit's text at most 3,000 characters, so that a model made from many people's work names each of them; a variant with the same words there already is kept, with its file put right where it changed (the hub's own variants only, never a builder's upload; its number and words kept, so what uses it follows), its credit set as the list says now (say there what was changed, where the licence asks), and its picture for the map set where the list's `icon` names one (a PNG or JPEG beside `FILE`). |
| `hubctl library height NAME N M\|none` | How tall a library model is drawn, in metres; `none`, as its file is. A list given to `library import` sets it too, with each model variant's `height` (metres), changed on each import. |
| `hubctl library icon NAME N [FILE]` | A variant's picture for the 2D map; without `FILE`, taken away. |
| `hubctl library low NAME N [FILE]` | A model's lighter version made by hand, drawn at Low detail instead of the hub's own copy; without `FILE`, the hub's copy again. A list given to `library import` sets it too, with a variant's `"low"`. Put a changed model in and its lighter version goes, so give both. |
| `hubctl library review\|default\|withdraw\|restore NAME N` | A variant offered, made the name's default, withdrawn (kept, and still found by number, for what uses it; not offered), or offered again. |

## Galleries

A gallery is a `gallery.hjson` file listing models in the order they're shown, under headings, with whose each is and how each is shown; galleries include one another, so a library can have one top file and one in each category's folder ([build_galleries.md](../development/build_galleries.md)). Start from the template, [docs/templates/gallery.hjson](../templates/gallery.hjson), or the worked example beside it. The hub keeps each gallery it imports, and its choosing pages follow them: `/me/deck` and `/me/look` show what a gallery lists for decks and looks in its order, under its headings, each entry set up and shown on the stage as it says.

| Command | What it does |
|---|---|
| `hubctl gallery check FILE` | Reads a gallery and the galleries it includes, and lists its headings and models in order, each with what it's for and its file. Says what it left out and why (a path outside the gallery's folder, a value out of range, a field it doesn't know, a value that ran on past its end because it wasn't quoted). Changes nothing: use it before an import. |
| `hubctl gallery import FILE [--name NAME]` | Adds the gallery's models to the library, and keeps the gallery under `NAME` (else its title, in lower case with dashes). A model `for: look` is offered to people (as `look import` does); the rest become library variants, under the entry's `name`, else a deck's name by its kind and place in the gallery (`cyberdeck - hovering 1` is the first hovering deck, so the gallery's order is the decks' order and default), else its `id` or title. Models there already are kept, their file put right where it changed, their credit, height and picture set as the gallery says now (as `library import` does). Run it again after editing the gallery. |
| `hubctl galleries` | The galleries the hub keeps, with how many models each and when each was imported. |
| `hubctl gallery remove NAME` | Forgets a kept gallery. Its models stay in the library and offered; withdraw them there. |
| `hubctl gallery convert FILE [--title TEXT]` | Writes a `library.json` or `figures.json` (today's lists, for `library import` and `look import`) as a gallery, printed: save it as `gallery.hjson` beside `FILE`, its paths being as they were. Each library name becomes a heading with its variants under it, each keeping its library `name`, so importing the gallery finds them there already; each figure becomes a look to wear. Pictures for floors and walls aren't in galleries yet and are left as comments. |

## Spoken lines (voice)

What people's browsers write down speech with ([voice_server.md](voice_server.md) §8). Offered as soon as installed; no restart.

| Command | What it does |
|---|---|
| `hubctl voice` | Which Whisper models are installed in the hub's voice folder (beside the registry), and how many files each is missing. |
| `hubctl voice install [MODEL...] [--from DIR]` | ONNX Runtime's WebAssembly and the models named (`tiny`, about 40 MB, and `base`, about 80 MB; `tiny` if none is named), each checked against the hash recorded in `src/voice_words.ts` and refused if it differs. Copied from `DIR` (laid out as the voice folder: `engine/…`, `models/whisper-tiny/…`) or fetched from where each is recorded (jsDelivr, Hugging Face, at fixed versions). Files already there and right are kept. |
| `hubctl voice install kokoro [VOICE...] [--from DIR]` | Typed lines spoken (build_voice.md §2e): the same engine, eSpeak NG's phonemizer (1.3 MB, GPL 3, served as its own file: `vendor/phonemizer/`), Kokoro-82M at 8 bits (92 MB) and the voices named, half a megabyte each (`af_heart af_bella am_michael am_fenrir bf_emma bm_george` if none is named), each checked as above. Once installed, the hub sends each line typed in a place to the browsers of those there, who hear it spoken while their voice is on. |
| `hubctl voice voices` | Kokoro's 28 English voices (American and British, women's and men's), and which are installed. |
| `hubctl voice files` | The voice files people chose to speak in (build_voice.md §2e, decision 4.4): a Kokoro voice from their node (a `.kokoro` file) or one a board they confirmed offers, each by its hash, with its name, where it's from, who chose it first and when, and whether it's stopped. |
| `hubctl voice stop SHA256` / `voice allow SHA256` | Stop a voice file being used, or let it be used again. Stopped, it isn't served, isn't offered on `/me`, and those who chose it speak in a voice the hub picks. For a voice made to sound like a real person, or one its maker may not share. |

## What boards may run (live objects)

Takes effect within half a minute; these settings sit over `hub.json`'s
`compute` settings, which stay the base.

| Command | What it does |
|---|---|
| `hubctl compute` | Each board's settings for live objects, and the programs and types approved, saying which come from `hub.json`. |
| `hubctl compute board NAME [--objects on\|off] [--types none\|approve\|free] [--note TEXT]` | Whether the hub takes `NAME`'s live objects, and whether they may use value types of its own (`approve`: each type approved below). |
| `hubctl compute board NAME --reset` | Back to what `hub.json` says. |
| `hubctl compute waiting` | Programs and types boards' objects name that wait for you, by board. |
| `hubctl compute approve program\|type SHA256 [--note TEXT]` | Approve one. Check a program's source first (`program check`). |
| `hubctl compute unapprove program\|type SHA256` | Take an approval back. |
| `hubctl programs` | The programs BBSes' objects name: each by its module's hash, whether it is vetted, and whether its source has been checked. |
| `hubctl program check SHA256 [--bbs NAME]` | Build the program's source as its manifest says and see whether it gives the same module; the object's page then says so. A program not vetted yet isn't on the hub: give the BBS whose object names it (as the hub's log does), and its source is fetched to be checked, not kept or run. |

```sh
sudo hubctl compute waiting
sudo hubctl program check 41340577f7a7 --bbs coolbbs
sudo hubctl compute approve program 41340577f7a7 --note "weather, source checked"
```

## Boards' requests

A sysop asks on the hub's site (**Your systems**) for what `hub.json` grants
boards: rooms (each approved, open at once, or open while offline), live
objects, object types of their own, sign-on, art, and MUD clients. What you approve is a
grant, kept beside `hub.json` (which stays the default and is changed only
there), and takes effect within half a minute; a grant can be taken back.
The admin page does the same ([build_access_requests.md](../development/build_access_requests.md)).

| Command | What it does |
|---|---|
| `hubctl requests [--all]` | Requests waiting, oldest first, with the sysop, the board's age on the hub and its note (`--all`: every one, with how each was decided). Mobs' requests to visit a place are among them ("coolbbs's mob dog asks to visit garden"), those into boards' rooms too, which their sysops decide on the site. |
| `hubctl requests approve ID` | Grant it: the board has it within half a minute. |
| `hubctl requests decline ID [--reason TEXT]` | Its sysop sees the reason on the site, and may ask for that again after 7 days. |
| `hubctl requests invite ID` | Let a declined board ask again now. |
| `hubctl grants [BOARD]` | What boards, and their mobs, were granted on request, by grant number. |
| `hubctl grants revoke ID` | Take a grant back: the board loses it within half a minute. |

```sh
sudo hubctl requests
sudo hubctl requests approve 4
sudo hubctl requests decline 5 --reason "publish a listing first"
```

## Resource nodes

Headless leaves that serve their owner's files to the hub, shown to the
owner alone ([build_resource_nodes.md](../development/build_resource_nodes.md)).
Off until `nodes.enabled` is true in `hub.json`. People ask for one on
their profile (`/me`); with `nodes.approval` on (the default), it waits
for an admin, who approves or rejects it with `hubctl approve` and
`hubctl reject`, as a BBS's application, or on the admin page. `suspend`,
`resume`, `rotate-token` and `remove` take a node's name as they take a
BBS's; a ban removes a DID's nodes with its BBSes.

| Command | What it does |
|---|---|
| `hubctl node add NAME --owner DID [--out FILE] [--local-port N]` | Register a node for its owner, without approval or the account-age check; prints its token once, and writes its agent config to FILE (or prints it). |
| `hubctl node list` | Every node, with its state, whether it's connected, and its owner. |
| `hubctl node applications [--all]` | Nodes asked for and waiting (`--all`: rejected ones too). |
| `hubctl node shared [NAME]` | What nodes share with others: each file's hash, whether it's shown, blocked or held back, its node and path. What a node keeps to its owner isn't listed. |
| `hubctl node hold NAME [PATH] [--reason TEXT]` | Keep a folder or a file of its from everyone but its owner, who sees why on **Your node**. With no `PATH`, all of it: the node is on **probation**. At once; also on the admin page's systems page. To refuse one file from every node, `asset block` it. |
| `hubctl node release NAME [PATH]` | Let others have it again. |
| `hubctl node holds [NAME]` | What is held back, since when and why. |
| `hubctl node agent-config NAME --token TOKEN [--local-port N]` | A node's agent config again, for a token you have. |
| `hubctl node limits [image=KB] [text=KB] [ansi=KB] [model=KB] [audio=KB]` | The most of each kind of file the hub opens from nodes, their owners' accounts included; with none given, shows them. Also on the admin page's systems page; both are logged. Nodes are told at their next reading, within a few minutes, and fetch nothing larger from those accounts. |

## MUD clients

Players' keys for the hub's MUD gate, where MUD clients (Mudlet, TinTin++)
connect over TLS to a board's MUD ([build_mud_clients.md](../development/build_mud_clients.md)).
A player makes their key on the hub's site, beside the MUD's portal; the
gate checks at every connection that they may still go through it.

| Command | What it does |
|---|---|
| `hubctl mud keys [BOARD]` | The keys people made, by number, with who, for which MUD, and when made and last used. |
| `hubctl mud revoke ID` | Take a key back (logged): the gate closes anything connected with it within a minute. |
| `hubctl mud proxy BOARD PORTAL PORT [--local-ip IP]` | The lines a board adds to its agent's config to take MUD clients through PORTAL, its MUD (or a relay to it) listening at IP:PORT, 127.0.0.1 by default. |
| `hubctl mud entrance NAME [--title TEXT] [--description TEXT]` | A MUD's entrance on the map: set its title and description (logged), or with neither, show them. Its sysop sets them on "Your systems" too. The map shows a change within a minute. |

```sh
sudo hubctl mud keys test2
sudo hubctl mud proxy test2 awakemud 18820
```

## Abuse reports

From the report form on the hub's site, by anyone.

| Command | What it does |
|---|---|
| `hubctl abuse reports [--all]` | Open reports. `--all`: closed ones too. |
| `hubctl abuse report ID` | One report in full. |
| `hubctl abuse close ID [--outcome TEXT]` | Done with it: what it said, and how to reply, are deleted; what it was about and the outcome stay. |

## Usage

| Command | What it does |
|---|---|
| `hubctl usage [--days N] [--json]` | Each day: BBSes, people, the common space's peaks, reports and blocks; and each BBS's time connected and traffic. Totals only, no DIDs; counted while the control plane runs. |

## The common space: moderation

Takes effect within seconds. The commands use the words Resonite's own
servers use (`kick`, `ban`, `silence`, `respawn`, `users`), so people
who know one know the other; the older names (`block`, `unblock`,
`blocks`, `--room`) still work. (`hubctl ban`, without `space`, is
another thing: it bans a sysop's BBSes from the hub.) The same words,
typed in the world, are
in [the common space's commands](../user/the_common_space.md#commands).

`WHO` is a DID, or an `@handle` that has signed in to the hub; for `ban`
and `unban` also `user@bbs` (a BBS member without an AT account) or
`*@bbs` (all of that BBS's).

| Command | What it does |
|---|---|
| `hubctl space users` | Who is in the common space now, and where (as the running hub last wrote it, every few seconds). |
| `hubctl space kick WHO` | Send them to the entryway. They are told a moderator moved them. |
| `hubctl space ban WHO [--chat] [--for 30m\|12h\|7d] [--reason TEXT]` | Keep them out of the whole common space (every place, the boards' rooms in it, its chat and voice), or with `--chat` only its chat; for good unless `--for`. They are told it was the hub's admin, and why. |
| `hubctl space unban WHO\|ID` | Lift their bans (or one, by its ID from `space bans`). |
| `hubctl space bans [--all]` | Bans in force, and whose sound is off on the hub. `--all`: lifted and ended ones too. |
| `hubctl space silence WHO [--soft] [--for 1h\|1d\|7d] [--reason TEXT]` | Turn their sound off on the whole hub, for good unless `--for`: they still hear, type and read. `--soft`: they **start silenced** in each place instead, where its owners or moderators may let them be heard (Resonite's mute ban). |
| `hubctl space unsilence WHO` | Their sound back on (a soft one too). |
| `hubctl space role WHO spectator [--for 1h\|1d\|7d] [--reason TEXT]` | A **spectator** on the whole hub (Resonite's role): they may look and play, not build or draft. `space role WHO guest` lifts it. |
| `hubctl space respawn WHO` | Put them back where one comes in, in the place they're in (for someone stuck). |
| `hubctl space move DID [PLACE] [--near WHAT]` | Move someone in the world: to `PLACE` (a place's id), or by `WHAT` in theirs (`exit:north`, `person:did:…`, `leaf:coolbbs`, …). They are told a moderator moved them. |
| `hubctl space reports [--all]` | Open reports about people in the space, and where each was made. `--all`: closed ones too. |
| `hubctl space report ID` | One report, with what was said in the room, where it was made, and (in a board's room) that its sysop sees it too, though not who made it (nor one about the sysop). |
| `hubctl space close ID [--outcome TEXT]` | Done with it: what was said is let go; the outcome is kept, and a board's sysop sees it. |
| `hubctl space log [--limit N]` | What was done (blocks, moves, reports, rooms approved, sysops' acts in their rooms, …), latest last, with who did it. |
| `hubctl space mobs` | The mobs: where each is, its keeper and its host. |
| `hubctl space send-home MOB` | Send a mob home (`MOB` as `BOARD/RKEY`, from `space mobs`). |

```sh
sudo hubctl space ban @someone.bsky.social --for 7d --reason "harassment in #trade"
sudo hubctl space close 12 --outcome "banned for a week"
```

The hub's admins can also send someone to the entryway, ban and unban
them from the map or chat, by clicking them, or by typing `/kick`,
`/ban`, `/unban`, `/silence`, `/unsilence` or `/respawn` and a name in the
chat or a board's door; those are in the same log.

## Boards' rooms

Which boards may add rooms is `space.boardPlaces` in `hub.json`
([running_a_hub.md](running_a_hub.md), "Boards' rooms"). A room waiting or
suspended is open to the hub's admins alone, so you can go in and look
round first. Each command asks the running hub, which says in its log
whether it did.

| Command | What it does |
|---|---|
| `hubctl world rooms` | Every board's rooms, each with its say-so (`waiting`, `open`, `refused`, `suspended`), its door and exits. |
| `hubctl world approve ROOM` | Open a waiting room to everyone (`ROOM` as `BOARD.ID`, from `world rooms`). |
| `hubctl world refuse ROOM` | Don't show it, until the board changes it. |
| `hubctl world suspend ROOM` | Shut a room that breaks the hub's rules: admins alone may go in; those inside go out by the board's door. |
| `hubctl world restore ROOM` | Open a suspended room again. |
| `hubctl world door BOARD PLACE` | Put a board's door in another of the hub's places (`entry`: back to the entryway). |

```sh
sudo hubctl world rooms
sudo hubctl world approve test2.reading
```

### The hub's places, and what's placed in them

The hub's own places are kept in its **world store**, in the registry's
database, each change kept as a version. The first time a hub starts with
the store, it takes `space.places` from `hub.json` into it; from then on
the store is what the hub uses, and `space.places` can come out of
`hub.json` (the hub's log says so while they differ). Change places with
`world export` and `world import`, in the same shape `space.places` had;
the hub takes changed places up when it restarts. Boards' doors, MUDs'
entrances, boards' objects and mobs are each kept there as an
**instance** with an id of its own.

| Command | What it does |
|---|---|
| `hubctl world places` | The hub's places, in order; the first is the entryway. |
| `hubctl world export [FILE]` | The places as JSON, to `FILE` or the screen. |
| `hubctl world import FILE` | Make `FILE`'s places the hub's, checked as `hub.json`'s were; says which were added, changed or removed, each kept as a version. |
| `hubctl world apply FILE` | Build as the hub from `FILE`'s list of edits, `{ "edits": [ ... ] }`: each an edit as the map sends it (build_building.md §8.7), with `"in"` the place it's made in (else the last one's), and a thing named by its title where an edit wants its id. Says what each did; stops at the first refused, saying which and why. The hub isn't held to a builder's limits. `examples/workshop.json` makes the Workshop. A wall within a place is a thing of kind `partition` (`{ "op": "make", "kind": "partition", "at": { "x": 0, "z": 0 }, "facing": 0 }`, its `size` set by a `facts` edit), its doorways and windows a `facts` edit's `openings` (each `{ "at", "width", "height", "sill" }` in metres). Things show in the running hub at once; a place dug or changed needs a restart. |
| `hubctl world things [PLACE]` | What's placed, in one place or all: each instance's id, place, kind and type. |
| `hubctl world history PLACE` | A place's versions, newest first: when, by whom, and why. The last 20 are kept. |
| `hubctl world revert PLACE VERSION` | Put a place back as it was at `VERSION`: its own settings, and its instances where they stood then (things placed in it since are taken away). |
| `hubctl world owners PLACE [SET...]` | Who owns a place, or set it (`none`: the hub's admins alone, who own every place). Sets as for groups: DIDs, `@handles` (looked up), `group:NAME`, `board:NAME` or `board:NAME/sysop`; never a Bluesky list. Used at once; each change a version. Also on the admin page's **Places**. |
| `hubctl world offers PLACE [any \| none \| NODE...]` | The nodes that may offer things in a place, such as stations for its radio (resource_node.md §1.2), or set them: `any`, `none`, or nodes by name. A node offers a station only where its owner names the place and the place lets it, and only from stream sites `space.streamHosts` allows. Used at once. |
| `hubctl world builders PLACE [SET...]` | Whom a place's owners let build there, or set it. Only those `space.building.builders` allows ever build (`group:signed-in` by default), so an owner can narrow the hub's rule, never widen it. |
| `hubctl world moderators PLACE [SET...]` | Who moderates a place, or set it, named as builders are (H48): they kick, silence and respawn people there, without building or owning it. Its owners name them too (`/moderators` in the world, or the admin page's **Places**). |

```sh
sudo hubctl world export /tmp/places.json
# edit /tmp/places.json
sudo hubctl world import /tmp/places.json
sudo systemctl restart hub-control
```

## Groups, and the hub's admins

Groups are sets of people you keep, for permissions that name people
(`group:NAME`; [build_groups.md](../development/build_groups.md) has the
other forms, such as a board's members).

| Command | What it does |
|---|---|
| `hubctl group list` | The groups, with how many each. |
| `hubctl group show NAME` | Its members. |
| `hubctl group add NAME WHO... [--note TEXT]` | Add `@handles` or DIDs; makes the group if it's new (up to 50 groups, 500 people each). |
| `hubctl group remove NAME WHO...` | Take them out. |
| `hubctl group delete NAME` | Delete the group. |
| `hubctl group check SET WHO` | Whether someone is in a set (`group:NAME`, `board:coolbbs`, …), as the hub sees it now. |

**The hub's admins** are its root admin (`admins.root` in `hub.json`) and
the members of the group `admins`. The root makes someone an admin with:

```sh
sudo hubctl group add admins @other-admin.bsky.social
sudo hubctl group remove admins @other-admin.bsky.social
```

**The hub's moderators**, below the admins, are the members of the group
`mods` (`admins.moderators` in `hub.json`), named by the root alone, here
or on the admin page's **People**:

```sh
sudo hubctl group add mods @helper.bsky.social
sudo hubctl group remove mods @helper.bsky.social
```

They may turn someone's sound off on the hub, set any place's sound, send
someone to the entryway and keep them out of the space for a week at most
([voice_server.md](voice_server.md) §13). Others (a board's sysops, event
staff), and how far each may go, are `space.moderation.hubWide` in
`hub.json` ([running_a_hub.md](running_a_hub.md)). The built-in `group:moderators`
is still the admins.
