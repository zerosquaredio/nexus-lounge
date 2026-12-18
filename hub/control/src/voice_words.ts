//  Spoken lines (build_voice.md §2b): the files a browser needs to write
//  down what its person says, in the browser itself. Whisper's models and
//  the engine (transformers.js, ONNX Runtime's loader and WebAssembly) are
//  too big for git, or set off its host's secret scanning, so the admin
//  installs them on the hub (hubctl voice install), each checked against
//  the hash recorded here, and the hub serves them from its own address: a
//  browser fetches nothing from anywhere else. Their licences are in
//  vendor/transformers/.
//
//  On disk, beside the registry: voice/engine/… and voice/models/<model>/…,
//  served at /voice/engine/… and /voice/models/<model>/…, and nothing that
//  isn't listed here.

import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { HubError } from './errors.ts';
import { isFileVoice } from './voice_files.ts';

export interface WordsFile {
    //  where it lives under the voice folder, and is served under /voice/
    path: string;
    sha256: string;
    size: number;
    //  where hubctl fetches it, if not given a folder
    from: string;
}

//  The engine: transformers.js 4.3.2, and the ONNX Runtime Web build whose
//  JavaScript it carries, its loader and WebAssembly
//  (vendor/transformers/README.md)
const OrtVersion = '1.31.0-dev.20260911-2a43ec07e';
export const EngineFiles: readonly WordsFile[] = [
    {
        path: 'engine/transformers.min.js',
        sha256: '8b5a3171f8876bab2b1820a7d65eb87628e3d30bb5ea85b9dd398e76eb34decb',
        size: 587917,
        from: 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js',
    },
    {
        path: 'engine/ort-wasm-simd-threaded.asyncify.mjs',
        sha256: '134a6762affdbcd869e0671782d68c9d832c23997697b2fa21d39f9b9d7b47eb',
        size: 53057,
        from: `https://cdn.jsdelivr.net/npm/onnxruntime-web@${OrtVersion}/dist/ort-wasm-simd-threaded.asyncify.mjs`,
    },
    {
        path: 'engine/ort-wasm-simd-threaded.asyncify.wasm',
        sha256: '176f28db8187735fe7695cae57f743e7e2ba650788509fa357ae91402daf3244',
        size: 26820463,
        from: `https://cdn.jsdelivr.net/npm/onnxruntime-web@${OrtVersion}/dist/ort-wasm-simd-threaded.asyncify.wasm`,
    },
];

//  Whisper (OpenAI's, Apache 2.0), as onnx-community converted it, at a
//  fixed commit; 8-bit, which runs on WebAssembly and WebGPU alike
function whisper(name: string, commit: string, files: [string, string, number][]): WordsFile[] {
    return files.map(([path, sha256, size]) => ({
        path: `models/whisper-${name}/${path}`,
        sha256,
        size,
        from: `https://huggingface.co/onnx-community/whisper-${name}/resolve/${commit}/${path}`,
    }));
}

export const WordModels = {
    //  about 40 MB: everyone's, by default
    tiny: whisper('tiny', 'ff4177021cc41f7db950912b73ea4fdf7d01d8e7', [
        ['config.json', '46aeea0a406afbeb563fc8e59ca10609203df4299af6a83f73752fef369efd2d', 2243],
        ['generation_config.json', 'f5c67e5a4f7102f8cb4d058bc95da276bbc19eeec997267c3bb0f25ef68facd1', 3772],
        ['preprocessor_config.json', 'a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d', 339],
        ['tokenizer.json', '27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566', 2480466],
        ['tokenizer_config.json', '2a4c4281cf9f51ac6ccc406fdc711a087afe6530f671fa7b80953edc498275ce', 282683],
        ['onnx/encoder_model_quantized.onnx', '2af4a414ca47aa30f61246017e5fe82b0a8d229281d1255ba666a2a7f6b84d19', 10124990],
        ['onnx/decoder_model_merged_quantized.onnx', '25e807a962b6349356d0ea5d0dfe530b7e5bf0e2a484aeca0359d03143faddd3', 30719241],
    ]),
    //  about 80 MB, better: chosen on /me
    base: whisper('base', '27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c', [
        ['config.json', 'f4d0608f7d918166da7edb3e188de5ef1bfe70d9802e785d271fd88111e9cf4b', 2243],
        ['generation_config.json', '61070cf8de25b1e9256e8e102ded49d8d24a8369ed36ef84fdf21549e68125a0', 3832],
        ['preprocessor_config.json', 'a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d', 339],
        ['tokenizer.json', '27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566', 2480466],
        ['tokenizer_config.json', '2e036e4dbacfdeb7242c7d4ec4149f4a16e86026048f94d1637e3a8ee9c6a573', 282682],
        ['onnx/encoder_model_quantized.onnx', '5862993336bf33acd23736071aae2b32261d3b1b2f37780194460d4ef974dd46', 23201314],
        ['onnx/decoder_model_merged_quantized.onnx', 'fa3ef9902734ce5ae6f9ef2bdb2ba9a6c4b5785b09f4f420ce036573dc9d090b', 53693315],
    ]),
} as const satisfies Record<string, WordsFile[]>;

