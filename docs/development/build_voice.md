# Build: voice at every level

Status: drafted 2026-12-09 from the owner's direction that day (from
reviewing Resonite's Babbelite, [resonite_review.md](resonite_review.md)
§9). Decisions 1 and 2 are the owner's; 3 to 10 accepted the same day:
all settled. Steps 1 and 2 live (2026-12-15, §2a, §2b); step 3, the
listening page, live (2026-12-16, §2c); choosing the mic and speakers,
and a mic test, live (2026-12-16, §2d). Hub plan H37.

Speech is one more thing that must exist at every level (world.md §3:
"nothing exists at only one level"). What someone **says aloud** reaches
people on text as printed dialogue; what someone **types** reaches people
in 2D and 3D as speech from their figure. Voice isn't built yet
([hub.md](hub.md) plans an SFU for it), so it's designed with both
directions from the start.

## What there is now

- **No voice.** hub.md §8.1 plans it: an SFU (such as LiveKit) for
  rooms, peer-to-peer for calls between two people, TURN as a fallback,
  and for the map and 3D views each listener sent only the nearest or
  loudest few speakers, positioned in their own browser.
- **Text everywhere:** chat in every place, `say` and `emote` in the
  MUD view and the door, with chat's own short history.
- **Looks by slot** (H34, H35), which a voice can join.

## 1. Decisions for the owner

| # | Question | Recommended |
|---|---|---|
| 1 | **Speech at every level** (the owner's, 2026-12-09) | **Voice to text:** everything said aloud in a place is transcribed and printed in the text views as dialogue, as typed chat is ("Ana says, 'Over here!'"). **Text to voice:** what a text user types is spoken by their figure, from where it stands, for those in 2D and 3D |
| 2 | **Consent** (the owner's, 2026-12-09: option a) | **Transcribed by default, with notice.** Speaking in a place means being transcribed for those reading it. The hub's terms and privacy notice say so, and each place shows it (a line on arrival, a mark by the voice button). Transcripts are **shown and kept exactly as chat is, no longer**. Someone who doesn't want it uses places without text readers, or types |
| 3 | **What text users get** (accepted) | Each chooses **text, audio, or both**, on `/me` and with `/voice text|audio|both`. Audio needs a browser: the chat page and the map play it; **the door can't** (a terminal plays no live sound; MUD clients' sound protocol plays files, not streams), so a door user who wants to hear opens a small listening page in a browser beside it, signed in as them |
| 4 | **Where speech becomes text** (accepted) | **On the speaker's side first:** their browser (Whisper in WebAssembly, where the device can) or their node. The text goes to the hub as their lines, like typed chat, marked as spoken. **The hub as a fallback,** for speakers whose device can't, only if its admin turns it on (`voice.transcribe`), since it's heavy for a small server. Lines are partial at first and firm up, shown in place; doubtful words (low confidence) can be shown as doubtful; the language is detected |
| 5 | **The protocol for it** (accepted) | **Babbelite's** (resonite_review.md §9): a session per voice, audio in, partial and final text out with confidence and language. So a node can run Babbelite itself, or our own engine speaking the same messages, and a Babbelite server someone already runs could serve our clients |
| 6 | **A person's voice** (accepted) | **A new look slot, `voice`,** filled as looks are (H34 decision 13): from their board, their node, or a few voices the hub offers, chosen on `/me`; with none, the hub's default. A voice is a small file (a Piper voice, say: free, local, runs in browsers and on nodes), listed in manifests like any file, under the sound size limit |
| 7 | **Where text becomes speech** (accepted) | **On each listener's side.** Their browser speaks a text user's line with that person's voice file, from their figure's position, so the hub does no work and everyone hears the same voice. Nodes can do it for listeners whose devices can't. A figure's mouth moves with it (lip sync, as for real voices; resonite_review.md lists OpenLipSync) |
| 8 | **Voices and impersonation** (accepted) | **Voices come from licensed voice packs**, with their licence and credit as any asset. **No voice may imitate a real person** without that person's consent, as no look may copy someone's portrait; reported and removed like any look. Cloning one's own voice is allowed, kept on one's own node |
| 9 | **Translation** (accepted) | **Optional, later.** Lines (typed or spoken) translated for readers who ask, by LibreTranslate self-hosted on a node or hub; an outside service (DeepL) only as an opt-in, off by default. Shown with the original a tap away |
| 10 | **Moderation** (accepted) | Spoken lines are lines: reports, blocking and moderators' tools work on them as on chat. Muting someone mutes their voice and their transcript together. A person blocked is neither heard nor read |

## 2. Steps

1. **Voice itself:** the SFU, rooms by place, positional audio on the
   map and in 3D, as hub.md plans, with the consent notice (decision 2).
2. **Spoken lines:** transcription on the speaker's side (browser, then
   node), lines to the hub as chat marked spoken, printed in the text
   views; `/voice text|audio|both`.
