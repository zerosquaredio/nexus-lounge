//  Voice in places (build_voice.md §2a), for the map's page: the room of
//  the place someone stands in, on the hub's own LiveKit server, joined by
//  a pass the hub gives (POST /space/voice/pass, voice.ts). Each voice is
//  heard from where its speaker stands, in the listener's own browser (Web
//  Audio): fading over about 15 m and gone past 25, by the camera in 3D and
//  by one's own spot on the map. Only the nearest eight speakers are
//  fetched at once. The mic is off until its button is pressed. Nothing is
//  kept: not by the hub, and in the browser only the mic and speakers
//  chosen.
//
//  The page gives it what only it knows:
//
//      new SpaceVoice({
//          pass: () => Promise<{ url, room, token, place }>,  the hub's answer
//          ears: () => { x, y, z, ahead: { x, y, z } } | null,  where one hears from
//          where: did => { x, y, z } | null,  a speaker's spot in one's place,
//                                             null if not there (or muted)
//          speaking: dids => void,  who's speaking now (one's own DID too)
//          say: text => void,  what to tell the person
//          mic: (track, context, words) => void,  the mic's track while
//              it's on, null when off; words, the pass's word on writing
//              down what one says (space_words.js)
//          elsewhere: () => void,  optional: voice stopped here, being on
//              in another page or tab for the same person
//          silenced: text => void,  optional: one's sound was turned off
//              here (a sound ban, §2f): the mic is off, and stays off
//          flat: true,  optional: every voice in reach heard evenly, from
//              nowhere in particular (the listening page, for someone with
//              no view to place voices in)
//      })
//
//  volume(v), 0 to 1, sets how loud all of it is; placeVolume(v), 0 to 1,
//  the place's own level, as its owners set it (the pass's placeVolume,
//  and the live model's as it changes). hush(did, on): someone's
//  sound muted, or not, at once (the pass's hushed, those whose sound one
//  muted on the hub, aren't fetched either). level(did, v), 0 to 2: how
//  loud one person is for this listener (the pass's volumes, as they set
//  them on the hub).
//
//  Every voice goes through a limiter of its own, so nobody can be much
//  louder than speech, whatever they send (build_voice.md §2f).
//
//  mouths(): each speaker's mouth shapes now (step 6, mouths.js), by DID,
//  one's own too: a typed line's from its sounds, a live voice's from how
//  it sounds here; for the view to draw.
//
//  The mic and speakers are those chosen on /me (voice_devices.js), and
//  change with it while voice is on.
//
//  Someone who chose to hear others as text alone (the pass's
//  words.hear, build_voice.md §2b) fetches nobody's voice; they can still
//  be heard.

import { DisconnectReason, Room, RoomEvent, Track } from '../vendor/livekit/livekit-client.esm.mjs';
import { VoiceDevices } from './voice_devices.js';
import { Loudness, shapeAt } from './mouths.js';

//  how far voices carry: full within Near, gone at Far, in metres
const Near = 2;
const Far = 25;
//  how many speakers are fetched at once, the nearest
const MostHeard = 8;
//  how often who's heard, and from where, is worked out again (ms)
const PlaceEvery = 100;
const ChooseEvery = 1000;
//  how soon after being cut off it asks to join again (ms)
const RejoinMs = 5000;

export class SpaceVoice {
    constructor(page) {
        this.page = page;
        this.room = null;
        this.place = null;
        this.mic = false;
        //  by DID: { source, panner, element }
        this.heard = new Map();
        this.context = null;
        this.timers = [];
        this.joining = null;
        this.stopped = false;
        //  the pass's word on spoken lines: { model, write, hear }
        this.words = null;
        //  everything heard goes through this, for the volume
        this.output = null;
        this.loudness = 1;
        this.placeLevel = 1;
        this.unwatch = null;
        //  by DID: those whose sound one muted (§2f), and how loud one set
        //  each (1 if not)
        this.hushed = new Set();
        this.levels = new Map();
        //  why one can't be heard here, if one can't (the pass's silenced)
        this.silenced = null;
        //  typed lines being spoken (build_voice.md §2e): { did, source,
        //  limiter, gain, panner }, each placed as voices are
        this.lines = new Set();
        //  one's own mic, for one's own mouth: { source, loud }
        this.own = null;
    }

