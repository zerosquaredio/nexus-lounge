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
export const HearChoices = ['text', 'audio', 'both'] as const;
export type Hear = (typeof HearChoices)[number];

export interface VoiceSettings {
    hear: Hear | null;
    write: boolean;
    model: WordModel;
}

export const DefaultVoiceSettings: Readonly<VoiceSettings> = { hear: null, write: true, model: 'tiny' };

//  Read from what was kept, or sent: anything not understood is the default
export function voiceSettingsOf(raw: unknown): VoiceSettings {
    const o = (raw && 'object' === typeof raw ? raw : {}) as Record<string, unknown>;
    return {
        hear: HearChoices.includes(o.hear as Hear) ? (o.hear as Hear) : null,
        write: false !== o.write,
        model: WordModelNames.includes(o.model as WordModel) ? (o.model as WordModel) : DefaultVoiceSettings.model,
    };
}

const Types: Record<string, string> = {
    '.json': 'application/json',
    '.onnx': 'application/octet-stream',
    '.wasm': 'application/wasm',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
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
        for (const f of [...EngineFiles, ...Object.values(WordModels).flat()]) {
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
        let kept = 0;
        let added = 0;
        for (const f of this.listed(models)) {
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
