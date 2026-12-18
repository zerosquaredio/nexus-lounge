//  Typed lines spoken (build_voice.md §2e), for the pages with voice: a
//  line someone types in the place one stands in, which the hub sends on
//  the live stream (space.said) with the voice they speak in, made into
//  speech here by Kokoro (speak_worker.js) and played from where they
//  stand, through the voice's own sound (space_voice.js play), so their
//  volume, a mute of their sound and the place's level all hold.
//
//  Not everything is spoken: for each speaker at most two lines wait (more
//  and the oldest is let go: it's still in the chat), and at most two are
//  heard at once. A line is spoken a sentence at a time, the first heard
//  while the next is made. If this device can't make speech about as fast
//  as it's heard, judged on the first few pieces, typed lines aren't
//  spoken here, and the person is told; the lines are still read.
//
//  The page gives it:
//
//      new SpeakLines({
//          voice: () => SpaceVoice | null,  the voice playing in this page
//          say: text => void,  what to tell the person
//      })
//
//  and each line from the live stream: line({ person, text, voice }).

//  per speaker, lines waiting at most; at once, lines heard at most
const MostWaiting = 2;
const MostHeard = 2;
//  how slow speech may be made, as its time over the time it's heard,
//  before the device is found too slow: judged on the first few pieces
const Slowest = 2.5;
const Judged = 3;

export class SpeakLines {
    constructor(page) {
        this.page = page;
        this.worker = null;
        this.ready = null;
        this.off = false;
        //  by DID: lines waiting, [{ text, voice }]
        this.waiting = new Map();
        //  being made or heard now: by line id, { did, pieces: [], made,
        //  playing }
        this.now = new Map();
        this.next = 1;
        this.judged = [];
    }

    line(m) {
        if (this.off || !m || 'string' !== typeof m.person || 0 !== m.person.indexOf('person:did:') || 'string' !== typeof m.text) {
            return;
        }
        const did = m.person.slice(7);
        const list = this.waiting.get(did) || [];
        list.push({ text: m.text, voice: m.voice });
        while (list.length > MostWaiting) {
            list.shift();
        }
        this.waiting.set(did, list);
        this.start().then(() => this.take(), () => {});
    }

    //  The worker, loaded once
    start() {
        if (!this.ready) {
            this.worker = new Worker('/voice/speak_worker.js', { type: 'module' });
            this.ready = new Promise((resolve, reject) => {
                this.worker.onmessage = e => {
                    const m = e.data;
                    if ('ready' === m.type) {
                        resolve();
                    } else if ('failed' === m.type) {
                        this.stop("Typed lines can't be spoken here: the hub's speech didn't load.");
                        reject(new Error(m.why));
                    } else {
                        this.heard(m);
                    }
                };
            });
            this.worker.postMessage({ type: 'load' });
        }
        return this.ready;
    }

    //  The next line to make, from whoever's waited longest, while fewer
    //  than MostHeard are under way
    take() {
        if (this.off || this.now.size >= MostHeard) {
            return;
        }
        for (const [did, list] of this.waiting) {
            if (![...this.now.values()].some(l => l.did === did) && list.length) {
                const { text, voice } = list.shift();
                if (!list.length) {
                    this.waiting.delete(did);
                }
                const id = this.next++;
                this.now.set(id, { did, pieces: [], made: false, playing: false });
                this.worker.postMessage({ type: 'speak', id, text, voice });
                return this.take();
            }
        }
    }

    //  A piece made (or the line ended): heard in turn
    heard(m) {
        const line = this.now.get(m.id);
        if (!line) {
            return;
        }
        if ('done' === m.type) {
            line.made = true;
        } else if ('audio' === m.type) {
            line.pieces.push({ samples: m.samples, visemes: m.visemes });
            line.made = !!m.last;
            this.judge(m.ms, m.samples.length / m.rate);
            line.rate = m.rate;
        }
        this.play(m.id);
    }

    play(id) {
        const line = this.now.get(id);
        const voice = this.page.voice();
        if (!line || line.playing) {
            return;
        }
        if (!line.pieces.length) {
            if (line.made) {
                this.now.delete(id);
                this.take();
            }
            return;
        }
        line.playing = true;
        const { samples, visemes } = line.pieces.shift();
        (voice ? voice.play(line.did, samples, line.rate, visemes) : Promise.resolve()).then(() => {
            line.playing = false;
            this.play(id);
        });
    }

    //  Whether this device keeps up, on the first few pieces
    judge(ms, seconds) {
        if (this.judged.length >= Judged || !(seconds > 0)) {
            return;
        }
        this.judged.push(ms / 1000 / seconds);
        if (this.judged.length === Judged && this.judged.reduce((a, b) => a + b, 0) / Judged > Slowest) {
            this.stop("Typed lines aren't spoken on this device: it can't make speech quickly enough. They're still in the chat.");
        }
    }

    stop(why) {
        this.off = true;
        this.waiting.clear();
        this.now.clear();
        if (this.worker) {
            this.worker.terminate();
            this.worker = null;
        }
        if (why) {
            this.page.say(why);
        }
    }
}
