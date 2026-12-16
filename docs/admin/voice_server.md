# The Hub's Voice Server

For a hub's admin: how voice in places works on the server, how the hub
keeps each voice room to the people allowed in it, and how to run, check,
update and turn off the voice server. For how people use voice, see
[voice.md](../user/voice.md); for the design, see
[build_voice.md](../development/build_voice.md).
Last updated 2026-12-15.

## 1. What's involved

| Part | What it does | Where |
|---|---|---|
| **LiveKit** (`livekit-server`, Apache 2.0) | Carries the audio: everyone in a place's voice room sends one stream up, and the server passes each listener the streams they ask for (an SFU). It never mixes, transcribes or records anything | Its own service, `hub-voice`, on the hub's machine |
| **The hub** (`src/voice.ts`) | Decides who may be in which room. It hands out passes, and every three seconds it removes anyone who shouldn't be in a room any more | `hub-control`, as always |
| **The browser** (`voice/space_voice.js`, with LiveKit's client in `vendor/livekit/`) | Joins the room of the place its person stands in, places each voice where its speaker stands, and turns the mic on only when asked | The map page, loaded only when someone presses **Voice** |
| **Caddy** | Serves the voice server's signalling at `voice.<domain>`, with a certificate made on demand like a board's | The generated Caddyfile (`hubctl caddyfile`) |

There is one voice room per place, named `place-<place id>`. Nothing about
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

Hold a key to talk; a speaker's glow in the 3D view; the TURN relay;
transcription and spoken typed lines (later steps of the design, each
opt-in and said so).
