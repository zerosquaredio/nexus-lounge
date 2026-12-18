//  Voice's scripts (build_voice.md §2a): the hub's own, which the map page
//  loads when someone turns voice on, and LiveKit's client as copied. Held
//  to rules of their own, not the viewer's: voice talks to the voice
//  server and plays sound, which the viewer never does. But it reaches no
//  other address, keeps nothing about the person, and runs nothing it
//  wasn't given.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { VoiceScripts } from '../src/model_files.ts';
import { EngineFiles, SpeechFiles } from '../src/voice_words.ts';

const control = join(import.meta.dirname, '..');
const vendorDir = join(control, 'vendor', 'livekit');
const script = readFileSync(join(control, 'voice', 'space_voice.js'), 'utf8');
//  its code, without its whole-line comments
const code = script
    .split('\n')
    .filter(l => !l.trim().startsWith('//'))
    .join('\n');

describe("voice's scripts", () => {
    it('are the files the hub serves for it, no more', () => {
        assert.deepEqual(VoiceScripts, [
            'voice/space_voice.js',
            'vendor/livekit/livekit-client.esm.mjs',
            'voice/space_words.js',
            'voice/words_capture.js',
            'voice/words_worker.js',
            'voice/mic_words.js',
            'voice/voice_devices.js',
            'voice/mic_test.js',
            'voice/speak_lines.js',
            'voice/speak_worker.js',
            'voice/kokoro_text.js',
            'voice/mouths.js',
        ]);
        assert.deepEqual(readdirSync(join(control, 'voice')).sort(), [
            'kokoro_text.js',
            'mic_test.js',
            'mic_words.js',
            'mouths.js',
            'space_voice.js',
            'space_words.js',
            'speak_lines.js',
            'speak_worker.js',
            'voice_devices.js',
            'words_capture.js',
            'words_worker.js',
        ]);
    });

    it("has LiveKit's client exactly as its README records, with its licence", () => {
        const readme = readFileSync(join(vendorDir, 'README.md'), 'utf8');
        const recorded = new Map<string, string>();
        for (const line of readme.split('\n')) {
            const m = /^\| `([^`]+)` \|.*\| `([0-9a-f]{64})` \|\s*$/.exec(line);
            if (m) {
                recorded.set(m[1]!, m[2]!);
            }
        }
        assert.deepEqual(readdirSync(vendorDir).filter(f => 'README.md' !== f).sort(), [...recorded.keys()].sort());
        for (const [file, hash] of recorded) {
            assert.equal(createHash('sha256').update(readFileSync(join(vendorDir, file))).digest('hex'), hash, `${file} is not the file recorded`);
        }
        assert.match(readFileSync(join(vendorDir, 'LICENSE'), 'utf8'), /Apache License\s+Version 2\.0/);
    });

    it("has a client that imports nothing and makes no code from strings", () => {
        const client = readFileSync(join(vendorDir, 'livekit-client.esm.mjs'), 'utf8');
        assert.doesNotMatch(client, /^\s*import\b|\bimport\s*\(/m);
        assert.doesNotMatch(client, /\bnew\s+Function\b|\beval\s*\(/);
    });

    it('imports only the client and the devices chosen, names no address, and keeps nothing', () => {
        const imports = [...code.matchAll(/from\s*'([^']+)'/g)].map(m => m[1]);
        assert.deepEqual(imports, ['../vendor/livekit/livekit-client.esm.mjs', './voice_devices.js', './mouths.js']);
        assert.doesNotMatch(code, /\bimport\s*\(/);
        assert.doesNotMatch(code, /\b(?:https?|wss?):\/\//, 'its server comes from the hub, in the pass');
        assert.doesNotMatch(code, /\bfetch\s*\(|\bWebSocket\b|\bXMLHttpRequest\b|\bsendBeacon\b/, 'the page asks for passes; the client alone reaches the server');
        assert.doesNotMatch(code, /\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b|\bdocument\.cookie\b/);
        assert.doesNotMatch(code, /\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b|\bdocument\.write\b|\beval\s*\(|\bnew\s+Function\b/);
        //  one sound element a voice, silent, its stream the voice's own
        assert.equal([...code.matchAll(/new Audio\(/g)].length, 1);
        assert.match(code, /element\.muted = true;\n\s*element\.srcObject = stream;/);
        assert.doesNotMatch(code, /\.src\s*=[^=]/);
        //  never subscribed to everyone: chosen, the nearest few
        assert.match(code, /autoSubscribe: false/);
        //  every voice through a limiter of its own (§2f), and those whose
        //  sound one muted never fetched
        assert.match(code, /source\.connect\(limiter\)\.connect\(gain\)\.connect\(panner\)\.connect\(this\.output\)/);
        assert.match(code, /if \(this\.hushed\.has\(who\.identity\)\) \{[^]*?setSubscribed\(false\)[^]*?continue;/);
        //  joined again from another page (the map and the listening page):
        //  this one stops, rather than each taking it back in turn
        assert.match(code, /DisconnectReason\.DUPLICATE_IDENTITY === reason\) \{[^]*?this\.stopped = true;[^]*?return;/);
    });

    //  Spoken lines (build_voice.md §2b): what one says, written down in
    //  one's own browser. The sound goes to the worker alone; only words
    //  leave, by the page, to the hub
    const uncommented = (file: string) =>
        readFileSync(join(control, 'voice', file), 'utf8')
            .split('\n')
            .filter(l => !l.trim().startsWith('//'))
            .join('\n');

    it("has the engine's licences, and its README records the hashes the hub installs by", () => {
        const dir = join(control, 'vendor', 'transformers');
        assert.deepEqual(readdirSync(dir).sort(), ['LICENSE', 'LICENSE-onnxruntime', 'README.md']);
        const readme = readFileSync(join(dir, 'README.md'), 'utf8');
        for (const f of EngineFiles) {
            assert.ok(readme.includes(f.sha256), `${f.path}'s hash in the README`);
        }
        assert.match(readFileSync(join(dir, 'LICENSE'), 'utf8'), /Apache License\s+Version 2\.0/);
        assert.match(readFileSync(join(dir, 'LICENSE-onnxruntime'), 'utf8'), /MIT License\s+Copyright \(c\) Microsoft Corporation/);
    });

    it('writes down speech with nothing but the hub: no address, nothing kept, no sound sent', () => {
        const words = uncommented('space_words.js');
        const worker = uncommented('words_worker.js');
        const capture = uncommented('words_capture.js');
        const mic = uncommented('mic_words.js');
        for (const [name, code] of [['space_words.js', words], ['words_worker.js', worker], ['words_capture.js', capture], ['mic_words.js', mic]] as const) {
            assert.doesNotMatch(code, /\b(?:https?|wss?):\/\//, `${name} names no address`);
            assert.doesNotMatch(code, /\bWebSocket\b|\bXMLHttpRequest\b|\bsendBeacon\b|\bfetch\s*\(/, `${name} sends nothing itself`);
            assert.doesNotMatch(code, /\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b|\bdocument\.cookie\b/, `${name} keeps nothing`);
            assert.doesNotMatch(code, /\binnerHTML\b|\beval\s*\(|\bnew\s+Function\b|\bnew Audio\(|\bMediaRecorder\b/, name);
        }
        //  the page's part imports nothing; the worker only transformers.js
        assert.doesNotMatch(words, /^\s*import\b|\bimport\s*\(/m);
        //  the pages' share of it imports only the page's part, and hands
        //  lines to the page, which sends them
        assert.deepEqual([...mic.matchAll(/from\s*'([^']+)'/g)].map(m => m[1]), ['./space_words.js']);
        assert.doesNotMatch(mic, /\bimport\s*\(/);
        assert.match(mic, /said: text => this\.page\.said\(text\)/);
        assert.deepEqual([...worker.matchAll(/from\s*'([^']+)'/g)].map(m => m[1]), ['./engine/transformers.min.js']);
        //  transformers.js fetching from the hub alone: no remote models, its
        //  WebAssembly and loader from the hub's own paths
        assert.match(worker, /env\.allowRemoteModels = false;/);
        assert.match(worker, /env\.localModelPath = '\/voice\/models\/';/);
        assert.match(worker, /mjs: '\/voice\/engine\/ort-wasm-simd-threaded\.asyncify\.mjs'/);
        assert.match(worker, /wasm: '\/voice\/engine\/ort-wasm-simd-threaded\.asyncify\.wasm'/);
        //  the sound goes to the worker alone, and words to the page
        assert.match(words, /this\.worker\.postMessage\(\{ type: 'words', id, audio \}/);
        assert.match(words, /this\.page\.said\(text\)/);
    });

    //  Typed lines spoken (build_voice.md §2e): made in the listener's own
    //  browser from the hub's files alone, played through the voice's sound
    it('speaks typed lines with nothing but the hub: no address, nothing kept, through the voice', () => {
        const lines = uncommented('speak_lines.js');
        const worker = uncommented('speak_worker.js');
        const text = uncommented('kokoro_text.js');
        for (const [name, code] of [['speak_lines.js', lines], ['speak_worker.js', worker], ['kokoro_text.js', text]] as const) {
            assert.doesNotMatch(code, /\b(?:https?|wss?):\/\//, `${name} names no address`);
            assert.doesNotMatch(code, /\bWebSocket\b|\bXMLHttpRequest\b|\bsendBeacon\b/, `${name} sends nothing`);
            assert.doesNotMatch(code, /\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b|\bdocument\.cookie\b/, `${name} keeps nothing`);
            assert.doesNotMatch(code, /\binnerHTML\b|\beval\s*\(|\bnew\s+Function\b|\bnew Audio\(|\bMediaRecorder\b|\bgetUserMedia\b/, name);
        }
        //  the page's part: imports nothing, fetches nothing, and plays
        //  through the voice (its limiter, one's level for them, their mute)
        assert.doesNotMatch(lines, /^\s*import\b|\bimport\s*\(|\bfetch\s*\(/m);
        assert.deepEqual([...lines.matchAll(/new Worker\('([^']+)'/g)].map(m => m[1]), ['/voice/speak_worker.js']);
        assert.match(lines, /voice\.play\(line\.did, samples, line\.rate, visemes\)/);
        //  the worker: transformers.js and the normaliser; the voices alone
        //  fetched itself, from the hub's path, by a checked name
        assert.deepEqual([...worker.matchAll(/from\s*'([^']+)'/g)].map(m => m[1]), ['./engine/transformers.min.js', './kokoro_text.js', './mouths.js']);
        //  the mouth's shapes: worked out here, from nothing but the sounds
        const mouths = readFileSync(join(control, 'voice', 'mouths.js'), 'utf8');
        assert.doesNotMatch(mouths, /^\s*import\b|\bimport\s*\(|\bfetch\s*\(|\bWebSocket\b|\blocalStorage\b/m);
        //  (a voice file of someone's own, by its hash, from the hub's too)
        assert.deepEqual([...worker.matchAll(/\bfetch\(/g)].length, 1);
        assert.ok(worker.includes("fetch(name.startsWith('f:') ? `/voice/file/${name.slice(2)}` : `/voice/models/kokoro/voices/${name}.bin`)"));
        assert.ok(worker.includes('const VoiceName = /^(?:[ab][fm]_[a-z]+|f:[0-9a-f]{64})$/;'));
        assert.match(worker, /if \(!VoiceName\.test\(name\)\) \{\s*throw/);
        assert.match(worker, /env\.allowRemoteModels = false;/);
        assert.match(worker, /env\.localModelPath = '\/voice\/models\/';/);
        //  the normaliser: kokoro-js's, importing only the hub's phonemizer
        assert.deepEqual([...text.matchAll(/from\s*'([^']+)'/g)].map(m => m[1]), ['./engine/phonemizer.js']);
        assert.doesNotMatch(text, /\bfetch\s*\(/);
        //  their licences: kokoro-js's (Apache) and the phonemizer's, with
        //  eSpeak NG's GPL beside it and the file's hash
        assert.match(readFileSync(join(control, 'vendor', 'kokoro-js', 'LICENSE'), 'utf8'), /Apache License\s+Version 2\.0/);
        assert.match(readFileSync(join(control, 'vendor', 'phonemizer', 'COPYING-espeak-ng'), 'utf8'), /GNU GENERAL PUBLIC LICENSE\s+Version 3/);
        const readme = readFileSync(join(control, 'vendor', 'phonemizer', 'README.md'), 'utf8');
        assert.ok(readme.includes(SpeechFiles.find(f => f.path === 'engine/phonemizer.js')!.sha256));
        //  Firefox's listener has no positionX: placed the older way, else
        //  every voice placement throws, and a typed line never starts
        assert.match(code, /if \(l\.positionX\) \{[^]*?\} else \{\s*l\.setPosition\(ears\.x, ears\.y, ears\.z\);\s*l\.setOrientation\(/);
        assert.match(code, /try \{\s*this\.placeVoices\(\);\s*\} catch \(e\) \{[^]*?\}\s*return new Promise/);
        //  the voice plays a line through what every voice goes through
        assert.match(code, /play\(did, samples, rate, visemes\) \{[^]*?source\.connect\(limiter\)\.connect\(gain\)\.connect\(panner\)\.connect\(this\.output\)/);
    });

    //  The mic and speakers chosen, and /me's test (build_voice.md §2d)
    it('keeps only the two devices chosen, in this browser, and sends nothing', () => {
        const devices = uncommented('voice_devices.js');
        const test = uncommented('mic_test.js');
        for (const [name, code] of [['voice_devices.js', devices], ['mic_test.js', test]] as const) {
            assert.doesNotMatch(code, /\b(?:https?|wss?):\/\//, `${name} names no address`);
            assert.doesNotMatch(code, /\bWebSocket\b|\bXMLHttpRequest\b|\bsendBeacon\b|\bfetch\s*\(/, `${name} sends nothing`);
            assert.doesNotMatch(code, /\bsessionStorage\b|\bindexedDB\b|\bdocument\.cookie\b/, name);
            assert.doesNotMatch(code, /\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b|\beval\s*\(|\bnew\s+Function\b|\bnew Audio\(/, name);
        }
        //  the devices: imports nothing, and keeps two ids under two keys
        assert.doesNotMatch(devices, /^\s*import\b|\bimport\s*\(/m);
        assert.deepEqual([...devices.matchAll(/const (\w+Key) = '([^']+)'/g)].map(m => m[2]), ['hub-voice-mic', 'hub-voice-speakers']);
        assert.deepEqual([...devices.matchAll(/localStorage\.(\w+)\((\w+)/g)].map(m => m.slice(1).join(' ')).sort(), ['getItem key', 'removeItem key', 'setItem key']);
        //  the test: keeps nothing itself, imports only the devices, and
        //  hands its recording to the hub's worker alone
        assert.doesNotMatch(test, /\blocalStorage\b/);
        assert.deepEqual([...test.matchAll(/from\s*'([^']+)'/g)].map(m => m[1]), ['./voice_devices.js']);
        assert.doesNotMatch(test, /\bimport\s*\(/);
        assert.deepEqual([...test.matchAll(/new Worker\('([^']+)'/g)].map(m => m[1]), ['/voice/words_worker.js']);
        assert.deepEqual([...test.matchAll(/\.postMessage\(/g)].length, 2);
        assert.match(test, /worker\.postMessage\(\{ type: 'words', id: 1, audio \}, \[audio\.buffer\]\)/);
        assert.doesNotMatch(test, /\.src\s*=[^=]|srcObject|createObjectURL/, 'the recording is played from memory, never given an address');
    });
});
