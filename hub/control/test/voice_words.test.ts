//  Spoken lines (build_voice.md §2b): the files browsers write them with,
//  installed by hash and served from the hub; a person's choices; and the
//  hub saying a written-down line in the speaker's place as theirs.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { Profiles } from '../src/profiles.ts';
import { Registry } from '../src/registry.ts';
import { createSite } from '../src/site.ts';
import { Voice } from '../src/voice.ts';
import { EngineFiles, voiceSettingsOf, VoiceWords, WordModels, type WordsFile } from '../src/voice_words.ts';
import { Moderation } from '../src/moderation.ts';
import { World } from '../src/world.ts';
import { OtherSysopDid, SysopDid, draftConfig } from './helpers.ts';

const Ana = SysopDid;
const Ben = OtherSysopDid;
const Secret = 'a-voice-secret-of-thirty-two-chars-or-more';

const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

//  A voice folder whose recorded files are small stand-ins
function words(present: boolean): { words: VoiceWords; bodies: Map<string, Buffer> } {
    const dir = mkdtempSync(join(tmpdir(), 'voice-words-'));
    const w = new VoiceWords(dir);
    const bodies = new Map<string, Buffer>();
    w.files.clear();
    for (const f of [...EngineFiles, ...WordModels.tiny]) {
        const body = Buffer.from(`stand-in for ${f.path}`);
        bodies.set(f.path, body);
        w.files.set(f.path, { ...f, sha256: sha(body), size: body.length });
        if (present) {
            mkdirSync(join(dir, ...f.path.split('/').slice(0, -1)), { recursive: true });
            writeFileSync(join(dir, ...f.path.split('/')), body);
        }
    }
    return { words: w, bodies };
}

describe("spoken lines' files", () => {
    it('records the engine and each model by hash, from fixed addresses', () => {
        for (const f of [...EngineFiles, ...Object.values(WordModels).flat()] as WordsFile[]) {
            assert.match(f.sha256, /^[0-9a-f]{64}$/);
            assert.ok(f.size > 0);
            assert.match(f.from, /^https:\/\/(cdn\.jsdelivr\.net\/npm\/(onnxruntime-web@1\.31\.0-dev\.20260911-2a43ec07e|@huggingface\/transformers@4\.3\.2)\/dist\/|huggingface\.co\/onnx-community\/whisper-(tiny|base)\/resolve\/[0-9a-f]{40}\/)/);
        }
        //  the engine: transformers.js and the ONNX Runtime build it carries
        assert.deepEqual(EngineFiles.map(f => f.path), ['engine/transformers.min.js', 'engine/ort-wasm-simd-threaded.asyncify.mjs', 'engine/ort-wasm-simd-threaded.asyncify.wasm']);
        const sizes = (m: keyof typeof WordModels) => WordModels[m].reduce((n, f) => n + f.size, 0) / 1e6;
        assert.ok(sizes('tiny') > 35 && sizes('tiny') < 45, 'tiny is about 40 MB');
        assert.ok(sizes('base') > 70 && sizes('base') < 85, 'base is about 80 MB');
    });

    it('offers a model only with the engine and all its files there', () => {
        const none = words(false).words;
        assert.deepEqual(none.models(), []);
        assert.equal(none.file('engine/ort-wasm-simd-threaded.asyncify.wasm'), null);
        const all = words(true).words;
        assert.deepEqual(all.models(), ['tiny']);
        assert.equal(all.file('models/whisper-tiny/config.json')?.type, 'application/json');
        assert.equal(all.file('engine/ort-wasm-simd-threaded.asyncify.wasm')?.type, 'application/wasm');
        assert.equal(all.file('models/whisper-tiny/../../secrets.env'), null, 'nothing not recorded');
        //  one file short: not offered
        writeFileSync(join(all.dir, 'models', 'whisper-tiny', 'config.json'), 'cut short');
        assert.deepEqual(all.models(), []);
    });

    it('installs each file only if its hash is the one recorded', async () => {
        const { words: w, bodies } = words(false);
        const fetched: string[] = [];
        const got = await w.install(['tiny'], null, async url => {
            fetched.push(url);
            const f = [...w.files.values()].find(x => x.from === url)!;
            return bodies.get(f.path)!;
        });
        assert.deepEqual(got, { kept: 0, added: bodies.size });
        assert.equal(fetched.length, bodies.size);
        assert.deepEqual(w.models(), ['tiny']);
        //  again: all kept, nothing fetched
        assert.deepEqual(await w.install(['tiny'], null, async () => assert.fail('fetched again')), { kept: bodies.size, added: 0 });

        const bad = words(false).words;
        await assert.rejects(bad.install(['tiny'], null, async () => Buffer.from('something else')), /not the file recorded/);
        assert.deepEqual(bad.models(), []);
    });

    it('installs from a folder laid out as its own', async () => {
        const from = words(true);
        const to = words(false).words;
        to.files = from.words.files;
        assert.deepEqual(await to.install(['tiny'], from.words.dir, async () => assert.fail('fetched')), { kept: 0, added: from.bodies.size });
        assert.deepEqual(to.models(), ['tiny']);
    });

    it("reads a person's choices, anything not understood as the default", () => {
        assert.deepEqual(voiceSettingsOf(null), { hear: null, write: true, model: 'tiny' });
        assert.deepEqual(voiceSettingsOf({ hear: 'text', write: false, model: 'base' }), { hear: 'text', write: false, model: 'base' });
        assert.deepEqual(voiceSettingsOf({ hear: 'loud', write: 'no', model: 'huge' }), { hear: null, write: true, model: 'tiny' });
    });
});

