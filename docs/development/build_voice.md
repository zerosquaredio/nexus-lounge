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

## 2e. Step 4's decisions: typed lines spoken (drafted 2026-12-16)

Decisions 6 to 8 (§1) stand: a `voice` look slot; speech made on each
listener's side, so everyone hears the same voice and the hub does no work;
licensed voices, none imitating a real person. These are the choices left.
**The owner's direction (2026-12-16): all sound on by default,** with easy
muting and stronger tools for owners and admins (§2f).

| # | Question | Recommended |
|---|---|---|
| 4.1 | **The engine** | **Kokoro-82M** (Apache 2.0 weights, 8 languages, 54 voices) through **kokoro-js** (Apache 2.0), which runs on **transformers.js, the engine step 2 already installs**: graphics card where there is one, else WebAssembly. Installed by hash, served by the hub alone, as Whisper is (`hubctl voice install kokoro`). Its model is one download (to measure: about 90 MB at 8 bits), then kept. **Not Piper:** a separate model of 20 to 60 MB for each voice, voices under mixed licences (some not for commercial use), and its upstream archived in 2025, the fork now GPL. **Not the browser's own voices** (`speechSynthesis`): they differ by device, so people wouldn't hear the same voice, and some (Chrome's Google voices) send the text to an outside service |
| 4.2 | **The phonemizer's licence** (the owner's, perhaps the lawyer's) | kokoro-js turns text into sounds with eSpeak NG, compiled to WebAssembly, which is **GPL 3**. Sending it to browsers is distributing it. **Recommended: allowed, as a separate file with its licence and a link to its source** beside it (vendor/, as for transformers.js), kept apart from the hub's own code. To check before building: exactly what the package bundles, and whether an MIT phonemizer for English is good enough instead |
| 4.3 | **Voices the hub offers** | **A few of Kokoro's own voices,** chosen by the admin from its list (`hubctl voice install kokoro af_heart am_michael …`), the better-graded ones by default; each credited, its licence shown on `/me`. A Kokoro voice is a small file (a style, about half a megabyte: to confirm), not a model |
| 4.4 | **The `voice` slot** | Filled as looks are: **one of the hub's voices**, or a voice file from one's **board or node** (a Kokoro style file, small enough for a node; not an AT record). **A blend of two voices at a ratio** ("60% Heart, 40% Bella") gives a voice of one's own that imitates no one. **Until one chooses:** one of the hub's voices picked from one's account id, so people don't all sound alike |
| 4.5 | **What is spoken** | **Said lines in a place,** from anyone typing: the door, the chat, the map. **Not** emotes (`/me waves` is seen, not heard), whispers, channels, or one's own lines back to oneself. Lines already said aloud (spoken lines) aren't spoken again. Long lines cut at about 300 characters ("…and more") |
| 4.6 | **Who hears it** (the owner's direction) | **Everyone in the place with sound on, by default,** from the speaker's figure, fading as voices do. Each listener can turn it off: **"Hear typed lines spoken"** on `/me` and `/voice` (beside sound/text/both). Text-only listeners hear nothing, as now |
| 4.7 | **Too much at once** | Per speaker, **at most two lines waiting**; more and the oldest is let go (they're still in the chat). Per listener, **at most two typed lines spoken at once**, the nearest. The chat's own rate limits apply before any of it |
| 4.8 | **Devices that can't keep up** | As for spoken lines (2.3): judged on the first few lines; where too slow, **typed lines aren't spoken on this device,** and it says so; the lines are still read. A node doing it for them later |
| 4.9 | **Mouths moving** | Ready for step 6: kokoro-js can give word timings (the "timestamped" model, as HeadTTS uses), from which mouth shapes follow. Step 4 keeps them; step 6 uses them |
| 4.10 | **Language** | **English first** (Kokoro's English is its best). A line in another language is spoken with a voice of that language where the hub has one, else not spoken. Later with translation (decision 9) |

**Tried 2026-12-16, before building:** Kokoro in a browser from local
files alone works, with the hub's own engine (transformers.js 4.3.2 and
its ONNX Runtime files, the same hashes as Whisper's), so speech adds no
engine of its own. What it takes:

- **Not the kokoro-js package as it is:** it always fetches voices from
  huggingface.co (a page may fetch nothing from elsewhere) and accepts only
  its own voice names, so no blends. Instead a small runner of the hub's
  own: kokoro-js's text normaliser (Apache 2.0, 2.7 KB, kept as its file
  with its licence) and the model called directly: phonemise (eSpeak), tokenise,
  take the voice's style row for the line's length (a voice is 510 rows of
  256 numbers, 522,240 bytes), run once, 24 kHz out. **A blend is the two
  voices' rows mixed at the ratio** (tried: 60% Heart, 40% Bella).
- **The phonemizer:** `phonemizer@1.2.1` (xenova), one self-contained 1.3 MB
  file (eSpeak NG's WebAssembly and data inside, nothing fetched); labelled
  Apache 2.0 but carrying eSpeak NG, GPL 3: served as its own file with the
  GPL and links to both sources (decision 4.2).
- **The model:** onnx-community/Kokoro-82M-v1.0-ONNX at `1939ad2a`,
  `onnx/model_quantized.onnx` (8-bit, 92,361,116 bytes) with its config and
  tokenizer (3.5 KB); voices from the same commit.
- **transformers.js 4 needs a relative local path** (`/voice/…`): one
  starting with http is taken for a remote one and refused.
- **Speed:** on this PC's headless browser, one thread of WebAssembly, about
  1.6 times slower than speaking (2.8 s of speech in 4.5 s; loading 1.4 s
  once the files are there). So lines are split at sentences, the first
  played while the next is made, and the first-lines judgement (4.8) applies.

**Step 4, part 1 built 2026-12-16:** typed lines spoken on the map (and
3D). `hubctl voice install kokoro [VOICE…]` (voice_words.ts `SpeechFiles`,
`SpeechVoices`: the phonemizer, Kokoro at 8 bits, the 28 English voices
recorded by hash, six by default; `hubctl voice voices`). The hub's chat
connection tells the site each line it hears (`chat.onHeard`); a plain line
in a place's room, from someone who may be heard there, goes on the live
stream (space 1.26, `said`: person, text cut at 300, voice `{a, b, share}`)
to the browser streams of those standing there, not to the speaker, nor to
those who muted them or their sound, turned it off or hear voices as text.
The page (voice/speak_lines.js) makes it with Kokoro in a worker
(voice/speak_worker.js: kokoro-js's normaliser kept as voice/kokoro_text.js,
phonemised, the voice's style row, a blend's rows mixed) a sentence at a
time, and plays it through SpaceVoice (`play`: the same limiter, one's
level for them, from their figure); two lines waiting a speaker at most, two
heard at once, and a device judged too slow on its first three pieces stops
speaking them, saying so. `/me`'s Voice: "Typed lines spoken" on or off,
and one's voice, one of the hub's or a blend of two at a share (profile
voice settings `speak` and `as`); until chosen, one picked from one's
account. Tried with LiveKit and a browser: Ana's line, in her 60/40 Heart
and Bella blend, made and played in Ben's map page from the hub's files
alone. **Found on the owner's first try (2026-12-16):** Firefox's audio listener has no
`positionX` and the rest, so placing voices threw ten times a second
there: live voices played unplaced, and a typed line, placed as it starts,
never started. Now placed with `setPosition` and `setOrientation` where
those are missing, and a line starts even if placing it fails; tried in
headless Firefox. **Part 2, the listening page, built 2026-12-17:** the hub keeps the last
typed lines in memory (200, a minute at most, numbered); the page's ask
(`/space/voice/near?after=N`) gets those since, under 20 seconds old, in
its place, by the same rule as the live stream (`hearsSaid` in live.ts,
shared), and speaks them through SpeakLines as the map does; a line from
someone the page can't place is played evenly, not out of earshot. Tried
in a browser. **`/voice spoken on|off`, 2026-12-17:** in the chat (its
ticket carries `speak`) and a board's door (board 1.3: setVoice takes
`speak`, alone or with `hear`, and listChatPeople says it; the fork's door
keeps it from the people list). **Voice files of one's own, 2026-12-18 (decision 4.4):** a Kokoro voice
file (510 rows of 256 float32 numbers, 522,240 bytes; every number finite and
within ±8, real voices lying within ±3.2) from one's **node** (`.kokoro`,
listed as `application/x-kokoro-voice`, the node form `voice` at its one
size, not the admin's to set) or offered by a **board** one confirmed (leaf
1.3: manifest files of kind `voice`, with a `title`; the fork's
`atProto.publishing.voices`, at most 50), named from its file where it has
no title. `/me` offers them under **Your own**, alone or blended with one of
the hub's; one chosen is kept in the registry's `voice_file` (schema 51,
voice_files.ts) and served to listeners at `/voice/file/<sha256>`, checked;
a choice names it `f:<sha256>`, and the speech worker fetches it from there
(American English, unless blended with a British voice). The admin stops one
with `hubctl voice stop` (`voice files` lists them); stopped, or no longer
offered to its speaker, it isn't served and they speak in a voice the hub
picks. Tried on a scratch hub: a node's 50/50 Bella and George blend chosen
on `/me` and spoken by a listener's worker from the hub's copy. **Lines from
guests without an AT account:** nothing to do: a board's door gets a chat
ticket only for a member who confirmed the board with their account, so
every typed line comes with one. **Left:** other languages (4.10), and
mouths moving (4.9, step 6).

## 2f. Sound and moderation (the owner's direction, 2026-12-16)

**Settled with the owner (2026-12-16):** built **before step 4**, in this
order: (1) easier muting, "mute their sound" keeping their text, and the
limiter; (2) a place's room volume and voices off, with notices; (3) place
owners' and the hub's "no sound" (the hub's for ever or for a time, as
other blocks); (4) hub-wide moderators; (5) a board's other sysops and
those they give room rights, from the board. Step 4's phonemizer: as
recommended (4.2), a separate file with its licence and source.

The owner: all audio on by default; voice channels can be abused (music,
loud or annoying sounds) and the main answer is muting, so **muting must be
easy**, for real voices and typed lines spoken alike. **Place owners can turn
a person's sound off for good** in one place or all their places; **the
hub's admins can turn off all of a person's sound** on the hub. To build
with step 4 (its own step if it grows):

- **Muting, easier** (each listener, for themself): from a person's name or
  figure on the map, in 3D, in the chat and on the listening page, and from
  "who's speaking", one press. Today's mute hides their lines too; **add a
  "mute their sound" that keeps their text**, for someone whose words are
  fine but whose sound isn't. Per-person volume later if asked.
- **Loudness kept in bounds** for everyone: every voice and typed line
  through a limiter (a compressor) in each listener's browser, so nobody
  can be much louder than speech, whatever they send. Detecting music or
  noise automatically: later, if muting proves not enough.
- **A place owner's "no sound"** (the world store's owners of a place;
  for a board's rooms, the board's own operator): on a person, **in this
  place, or in all places one owns**, until lifted. The hub keeps it
  (a new table), and enforces it: their voice pass for that room can't
  publish (and the hub's sweep stops a publishing track within seconds),
  their typed lines there aren't spoken, and their spoken lines aren't
  sent there. **Their text still shows:** it's a sound ban, not a chat ban
  (owners keep any chat powers they have). They're told ("You can't be
  heard in the Workshop: its owner turned your sound off"). Set from the
  person's name in the place, with the owner's list of them on `/me` or
  the place's page, as other owner tools are.
- **The hub's "no sound"** (admins): a new block scope, **`sound`**,
  beside `space` and `room`, on the admin page and in `hubctl`: forever or
  for a time, with a reason, as other blocks are. Everywhere on the hub,
  as above.
- **Reports** already carry spoken lines; a report can say "loud or
  disruptive sound" as its reason, which admins see.

**Part 1 built 2026-12-16:** a mute of someone's sound alone (schema 43,
`space_mute.sound`; `mute=sound` on `/space/mute`; the pass's `hushed`,
never fetched; their text still in the chat and the door; "their sound
only" on `/me`); "Mute their sound" in the who panel where the hub has
voice; the names in "… is speaking" on the map and a who's-here list on
the listening page open the panel; a limiter (a compressor of its own) on
every voice. Figures on the map and in 3D keep their walk and face
presses: the panel is opened from names. Tried with two browsers and
LiveKit: Cara muting Ben's sound from the listening page, then from the
map's "is speaking", stopped his sound at once and after a reload, his
words still shown.

**Part 2 built 2026-12-16:** the people panel and a person's card,
shared by the map, the chat and the listening page (moderation_page.ts:
`hubPeople.render`, `hubWho.show` with their face, where they are, and
what else they're on): "People here" under the voice buttons on the map
and on the listening page, speaking ringed; the card's **volume for you**,
0 to 2, heard at once and kept on the hub (schema 44, `space_volume`;
`POST /space/volume`, `GET /space/volumes`, the pass's `volumes`; a gain
of its own for each voice in SpaceVoice); Escape closes it. Tried with two
browsers and LiveKit: the panel, the ring, the card, and Ben turned down
to 30% at once and kept. Left for H44: the card opens below the page's
lists, not by the person pressed; "how long here" waits for the world to
keep when someone arrived (its `since` is the last walk's).

**Part 3 built 2026-12-16:** a place's own sound (place_sound.ts, schema
45): room volume (0 to 100%) and voices off, for a time (1h, 2h, 1d) or
until changed, by its owners (BuildRights.owns: the hub's places' owners,
the admins, a board's sysop in its rooms); `POST /space/place/sound`, `GET`
with `may`; the pass's `placeVolume`, refused when off (and the sweep
sends everyone out), spoken lines refused; told by the hub's own chat
connection (`chat.announce`) and in the live model (space 1.23, a zone's
`sound`, its lexicon in the vision repo); timed ones lifted by the voice
sweep, and told. The map: the line above the people, voice stopped and
its button off while voices are off, **Room sound** (a details panel) for
those with the say; the listening page likewise; the chat's `/roomsound`
and its look; the door's look (fork). Tried with two browsers and
LiveKit: lowered to 30% played at 0.30 and shown on both pages; off
stopped both and refused a pass; on again restored both; the hub told the
room each time. Found and fixed on the way: stopping voice redrew the page,
which stopped it again (a loop); now it lets go first. Left: the door
can't set it yet (a board protocol call, with part 6); those given room
rights (part 6).

**Part 4 built 2026-12-16:** someone's sound off (sound_bans.ts, schema 46,
`sound_ban`; scopes place, owner (every place that owner owns, as asked)
and hub; for a time or until lifted, with a reason). Not a block scope as
first drafted: a table of its own, since it needs its place or owner. The
card's **Turn their sound off** (Here, In all your places, On the whole
hub, by what `GET /space/soundban` says one may) and its list with **Let
them be heard**; `POST /space/soundban` (and `lift`). Enforced: a
listen-only pass (`canPublish` false) and `silenced` text; the sweep's
`UpdateParticipant` silences a talker in place and gives it back when
lifted (SpaceVoice follows `ParticipantPermissionsChanged`: Talk off and
why, then "You can be heard here again"); spoken lines refused. Tried with
two browsers and LiveKit. Found on the way: the server's API names fields
as its protocol does (`can_publish`) and leaves out what's false, so the
sweep first silenced again and again and never gave it back; it reads
`can_publish` now, true alone counting.

**Part 5 built 2026-12-16:** the hub's moderators: a group of their own
(`admins.moderators`, `mods` by default, since the built-in
`group:moderators` already meant the admins and settings name it), named
by the root admin alone (the admin page's People: a Moderators section,
by DID or a signed-in @handle; or `hubctl group add mods`). They may turn
someone's sound off on the hub (and lift it), set any place's sound, send
someone to the entryway and keep them out of the space for a week at most
(`/space/admin`), never on an admin or another moderator; the hub's ban
text now says "its moderators". The card's hub row says "As this hub's
moderator" and offers no "for good". **Your places** (`/space/places`,
places_page.ts): a panel per place one has the say over (All places, for
admins and moderators), with who is there (the shared people list and
card), its sound controls, and its sound bans with Let them be heard;
the card's "In <place>" turns someone's sound off in the page's place
(`place` on `/space/soundban`). **Everyone** (`/space/everyone`): everyone
in the space now and those who left in the last hour (kept in memory),
the hub's sound bans and who is kept out, with Let back in. Both ask
every 5 seconds. Linked under the people panel for those they're for.
Tried in a browser: Ben silencing Dan in his garden from Your places;
Cara, a moderator, keeping Dan out for an hour from Everyone, and seeing
All places. Left: keep-out lists per place (a board's own, part 6).

**Part 6 built 2026-12-16:** a board's other sysops and room rights. The
board marks its sysops (its `sysops` group and its root, with an AT
account and shown) `sysop: true` in the presence report (board 1.2; kept
in `bbs_member.sysop`, schema 48), so nothing about them is published;
the hub gives them its owner's say over its rooms: their sound, someone's
sound off there, sending out and keeping out, its reports and mob
requests, and going into rooms its `enter` limits. A room record's
`rights` (sets, as `enter`; the vision repo's world/place lexicon) gives
others room rights there: its sound, someone's sound off there, and
sending out (not keeping out, nor the reports; not on its sysops). Rights
are left out of what an admin approves, so changing them reopens nothing.
The door's `/roomsound` (board.setRoomSound, `/api/bbs/roomsound`) sets
the sound of the place the member stands in, for those with the say;
Your places lists a board's rooms for its sysops and rights holders. The
fork reports the sysop flag, publishes `rights` and has `/roomsound`.

**A bug from step 2, fixed 2026-12-16:** the map's spoken-lines holder
was a variable named `words`, the same as the map's own `words()`, which
says a live object's values; set to null when the script ran, it made
every room with such an object stop drawing partway (no list, no 3D
switch), from step 2's deploy on. Found from the owner's console; renamed
`micWords`. The map now also draws on if the voice bar or the people panel
fail (said in the console), and a test checks every page script for a
variable named as one of its functions (`page_script_names.test.ts`).

**Who may do it** (the owner's, 2026-12-16):

- **A board's rooms:** the board's owner (its sysop), **any of the board's
  other sysops**, and **anyone they give room rights to**. Today the hub
  knows only the board's one sysop (board_places.ts); the board's other
  sysops and those it grants need to reach the hub, as a field in the
  board's records (with build_rights.ts step 7's builders), read by the
  hub as the board's say.
- **The hub's own places:** their owners, and anyone the owners give room
  rights to (as owners name builders now).
- **Hub-wide moderators,** named by the hub's root admin: a new role below
  admin (a `moderators` group beside `admins`, `hubctl group add
  moderators @handle`, and on the admin page), who may **mute or turn off
  someone's sound across the hub, send them out of a place, or keep them
  out of the common space for a time**, without the rest of an admin's
  powers (keys, config, approvals). Their actions logged with who did
  them, as admins' are, and listed for the admins.

**Panels and pages for people** (the owner's, 2026-12-16):

- **In 3D (and VR, when the viewer has it):** point at a person, near or
  far, and act on them there: a small menu by them with their name, their
  volume, mute, mute their sound, report, and an owner's or moderator's
  powers. On a desktop, a press that doesn't clash with walking up and
  facing (a modifier, or a "people" pointer mode); in VR, the controller's
  ray and trigger.
- **On the page: a people panel** for the place one is in, replacing the
  bare names list on the map and the listening page: everyone here,
  speaking marked; press one for **their card** (picture, name and handle,
  their board, how long here) and **per-person controls**: their volume,
  mute their sound, mute, report, and, for those with the power, no sound
  here or in all one's places, send out, keep out.
- **Owners of several places: a "Your places" page** of its own (a
  separate browser page), a panel for each place they own or hold room
  rights in: who's there now, the place's sound (room volume, voices off),
  and its no-sound and keep-out lists.
- **The hub's admins and moderators: an "All places" page** like it for
  every place on the hub, and **an "Everyone" page**: everyone signed in to
  the hub now (and lately), wherever they are, with the hub-wide controls
  (no sound, send to the entryway, block, for a time or for good).
- These pages update as people come and go (from the live stream, or by
  asking every few seconds).

**Order, revised with this:** (2) the people panel and person card with
per-person volume; (3) a place's sound (room volume, voices off, notices);
(4) owners' and the hub's no sound; (5) moderators, "Your places", "All
places" and "Everyone"; (6) a board's other sysops and their grants;
pointing at people in 3D with the viewer's next work, in VR when it comes.

**A place's own sound** (the owner's, 2026-12-16), for its owners and
those with room rights:

- **Room volume:** lower everyone's voices in the place (say to 30%),
  as when showing a stream or a film there, so the show is heard over
  the talk; back to full when done.
- **Voices off:** no voice and no typed lines spoken in the place until
  turned back on, so everyone uses text; spoken lines stop with it.
  (The place's stream or radio, if any, goes on; it has its own switch.)
- **Told to everyone:** those in the place when it changes ("Ana turned
  voices off in the Workshop: text only for now"), and anyone arriving
  while it lasts, on the map, in 3D, in the chat and the door, and on the
  listening page; the voice button shows it ("voices off here").
- Kept by the hub with the place (not a version of its build), so it's
  on for everyone at once, and lasts until lifted (or, optionally, for a
  time: "for 2 hours").

## 2g. Step 6, mouths moving: built 2026-12-18

The five mouth shapes VRM names (aa, ih, ou, ee, oh), 0 to 1 each, worked
out in each listener's browser and drawn in the 3D view; nothing new is
sent and nothing is downloaded (voice/mouths.js, web/mouth_shapes.js).

- **Typed lines spoken:** the speech worker turns each piece's sounds
  (Kokoro's IPA, as phonemised) into shapes by a table (open vowels aa,
  front ih and ee, back oh and ou, the lips closed for m, b and p, a little
  open for other consonants, closed at pauses), spread over the piece's
  length (vowels held about twice as long as consonants, a little closed
  at each end), and sends them with its audio; voice reads the shape at
  the moment it's playing, moving into the next.
- **Live voices:** an analyser after each voice's limiter (so one's own
  level for them doesn't matter): its loudness opens the mouth (quickly,
  closing a little slower), and how bright it sounds (the centre of its
  speech band) shapes it, dull rounder (oh, ou), bright wider (ee, ih).
  One's own mouth from one's own mic, while it's on.
- **Drawn:** each frame, before the VRMs' update, on a VRM look's
  expressions, else on a model's VRChat mouth keys (`vrc.v_aa`, `v_ih`,
  `v_ou`, `v_e`, `v_oh`); closed again when its person stops.
- **Tried:** Revali's face rendered closed, on aa and on oh; a typed line
  spoken through LiveKit giving all five shapes in a listener's 3D view;
  one's own mouth following the mic; a listener getting a live speaker's.
- **Later:** shapes from a model on the speaker's side, sent beside the
  voice (decision 6's OpenLipSync-like model: a download and its licence
  to check first), for live voices more like speech than loudness alone;
  a talking sprite on the 2D map; blinking and the other expressions
  (build_avatars.md phase 2).

## 3. Later

- Voices of one's own made from one's own recordings, on one's node.
- Spoken commands (`go north` said aloud), already allowed for by the
  places design (one way of moving, from text, voice or a map).
- Sign-language avatars from text, if good models appear.
