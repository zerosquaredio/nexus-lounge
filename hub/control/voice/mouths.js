//  Mouths moving (build_voice.md step 6): a figure's mouth shapes while its
//  person speaks, as five weights, VRM's mouth expressions (aa, ih, ou, ee,
//  oh), 0 to 1 each.
//
//  - A typed line spoken: the shapes come straight from the speech's sounds
//    (the phonemes Kokoro speaks, in IPA), by a table, spread over the
//    piece of speech they make (visemesOf, in the speech worker), then read
//    at the moment it's playing (shapeAt).
//  - A live voice: from how loud it is and how bright it sounds, in each
//    listener's own browser (Loudness), with no model and nothing sent; a
//    model on the speaker's side, sending its shapes beside the voice, can
//    come later.
//
//  Shown on a VRM look (its expressions) or on a model with VRChat's
//  mouth shape keys (vrc.v_aa and the rest), by the 3D view
//  (web/mouth_shapes.js).

export const Shapes = ['aa', 'ih', 'ou', 'ee', 'oh'];

//  Each sound to a shape and how open: vowels open, lips closed for m, b
//  and p, a little open for the rest. Unknown characters (stress marks,
//  length) are left out
const Vowels = [
    ['aɑɐæʌa', 'aa', 1],
    ['ɜəɚ', 'aa', 0.55],
    ['iɪy', 'ih', 0.8],
    ['eɛ', 'ee', 0.85],
    ['oɔɒ', 'oh', 0.9],
    ['uʊ', 'ou', 0.8],
];
const Closed = 'mbp';
const Rounded = 'wɹr';
const Narrow = 'fvθðszʃʒtdnlkgŋhjʧʤɡɾʔç';

function soundOf(c) {
    for (const [cs, shape, w] of Vowels) {
        if (cs.includes(c)) {
            return { shape, w, long: 2.2 };
        }
    }
    if (Closed.includes(c)) {
        return { shape: null, w: 0, long: 1 };
    }
    if (Rounded.includes(c)) {
        return { shape: 'ou', w: 0.45, long: 1 };
    }
    if (Narrow.includes(c)) {
        return { shape: 'ih', w: 0.3, long: 1 };
    }
    if (/[\s.,!?;:…—-]/.test(c)) {
        return { shape: null, w: 0, long: /\s/.test(c) ? 0.6 : 2.5 };
    }
    return null;
}

//  The shapes for |ipa| spoken over |seconds|: [[at, shape, weight], ...],
//  at in seconds from its start, each held until the next. A little of the
//  start and end left closed, as Kokoro's speech has
export function visemesOf(ipa, seconds) {
    const sounds = Array.from(String(ipa || '')).map(soundOf).filter(Boolean);
    if (!sounds.length || !(seconds > 0)) {
        return [];
    }
    const lead = Math.min(0.12, seconds * 0.08);
    const span = Math.max(0, seconds - 2 * lead);
    const total = sounds.reduce((n, s) => n + s.long, 0);
    const out = [[0, null, 0]];
    let t = lead;
    for (const s of sounds) {
        const last = out[out.length - 1];
        if (last[1] !== s.shape || last[2] !== s.w) {
            out.push([Math.round(t * 1000) / 1000, s.shape, s.w]);
        }
        t += (s.long / total) * span;
    }
    out.push([Math.round((lead + span) * 1000) / 1000, null, 0]);
    return out;
}

//  The shape at |t| seconds in: blended a little into the next, so the
//  mouth moves rather than jumps
export function shapeAt(visemes, t) {
    const w = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 };
    if (!visemes || !visemes.length || t < 0) {
        return w;
    }
    let i = 0;
    while (i + 1 < visemes.length && visemes[i + 1][0] <= t) {
        i++;
    }
    const [at, shape, weight] = visemes[i];
    const next = visemes[i + 1];
    const into = next ? Math.min(1, Math.max(0, (t - at) / Math.max(0.001, next[0] - at))) : 0;
    //  the last third of each sound moving towards the next
    const k = into > 0.66 ? (into - 0.66) / 0.34 : 0;
    if (shape) {
        w[shape] += weight * (1 - k);
    }
    if (next && next[1]) {
        w[next[1]] += next[2] * k;
    }
    return w;
}

//  A live voice's mouth, from an AnalyserNode on it: how loud (opening it)
//  and how bright (a dull sound rounder, oh and ou; a bright one wider, ee
//  and ih), eased so it doesn't flicker. read() gives the weights now
export class Loudness {
    constructor(analyser) {
        this.analyser = analyser;
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.3;
        this.wave = new Float32Array(analyser.fftSize);
        this.bins = new Uint8Array(analyser.frequencyBinCount);
        this.open = 0;
        this.bright = 0.5;
    }

    read() {
        const a = this.analyser;
        a.getFloatTimeDomainData(this.wave);
        let sum = 0;
        for (const v of this.wave) {
            sum += v * v;
        }
        const rms = Math.sqrt(sum / this.wave.length);
        //  speech's level after the limiter runs about 0.02 to 0.25
        const target = Math.min(1, Math.max(0, (rms - 0.015) * 6));
        //  open quickly, close a little slower
        this.open += (target - this.open) * (target > this.open ? 0.6 : 0.3);
        a.getByteFrequencyData(this.bins);
        let weighted = 0;
        let all = 0;
        //  the speech band, about 150 Hz to 5 kHz
        const hz = a.context.sampleRate / a.fftSize;
        const from = Math.max(1, Math.floor(150 / hz));
        const to = Math.min(this.bins.length - 1, Math.ceil(5000 / hz));
        for (let i = from; i <= to; i++) {
            weighted += i * this.bins[i];
            all += this.bins[i];
        }
        if (all > 0) {
            const centre = (weighted / all - from) / Math.max(1, to - from);
            this.bright += (Math.min(1, Math.max(0, centre * 2.2)) - this.bright) * 0.25;
        }
        const o = this.open < 0.04 ? 0 : this.open;
        const b = this.bright;
        return {
            aa: o * (1 - Math.abs(b - 0.5) * 1.2),
            oh: o * Math.max(0, 0.5 - b) * 1.4,
            ou: o * Math.max(0, 0.35 - b) * 1.2,
            ee: o * Math.max(0, b - 0.5) * 1.2,
            ih: o * Math.max(0, b - 0.6) * 1.2,
        };
    }
}