describe('spoken lines on the running hub', () => {
    async function hub(present = true) {
        const config = draftConfig({
            domain: 'hub.test',
            database: ':memory:',
            site: { publicUrl: 'https://hub.test' },
            space: {
                enabled: true,
                join: 'anyone',
                chat: { enabled: true },
                live: { enabled: true },
                voice: { enabled: true, url: 'wss://voice.hub.test' },
                places: [
                    { id: 'entry', title: 'The Entryway', exits: [{ name: 'north', to: 'garden', back: 'south' }] },
                    { id: 'garden', title: 'The Garden' },
                ],
            },
        });
        const registry = new Registry(':memory:', config.registration);
        const profiles = new Profiles(registry.db);
        profiles.signedIn({ did: Ana, handle: 'ana.test' });
        profiles.signedIn({ did: Ben, handle: 'ben.test' });
        const world = new World(config);
        world.later = (_ms, fn) => fn();
        const said: string[] = [];
        let inChat = true;
        const chat = {
            rooms: [] as string[], bind() {}, present: () => [], connected: () => [], sweep() {}, recent: () => [],
            roomsOf: () => [], relocate() {}, activeAt: () => null, connections: () => 0, setRooms() {}, holds: () => true,
            async issue() { return { token: 't', did: Ana, nick: 'ana', label: '@ana.test', room: '#space', channels: [], path: '/chat/irc' }; },
            act(did: string, room: string, text: string) {
                if (!inChat) {
                    return false;
                }
                said.push(`${did} ${room} ${text}`);
                return true;
            },
        };
        const sessions: Record<string, { did: string; handle: string }> = { ana: { did: Ana, handle: 'ana.test' }, ben: { did: Ben, handle: 'ben.test' } };
        const signin = {
            async start() { return ''; }, async finish() { throw new Error('unused'); }, createSession() { return ''; },
            session: (t?: string) => (t && sessions[t] ? { ...sessions[t]!, expiresAt: Date.now() + 3_600_000 } : null), endSession() {},
        };
        const voice = new Voice(config, 'APIkey', Secret, Date.now, { rooms: async () => [], participants: async () => [], remove: async () => {} } as never);
        const voiceWords = words(present).words;
        const site = createSite({ config, registry, signin: signin as never, chat: chat as never, world, voice, voiceWords, log: () => {} });
        await new Promise<void>(r => site.listen(0, '127.0.0.1', () => r()));
        const port = (site.address() as AddressInfo).port;
        const call = (method: string, path: string, session?: string, body = '') =>
            new Promise<{ status: number; headers: Record<string, unknown>; text: string }>((resolve, reject) => {
                const headers: Record<string, string> = { Origin: 'https://hub.test' };
                if (session) {
                    headers.Cookie = `hub_session=${session}`;
                }
                if ('POST' === method) {
                    headers['Content-Type'] = 'application/x-www-form-urlencoded';
                }
                const req = request({ host: '127.0.0.1', port, path, method, headers, agent: false }, res => {
                    let text = '';
                    res.on('data', c => (text += c));
                    res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text }));
                });
                req.on('error', reject);
                req.end(body);
            });
        return {
            world, call, registry, said, profiles,
            leaveChat: () => (inChat = false),
            close: async () => { site.closeAllConnections(); await new Promise(r => site.close(r)); },
        };
    }

    it("says a written-down line in the speaker's place, as theirs, while they may be heard there", async () => {
        const h = await hub();
        try {
            assert.equal((await h.call('POST', '/space/voice/said', undefined, 'text=hi')).status, 401);
            assert.equal((await h.call('POST', '/space/voice/said', 'ana', 'text=hi')).status, 403, 'in the world first');
            h.world.enter(Ana);
            const ok = await h.call('POST', '/space/voice/said', 'ana', `text=${encodeURIComponent('Over  here!‮\n')}`);
            assert.equal(ok.status, 200);
            assert.deepEqual(h.said, [`${Ana} #space says aloud, "Over here!"`]);
            assert.equal((await h.call('POST', '/space/voice/said', 'ana', 'text=')).status, 400);
            assert.equal((await h.call('POST', '/space/voice/said', 'ana', `text=${'a'.repeat(301)}`)).status, 400);
            //  moved on: said in the next place's room
            h.world.go(Ana, 'north');
            await h.call('POST', '/space/voice/said', 'ana', 'text=here');
            assert.match(h.said.at(-1)!, / #p-garden says aloud, "here"$/);
            //  kept out of the rooms: not heard, not written
            new Moderation(h.registry.db).block(Ana, 'room', { reason: 'test' });
            assert.equal((await h.call('POST', '/space/voice/said', 'ana', 'text=still')).status, 403);
            assert.equal(h.said.length, 2);
        } finally {
            await h.close();
        }
    });

    it('tells text readers someone is speaking unwritten, once a minute at most', async () => {
        const h = await hub();
        try {
            h.world.enter(Ana);
            assert.equal(JSON.parse((await h.call('POST', '/space/voice/said', 'ana', 'unwritten=yes')).text).said, true);
            assert.equal(JSON.parse((await h.call('POST', '/space/voice/said', 'ana', 'unwritten=yes')).text).said, false);
            assert.deepEqual(h.said, [`${Ana} #space is speaking (not written down)`]);
        } finally {
            await h.close();
        }
    });

    it("says why not where the speaker's chat isn't there to say it", async () => {
        const h = await hub();
        try {
            h.world.enter(Ana);
            h.leaveChat();
            const r = await h.call('POST', '/space/voice/said', 'ana', 'text=hi');
            assert.equal(r.status, 409);
            assert.match(JSON.parse(r.text).error, /chat/);
        } finally {
            await h.close();
        }
    });

    it("gives the pass the speaker's model and what they hear, as they chose", async () => {
        const h = await hub();
        try {
            h.world.enter(Ana);
            assert.deepEqual(JSON.parse((await h.call('POST', '/space/voice/pass', 'ana')).text).words, { model: 'tiny', write: true, hear: 'both' });
            const set = await h.call('POST', '/space/voice/settings', 'ana', 'hear=text&write=off');
            assert.deepEqual(JSON.parse(set.text), { hear: 'text', write: false, model: 'tiny' });
            assert.deepEqual(JSON.parse((await h.call('POST', '/space/voice/pass', 'ana')).text).words, { model: null, write: false, hear: 'text' });
            assert.equal((await h.call('POST', '/space/voice/settings', 'ana', 'hear=loud')).status, 400);
            //  the chat's ticket carries it, for /voice and the spoken lines' mark
            assert.equal(JSON.parse((await h.call('POST', '/space/chat/token', 'ana')).text).hear, 'text');
            //  on /me
            const me = await h.call('GET', '/me', 'ana');
            assert.match(me.text, /<h2 id="voice">Voice<\/h2>/);
            assert.match(me.text, /Text only:<\/strong>/);
            assert.equal((await h.call('POST', '/me/voice', 'ana', 'write=on&hear=default')).status, 303);
            assert.deepEqual(h.profiles.voice(Ana), { hear: null, write: true, model: 'tiny' });
        } finally {
            await h.close();
        }
    });

    it('has no model to give where none is installed', async () => {
        const h = await hub(false);
        try {
            h.world.enter(Ana);
            assert.equal(JSON.parse((await h.call('POST', '/space/voice/pass', 'ana')).text).words.model, null);
            assert.equal((await h.call('GET', '/voice/models/whisper-tiny/config.json')).status, 404);
        } finally {
            await h.close();
        }
    });

    it('serves the installed files and the scripts, the worker with a policy of its own', async () => {
        const h = await hub();
        try {
            const config = await h.call('GET', '/voice/models/whisper-tiny/config.json');
            assert.equal(config.status, 200);
            assert.equal(config.text, 'stand-in for models/whisper-tiny/config.json');
            assert.match(String(config.headers['cache-control']), /max-age=604800/);
            assert.equal((await h.call('GET', '/voice/models/whisper-tiny/onnx/nothing.onnx')).status, 404);
            const worker = await h.call('GET', '/voice/words_worker.js');
            assert.equal(worker.status, 200);
            assert.equal(worker.headers['content-security-policy'], "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'");
            assert.match(String((await h.call('GET', '/voice/engine/transformers.min.js')).headers['content-type']), /^text\/javascript/);
            for (const p of ['/voice/space_words.js', '/voice/words_capture.js']) {
                assert.equal((await h.call('GET', p)).status, 200, p);
            }
            //  the map may start the worker
            h.world.enter(Ana);
            assert.match(String((await h.call('GET', '/space', 'ana')).headers['content-security-policy']), /worker-src blob: 'self';/);
        } finally {
            await h.close();
        }
    });
});