    //  Each speaker's mouth shapes now (step 6): a typed line's by its
    //  sounds while it plays, else a live voice's by how it sounds
    mouths() {
        const out = new Map();
        if (!this.context) {
            return out;
        }
        for (const [did, h] of this.heard) {
            if (h.loud && !this.hushed.has(did)) {
                out.set(did, h.loud.read());
            }
        }
        if (this.own && this.mic && this.room) {
            out.set(this.room.localParticipant.identity, this.own.loud.read());
        }
        const now = this.context.currentTime;
        for (const l of this.lines) {
            if (l.visemes && undefined !== l.started) {
                out.set(l.did, shapeAt(l.visemes, now - l.started));
            }
        }
        return out;
    }

    //  How loud one person is, for this listener alone, 0 to 2
    level(did, v) {
        const to = Math.max(0, Math.min(2, Number(v)));
        if (Number.isNaN(to)) {
            return;
        }
        this.levels.set(did, to);
        const h = this.heard.get(did);
        if (h) {
            h.gain.gain.setTargetAtTime(to, this.context.currentTime, 0.05);
        }
    }

    //  Someone's sound muted (or not), now
    hush(did, on) {
        if (on) {
            this.hushed.add(did);
        } else {
            this.hushed.delete(did);
        }
        this.choose();
    }

    //  How loud everything heard is, 0 to 1
    volume(v) {
        this.loudness = Math.max(0, Math.min(1, Number(v) || 0));
        this.setOutput();
    }

    //  The place's own level (its owners lowering voices there, §2f)
    placeVolume(v) {
        const to = Math.max(0, Math.min(1, Number(v)));
        this.placeLevel = Number.isNaN(to) ? 1 : to;
        this.setOutput();
    }

    setOutput() {
        if (this.output) {
            this.output.gain.setTargetAtTime(this.loudness * this.placeLevel, this.context.currentTime, 0.05);
        }
    }

    //  Joined to hear (from a press of a button: browsers play nothing
    //  until asked)
    async start() {
        this.context = new AudioContext();
        await VoiceDevices.useSpeakers(this.context);
        await this.context.resume();
        this.unwatch = VoiceDevices.watch(() => this.devicesChanged());
        this.output = new GainNode(this.context, { gain: this.loudness * this.placeLevel });
        this.output.connect(this.context.destination);
        this.timers.push(setInterval(() => this.placeVoices(), PlaceEvery));
        this.timers.push(setInterval(() => this.choose(), ChooseEvery));
        await this.follow();
    }

    //  Into the room of the place one stands in now, out of the last
    async follow() {
        if (this.stopped) {
            return;
        }
        if (this.joining) {
            return this.joining;
        }
        this.joining = this.join().finally(() => {
            this.joining = null;
        });
        return this.joining;
    }

    //  How joining goes, for the page to show (where it asks): 'joining',
    //  'on' (in a place's room), or 'failed' (said why, through say)
    tell(state) {
        if (this.page.state) {
            this.page.state(state);
        }
    }

