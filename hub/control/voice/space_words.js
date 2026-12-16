//  Spoken lines (build_voice.md §2b): what someone says aloud, written down
//  in their own browser and said in their place's chat as theirs ("Ana
//  says aloud, …"), so people reading the place in text, the door
//  included, aren't left out. Only finished lines: the browser hears where
//  speech stops, and each stretch of speech up to a pause (or fifteen
//  seconds) is handed to Whisper (words_worker.js) and the words sent to
//  the hub. The sound itself goes nowhere but the worker, and is kept
//  nowhere.
//
//  Where the words aren't written down (the person turned it off, the hub
//  has no model, or this device can't keep up), text readers are told
//  instead that they're speaking ("is speaking (not written down)"), at
//  most once a minute.
//
//  The page gives it:
//
//      new SpaceWords({
//          model: 'tiny' | 'base' | null,  null: not written down
//          said: text => Promise,  a line, to the hub
//          unwritten: () => Promise,  "speaking, not written down", to the hub
//          say: text => void,  what to tell the person
//      })
//
//  and the mic's track while it's on: listen(track, context), quiet().

//  the mic's sound, a tenth of a second a piece, at 16 kHz
const Rate = 16000;
const ChunkMs = 100;
//  speech: louder than the room's quiet by this much, and never quieter
//  than this
const OverQuiet = 3;
const Faintest = 0.008;
//  a line starts after this much speech, takes in this much before it,
//  ends after this much quiet, and is cut at the longest
const StartChunks = 2;
const BeforeChunks = 3;
const EndChunks = 7;
const MostChunks = 150;
//  shorter speech than this is a cough, not a line
const LeastSpeech = 4;
//  lines waiting for Whisper, at most; more and the device can't keep up
const MostWaiting = 2;
//  how slow Whisper may be, as its time over the line's, before the
//  device is found too slow: judged on the first few lines
const Slowest = 1.0;
const Judged = 3;
//  "not written down" at most this often (ms)
const UnwrittenEvery = 60000;

//  what Whisper is known to make of noise and silence
const Noise = /^(?:you|thank you for watching|thanks for watching|subtitles by .*|\.+|…)$/;

function plain(text) {
    return text.replace(/\s+/g, ' ').trim();
}

//  A device that can't run Whisper fast enough, without trying: a phone or
//  tablet without a graphics card the browser will use
function seemsSlow() {
    const ua = navigator.userAgentData;
    const mobile = ua ? ua.mobile : /Mobi|Android|iPhone|iPad/.test(navigator.userAgent);
    return mobile && !navigator.gpu;
}

export class SpaceWords {
    constructor(page) {
        this.page = page;
        this.worker = null;
        this.ready = false;
        this.writing = !!page.model;
        this.node = null;
        this.source = null;
        //  the line being heard: its chunks, and how much is speech
        this.before = [];
        this.line = null;
        this.speech = 0;
        this.hush = 0;
        this.loud = 0;
        this.floor = Faintest;
        //  lines sent to Whisper and not yet back: id -> length (ms)
        this.waiting = new Map();
        this.next = 1;
        this.timings = [];
        this.unwrittenAt = -Infinity;
        if (this.writing && seemsSlow()) {
            this.notWritten("Your words aren't written down for text readers on this device: it can't keep up. Others are told you're speaking.");
        }
        if (this.writing) {
            this.startWorker();
        }
    }

    startWorker() {
        this.worker = new Worker('/voice/words_worker.js', { type: 'module' });
        this.worker.onmessage = e => this.heard(e.data);
        this.worker.onerror = () => this.notWritten("Your words can't be written down here. Others are told you're speaking.");
        this.worker.postMessage({ type: 'load', model: this.page.model });
    }

