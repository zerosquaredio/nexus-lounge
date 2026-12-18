import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { manifestFiles, manifestVoices } from '../src/board_manifests.ts';
import { makeConfig } from '../src/config.ts';
import { Registry } from '../src/registry.ts';
import { checkVoiceFile, fileVoiceId, VoiceFileBytes, VoiceFiles, voiceFileTitle } from '../src/voice_files.ts';
import { speakingVoice, speechVoiceOf } from '../src/voice_words.ts';

const Hash = 'a'.repeat(64);
const Other = 'b'.repeat(64);

function voice(): Buffer {
    const b = Buffer.alloc(VoiceFileBytes);
    for (let i = 0; i < b.length; i += 4) {
        b.writeFloatLE(Math.sin(i) * 3, i);
    }
    return b;
}

describe('voice files of one’s own (build_voice.md §2e, decision 4.4)', () => {
    it('takes a Kokoro voice, of its one size and numbers in range, and nothing else', () => {
        assert.equal(checkVoiceFile(voice()), null);
        assert.match(checkVoiceFile(Buffer.alloc(VoiceFileBytes - 4))!, /one is 522,240 bytes/);
        for (const v of [Number.NaN, Number.POSITIVE_INFINITY, 9, -9]) {
            const b = voice();
            b.writeFloatLE(v, 400);
            assert.equal(checkVoiceFile(b), 'not a Kokoro voice (its numbers are out of range)', String(v));
        }
    });

    it('names a voice from its file', () => {
        assert.equal(voiceFileTitle('voices/neon-cat.kokoro'), 'Neon cat');
        assert.equal(voiceFileTitle('deep_hum.v2.KOKORO'), 'Deep hum v2');
        assert.equal(voiceFileTitle('.kokoro'), 'A voice');
        assert.equal(voiceFileTitle(`${'x'.repeat(60)}.kokoro`).length, 40);
    });

    it('reads the voices a manifest offers: kind voice, its size, named, credited (leaf 1.3)', () => {
        const record = {
            files: [
                { sha256: Hash.toUpperCase(), size: VoiceFileBytes, kind: 'voice', title: ' Neon\u0007 cat ', credit: { text: 'By Ana', url: 'https://example.org' } },
                { sha256: Other, size: VoiceFileBytes, kind: 'voice', path: 'voices/deep-hum.kokoro' },
                { sha256: 'c'.repeat(64), size: 100, kind: 'voice', title: 'Too small' },
                { sha256: 'd'.repeat(64), size: VoiceFileBytes, kind: 'sound', title: 'Not a voice' },
            ],
        };
        assert.deepEqual(manifestVoices(record), [
            { sha256: Hash, title: 'Neon cat', credit: { text: 'By Ana', url: 'https://example.org' } },
            { sha256: Other, title: 'Deep hum' },
        ]);
        //  kept by the board files' store as their own kind
        assert.deepEqual(manifestFiles(record).map(f => f.kind), ['voice', 'voice', 'voice', 'sound']);
    });

    it('lets a choice name a voice file, alone or blended, kept only while it may be used', () => {
        const v = speechVoiceOf({ a: fileVoiceId(Hash), b: 'af_heart', k: 0.7 });
        assert.deepEqual(v, { a: `f:${Hash}`, b: 'af_heart', k: 0.7 });
        assert.equal(speechVoiceOf({ a: 'f:nothex' }), null);
        const installed = ['af_heart', 'am_michael'];
        assert.deepEqual(speakingVoice('did:plc:ana', v, installed, n => n === `f:${Hash}`), v);
        //  no longer theirs to use (or stopped): one the hub picks
        assert.ok(installed.includes(speakingVoice('did:plc:ana', v, installed, () => false)!.a));
        //  and none at all without the hub's own voices installed
        assert.equal(speakingVoice('did:plc:ana', v, [], () => true), null);
    });

    it('keeps the voice files chosen, and the admin’s stops (schema 51)', () => {
        const registry = new Registry(':memory:', makeConfig({ domain: 'hub.test', database: ':memory:' }).registration);
        const files = new VoiceFiles(registry.db, () => new Date('2026-12-18T00:00:00Z'));
        assert.equal(files.get(Hash), null);
        assert.equal(files.stop(Hash, true), false, 'only one chosen');
        files.chosen({ sha256: Hash, source: 'node', origin: 'anasnode', title: 'Neon cat' }, 'did:plc:ana');
        files.chosen({ sha256: Hash, source: 'board', origin: 'coolbbs', title: 'Neon', credit: { text: 'By Ana' } }, 'did:plc:ben');
        assert.deepEqual(files.get(Hash), {
            sha256: Hash,
            source: 'board',
            origin: 'coolbbs',
            title: 'Neon',
            credit: { text: 'By Ana' },
            firstDid: 'did:plc:ana',
            createdAt: '2026-12-18T00:00:00.000Z',
            stopped: false,
        });
        assert.equal(files.stop(Hash, true), true);
        assert.equal(files.stopped(Hash), true);
        files.stop(Hash, false);
        assert.equal(files.list().length, 1);
        assert.equal(files.stopped(Hash), false);
    });
});