    async join() {
        let pass;
        if (!this.room) {
            this.tell('joining');
        }
        try {
            pass = await this.page.pass();
        } catch (e) {
            this.page.say(e && e.message ? e.message : 'Voice is not available right now.');
            this.tell('failed');
            return;
        }
        if (this.stopped || (this.room && pass.place === this.place)) {
            return;
        }
        await this.leave();
        const room = new Room({ adaptiveStream: false, dynacast: false, audioCaptureDefaults: VoiceDevices.micConstraints() });
        room.on(RoomEvent.TrackSubscribed, (track, pub, who) => this.hear(track, who.identity));
        room.on(RoomEvent.TrackUnsubscribed, (track, pub, who) => this.unhear(who.identity));
        room.on(RoomEvent.ParticipantDisconnected, who => this.unhear(who.identity));
        room.on(RoomEvent.ActiveSpeakersChanged, speakers => this.page.speaking(speakers.map(s => s.identity)));
        //  one's sound turned off while here (the hub's sweep): the mic off
        room.on(RoomEvent.ParticipantPermissionsChanged, (prev, who) => {
            if (who !== room.localParticipant || !who.permissions) {
                return;
            }
            if (!who.permissions.canPublish) {
                this.mic = false;
                this.silenced = this.silenced || "You can't be heard here now: your sound was turned off. You can still listen, and type.";
                this.tellMic(false);
                this.tellSilenced();
            } else if (this.silenced) {
                //  the ban lifted: the mic may go on again
                this.silenced = null;
                this.tellSilenced();
                this.page.say('You can be heard here again.');
            }
        });
        //  sent out (the hub keeps each room to who may be in it) or cut
        //  off: asked again in a moment, which lets them back in if they
        //  may be, or says why not. But not when they joined again from
        //  another page (the map and the listening page, say): the newer
        //  one keeps it, and this one stops, rather than each taking it
        //  back from the other in turn
        room.on(RoomEvent.Disconnected, reason => {
            if (this.room === room && DisconnectReason.DUPLICATE_IDENTITY === reason) {
                this.room = null;
                this.place = null;
                for (const did of [...this.heard.keys()]) {
                    this.unhear(did);
                }
                this.page.speaking([]);
                this.tellMic(false);
                this.stopped = true;
                if (this.page.elsewhere) {
                    this.page.elsewhere();
                }
                this.page.say('Voice is on in another page or tab now, so it stopped here.');
                return;
            }
            if (this.room === room) {
                this.room = null;
                this.place = null;
                for (const did of [...this.heard.keys()]) {
                    this.unhear(did);
                }
                this.page.speaking([]);
                if (!this.stopped) {
                    this.tell('joining');
                    setTimeout(() => this.follow(), RejoinMs);
                }
            }
        });
        try {
            await room.connect(pass.url, pass.token, { autoSubscribe: false });
        } catch (e) {
            this.page.say('Voice could not reach its server: try again in a moment.');
            this.tell('failed');
            return;
        }
        this.room = room;
        this.tell('on');
        this.place = pass.place;
        this.words = pass.words || null;
        this.hushed = new Set(Array.isArray(pass.hushed) ? pass.hushed : []);
        this.levels = new Map(Object.entries(pass.volumes && 'object' === typeof pass.volumes ? pass.volumes : {}));
        this.placeVolume('number' === typeof pass.placeVolume ? pass.placeVolume : 1);
        const was = this.silenced;
        this.silenced = 'string' === typeof pass.silenced ? pass.silenced : null;
        if (this.silenced) {
            this.mic = false;
        }
        //  told when it starts, and when it's over (null)
        if (this.silenced !== was) {
            this.tellSilenced();
        }
        if (this.mic) {
            await this.setMic(true);
        }
        this.choose();
    }

    async leave() {
        const room = this.room;
        this.room = null;
        for (const did of [...this.heard.keys()]) {
            this.unhear(did);
        }
        if (room) {
            await room.disconnect();
        }
        this.page.speaking([]);
        this.tellMic(false);
    }

    //  The page told of the mic's track, for writing down what's said
    tellMic(on) {
        const pub = on && this.room ? this.room.localParticipant.getTrackPublication(Track.Source.Microphone) : null;
        const track = pub && pub.track ? pub.track.mediaStreamTrack : null;
        this.ownMouth(track);
        if (!this.page.mic) {
            return;
        }
        this.page.mic(track, this.context, this.words);
    }

    //  One's own mouth from one's own mic, while it's on (step 6)
    ownMouth(track) {
        if (this.own) {
            this.own.source.disconnect();
            this.own = null;
        }
        if (track && this.context) {
            const source = this.context.createMediaStreamSource(new MediaStream([track]));
            const analyser = new AnalyserNode(this.context);
            source.connect(analyser);
            this.own = { source, loud: new Loudness(analyser) };
        }
    }