    //  The mic's track, while it's on
    async listen(track, context) {
        this.detach();
        const stream = new MediaStream([track]);
        await context.audioWorklet.addModule('/voice/words_capture.js');
        this.source = context.createMediaStreamSource(stream);
        this.node = new AudioWorkletNode(context, 'words-capture', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1 });
        this.node.port.onmessage = e => this.chunk(e.data);
        this.source.connect(this.node);
    }

    //  The mic off: what was being said is finished as it is
    quiet() {
        if (this.line) {
            this.finish();
        }
        this.detach();
    }

    detach() {
        if (this.source) {
            this.source.disconnect();
        }
        if (this.node) {
            this.node.port.onmessage = null;
            this.node.disconnect();
        }
        this.source = null;
        this.node = null;
    }

    //  A tenth of a second of sound: speech or not, by how loud it is over
    //  the room's own quiet, which it follows (down at once, up slowly)
    chunk(samples) {
        let sum = 0;
        for (let i = 0; i < samples.length; i++) {
            sum += samples[i] * samples[i];
        }
        const level = Math.sqrt(sum / samples.length);
        const speech = level > Math.max(Faintest, this.floor * OverQuiet);
        this.floor = level < this.floor ? this.floor * 0.7 + level * 0.3 : this.floor * 0.995 + level * 0.005;
        if (!this.line) {
            this.before.push(samples);
            if (this.before.length > BeforeChunks + StartChunks) {
                this.before.shift();
            }
            this.loud = speech ? this.loud + 1 : 0;
            if (this.loud >= StartChunks) {
                this.line = this.before.slice();
                this.before = [];
                this.speech = this.loud;
                this.hush = 0;
                this.began();
            }
            return;
        }
        this.line.push(samples);
        if (speech) {
            this.speech++;
            this.hush = 0;
        } else {
            this.hush++;
        }
        if (this.hush >= EndChunks || this.line.length >= MostChunks) {
            this.finish();
        }
    }

    //  Someone started speaking: where it isn't written down, text readers
    //  are told
    began() {
        if (!this.writing && performance.now() - this.unwrittenAt > UnwrittenEvery) {
            this.unwrittenAt = performance.now();
            this.page.unwritten().catch(() => {});
        }
    }

    finish() {
        const line = this.line;
        const speech = this.speech;
        this.line = null;
        this.speech = 0;
        this.hush = 0;
        this.loud = 0;
        if (!this.writing || !line || speech < LeastSpeech) {
            return;
        }
        const audio = new Float32Array(line.length * (Rate * ChunkMs) / 1000);
        line.forEach((c, i) => audio.set(c, i * c.length));
        //  more waiting than Whisper can get through: the oldest let go
        if (this.waiting.size >= MostWaiting) {
            this.timings.push(Infinity);
            this.judge();
            if (!this.writing) {
                return;
            }
        }
        const id = this.next++;
        this.waiting.set(id, (audio.length / Rate) * 1000);
        this.worker.postMessage({ type: 'words', id, audio }, [audio.buffer]);
    }

    heard(m) {
        if ('ready' === m.type) {
            this.ready = true;
        } else if ('failed' === m.type) {
            this.notWritten("Your words can't be written down here. Others are told you're speaking.");
        } else if ('words' === m.type) {
            const length = this.waiting.get(m.id);
            this.waiting.delete(m.id);
            if (undefined === length || !this.writing) {
                return;
            }
            this.timings.push(m.ms / length);
            this.judge();
            const text = plain(m.text);
            //  nothing, or only a note in brackets ("[music]", "(laughs)")
            if (!text || /^[[(].*[\])]$/.test(text) || Noise.test(text.toLowerCase().replace(/[.!?,]+$/, ''))) {
                return;
            }
            this.page.said(text).catch(() => {});
        }
    }

    //  On the first few lines: too slow on most of them, and words stop
    //  being written down on this device
    judge() {
        const first = this.timings.slice(0, Judged);
        const slow = first.filter(t => t > Slowest).length;
        if (first.length >= 2 && slow >= 2) {
            this.notWritten("Your words aren't written down for text readers on this device: it can't keep up. Others are told you're speaking.");
        }
    }

    notWritten(why) {
        if (!this.writing) {
            return;
        }
        this.writing = false;
        this.waiting.clear();
        if (this.worker) {
            this.worker.terminate();
            this.worker = null;
        }
        this.page.say(why);
    }

    stop() {
        this.detach();
        this.line = null;
        if (this.worker) {
            this.worker.terminate();
            this.worker = null;
        }
    }
}