//  Typed lines spoken (build_voice.md §2e): Kokoro-82M (hexgrad's, Apache
//  2.0), as onnx-community converted it, at a fixed commit, 8-bit; the
//  same engine as Whisper's. Its text is turned into sounds by eSpeak NG
//  (GPL 3), compiled to WebAssembly in xenova's phonemizer, served as a
//  file of its own with its licence (vendor/phonemizer/). Voices are
//  Kokoro's own, its English ones: each a style file of 510 rows of 256
//  numbers, one row for each length of line
const KokoroCommit = '1939ad2a8e416c0acfeecc08a694d14ef25f2231';
const kokoro = (path: string, sha256: string, size: number): WordsFile => ({
    path: `models/kokoro/${path}`,
    sha256,
    size,
    from: `https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/${KokoroCommit}/${path}`,
});
export const SpeechFiles: readonly WordsFile[] = [
    {
        path: 'engine/phonemizer.js',
        sha256: '193481f474f7c1ea81df3195d18b45df8ef7254dbdccb3f193d60215c4897bec',
        size: 1322380,
        from: 'https://cdn.jsdelivr.net/npm/phonemizer@1.2.1/dist/phonemizer.js',
    },
    kokoro('config.json', 'df34b4f930b23447cd4dc410fabfb42eb3f24e803e6c3f97d618fb359380a36f', 44),
    kokoro('tokenizer.json', '77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34', 3497),
    kokoro('tokenizer_config.json', 'be1cb066d6ef6b074b3f15e6a6dd21ac88ff3cdaedf325f0aaed686c70f75d20', 113),
    kokoro('onnx/model_quantized.onnx', 'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478', 92361116),
];