    //  The mic on or off (the browser asks first, the first time)
    async setMic(on) {
        if (on && this.silenced) {
            this.tellSilenced();
            return false;
        }
        this.mic = on;
        if (!this.room) {
            return on;
        }
        try {
            await this.room.localParticipant.setMicrophoneEnabled(on);
        } catch (e) {
            this.mic = false;
            this.page.say('The browser did not let voice use the mic.');
        }
        this.tellMic(this.mic);
        return this.mic;
    }

    //  Another mic or speakers chosen (on /me, in another tab): taken up
    //  now, the mic's new track handed on for writing down what's said.
    //  Still asked as a preference, so a mic that's gone falls back to the
    //  system's rather than failing
    async devicesChanged() {
        await VoiceDevices.useSpeakers(this.context);
        if (!this.room) {
            return;
        }
        this.room.options.audioCaptureDefaults = VoiceDevices.micConstraints();
        const pub = this.room.localParticipant.getTrackPublication(Track.Source.Microphone);
        if (!pub || !pub.audioTrack) {
            return;
        }
        try {
            await pub.audioTrack.restartTrack(VoiceDevices.micConstraints());
        } catch (e) {
            this.page.say('Voice could not change to the mic chosen: it keeps the one it had.');
        }
        if (this.mic) {
            this.tellMic(true);
        }
    }

    tellSilenced() {
        if (this.page.silenced) {
            this.page.silenced(this.silenced);
        } else if (this.silenced) {
            this.page.say(this.silenced);
        }
    }

    //  The nearest speakers fetched, the rest let go
    choose() {
        if (!this.room) {
            return;
        }
        const near = [];
        for (const who of this.room.remoteParticipants.values()) {
            const pub = who.getTrackPublication(Track.Source.Microphone);
            if (!pub) {
                continue;
            }
            if (this.hushed.has(who.identity)) {
                if (pub.isSubscribed) {
                    pub.setSubscribed(false);
                }
                continue;
            }
            const at = this.page.where(who.identity);
            const ears = this.page.ears();
            const far = at && ears ? Math.hypot(at.x - ears.x, at.z - ears.z) : Infinity;
            near.push({ pub, far });
        }
        near.sort((a, b) => a.far - b.far);
        near.forEach((n, i) => {
            const want = i < MostHeard && n.far < Far && !(this.words && 'text' === this.words.hear);
            if (n.pub.isSubscribed !== want) {
                n.pub.setSubscribed(want);
            }
        });
    }

    //  A voice into the room's sound, from where its speaker stands
    hear(track, did) {
        if (track.kind !== Track.Kind.Audio || !this.context) {
            return;
        }
        this.unhear(did);
        const stream = new MediaStream([track.mediaStreamTrack]);
        //  (Chrome plays a far voice into Web Audio only while an element
        //  plays it too: one, silent)
        const element = new Audio();
        element.muted = true;
        element.srcObject = stream;
        element.play().catch(() => {});
        const source = this.context.createMediaStreamSource(stream);
        const { limiter, gain, panner } = this.chain(did);
        source.connect(limiter).connect(gain).connect(panner).connect(this.output);
        //  how it sounds, for their mouth (after the limiter, before one's
        //  own level for them, so the mouth moves however loud one set them)
        const analyser = new AnalyserNode(this.context);
        limiter.connect(analyser);
        this.heard.set(did, { source, limiter, gain, panner, element, analyser, loud: new Loudness(analyser) });
        this.placeVoices();
    }

    //  What every voice goes through: loud sound (music, noise, shouting
    //  into the mic) held down to about speech's level, this voice's alone,
    //  so it doesn't push the others down with it; how loud one set them;
    //  and where they stand
    chain(did) {
        const limiter = new DynamicsCompressorNode(this.context, { threshold: -20, knee: 6, ratio: 12, attack: 0.003, release: 0.25 });
        const panner = new PannerNode(this.context, { panningModel: 'HRTF', distanceModel: 'linear', refDistance: Near, maxDistance: Far, rolloffFactor: 1 });
        const gain = new GainNode(this.context, { gain: this.levels.get(did) ?? 1 });
        return { limiter, gain, panner };
    }

