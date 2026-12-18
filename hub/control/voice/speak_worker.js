//  Typed lines spoken (build_voice.md §2e): Kokoro, in a worker of its own
//  so the page never waits on it, on WebAssembly (the 8-bit model the hub
//  installs). Every file comes from the hub's own address: the engine and
//  the model as the admin installed them (voice_words.ts), the voices from
//  /voice/models/kokoro/voices/; transformers.js may fetch nothing else,
//  and the hub serves this worker with a policy that lets it reach
//  nothing else. Kept nowhere but the browser's own cache.
//
//  A voice is 510 rows of 256 numbers, one for each length of line; a
//  blend of two is their rows mixed at its share.
//
//  Asked:  { type: 'load' }
//          { type: 'speak', id, text, voice: { a, b, share } }  (a's share of a
//          blend, in percent)
//  Says:   { type: 'ready' }  { type: 'failed', why }
//          { type: 'audio', id, samples: Float32Array at 24 kHz, visemes, ms, last }
//          (visemes: the mouth's shapes over it, mouths.js)
//          { type: 'done', id }  (nothing to say, or it couldn't)

import { AutoTokenizer, StyleTextToSpeech2Model, Tensor, env } from './engine/transformers.min.js';
import { phonemizeText } from './kokoro_text.js';
import { visemesOf } from './mouths.js';

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = '/voice/models/';
//  the loader and the WebAssembly fetched as they are, not made into blob:
//  scripts, which this worker's policy wouldn't run
env.useWasmCache = false;
env.backends.onnx.wasm.wasmPaths = {
    mjs: '/voice/engine/ort-wasm-simd-threaded.asyncify.mjs',
    wasm: '/voice/engine/ort-wasm-simd-threaded.asyncify.wasm',
};
env.backends.onnx.wasm.numThreads = 1;

const Rate = 24000;
//  one of the hub's Kokoro voices, or a voice file of someone's own by its
//  hash (voice_files.ts), served by the hub alone
const VoiceName = /^(?:[ab][fm]_[a-z]+|f:[0-9a-f]{64})$/;
const VoiceBytes = 510 * 256 * 4;
//  a line spoken a sentence at a time, the first heard while the next is
//  made; no piece longer than this many characters
const MostPiece = 200;

let model = null;
let tokenizer = null;
const voices = new Map();

async function voiceRows(name) {
    if (!VoiceName.test(name)) {
        throw new Error('not a voice');
    }
    if (!voices.has(name)) {
        voices.set(
            name,
            fetch(name.startsWith('f:') ? `/voice/file/${name.slice(2)}` : `/voice/models/kokoro/voices/${name}.bin`).then(r => {
                if (!r.ok) {
                    throw new Error(`no voice ${name}`);
                }
                return r.arrayBuffer().then(b => {
                    if (VoiceBytes !== b.byteLength) {
                        throw new Error(`not a voice: ${name}`);
                    }
                    return new Float32Array(b);
                });
            })
        );
        //  not kept when it failed: asked again the next time
        voices.get(name).catch(() => voices.delete(name));
    }
    return voices.get(name);
}

//  The style for a line |n| tokens long, in |voice|
async function style(voice, n) {
    const row = 256 * Math.min(Math.max(n - 2, 0), 509);
    const a = (await voiceRows(voice.a)).slice(row, row + 256);
    if (!voice.b) {
        return a;
    }
    const b = (await voiceRows(voice.b)).slice(row, row + 256);
    const k = Math.min(0.9, Math.max(0.1, (Number(voice.share) || 50) / 100));
    return a.map((x, i) => k * x + (1 - k) * b[i]);
}

//  A line in sentences, each no longer than MostPiece
function pieces(text) {
    const out = [];
    for (const s of text.match(/[^.!?…]+[.!?…]*\s*/g) || []) {
        let rest = s.trim();
        while (rest.length > MostPiece) {
            const cut = rest.lastIndexOf(' ', MostPiece);
            out.push(rest.slice(0, cut > 0 ? cut : MostPiece));
            rest = rest.slice(cut > 0 ? cut + 1 : MostPiece).trim();
        }
        if (rest) {
            out.push(rest);
        }
    }
    return out;
}

async function speak(m) {
    const voice = m.voice || {};
    if (!VoiceName.test(String(voice.a)) || (voice.b && !VoiceName.test(String(voice.b)))) {
        return self.postMessage({ type: 'done', id: m.id });
    }
    //  American or British English, as the hub's voice in it says (a voice
    //  file of one's own: American)
    const lang = [voice.a, voice.b].find(v => v && !v.startsWith('f:'))?.charAt(0) || 'a';
    const list = pieces(String(m.text || ''));
    for (let i = 0; i < list.length; i++) {
        const t0 = performance.now();
        const sounds = await phonemizeText(list[i], lang);
        const { input_ids } = tokenizer(sounds, { truncation: true });
        const { waveform } = await model({
            input_ids,
            style: new Tensor('float32', await style(voice, input_ids.dims.at(-1)), [1, 256]),
            speed: new Tensor('float32', [1], [1]),
        });
        const samples = new Float32Array(waveform.data);
        //  the mouth's shapes over it, from the sounds spoken (step 6)
        const visemes = visemesOf(sounds, samples.length / Rate);
        self.postMessage({ type: 'audio', id: m.id, samples, rate: Rate, visemes, ms: performance.now() - t0, last: i === list.length - 1 }, [samples.buffer]);
    }
    if (!list.length) {
        self.postMessage({ type: 'done', id: m.id });
    }
}

self.onmessage = async e => {
    const m = e.data;
    if ('load' === m.type) {
        try {
            [model, tokenizer] = await Promise.all([
                StyleTextToSpeech2Model.from_pretrained('kokoro', { dtype: 'q8', device: 'wasm' }),
                AutoTokenizer.from_pretrained('kokoro'),
            ]);
            self.postMessage({ type: 'ready' });
        } catch (err) {
            self.postMessage({ type: 'failed', why: String((err && err.message) || err) });
        }
    } else if ('speak' === m.type && model) {
        try {
            await speak(m);
        } catch (err) {
            self.postMessage({ type: 'done', id: m.id });
        }
    }
};