//  Kokoro's English voices, by name: a for American, b for British; f a
//  woman's, m a man's
const VoiceSize = 522240;
const voiceList: [string, string][] = [
    ['af_alloy', 'c4a6b876047fd7fb472edf4ebd63cfac7c3b958a7cae7c106e8f038ca6308c45'],
    ['af_aoede', '4a004c33430762e2461eedb2013fad808ef4ab3121f5300f554476caf58d8361'],
    ['af_bella', 'f69d836209b78eb8c66e75e3cda491e26ea838a3674257e9d4e5703cbaf55c8b'],
    ['af_heart', 'd583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b'],
    ['af_jessica', 'a240a5e3c15b43563d6e923bdca8ef5613a23471d9b77653694012435df23bd8'],
    ['af_kore', '9be5221b6a941c04b561959b8ff0b06e809444dcc4ab7e75a7b23606f691819e'],
    ['af_nicole', 'cd2191ab31b914ed7b318416b0e4440fdf392ddad9106a060819aa600a64f59a'],
    ['af_nova', '18778272caa0d0eebaea251c35fd635f038434f9eee5e691d02a174bd328414f'],
    ['af_river', '00a2bcf82b1d86e8f19902ede58c65ccf6c0e43b44b7d74fad54e5d8933c9c30'],
    ['af_sarah', '4409fbc125afabacc615d94db5398d847006a737b0247d6892b7a9a0007a2f0a'],
    ['af_sky', '4435255c9744f3f31659e0d714ab7689bf65d9e77ec1cce060f083912614f0b9'],
    ['am_adam', '162b035ed91cfc48b6046982184c645f72edcdd1b82843347f605d7bf7b15716'],
    ['am_echo', '3968b92c3c4cd1c4416dbded36c13eaa388a90d5788d02a13e4d781f5f8cf3c3'],
    ['am_eric', 'e8b5be17edd1e3636901ce7598baafe2dc8dd8ff707a0c23bf9e461add7e2832'],
    ['am_fenrir', 'c27989f741f7ee34d273a39d8a595cc0837d35f5ced9a29b7cc162614616df43'],
    ['am_liam', '52403be32fd047c6a44517cb0bcd6b134f2a18baa73e70ef41651e0eab921ade'],
    ['am_michael', '1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1'],
    ['am_onyx', 'da5d135b424164916d75a68ffb4c2abce3d7d5ccc82dd1ee6cf447ce286145e6'],
    ['am_puck', 'fcf73c989033e9233e0b98713eca600c8c74dcc1614b37009d5450ff4a2274a0'],
    ['am_santa', '61150cf726ab6c5ed7a99f90a304f91f5a72c00c592e89ec94e5df11c319227a'],
    ['bf_alice', '08afa6ba24da61ea5e8efa139e5aadc938d83f0a6da5a900adaf763ac1da5573'],
    ['bf_emma', '669fe0647f9dd04fcab92f1439a40eeb4c8b4ab1f82e4996fe3d918ce4a63b73'],
    ['bf_isabella', '3754352c4aaa46d17f27654ab7518d65b62ad6163a0f55a5f4330c2da2c4e94f'],
    ['bf_lily', '5e0ee32ebe64a467124976b14e69590746f1c4ce41a12b587a50c862edfea335'],
    ['bm_daniel', '6b3194bbceffb746733cbc22c8f593dd44e401a71d53895a2dca891bc595a1e8'],
    ['bm_fable', 'f889083196807b4adb15e9204252165f503b8d33d3982e681c52443c49d798f1'],
    ['bm_george', 'c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc'],
    ['bm_lewis', 'b8f671cef828c30e66fdf0b0756a76bba58f6bb3398cbbf27058642acbcedb97'],
];
export const SpeechVoices: Readonly<Record<string, WordsFile>> = Object.fromEntries(
    voiceList.map(([name, sha256]) => [name, kokoro(`voices/${name}.bin`, sha256, VoiceSize)])
);
export const SpeechVoiceNames = voiceList.map(([name]) => name);
//  installed when none are named: the better-graded of each kind
export const DefaultSpeechVoices = ['af_heart', 'af_bella', 'am_michael', 'am_fenrir', 'bf_emma', 'bm_george'];

//  A voice as people are shown it: "Heart (American, a woman's voice)"
export function voiceTitle(name: string): string {
    const [, accent, kind, own] = /^([ab])([fm])_(.+)$/.exec(name) ?? [];
    if (!own) {
        return name;
    }
    return `${own.charAt(0).toUpperCase()}${own.slice(1)} (${'a' === accent ? 'American' : 'British'}, a ${'f' === kind ? "woman's" : "man's"} voice)`;
}

export type WordModel = keyof typeof WordModels;
export const WordModelNames = Object.keys(WordModels) as WordModel[];

//  A person's own choices about voice, kept on their profile (schema 42)
//  and set on /me or with /voice in the chat:
//    hear: what reaches them of others' speech (decision 3): text (spoken
//      lines in the chat, no sound), audio (sound, spoken lines left out
//      of the chat), both; null for where they are's own default (the
//      door text, the hub's pages both, decision 2.7)
//    write: whether what they say is written down for text readers
//      (decision 2.6); off, those readers are told they're speaking
//    model: which Whisper their browser uses (decision 2.2)
//    speak: whether others' typed lines are spoken to them (decision 4.6)
//    as: the voice their own typed lines are spoken in (decision 4.4): one
//      of Kokoro's voices (a), or a blend of two (a, b) at a's share k;
//      either may be a voice file of their own, f:<sha256> (voice_files.ts);
//      null for one the hub picks from their account
export const HearChoices = ['text', 'audio', 'both'] as const;
export type Hear = (typeof HearChoices)[number];

