# Build: voice at every level

Status: drafted 2026-12-09 from the owner's direction that day (from
reviewing Resonite's Babbelite, [resonite_review.md](resonite_review.md)
§9). Decisions 1 and 2 are the owner's; 3 to 10 accepted the same day:
all settled. Nothing built. Hub plan H37.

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

## 3. Later

- Voices of one's own made from one's own recordings, on one's node.
- Spoken commands (`go north` said aloud), already allowed for by the
  places design (one way of moving, from text, voice or a map).
- Sign-language avatars from text, if good models appear.