3. **The listening page** for door users (decision 3).
4. **The voice slot** and text spoken by figures (decisions 6 to 8).
5. **The hub's fallback** transcription, off by default (decision 4).
6. **Lip sync** for both ([resonite_review.md](resonite_review.md) §11, the
   owner's 2026-12-09): mouth shapes (visemes) are named states, each
   level showing them its own way (blend shapes in 3D, a sprite's
   talking frames on the map, "Ana is speaking" in text). For real
   voices they're worked out **once, on the speaker's side** (a small
   model such as OpenLipSync's, in the browser or on the node) and sent
   beside the voice, a few bytes a frame; a listener without them falls
   back to the voice's loudness. For typed lines spoken by a figure they
   come straight from the speech engine's phonemes, by a table, with no
   model. **Both viseme sets:** VRM's five and the fifteen avatars from
   VRChat and Resonite carry (`vrc.v_aa`…), mapped one to the other.
7. **Translation** (decision 9).
8. **Walked through:** someone speaking in 3D read in the door; someone
   typing in the door heard from their figure in 3D; a phone listening
   in both.

## 2a. Step 1 in detail: voice itself (planned 2026-12-15)

The owner chose **LiveKit**, self-hosted on the hub's VPS (hub.md §8.1),
over peer-to-peer or a media server inside the hub. Nothing outside: the
server, its TURN and the browser's client are all ours to run.

**The server.** `livekit-server` (Apache 2.0, one Go binary, checked as
the other tools are) as its own service, `hub-voice`, beside the hub.
Its signalling at **`voice.hub.cyberspace.nexus`** through Caddy (the
`*.hub` name already points at the VPS; Caddy makes its certificate as
it does a board's), so "voice" joins the reserved names. Media on **one
UDP port (7882)**, falling back to **TCP 7881**, and its own **TURN on
UDP 3478** for networks that block the rest (TURN over TLS on 443 later,
if needed: Caddy holds 443). ufw opens those three. Its API key and
secret in `/etc/hub/secrets.env`, never printed. `hubctl caddyfile`
adds the voice name where `space.voice` is on.

**The hub's part.** `space.voice: { enabled, url }` in hub.json, off by
default; the key from the secrets file. **One voice room per place**,
named by the place. The hub gives a browser a **pass** (a short-lived
LiveKit token, signed by the hub with no new dependency) for the room of
the place its person stands in, only while they may be there (as for
chat), only for those signed in and in the world; moving to another
place, the browser asks for that room's pass and changes rooms. Blocks
and moderators (decision 10): the hub uses LiveKit's server API to keep
someone a person has blocked from hearing or being heard by them, and
to mute or remove someone, as moderators do in chat. **Nothing is
recorded.**

**In the browser.** LiveKit's client library, vendored as three.js is
(`vendor/livekit/`, with its licence), loaded only when someone turns
voice on. A **Voice** button on the map and in the 3D view: off at
first; pressed, it joins the place's room to listen (a browser plays
nothing until asked) and shows **Mic**, off until pressed (with the
browser's own permission prompt), with **hold a key to talk** as an
option in Controls. **Positional**: each voice comes from where its
speaker stands (Web Audio, in the listener's browser), fading over
about 15 m and gone past 25; in 3D by the camera, on the 2D map by the
listener's own spot, left and right. Only the **nearest eight**
speakers are fetched at once (hub.md §8.1), so a crowded place costs a
phone no more. Who's speaking glows on the map and in 3D, and is named
in the text view's line ("Ana is speaking").

**Consent (decision 2).** On first turning voice on: "Others in this
place hear you while your mic is on. Nothing is recorded." (The
transcription notice comes with step 2.) A mark by the Voice button
while on. The hub's privacy notice gains a line on voice.

**Tested** locally against `livekit-server --dev`, two browsers in one
place hearing each other, the second moving away and fading, then to
another place and gone; the token and its refusals by unit tests.
**Put live** with the owner's say-so: the binary, its service and
config, the three ports, Caddy's new name and hub.json's `space.voice`.

**Built and live (2026-12-15).** `voice.ts` (the pass, signed as a
JWT with Node's own HMAC), `space.voice` in hub.json (off by default; its
`port` the server's on 127.0.0.1, 7880), `HUB_VOICE_KEY` and
`HUB_VOICE_SECRET` from the secrets file, `POST /space/voice/pass` (signed
in, in the world, let be in the place, not kept out of rooms; 60 a
minute), "voice" always reserved (`rules.ts` HubNames), Caddy's
`@voice` and its certificate allowed. The map page's policy lets it
reach the voice server; its **Voice** and **Mic** buttons, the notice,
"Ana is speaking" and a ring round a speaker on the map.
`voice/space_voice.js` (held to rules of its own,
`test/voice_files.test.ts`) and LiveKit's client 2.26.3 copied to
`vendor/livekit/` (README with its hashes). The 3D view tells voice
where its camera is (`ears`). **Tried** on a scratch hub with LiveKit
1.14.0 (checked against its release's checksums) on this machine: Cara's
test tone (no real mic) heard by Ben in the Workshop, named and ringed;
Ben not hearing her from the Entryway, then following into the Garden's
room as he walked, silent. (Browsers send no media to 127.0.0.1: a local
server needs the machine's own address.) **Rooms kept by the hub, not the browser** (2026-12-15): every three
seconds the hub looks in each place's room through LiveKit's own API
(`Voice.sweep`, with a short-lived admin token only it can sign: list
rooms, list who's in one, remove someone) and sends out anyone who may
not be there: no longer standing in that place, kept out of it, blocked
from the space or its rooms, or no longer let into the space at all. The
pass is given by the same rule. A browser sent out asks again five
seconds later, so it's back if that was a moment's race and told why not
if it wasn't. Tried against the real server: Cara walking off with her
browser kept in the Workshop's room, sent out by the hub
(`SERVICE_REQUEST_REMOVE_PARTICIPANT`). A person's own mutes already
hold: someone muted isn't in the muter's live model, so their voice is
never fetched. **Hold to talk and the 3D ring** (2026-12-15): a **Talk**
control (Z by default, set in Controls like any other) turns the mic on
while held, where voice is on and the mic was off; whoever is speaking has
a soft ring at their feet in the 3D view, as on the map, breathing a
little (still for those who'd rather nothing moved). Tried: Cara holding
Z, heard and ringed in Ben's 3D view, silent on letting go. **Not yet:** the
privacy notice's line (the owner's wording, later), and TURN if a network
needs it.

## 2b. Step 2's decisions: spoken lines (drafted 2026-12-15)

Decisions 2 to 4 settle what step 2 does: speech transcribed by default,
with notice, in the speaker's own browser (Whisper), sent as their lines,
and text users choosing text, audio or both. These are what's left,
each with a recommendation.

| # | Question | Recommended |
|---|---|---|
| 2.1 | **The engine in the browser** | **transformers.js** (Apache 2.0) running Whisper through ONNX Runtime Web: on the graphics card by WebGPU where the browser has it, else WebAssembly. Copied into the hub and served from its own address, as three.js and LiveKit's client are. (whisper.cpp in WebAssembly is smaller, but has no WebGPU and needs cross-origin isolation for threads, which would change every page's headers) |
| 2.2 | **The model, and where it comes from** | **Whisper tiny** (multilingual, quantized, about 40 MB) for everyone, **base** (about 80 MB, better) as an option on `/me`. The files are too big for git: the admin puts them on the hub (`hubctl voice models FILE…`, checked against recorded hashes), and the hub serves them; browsers fetch one once and keep it in the browser's cache. Nothing from any other address |
| 2.3 | **Devices that can't keep up** | The first time someone's mic is on, their browser times a few seconds of transcription. **Where it can't keep up** (most phones, without WebGPU) **it doesn't transcribe**, and says so: "Your words aren't written down for text readers on this device." A mark by their name says the same to others. Their node does it for them later (step 2's second half) |
| 2.4 | **What's sent** | **Finished lines only**, cut at a pause (the browser hears where speech stops), no longer than about 15 seconds each; not the words as they firm up, which can come later. Each goes to the hub as a chat line of theirs in the place, **marked spoken**, through chat's own limits and checks; low-confidence words marked doubtful |
| 2.5 | **How they read** | In the chat and the door, as dialogue: **"Ana says aloud, 'Over here!'"**, a small speaking mark on the map page's chat. Kept exactly as chat is (the last few minutes in memory), reported, muted and moderated as chat lines are (decision 10) |
| 2.6 | **Turning one's own off** | A speaker may turn transcription off for themselves on `/me` (decision 2 says by default, not always): then their voice is heard and **text readers see "Ana is speaking (not written down)"**, so nobody's left out silently |
| 2.7 | **Text users' default** (decision 3) | **The door: text** (it can't play sound). **The hub's pages: both.** `/voice text|audio|both` and `/me` change it |
| 2.8 | **Language** | Whisper's own detection, given the person's language as a hint where they've set one (H39) |

The owner accepted all eight on 2026-12-15.

**Built and live (2026-12-15)**: the hub runs `3712d20`, with the engine and
both models (tiny and base) installed by `hubctl voice install tiny base`.
- **The hub:** `voice_words.ts` records the engine's WebAssembly and both
  models by hash and fixed address. `hubctl voice install` puts them in
  `voice/` beside the registry, and the hub serves only those files, at
  `/voice/engine/…` and `/voice/models/…`.
- **Settings:** each person's `hear`, `write` and `model` are kept on their
  profile (schema 42) and set on `/me` or with the chat's `/voice`. The
  pass tells the browser its model.
- **Lines:** `POST /space/voice/said` says a line on the speaker's own chat
  connection (`Chat.act`): `says aloud, "…"`, or `is speaking (not written
  down)` once a minute. It does so only while the speaker may be heard
  there, under chat's limits.
- **The browser:** `voice/words_capture.js` takes the mic at 16 kHz.
  `voice/space_words.js` cuts lines at pauses (0.7 s, at most 15 s),
  drops coughs and Whisper's noise phrases, and judges the device on its
  first lines. `voice/words_worker.js` runs Whisper on WebGPU or
  WebAssembly, under a policy of its own.
- **The engine:** transformers.js 4.3.2 and ONNX Runtime's loader and
  WebAssembly are installed with the models, not in git (the minified
  library sets off GitHub's secret scanning on a model's name). Their
  licences and hashes are in `vendor/transformers/`.
- **The chat:** spoken lines carry a small mark, and those who chose
  "sound only" don't see them.
- **Tried:** a scratch hub with the real tiny model. Windows' speech
  synthesis served as Cara's mic, and two recorded sentences came back word
  for word as her lines in the Workshop: "Hello everyone, over here by the
  Workbench." With her writing off, readers were told once that she was
  speaking. Whisper loaded on the graphics card in about 2 s.

**Left for later** (from §2b):
- **The node's half:** transcription on a person's node, for devices that
  can't keep up.
- **Words as they firm up,** shown in place.
- **Doubtful words** marked by confidence.
- **A language hint,** once H39 keeps a person's language. Detection
  alone for now.
- ~~**The door:** "sound only" for door readers, with the listening page
  (step 3).~~ Done in step 3 (§2c).
- **Lines split at a speaker's longer pauses:** perhaps joined, if it reads
  badly.

## 2c. Step 3: the listening page (built and live 2026-12-16)

The owner's go-ahead, 2026-12-16, with the mic switch included.

- **`/listen`** on the hub (`listen_page.ts`): for someone in the world
  from a board's door or the chat alone. Listen plays the voices of the
  place they stand in, **evenly** (SpaceVoice's `flat`: each voice in reach
  placed at one's own ears, since there's no view to place them in), the
  nearest eight, with a volume slider (SpaceVoice's `volume`); it follows
  them as they move. **Talk** turns their mic on and off; what they say is
  written down as on the map, through `voice/mic_words.js`, now shared by
  the map and this page. Same pass, same rules, same CSP limits as the map.
- **`GET /space/voice/near`**: their place, their spot, and the others
  standing in it whom they haven't muted (at most 50), with what they
  chose to hear; asked every two seconds while listening, ten while not.
- **The door** (the fork's `core/hub_space.js`, board protocol **1.1**):
  `/listen` gives the page's address; `/voice text|audio|both` sets what
  they get of voices through the new **`setVoice`** call; `listChatPeople`
  answers with `hear`, and the door leaves out lines said aloud for those
  who chose sound only. Lexicons in the vision repo, copied to the hub.
- **The chat page:** `/listen` opens the page in a new tab.
- **`/me`'s Voice section** links to it.
- **One page at a time:** the same person joining a room twice (the map
  and this page) made LiveKit drop the older connection, which then joined
  again and dropped the newer, in turn. Now a page dropped for that stops
  and says why (SpaceVoice's `elsewhere`); the newest keeps voice.
- **Tried** on a scratch hub with LiveKit: Ben talking from the listening
  page (recorded speech for his mic), Cara listening on hers in the same
  place: she received his voice and was told he was speaking, and his words
  came through as `says aloud, "Hello everyone, over here by the
  Workbench."`. Cara then turning voice on in the map stopped her listening
  page, which said why, and the map kept it.

**Left for later:** positional sound on the listening page from the door
user's facing (the door has no camera, but a facing); a small map of who's
near on the page.

## 2d. Devices and a mic test (the owner's idea; built and live 2026-12-16)

On `/me`'s Voice section, built before step 4 at the owner's word. The
owner chose: **the choice kept in the browser**, and **the
speech-to-text check** included.

- **`voice/voice_devices.js`:** the chosen mic and speakers, two device
  ids under two local-storage keys (`hub-voice-mic`,
  `hub-voice-speakers`), nothing else; the mic asked for as a preference
  (`deviceId: { ideal }`), so an unplugged one falls back to the system's;
  speakers by `AudioContext.setSinkId` where the browser has it (Chrome,
  Edge), else the page says the system decides; `watch()` for a change
  made in another tab (the `storage` event).
- **SpaceVoice** (the map, the 3D view, the listening page) opens the mic
  with the choice and sends its sound to the speakers chosen; a change on
  `/me` while voice is on restarts the mic's track with the new one (still
  a preference), hands the new track to spoken lines, and moves the sound.
- **`voice/mic_test.js`, on `/me`:** the two selects (names once the mic
  is allowed), **Test my mic** (five seconds, a level meter, then played
  back through the chosen speakers from memory, never given an address),
  **Play it again**, and **Write it down**: the recording turned into
  16 kHz in the browser and given to the hub's own Whisper worker, the
  words shown to the person alone. `/me` gains a policy letting its own
  scripts and that worker run, where the hub has voice.
- **Rules** (`test/voice_files.test.ts`): the devices file keeps only the
  two keys; the test keeps nothing itself, imports only the devices file,
  starts only the words worker and gives it the recording alone.
- **Tried** in Chromium on a scratch hub, with stand-in devices and
  recorded speech for the mic: the lists filled; the chosen mic asked for
  and the sound sent to the chosen speakers; the meter moved; it played
  back; Write it down gave "Hello everyone, over here by the Workbench."
  in 2.2 s with the tiny model. Then, with LiveKit, the listening page took
  up the choice, and a mic and speakers changed on `/me` while talking
  were taken up there at once, spoken lines continuing.

**Left for later:** a choice of speakers in Firefox and Safari, when they
let a page's sound be sent to one (`AudioContext.setSinkId`); a test of
the whole path through the voice server (an echo from it), if people's
trouble turns out to lie there rather than in their devices.

## 3. Later

- Voices of one's own made from one's own recordings, on one's node.
- Spoken commands (`go north` said aloud), already allowed for by the
  places design (one way of moving, from text, voice or a map).
- Sign-language avatars from text, if good models appear.