export interface SpeechVoice {
    a: string;
    b: string | null;
    k: number;
}

export interface VoiceSettings {
    hear: Hear | null;
    write: boolean;
    model: WordModel;
    speak: boolean;
    as: SpeechVoice | null;
}

export const DefaultVoiceSettings: Readonly<VoiceSettings> = { hear: null, write: true, model: 'tiny', speak: true, as: null };

//  A voice as kept or sent; null if it isn't one. A blend's share in tenths
const voiceName = (v: unknown): v is string => 'string' === typeof v && (!!SpeechVoices[v] || isFileVoice(v));
export function speechVoiceOf(raw: unknown): SpeechVoice | null {
    const o = (raw && 'object' === typeof raw ? raw : {}) as Record<string, unknown>;
    if (!voiceName(o.a)) {
        return null;
    }
    const b = voiceName(o.b) && o.b !== o.a ? o.b : null;
    const k = 'number' === typeof o.k && o.k >= 0.1 && o.k <= 0.9 ? Math.round(o.k * 10) / 10 : 0.5;
    return { a: o.a, b, k: b ? k : 1 };
}

//  The voice someone's typed lines are spoken in, among those |installed|:
//  their own, while the hub has it (a voice file: while |usable| says they
//  may still speak in it); else one picked from their account, so people
//  don't all sound alike. Null where the hub has none
export function speakingVoice(did: string, as: SpeechVoice | null, installed: string[], usable: (name: string) => boolean = () => false): SpeechVoice | null {
    const has = (v: string) => (isFileVoice(v) ? installed.length > 0 && usable(v) : installed.includes(v));
    if (as && has(as.a) && (!as.b || has(as.b))) {
        return as;
    }
    if (!installed.length) {
        return null;
    }
    let h = 0;
    for (const c of did) {
        h = (h * 31 + c.charCodeAt(0)) >>> 0;
    }
    return { a: installed[h % installed.length]!, b: null, k: 1 };
}

//  Read from what was kept, or sent: anything not understood is the default
export function voiceSettingsOf(raw: unknown): VoiceSettings {
    const o = (raw && 'object' === typeof raw ? raw : {}) as Record<string, unknown>;
    return {
        hear: HearChoices.includes(o.hear as Hear) ? (o.hear as Hear) : null,
        write: false !== o.write,
        model: WordModelNames.includes(o.model as WordModel) ? (o.model as WordModel) : DefaultVoiceSettings.model,
        speak: false !== o.speak,
        as: speechVoiceOf(o.as),
    };
}

const Types: Record<string, string> = {
    '.json': 'application/json',
    '.onnx': 'application/octet-stream',
    '.wasm': 'application/wasm',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.bin': 'application/octet-stream',
};

export function typeOf(path: string): string {
    return Types[/\.[a-z]+$/.exec(path)?.[0] ?? ''] ?? 'application/octet-stream';
}

async function hashOf(path: string): Promise<string> {
    const h = createHash('sha256');
    for await (const chunk of createReadStream(path)) {
        h.update(chunk as Buffer);
    }
    return h.digest('hex');
}

export class VoiceWords {
    dir: string;
    //  by served path (engine/…, models/…): the file recorded
    files = new Map<string, WordsFile>();

    constructor(dir: string) {
        this.dir = dir;
        for (const f of [...EngineFiles, ...Object.values(WordModels).flat(), ...SpeechFiles, ...Object.values(SpeechVoices)]) {
            this.files.set(f.path, f);
        }
    }

