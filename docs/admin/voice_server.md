# The Hub's Voice Server

For a hub's admin: how voice in places works on the server, how the hub
keeps each voice room to the people allowed in it, and how to run, check,
update and turn off the voice server. For how people use voice, see
[voice.md](../user/voice.md); for the design, see
[build_voice.md](../development/build_voice.md).
Last updated 2026-12-25.

## 1. What's involved

| Part | What it does | Where |
|---|---|---|
| **LiveKit** (`livekit-server`, Apache 2.0) | Carries the audio: everyone in a place's voice room sends one stream up, and the server passes each listener the streams they ask for (an SFU). It never mixes, transcribes or records anything | Its own service, `hub-voice`, on the hub's machine |
| **The hub** (`src/voice.ts`) | Decides who may be in which room. It hands out passes, and every three seconds it removes anyone who shouldn't be in a room any more | `hub-control`, as always |
| **The browser** (`voice/space_voice.js`, with LiveKit's client in `vendor/livekit/`) | Joins the room of the place its person stands in, places each voice where its speaker stands, and turns the mic on only when asked | The map page, loaded only when someone presses **Voice** |
| **Caddy** | Serves the voice server's signalling at `voice.<domain>`, with a certificate made on demand like a board's | The generated Caddyfile (`hubctl caddyfile`) |

There is one voice room per place, named `place-<place id>`, and one more for
its screens where something is cast to them (section 15). Nothing about
voice is kept on the server: no recordings, and no transcripts (people can
ask for transcription in a later step, which will be opt-in and will say so).

## 2. Who gets in

**A pass.** LiveKit lets no one into a room without a pass: a short token
signed with a secret that only the voice server and the hub hold. The hub
gives a pass (`POST /space/voice/pass`) only to someone who:

- is signed in to the hub with their AT account (people a board vouches for
  without one can't use voice);
- is standing in the world, and in the place the pass is for;
- is let into that place (not kept out by its board, its "who may go in"
  list or an admin);
- isn't blocked from the space or its rooms, and is let into the space at
  all.

The request must come from the hub's own pages (its `Origin`), and is
limited to 60 a minute for each person.

**What a pass allows.** One person (named by their DID) into one place's
room, to speak by microphone and to listen. It doesn't allow video, data,
or any control of the room. It lets them join only within ten minutes of
being given; once in, they stay until they leave or the hub removes them.

**The voice server's own interface** (listing rooms and removing people)
needs a pass signed with the same secret, which only the hub makes. Its
signalling port (7880) isn't open to the internet: it's reached only
through Caddy, which passes on `voice.<domain>` alone.

## 3. How rooms are kept to the rules (moderation)

The hub doesn't rely on people's browsers to leave a room. Every three
seconds it lists the rooms and who is in each, and **removes anyone who no
longer meets the pass's rules**: they've moved to another place, left the
world (closed the map), been kept out of the place, or been blocked or
banned. The log shows each removal:

```
voice: did:plc:… sent out of place-workshop
```

A browser that's removed asks for a new pass five seconds later. If it was
only a moment's overlap while walking between places, it's let back in to
the right room; if not, the person is told why.

**How the hub's moderation reaches voice:**

| Action | Effect on voice |
|---|---|
| An admin **blocks** someone from the space or its rooms (`hubctl space block`, or the admin page) | Removed from any voice room within seconds; no new pass while the block lasts |
| A board **keeps someone out** of its rooms, or a room names who may go in | Removed from that room's voice; no pass for it |
| A person **mutes** someone | That person isn't in the muter's view of the world, so the muter's browser never fetches their voice. One way, as in chat: the muted person still hears the muter |
| A **ban** of a board | Its rooms close, and everyone in their voice rooms is removed |

Reports work as for chat (the person's name and place); there's nothing
recorded to attach.

## 4. Settings

**hub.json:**

```json
"space": {
    "voice": { "enabled": true, "url": "wss://voice.hub.example", "port": 7880 }
}
```

`enabled` is off by default. `url` is where browsers reach the server
(`wss://voice.<domain>`). `port` is where LiveKit listens on 127.0.0.1, for
Caddy to pass to. Voice needs `space.live` on. The name `voice` is always
reserved, whatever `registration.reservedNames` says, so no board can take
it.

**The hub's secrets file** (`/etc/hub/secrets.env`): `HUB_VOICE_KEY` and
`HUB_VOICE_SECRET` (32 characters or more). The hub won't turn voice on
without both, and logs why. Never print them.

**LiveKit's config** (`/etc/hub/livekit.yaml`, root:hub, mode 640, as it
holds the secret):

```yaml
port: 7880
bind_addresses: [127.0.0.1, <the server's public IPv4>]
rtc:
  tcp_port: 7881          # media over TCP, where UDP is blocked
  udp_port: 7882          # media, one UDP port for everyone
  node_ip: <the server's public IPv4>
  use_external_ip: false
  interfaces: { includes: [<its network interface>] }
room: { auto_create: true, empty_timeout: 300 }
keys:
  <HUB_VOICE_KEY>: <HUB_VOICE_SECRET>
```

**Firewall:** open **UDP 7882** and **TCP 7881** (IPv4 and IPv6). Keep
7880 closed. LiveKit's built-in TURN relay isn't on: it needs a TLS
certificate of its own, and the TCP fallback covers most networks that block
UDP. Add it later if people on very locked-down networks can't connect.

## 5. Running it

**The service:** `hub-voice` (`/etc/systemd/system/hub-voice.service`),
running `/usr/local/bin/livekit-server --config /etc/hub/livekit.yaml` as
the `hub` user, restarted on failure, with the system made read-only to it.

```sh
systemctl status hub-voice
sudo journalctl -u hub-voice --since "-1 hour"    # never paste lines with the key
sudo journalctl -u hub-control | grep "voice:"    # passes refused, removals, faults
curl -s https://voice.<domain>/                   # "OK" when signalling is up
```

If the hub can't reach the voice server, it logs `voice: can't look in the
rooms: …` once, and `voice: the server answers again` when it can.

**Updating LiveKit:** download the new `linux_amd64` tarball and the
release's `checksums.txt` from LiveKit's GitHub releases, check the
tarball against it, install the binary to `/usr/local/bin`, and restart
`hub-voice`. Everyone in a voice room is cut off for a moment and their
browsers rejoin.

**Updating the browser's client:** see `vendor/livekit/README.md`: copy the
new `dist/livekit-client.esm.mjs` and `LICENSE` from the npm package,
record their SHA-256 hashes in the README, and run the tests
(`test/voice_files.test.ts` checks them). The file is kept byte for byte as
published (`.gitattributes`).

## 6. Turning it off

- **For a while:** set `space.voice.enabled` to false in hub.json and
  restart `hub-control`. The Voice button goes, and no passes are given.
- **Completely:** also `systemctl disable --now hub-voice`, close the two
  ports (`ufw delete allow 7882/udp`, `ufw delete allow 7881/tcp`), and
  regenerate the Caddyfile (`hubctl caddyfile`) and restart Caddy.

## 7. Not yet

The TURN relay; typed lines spoken by figures (later steps of the
design).

## 8. Spoken lines (what's said, written down)

While someone's mic is on, **their own browser** writes down what they say
with Whisper (OpenAI's speech model, run by transformers.js) and the hub
says each finished line in their place's chat as theirs: `* Ana says
aloud, "Over here!"`. So people reading the place in text, the door
included, can follow. The hub never hears the sound; it gets only the
words, as it gets typed chat.

- **Nothing to run.** The work is in browsers. The hub only serves the
  files and says the lines.
- **The files.** The engine (transformers.js and ONNX Runtime's loader and
  WebAssembly, about 27 MB) and the models (`tiny`, about 40 MB, and
  `base`, about 80 MB) aren't in git: you install them once with `hubctl voice install` (or `hubctl voice install tiny
  base`). Each is checked against the hash recorded in the hub's code and
  refused if it differs. They go in `voice/` beside the registry and are
  served from the hub's own address; browsers fetch nothing from anywhere
  else, and cache what they fetch. `hubctl voice` says what's installed.
  No restart is needed.
- **Without them** nobody's words are written down, and text readers see
  `* Ana is speaking (not written down)` instead (once a minute at most).
- **Who's written down.** Everyone with voice on, by default (the design's
  decision 2), with a notice the first time their mic comes on. Anyone can
  turn it off for themselves on `/me` (then readers see "not written
  down"). Phones and other devices too slow to keep up don't do it, and
  say so.
- **The rules.** Spoken lines are said on the speaker's own chat
  connection, so they're chat lines like any other: the same limits (30 a
  minute), the same mutes and blocks, kept in memory only as chat is, and
  reported as chat is. The hub says a line only while the speaker may be
  heard in that place (the voice pass's own rule).
- **What people hear.** Each person chooses on `/me`, or with `/voice
  text|audio|both` in the chat: sound and text (the default), sound only
  (spoken lines left out of their chat), or text only (the map fetches no
  voices).
- **Updating** the engine means new hashes in `src/voice_words.ts` and
  `vendor/transformers/README.md`, then installing again.

## 9. The listening page

For people in the world from a board's door or the chat, the **listening
page** (`/listen`, there wherever voice is on) plays the voices of the place
they stand in, evenly, and lets them talk. It needs nothing of its own: it
uses the same pass and rules as the map, so being kept out, blocked or
banned works the same, and it asks the hub where they stand
(`/space/voice/near`) every two seconds while listening. A board's door
offers `/voice` and `/listen` once it speaks board protocol 1.1 (the hub's
`setVoice` call, and `hear` in `listChatPeople`); older boards still work,
without those commands.

## 10. Choosing devices, and the mic test

Where voice is on, the Voice section of each member's profile (`/me`) lets
them choose their mic and speakers and test them. Nothing for you to set
up, and nothing reaches the hub or the voice server:

- **The choice** is kept in the member's browser (two device ids), not on
  the hub. The map and the listening page use it.
- **The test** records five seconds, plays them back, and, where you
  installed a model (§8), can write them down, all in the browser. The
  recording isn't sent anywhere.
- **`/me`'s page policy** lets the page run the hub's own scripts and the
  words worker, where voice is on. Without voice, `/me` stays a page with
  no scripts.

When someone says nobody hears them, or they hear nobody, ask them to
press **Test my mic** first: if they hear themselves, their devices work,
and the trouble is more likely their network (§7, TURN).

## 11. A room's own sound

A place's owners (you own every place; a board's sysop owns its rooms)
can lower everyone's voices there or turn them off, for a time or until
changed, from **Room sound** on the map or `/roomsound` in the chat.

- **Kept in the registry** (`place_sound`, schema 45), so it holds across a
  restart; a timed one lifts by itself within a few seconds of its time.
- **Enforced by the hub:** voices off, nobody gets a pass to that place's
  voice room, anyone in it is sent out by the usual sweep, and spoken
  lines there are refused; lowered, each listener plays the place at that
  level.
- **Told** to everyone there by the hub's own chat connection (the chat
  page and boards' doors show it as the hub's line), and in the live model
  (space 1.23, a place's `sound`), so the map, the listening page and the
  door show it on arrival.
- **Logged** (`place-sound`, with who did it) with the other moderation
  acts.

## 12. Turning someone's sound off

From a person's card, a place's owners can turn their sound off in that
place or in all the places they own; you (the admins) and the hub's
moderators (the `mods` group, [running_a_hub.md](running_a_hub.md)) can
also turn it off on the whole hub. For a time or until lifted, with a
reason the person is told ("its moderators turned your sound off", for the
hub's). **Your places** (`/space/places`) does it for a place one has the
say over without standing there; **All places** and **Everyone**
(`/space/everyone`) are the admins' and moderators' (§13).

- **Kept in the registry** (`sound_ban`, schema 46): who, where (a place,
  an owner's places, the hub), who set it, why, until when, and when it
  was lifted.
- **Enforced:** their voice pass lets them listen only; if they're already
  talking, the sweep takes away their right to send sound through the
  voice server's API (`UpdateParticipant`), without sending them out, and
  gives it back once it's lifted; spoken lines there are refused.
- **Logged** (`sound-ban`, `sound-unban`) with who did it.
- A hub admin's or moderator's sound can only be turned off by an admin.
- **In a board's rooms**, its sysops (its owner, and the sysops it reports
  to the hub) have the owner's say, and those its rooms give room rights
  (a room record's `rights`) have the say over sound there, and may send
  someone out; the door's `/roomsound` sets a room's sound
  (board.setRoomSound).

## 13. Moderators, Your places and Everyone

- **Moderators** sit below the admins, named by the root admin alone (the
  admin page's **People**, or `sudo hubctl group add mods @handle`). They
  may turn anyone's sound off on the hub and lift it, set any place's
  sound, send someone to the entryway, and keep them out of the common
  space for an hour, a day or a week (not for good). Never on an admin or
  another moderator. Each act is logged with who did it. Others may be
  given some of this, each as far as `space.moderation.hubWide` says, and
  a place's own moderators turn sound off there
  ([running_a_hub.md](running_a_hub.md) §4, "Who may do what in the
  common space").
- **Your places** (`/space/places`): a panel for each place one has the
  say over (its owners; a board's sysop its rooms): who is there now, its
  room volume and voices off, and whose sound is off there, with **Let them
  be heard**. For the admins and moderators it is **All places**, every
  place on the hub.
- **Everyone** (`/space/everyone`), for the admins and moderators:
  everyone in the space now and those who left in the last hour (kept in
  memory: a restart forgets it), whose sound is off on the hub, and who is
  kept out of the space, with **Let back in**.
- Both pages ask the hub every 5 seconds, and are linked under the people
  list on the map and the listening page for those they're for.

## 14. Typed lines spoken

Install Kokoro with `sudo hubctl voice install kokoro` (the engine, if
Whisper's isn't there yet, eSpeak NG's phonemizer, the 92 MB model and six
voices; name others to have them, `hubctl voice voices` lists the 28
English ones). From then on the hub's own chat connection passes each line
typed in a place's room to the browsers of those standing there (the live
stream's `said`), with the speaker's voice; their browsers make the speech
and play it from the speaker's figure, through the same limiter and
per-person volume as voices. Nothing is made or kept on the hub.

- **Not sent:** emotes and spoken lines, channels, a line from someone
  whose sound is off there, or in a place whose voices are off; nor to the
  speaker, to someone who muted them or their sound, or to someone who
  turned it off or hears voices as text only. A door plays no sound.
- **Licences:** Kokoro and its voices are Apache 2.0 (hexgrad); the
  phonemizer carries **eSpeak NG, GPL 3**, served as a file of its own,
  with its licence and sources in `vendor/phonemizer/`.
- **The listening page** asks for the lines typed where its person stands
  as it asks where they are (`/space/voice/near?after=N`, every two
  seconds while listening): the hub keeps the last of them in memory, a
  minute at most, and gives a page only those since its last ask, and
  under 20 seconds old, by the same rule as the live stream.
- **Not yet:** a person's own voice file from their board or node.

## 15. Places' screens (the arcade)

What someone plays at an arcade terminal is shown on a screen in the room.
The picture goes through the same voice server, in a room of its own for
each place, `screens-<place id>`. It needs no settings: with voice on, it
works; with voice off, games can still be played, but show on no wall.

- **Who may cast:** only someone holding a terminal in that place, which the
  hub gives to one person at a time, standing at it. Their pass lets them
  send one picture, no microphone and no data, and see nobody else's.
- **Who may watch:** anyone signed in and standing in the place. Their pass
  lets them receive only.
- **Kept to the rules** as voice rooms are: every few seconds the hub sends
  out anyone who has left the place, been kept out or blocked, or no longer
  holds a terminal. The log says `screens: … sent out of screens-<place>`.
- **Ending a turn:** the place's owners and moderators, and the hub's, press
  **End their turn** in the terminal's panel. The log says who ended whose.
- **Nothing is recorded.**

**What it uses.** The player's browser sends up to three sizes: 640×360
(0.5 Mbit/s) and 1280×720 (2.5 Mbit/s), at 30 pictures a second, and, only
while someone presses **Watch full screen**, 1920×1080 at up to 60 (8 Mbit/s).
That is 11 Mbit/s of the player's upload at most, and nothing while nobody
watches. Whoever watches full screen takes up to 8 Mbit/s from the server. Of
those who watch on the walls, each watcher fetches only the screens in
sight, at the size they're seen: at most two on Low, four on Medium, eight
on High. So the most one watcher can take is about 20 Mbit/s, and usually far less.
The server only passes the pictures on; it doesn't remake them.

**Games** are folders, each with a `game.json`. The hub ships with those in
`hub/control/games`. To add one, put its folder in `games` beside the hub's
database (`/srv/hub/data/games`), and restart `hub-control`; one it can't
take is named in the log, with why. Each runs in the player's browser in a sandboxed frame with no
network. Check a game's licence first, every file of it: some
that say MIT hold parts that may not be used on a public site. A terminal is
given its game by a file of edits (`hubctl world apply`): its `arcade` fact
names the game's folder, and `casts` the thing whose `screen` is `cast`.
Without `casts` it can be played but not watched.

**A game server and its terminals** are set the same way, by facts:

| Fact | On | What it says |
|---|---|---|
| `serves` | the server | `hub`: the hub's games and saves (the one there is so far), or `none` |
| `server` | a terminal | the thing it's served from, by its title. Left out, the hub's, with no wire drawn |
| `slot` | a terminal | the name its saves are kept under in this place: two given the same one share a story, one player at a time. Left out, its own |
| `saves` | a terminal | `room`, everyone goes on with one game, or `own`, each player's in their browser. Left out, `room` where it casts |

If the thing named as `server` is taken away or serves nothing, its terminals
have no game until they name another, or `none`.

A game whose `game.json` says `"turns": true` saves as it goes and is played by
turns. At a terminal that casts, it's the room's own: its saves (at most 24 KB,
with the last of what was said) are kept in the hub's database, in `game_save`,
and the next player goes on from them. The wall shows those words while nobody plays. The
others wait for a player who steps away, for five minutes.

**Stories to type to** (Zork and others of its kind) need no page of their own:
a `.z3` file (a Z-machine version 3 story), a picture, its licence and a
`game.json` whose `entry` is `index.html`, `story` the file's name and
`colour` the text's, as `#41ff8a`. The hub gives it its own player
(`hub/control/story`). `hub/control/games/zork-1` is one to copy.
