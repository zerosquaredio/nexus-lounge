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
        assert.deepEqual(VoiceScripts, ['voice/space_voice.js', 'vendor/livekit/livekit-client.esm.mjs']);
        assert.deepEqual(readdirSync(join(control, 'voice')), ['space_voice.js']);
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

    it('imports only the client, names no address, and keeps nothing', () => {
        const imports = [...code.matchAll(/from\s*'([^']+)'/g)].map(m => m[1]);
        assert.deepEqual(imports, ['../vendor/livekit/livekit-client.esm.mjs']);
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
    });
});