    //  The file on disk for a path under /voice/, only if it's one recorded
    //  and there at its recorded size (its hash was checked when installed)
    file(path: string): { path: string; size: number; type: string; etag: string } | null {
        const f = this.files.get(path);
        if (!f) {
            return null;
        }
        const on = join(this.dir, ...f.path.split('/'));
        try {
            if (statSync(on).size !== f.size) {
                return null;
            }
        } catch {
            return null;
        }
        return { path: on, size: f.size, type: typeOf(f.path), etag: `"${f.sha256.slice(0, 32)}"` };
    }

    //  The models a browser can use here: the engine and every file of each
    models(): WordModel[] {
        const there = (m: WordModel) => this.listed([m]).every(f => this.file(f.path));
        return WordModelNames.filter(there);
    }

    //  Typed lines spoken: whether the engine, the phonemizer and Kokoro are
    //  here, and which of its voices
    speech(): { ready: boolean; voices: string[] } {
        const ready = [...EngineFiles, ...SpeechFiles].every(f => this.file(f.path));
        return { ready, voices: ready ? SpeechVoiceNames.filter(n => this.file(SpeechVoices[n]!.path)) : [] };
    }

    //  The engine's files and each model's, as recorded here
    listed(models: WordModel[]): WordsFile[] {
        return [...EngineFiles, ...models.flatMap(m => WordModels[m])].map(f => this.files.get(f.path) ?? f);
    }

    //  The engine and the models named, each file checked by its hash: kept
    //  where it's there already, else copied from |from| (a folder laid out
    //  as this one) or fetched from where it's recorded. A file whose hash
    //  is wrong is never kept
    async install(
        models: WordModel[],
        from: string | null,
        get: (url: string) => Promise<Uint8Array> = fetchBytes,
        say: (line: string) => void = () => {}
    ): Promise<{ kept: number; added: number }> {
        return this.installFiles(this.listed(models), from, get, say);
    }

    //  Typed lines spoken: the engine, the phonemizer, Kokoro and the voices
    //  named, as install does
    async installSpeech(
        voices: string[],
        from: string | null,
        get: (url: string) => Promise<Uint8Array> = fetchBytes,
        say: (line: string) => void = () => {}
    ): Promise<{ kept: number; added: number }> {
        for (const v of voices) {
            if (!SpeechVoices[v]) {
                throw new HubError('usage', `No voice "${v}": ${SpeechVoiceNames.join(', ')}`);
            }
        }
        const files = [...EngineFiles, ...SpeechFiles, ...voices.map(v => SpeechVoices[v]!)].map(f => this.files.get(f.path) ?? f);
        return this.installFiles(files, from, get, say);
    }

    private async installFiles(
        files: WordsFile[],
        from: string | null,
        get: (url: string) => Promise<Uint8Array>,
        say: (line: string) => void
    ): Promise<{ kept: number; added: number }> {
        let kept = 0;
        let added = 0;
        for (const f of files) {
            const on = join(this.dir, ...f.path.split('/'));
            if (existsSync(on) && statSync(on).size === f.size && (await hashOf(on)) === f.sha256) {
                kept++;
                continue;
            }
            mkdirSync(dirname(on), { recursive: true });
            const part = `${on}.part`;
            if (from) {
                const source = join(from, ...f.path.split('/'));
                if (!existsSync(source)) {
                    throw new HubError('usage', `${f.path} isn't in ${from}`);
                }
                copyFileSync(source, part);
            } else {
                say(`fetching ${f.path} (${(f.size / 1e6).toFixed(1)} MB)`);
                writeFileSync(part, await get(f.from));
            }
            const hash = await hashOf(part);
            if (hash !== f.sha256 || statSync(part).size !== f.size) {
                rmSync(part, { force: true });
                throw new HubError('usage', `${f.path} is not the file recorded (its sha256 is ${hash})`);
            }
            renameSync(part, on);
            added++;
        }
        return { kept, added };
    }
}

async function fetchBytes(url: string): Promise<Uint8Array> {
    const res = await fetch(url, { headers: { 'User-Agent': 'hubctl' }, redirect: 'follow' });
    if (!res.ok) {
        throw new HubError('usage', `${url} answered ${res.status}`);
    }
    return new Uint8Array(await res.arrayBuffer());
}