    //  A typed line spoken (build_voice.md §2e): |samples| at |rate|, from
    //  where |did| stands, as their voice would be. Resolves when it has
    //  played (at once if it can't: voice off, or their sound muted)
    play(did, samples, rate, visemes) {
        if (!this.context || !this.output || this.hushed.has(did) || 0 === (this.levels.get(did) ?? 1)) {
            return Promise.resolve();
        }
        const buffer = new AudioBuffer({ length: samples.length, sampleRate: rate, numberOfChannels: 1 });
        buffer.copyToChannel(samples, 0);
        const source = new AudioBufferSourceNode(this.context, { buffer });
        const { limiter, gain, panner } = this.chain(did);
        source.connect(limiter).connect(gain).connect(panner).connect(this.output);
        //  (its mouth's shapes, from when it starts)
        const line = { did, source, limiter, gain, panner, typed: true, visemes: Array.isArray(visemes) ? visemes : null };
        this.lines.add(line);
        //  (placed where it can be: heard regardless)
        try {
            this.placeVoices();
        } catch (e) {
            //  heard from the middle
        }
        return new Promise(resolve => {
            source.onended = () => {
                for (const n of [source, limiter, gain, panner]) {
                    n.disconnect();
                }
                this.lines.delete(line);
                resolve();
            };
            source.start();
            line.started = this.context.currentTime;
        });
    }

    unhear(did) {
        const h = this.heard.get(did);
        if (!h) {
            return;
        }
        h.source.disconnect();
        h.limiter.disconnect();
        h.gain.disconnect();
        h.panner.disconnect();
        h.analyser?.disconnect();
        h.element.srcObject = null;
        this.heard.delete(did);
    }

    //  Each voice from its speaker's spot, heard from one's ears
    placeVoices() {
        const ears = this.page.ears();
        if (!this.context || !ears) {
            return;
        }
        const l = this.context.listener;
        const t = this.context.currentTime;
        const set = (param, v) => param.setTargetAtTime(v, t, 0.05);
        //  where one hears from: Firefox's listener has no positionX and the
        //  rest, only the older setPosition and setOrientation
        if (l.positionX) {
            set(l.positionX, ears.x);
            set(l.positionY, ears.y);
            set(l.positionZ, ears.z);
            set(l.forwardX, ears.ahead.x);
            set(l.forwardY, ears.ahead.y);
            set(l.forwardZ, ears.ahead.z);
            set(l.upX, 0);
            set(l.upY, 1);
            set(l.upZ, 0);
        } else {
            l.setPosition(ears.x, ears.y, ears.z);
            l.setOrientation(ears.ahead.x, ears.ahead.y, ears.ahead.z, 0, 1, 0);
        }
        for (const [did, h] of [...this.heard, ...[...this.lines].map(l => [l.did, l])]) {
            const at = this.page.where(did);
            //  gone from the place, or muted: silent till chosen again;
            //  heard evenly, where the page asks: at one's ears; a typed
            //  line from someone the page can't place (in the chat alone),
            //  evenly too
            const flat = (at && this.page.flat) || (!at && h.typed);
            const p = flat ? ears : at || { x: ears.x + Far * 4, y: ears.y, z: ears.z };
            set(h.panner.positionX, p.x);
            set(h.panner.positionY, flat ? ears.y : (p.y || 0) + 1.5);
            set(h.panner.positionZ, p.z);
        }
    }

    async stop() {
        this.stopped = true;
        if (this.unwatch) {
            this.unwatch();
            this.unwatch = null;
        }
        for (const t of this.timers) {
            clearInterval(t);
        }
        await this.leave();
        await this.context?.close();
    }
}
