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
import { EngineFiles, speakingVoice, SpeechFiles, SpeechVoices, voiceSettingsOf, voiceTitle, VoiceWords, WordModels, type WordsFile } from '../src/voice_words.ts';
import { VoiceFileBytes, VoiceFiles } from '../src/voice_files.ts';
import { Moderation, type RecentMessage } from '../src/moderation.ts';
import { Presence } from '../src/presence.ts';
import { World } from '../src/world.ts';
import { WorldStore } from '../src/world_store.ts';
import { BuildBans, SoundBans } from '../src/sound_bans.ts';
import { HouseRules } from '../src/house_rules.ts';
import { Groups } from '../src/groups.ts';
import { BoardHeader, boardPath, OtherSysopDid, SysopDid, draftConfig } from './helpers.ts';
import { checkInput, checkOutput } from './lexicon_check.ts';

const Ana = SysopDid;
const Ben = OtherSysopDid;
const Cara = 'did:plc:caracaracaracaracaracara';
const Secret = 'a-voice-secret-of-thirty-two-chars-or-more';

const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

//  A voice folder whose recorded files are small stand-ins
//  (|speech|: Kokoro's files and two voices too, for typed lines spoken)
function words(present: boolean, speech = false): { words: VoiceWords; bodies: Map<string, Buffer> } {
    const dir = mkdtempSync(join(tmpdir(), 'voice-words-'));
    const w = new VoiceWords(dir);
    const bodies = new Map<string, Buffer>();
    w.files.clear();
    for (const f of [...EngineFiles, ...WordModels.tiny, ...(speech ? [...SpeechFiles, SpeechVoices.af_heart!, SpeechVoices.am_michael!] : [])]) {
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
        assert.deepEqual(voiceSettingsOf(null), { hear: null, write: true, model: 'tiny', speak: true, as: null });
        assert.deepEqual(voiceSettingsOf({ hear: 'text', write: false, model: 'base', speak: false, as: { a: 'af_heart', b: 'af_bella', k: 0.63 } }), {
            hear: 'text',
            write: false,
            model: 'base',
            speak: false,
            as: { a: 'af_heart', b: 'af_bella', k: 0.6 },
        });
        assert.deepEqual(voiceSettingsOf({ hear: 'loud', write: 'no', model: 'huge', as: { a: 'someone_famous' } }), { hear: null, write: true, model: 'tiny', speak: true, as: null });
        //  a blend of a voice with itself is the voice alone
        assert.deepEqual(voiceSettingsOf({ as: { a: 'am_michael', b: 'am_michael', k: 0.5 } }).as, { a: 'am_michael', b: null, k: 1 });
    });

    it('speaks each person in their own voice where the hub has it, else one picked from their account', () => {
        const mine = { a: 'af_heart', b: 'af_bella', k: 0.6 };
        assert.deepEqual(speakingVoice(Ana, mine, ['af_heart', 'af_bella', 'am_michael']), mine);
        //  not installed: picked, the same each time, among those there are
        const picked = speakingVoice(Ana, mine, ['am_michael', 'bf_emma']);
        assert.ok(['am_michael', 'bf_emma'].includes(picked!.a));
        assert.deepEqual(speakingVoice(Ana, null, ['am_michael', 'bf_emma']), picked);
        assert.equal(speakingVoice(Ana, null, []), null);
        assert.equal(voiceTitle('bf_emma'), "Emma (British, a woman's voice)");
    });
});

describe('spoken lines on the running hub', () => {
    //  |admin|: Ana is the hub's root admin
    async function hub(present = true, admin = false, more: object = {}) {
        const config = draftConfig({
            ...(admin ? { admins: { root: Ana } } : {}),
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
        profiles.signedIn({ did: Cara, handle: 'cara.test' });
        const world = new World(config);
        world.later = (_ms, fn) => fn();
        const said: string[] = [];
        //  what the hub itself said in rooms
        const announced: string[] = [];
        const heardBy: ((m: RecentMessage) => void)[] = [];
        let inChat = true;
        const chat = {
            rooms: [] as string[], bind() {}, present: () => [], connected: () => [], sweep() {}, recent: () => [],
            roomsOf: () => [], relocate() {}, activeAt: () => null, connections: () => 0, setRooms() {}, holds: () => true,
            announce(room: string, text: string) { announced.push(`${room} ${text}`); return true; },
            onHeard(fn: (m: RecentMessage) => void) { heardBy.push(fn); },
            async issue() { return { token: 't', did: Ana, nick: 'ana', label: '@ana.test', room: '#space', channels: [], path: '/chat/irc' }; },
            act(did: string, room: string, text: string) {
                if (!inChat) {
                    return false;
                }
                said.push(`${did} ${room} ${text}`);
                return true;
            },
        };
        const sessions: Record<string, { did: string; handle: string }> = { ana: { did: Ana, handle: 'ana.test' }, ben: { did: Ben, handle: 'ben.test' }, cara: { did: Cara, handle: 'cara.test' } };
        const signin = {
            async start() { return ''; }, async finish() { throw new Error('unused'); }, createSession() { return ''; },
            session: (t?: string) => (t && sessions[t] ? { ...sessions[t]!, expiresAt: Date.now() + 3_600_000 } : null), endSession() {},
        };
        const voice = new Voice(config, 'APIkey', Secret, Date.now, { rooms: async () => [], participants: async () => [], remove: async () => {} } as never);
        const voiceWords = words(present, true).words;
        const site = createSite({ config, registry, signin: signin as never, chat: chat as never, world, voice, voiceWords, log: () => {}, ...more });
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
        //  a board, and its door's calls for a member
        const bbsToken = registry.add('coolbbs', SysopDid, null, { web: 8080, ws: 8810 }).token;
        const asBbs = (method: string, path: string, body?: unknown) =>
            new Promise<{ status: number; body: Record<string, unknown> }>((resolve, reject) => {
                const headers: Record<string, string> = { Host: 'hub.test', Authorization: `Bearer ${bbsToken}`, ...BoardHeader };
                if (body) {
                    headers['Content-Type'] = 'application/json';
                }
                const req = request({ host: '127.0.0.1', port, path: boardPath(path), method, headers, agent: false }, res => {
                    let text = '';
                    res.on('data', c => (text += c));
                    res.on('end', () => {
                        let parsed = {};
                        try {
                            parsed = JSON.parse(text);
                        } catch {}
                        resolve({ status: res.statusCode ?? 0, body: parsed });
                    });
                });
                req.on('error', reject);
                req.end(body ? JSON.stringify(body) : undefined);
            });
        const member = (did: string) => {
            registry.proxyOpened('coolbbs', 'web', null);
            const presence = new Presence(registry, config, profiles);
            presence.report(registry.mustGet('coolbbs'), [{ did, name: 'someone', memberSince: '2026-01-01T00:00:00.000Z', online: true }]);
            presence.answer(did, 'coolbbs', 'confirmed');
        };
        return {
            world, call, registry, said, announced, profiles, asBbs, member, config,
            //  a line said in a room, as the hub's chat connection hears it
            hear: (m: RecentMessage) => heardBy.forEach(fn => fn(m)),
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
            assert.deepEqual(JSON.parse(set.text), { hear: 'text', write: false, model: 'tiny', speak: true, as: null });
            assert.deepEqual(JSON.parse((await h.call('POST', '/space/voice/pass', 'ana')).text).words, { model: null, write: false, hear: 'text' });
            assert.equal((await h.call('POST', '/space/voice/settings', 'ana', 'hear=loud')).status, 400);
            //  the chat's ticket carries it, for /voice and the spoken lines' mark
            assert.equal(JSON.parse((await h.call('POST', '/space/chat/token', 'ana')).text).hear, 'text');
            //  on /me
            const me = await h.call('GET', '/me', 'ana');
            assert.match(me.text, /<h2 id="voice">Voice<\/h2>/);
            assert.match(me.text, /Text only:<\/strong>/);
            //  the mic and speakers, and the test, written down with her model
            assert.match(me.text, /<div id="voice-devices" data-model="tiny" hidden>/);
            assert.match(me.text, /<script type="module" src="\/voice\/mic_test\.js"><\/script>/);
            assert.match(me.text, /id="voice-write"/);
            assert.match(String(me.headers['content-security-policy']), /script-src 'self'; worker-src 'self'; connect-src 'self';/);
            assert.equal((await h.call('POST', '/me/voice', 'ana', 'write=on&hear=default')).status, 303);
            assert.deepEqual(h.profiles.voice(Ana), { hear: null, write: true, model: 'tiny', speak: true, as: null });
        } finally {
            await h.close();
        }
    });

    it('plays the place one stands in on the listening page, told who is near and where', async () => {
        const h = await hub();
        try {
            assert.equal((await h.call('GET', '/listen')).status, 303, 'signed in first');
            const page = await h.call('GET', '/listen', 'ana');
            assert.equal(page.status, 200);
            assert.match(page.text, /id="listen-on"/);
            assert.match(page.text, /<script src="\/listen\.js" defer><\/script>/);
            const csp = String(page.headers['content-security-policy']);
            assert.match(csp, /worker-src 'self'/);
            assert.match(csp, /connect-src 'self' wss:\/\/voice\.hub\.test https:\/\/voice\.hub\.test;/);
            const script = await h.call('GET', '/listen.js');
            assert.equal(script.status, 200);
            assert.match(script.text, /\/space\/voice\/near/);
            assert.match(script.text, /flat: true/);

            assert.equal((await h.call('GET', '/space/voice/near')).status, 401);
            assert.deepEqual(JSON.parse((await h.call('GET', '/space/voice/near', 'ana')).text), { did: Ana, place: null, title: null, me: null, people: [], hear: 'both' });
            h.world.enter(Ana);
            h.world.enter(Ben);
            const near = JSON.parse((await h.call('GET', '/space/voice/near', 'ana')).text);
            assert.equal(near.place, 'entry');
            assert.equal(near.title, 'The Entryway');
            assert.equal(typeof near.me.x, 'number');
            assert.deepEqual(near.people.map((p: { did: string }) => p.did), [Ben]);
            assert.match(near.people[0].label, /ben\.test/);
            assert.equal(typeof near.people[0].z, 'number');
            //  muted: not told of, so not played
            new Moderation(h.registry.db).mute(Ana, `person:${Ben}`, '@ben.test');
            assert.deepEqual(JSON.parse((await h.call('GET', '/space/voice/near', 'ana')).text).people, []);
            //  elsewhere: not near
            assert.deepEqual(JSON.parse((await h.call('GET', '/space/voice/near', 'ben')).text).people.map((p: { did: string }) => p.did), [Ana]);
            h.world.go(Ben, 'north');
            const ben = JSON.parse((await h.call('GET', '/space/voice/near', 'ben')).text);
            assert.equal(ben.title, 'The Garden');
            assert.deepEqual(ben.people, []);
        } finally {
            await h.close();
        }
    });

    it('gives the listening page the lines typed where one stands since its last ask, to speak (build_voice.md §2e)', async () => {
        const h = await hub();
        try {
            h.world.enter(Ana);
            h.world.enter(Ben);
            const near = async (who: string, after?: number) => JSON.parse((await h.call('GET', `/space/voice/near${undefined === after ? '' : `?after=${after}`}`, who)).text);
            const first = await near('ana');
            assert.equal(first.seq, 0);
            assert.equal(first.lines, undefined);
            const line = (did: string, text: string, room = '#space') => h.hear({ did, nick: 'x', text, time: new Date().toISOString(), room });
            line(Ben, 'Hello, Ana!');
            line(Ben, '\x01ACTION waves\x01');
            line(Ana, 'Hi Ben.');
            const got = await near('ana', first.seq);
            assert.deepEqual(got.lines.map((l: { did: string; text: string }) => [l.did, l.text]), [[Ben, 'Hello, Ana!']], 'not emotes, nor her own');
            assert.ok(['af_heart', 'am_michael'].includes(got.lines[0].voice.a), 'in a voice the hub has');
            assert.equal(got.lines[0].voice.share, 100);
            assert.equal(got.seq, 2);
            //  only those since
            assert.equal((await near('ana', got.seq)).lines, undefined);
            //  not in another place's room, nor from someone whose sound she muted
            line(Ben, 'Over here.', '#p-garden');
            new Moderation(h.registry.db).mute(Ana, `person:${Ben}`, '@ben.test', true);
            line(Ben, 'Still there?');
            assert.equal((await near('ana', got.seq)).lines, undefined);
            //  nor to someone who'd rather not hear them
            h.profiles.setVoice(Ben, { speak: false });
            assert.equal((await near('ben', 0)).lines, undefined);
        } finally {
            await h.close();
        }
    });

    it("lets a member speak in a voice their board offers, serves it to listeners, and lets the admin stop it (decision 4.4)", async () => {
        const voiceFile = (seed: number) => {
            const b = Buffer.alloc(VoiceFileBytes);
            for (let i = 0; i < b.length; i += 4) {
                b.writeFloatLE(Math.sin(i * seed) * 0.5, i);
            }
            return b;
        };
        const neon = voiceFile(1);
        const other = voiceFile(2);
        const offer = { sha256: sha(neon), source: 'board' as const, origin: 'coolbbs', title: 'Neon cat', credit: { text: 'By Ana', url: 'https://example.org/ana', licence: 'CC0-1.0' } };
        //  the board's manifest, as the hub read it: one voice, kept
        const boardManifests = new Proxy(
            {
                voices: (board: string) => ('coolbbs' === board ? [offer] : []),
                voiceBytes: (hash: string) => (hash === sha(neon) ? neon : null),
            } as Record<string, unknown>,
            { get: (t, k: string) => t[k] ?? (() => null) }
        );
        const h = await hub(true, false, { boardManifests });
        try {
            //  not a member yet: not offered, not taken
            assert.doesNotMatch((await h.call('GET', '/me', 'ana')).text, /Neon cat/);
            const choose = (as: string, blend = '') => h.call('POST', '/me/voice', 'ana', `as=${encodeURIComponent(as)}&blend=${encodeURIComponent(blend)}&share=60`);
            await choose(`f:${sha(neon)}`);
            assert.equal(h.profiles.voice(Ana).as, null);
            h.member(Ana);
            const me = (await h.call('GET', '/me', 'ana')).text;
            assert.match(me, new RegExp(`<optgroup label="Your own: from your nodes and boards"><option value="f:${sha(neon)}">Neon cat \\(coolbbs&#39;s\\)</option>`));
            //  blended with one of the hub's
            await choose(`f:${sha(neon)}`, 'af_heart');
            assert.deepEqual(h.profiles.voice(Ana).as, { a: `f:${sha(neon)}`, b: 'af_heart', k: 0.6 });
            const after = (await h.call('GET', '/me', 'ana')).text;
            assert.match(after, /a blend: 60% Neon cat \(coolbbs&#39;s\), 40% Heart/);
            assert.match(after, /Neon cat: <a href="https:\/\/example.org\/ana" rel="noopener nofollow ugc">By Ana<\/a>, CC0-1.0/, 'credited');
            //  one not offered to her: not taken
            await choose(`f:${sha(other)}`);
            assert.equal(h.profiles.voice(Ana).as!.a, `f:${sha(neon)}`);
            //  listeners fetch it from the hub
            const got = await h.call('GET', `/voice/file/${sha(neon)}`);
            assert.equal(got.status, 200);
            assert.equal(got.headers['content-length'], String(VoiceFileBytes));
            assert.equal((await h.call('GET', `/voice/file/${sha(other)}`)).status, 404, 'only voices someone chose');
            //  her typed lines go out in it
            h.world.enter(Ana);
            h.world.enter(Ben);
            const near = async (after: number) => JSON.parse((await h.call('GET', `/space/voice/near?after=${after}`, 'ben')).text);
            const line = (text: string) => h.hear({ did: Ana, nick: 'x', text, time: new Date().toISOString(), room: '#space' });
            line('Hello.');
            assert.deepEqual((await near(0)).lines[0].voice, { a: `f:${sha(neon)}`, b: 'af_heart', share: 60 });
            //  stopped by the admin: not served, and she's given one the hub picks
            new VoiceFiles(h.registry.db).stop(sha(neon), true);
            assert.equal((await h.call('GET', `/voice/file/${sha(neon)}`)).status, 404);
            line('Again.');
            const lines = (await near(1)).lines;
            assert.ok(['af_heart', 'am_michael'].includes(lines[0].voice.a), 'a voice the hub has');
            assert.doesNotMatch((await h.call('GET', '/me', 'ana')).text, /Neon cat \(/, 'no longer offered');
        } finally {
            await h.close();
        }
    });

    it("mutes someone's sound alone: not fetched, still read, listed so on /me (build_voice.md §2f)", async () => {
        const h = await hub();
        try {
            h.world.enter(Ana);
            h.world.enter(Ben);
            //  the panel offers it where the hub has voice, on the map and the listening page
            const listen = await h.call('GET', '/listen', 'ana');
            assert.match(listen.text, /id="who-hush"/);
            assert.match(listen.text, /<ul id="listen-here" class="people-list">/);
            assert.match((await h.call('GET', '/space', 'ana')).text, /id="who-hush"/);
            assert.match((await h.call('GET', '/space/who.js')).text, /mute: how/);
            const hushed = await h.call('POST', '/space/mute', 'ana', `person=${encodeURIComponent(`person:${Ben}`)}&mute=sound`);
            assert.equal(hushed.status, 200, hushed.text);
            const moderation = new Moderation(h.registry.db);
            assert.deepEqual([...moderation.hushed(Ana)], [`person:${Ben}`]);
            assert.deepEqual([...moderation.muted(Ana)], [], 'not hidden');
            //  the card's toggles: asked how each is muted, pressed to undo
            assert.match((await h.call('GET', '/space', 'ana')).text, /id="who-hush" class="small" aria-pressed="false"/);
            assert.deepEqual(JSON.parse((await h.call('GET', '/space/mutes', 'ana')).text), { mutes: { [`person:${Ben}`]: 'sound' } });
            assert.equal((await h.call('GET', '/space/mutes')).status, 401);
            assert.deepEqual(JSON.parse((await h.call('GET', '/space/mutes', 'ben')).text), { mutes: {} });
            //  the pass names them, so voice doesn't fetch them
            assert.deepEqual(JSON.parse((await h.call('POST', '/space/voice/pass', 'ana')).text).hushed, [Ben]);
            //  the listening page still lists them, marked
            const near = JSON.parse((await h.call('GET', '/space/voice/near', 'ana')).text);
            assert.deepEqual(near.people.map((p: { did: string; hushed?: boolean }) => [p.did, p.hushed]), [[Ben, true]]);
            //  their words still read, in the chat and in a door
            assert.deepEqual(JSON.parse((await h.call('GET', '/space/chat/people', 'ana')).text).muted, []);
            h.member(Ana);
            const door = await h.asBbs('GET', `/api/bbs/mutes?bbs=coolbbs&did=${encodeURIComponent(Ana)}`);
            assert.equal(door.status, 200, JSON.stringify(door.body));
            assert.deepEqual(door.body.mutes, []);
            const me = await h.call('GET', '/me', 'ana');
            assert.match(me.text, /\(their sound only\)/);
            //  muted altogether instead: hidden, and no longer in the pass's list
            assert.equal((await h.call('POST', '/space/mute', 'ana', `person=${encodeURIComponent(`person:${Ben}`)}&mute=on`)).status, 200);
            assert.deepEqual([...moderation.muted(Ana)], [`person:${Ben}`]);
            assert.deepEqual([...moderation.hushed(Ana)], []);
            assert.deepEqual(JSON.parse((await h.call('POST', '/space/voice/pass', 'ana')).text).hushed, []);
            assert.equal(moderation.mutes(Ana).length, 1);
            assert.deepEqual(JSON.parse((await h.call('GET', '/space/mutes', 'ana')).text), { mutes: { [`person:${Ben}`]: 'all' } });
            //  shown again (the toggle pressed a second time)
            assert.equal((await h.call('POST', '/space/mute', 'ana', `person=${encodeURIComponent(`person:${Ben}`)}&mute=off`)).status, 200);
            assert.deepEqual(JSON.parse((await h.call('GET', '/space/mutes', 'ana')).text), { mutes: {} });
            assert.match((await h.call('GET', '/space/who.js')).text, /mute\('off'/);
        } finally {
            await h.close();
        }
    });

    it("keeps how loud each person is for a listener, gives it to their voice, and shows the card and the people panel (§2f)", async () => {
        const h = await hub();
        try {
            h.world.enter(Ana);
            h.world.enter(Ben);
            const ben = encodeURIComponent(`person:${Ben}`);
            assert.deepEqual(JSON.parse((await h.call('GET', '/space/volumes', 'ana')).text), { volumes: {} });
            assert.equal((await h.call('GET', '/space/volumes')).status, 401);
            assert.equal((await h.call('POST', '/space/volume', 'ana', `person=${ben}&volume=0.4`)).status, 200);
            assert.deepEqual(JSON.parse((await h.call('GET', '/space/volumes', 'ana')).text), { volumes: { [`person:${Ben}`]: 0.4 } });
            assert.deepEqual(JSON.parse((await h.call('POST', '/space/voice/pass', 'ana')).text).volumes, { [Ben]: 0.4 });
            //  twice as loud at most; never oneself; as they are again: kept as nothing
            assert.equal((await h.call('POST', '/space/volume', 'ana', `person=${ben}&volume=3`)).status, 400);
            assert.equal((await h.call('POST', '/space/volume', 'ana', `person=${ben}&volume=loud`)).status, 400);
            assert.equal((await h.call('POST', '/space/volume', 'ana', `person=${encodeURIComponent(`person:${Ana}`)}&volume=0.5`)).status, 400);
            assert.equal((await h.call('POST', '/space/volume', 'ana', `person=${ben}&volume=1`)).status, 200);
            assert.deepEqual(JSON.parse((await h.call('POST', '/space/voice/pass', 'ana')).text).volumes, {});
            assert.equal((await h.call('POST', '/space/volume', 'ana', `person=${ben}&volume=1.5`)).status, 200);
            //  others' settings are their own
            assert.deepEqual(JSON.parse((await h.call('GET', '/space/volumes', 'ben')).text), { volumes: {} });
            //  gone with one's profile
            new Moderation(h.registry.db).forget(Ana);
            assert.equal(new Moderation(h.registry.db).volumes(Ana).size, 0);
            //  the card, and the map's people panel
            const map = await h.call('GET', '/space', 'ana');
            assert.match(map.text, /<input id="who-volume" type="range" min="0" max="2"/);
            assert.match(map.text, /<section id="people-here" class="people-here" aria-label="People here" hidden><ul id="people-list" class="people-list"><\/ul><\/section>/);
            const who = (await h.call('GET', '/space/who.js')).text;
            assert.match(who, /window\.hubPeople = \{ render: render \}/);
            assert.match(who, /onVolume:/);
            //  pictures only from the hub's own paths
            assert.match(who, /var Pictured = \/\^\\\/\(\?:pictures\|assets\)\\\/\[0-9a-f\]\{64\}\$\/;/);
            assert.doesNotMatch(who, /innerHTML/);
        } finally {
            await h.close();
        }
    });

    it("lets a place's owners lower its voices or turn them off, enforced and told to all (§2f part 3)", async () => {
        const h = await hub(true, true);
        try {
            h.world.enter(Ana);
            h.world.enter(Ben);
            //  Ben has no say over the entryway; Ana, the root admin, owns every place
            assert.equal(JSON.parse((await h.call('GET', '/space/place/sound', 'ben')).text).may, false);
            assert.equal((await h.call('POST', '/space/place/sound', 'ben', 'volume=30')).status, 403);
            const may = JSON.parse((await h.call('GET', '/space/place/sound', 'ana')).text);
            assert.deepEqual(may, { place: 'entry', title: 'The Entryway', sound: null, may: true });
            //  lowered: the pass plays the place at that level, the near list says so
            const low = await h.call('POST', '/space/place/sound', 'ana', 'volume=30&for=2h');
            assert.equal(low.status, 200, low.text);
            assert.match(JSON.parse(low.text).said, /^You lowered voices here to 30% until \d\d:\d\d UTC\.$/);
            assert.match(h.announced.at(-1)!, /^#\S+ @ana\.test lowered voices here to 30% until \d\d:\d\d UTC\.$/);
            assert.equal(JSON.parse((await h.call('POST', '/space/voice/pass', 'ben')).text).placeVolume, 0.3);
            const near = JSON.parse((await h.call('GET', '/space/voice/near', 'ben')).text);
            assert.equal(near.sound.volume, 30);
            assert.equal(near.sound.by, '@ana.test');
            //  off: no pass, no spoken lines, everyone told
            assert.equal((await h.call('POST', '/space/place/sound', 'ana', 'off=yes')).status, 200);
            const pass = await h.call('POST', '/space/voice/pass', 'ben');
            assert.equal(pass.status, 403);
            assert.match(JSON.parse(pass.text).error, /^Voices are off here: text only for now \(set by @ana\.test\)\.$/);
            const spoken = await h.call('POST', '/space/voice/said', 'ben', 'text=hello');
            assert.equal(spoken.status, 409);
            assert.match(h.announced.at(-1)!, /@ana\.test turned voices off here: text only for now\./);
            //  elsewhere, as it is
            h.world.go(Ben, 'north');
            assert.equal(JSON.parse((await h.call('POST', '/space/voice/pass', 'ben')).text).placeVolume, 1);
            //  bad asks
            assert.equal((await h.call('POST', '/space/place/sound', 'ana', 'volume=120')).status, 400);
            assert.equal((await h.call('POST', '/space/place/sound', 'ana', 'volume=50&for=soon')).status, 400);
            assert.equal((await h.call('POST', '/space/place/sound', 'ana', 'place=nowhere&off=yes')).status, 404);
            //  back on: lifted, and told
            assert.equal((await h.call('POST', '/space/place/sound', 'ana', 'volume=100')).status, 200);
            assert.equal(JSON.parse((await h.call('GET', '/space/place/sound', 'ana')).text).sound, null);
            assert.match(h.announced.at(-1)!, /@ana\.test turned voices back on here\.$/);
        } finally {
            await h.close();
        }
    });

    it("lets owners and admins turn someone's sound off, here, in their places or on the hub; they still hear (§2f part 4)", async () => {
        const h = await hub(true, true);
        try {
            h.world.enter(Ana);
            h.world.enter(Ben);
            const ben = encodeURIComponent(`person:${Ben}`);
            const canPublish = (text: string) => JSON.parse(Buffer.from(JSON.parse(text).token.split('.')[1], 'base64url').toString()).video.canPublish;
            //  Ben, owning nothing, may do nothing about Ana's sound
            const benMay = JSON.parse((await h.call('GET', `/space/soundban?person=${encodeURIComponent(`person:${Ana}`)}`, 'ben')).text);
            assert.deepEqual(benMay.may, { here: false, mine: false, hub: false });
            assert.equal((await h.call('POST', '/space/soundban', 'ben', `person=${encodeURIComponent(`person:${Ana}`)}&scope=here`)).status, 403);
            //  Ana, the root admin, may do all three
            assert.deepEqual(JSON.parse((await h.call('GET', `/space/soundban?person=${ben}`, 'ana')).text).may, { here: true, mine: true, hub: true });
            assert.equal(canPublish((await h.call('POST', '/space/voice/pass', 'ben')).text), true);
            //  here: a pass to listen only, told why; spoken lines refused
            const set = await h.call('POST', '/space/soundban', 'ana', `person=${ben}&scope=here&for=1d&reason=music`);
            assert.equal(set.status, 200, set.text);
            assert.match(JSON.parse(set.text).said, /^Their sound is off in The Entryway until \d{4}-\d\d-\d\d \d\d:\d\d UTC\.$/);
            const pass = await h.call('POST', '/space/voice/pass', 'ben');
            assert.equal(pass.status, 200);
            assert.equal(canPublish(pass.text), false);
            assert.match(JSON.parse(pass.text).silenced, /^You can't be heard in The Entryway until .* UTC: @ana\.test turned your sound off there \(music\)\. You can still listen, and type\.$/);
            assert.equal((await h.call('POST', '/space/voice/said', 'ben', 'text=hello')).status, 409);
            //  elsewhere, heard
            h.world.go(Ben, 'north');
            assert.equal(canPublish((await h.call('POST', '/space/voice/pass', 'ben')).text), true);
            h.world.go(Ben, 'south');
            //  lifted, from the card's list
            const state = JSON.parse((await h.call('GET', `/space/soundban?person=${ben}`, 'ana')).text);
            assert.equal(state.silencedHere, true);
            assert.deepEqual(state.bans.map((b: { scope: string; where: string; mayLift: boolean }) => [b.scope, b.where, b.mayLift]), [['place', 'in The Entryway', true]]);
            assert.equal((await h.call('POST', '/space/soundban', 'ben', `lift=${state.bans[0].id}`)).status, 404, "not Ben's to lift");
            assert.equal((await h.call('POST', '/space/soundban', 'ana', `lift=${state.bans[0].id}`)).status, 200);
            assert.equal(canPublish((await h.call('POST', '/space/voice/pass', 'ben')).text), true);
            //  in all her places (an admin owns them all): the garden too
            assert.equal((await h.call('POST', '/space/soundban', 'ana', `person=${ben}&scope=mine`)).status, 200);
            h.world.go(Ben, 'north');
            assert.match(JSON.parse((await h.call('POST', '/space/voice/pass', 'ben')).text).silenced, /@ana\.test turned your sound off in their places/);
            //  the hub's: everywhere, said as the admins'
            assert.equal((await h.call('POST', '/space/soundban', 'ana', `person=${ben}&scope=hub&for=forever`)).status, 200);
            assert.match(JSON.parse((await h.call('POST', '/space/voice/pass', 'ben')).text).silenced, /^You can't be heard on this hub: its moderators turned your sound off\./);
            //  bad asks
            assert.equal((await h.call('POST', '/space/soundban', 'ana', `person=${ben}&scope=everywhere`)).status, 400);
            assert.equal((await h.call('POST', '/space/soundban', 'ana', `person=${encodeURIComponent(`person:${Ana}`)}&scope=here`)).status, 400, 'not oneself');
            assert.equal((await h.call('POST', '/space/soundban', 'ana', `person=${ben}&scope=here&for=soon`)).status, 400);
        } finally {
            await h.close();
        }
    });

    it('lets moderators named by the root do sound, sending out and keeping out for a time; Your places and Everyone (§2f part 5)', async () => {
        const h = await hub(true, true);
        try {
            new Groups({ db: h.registry.db, config: h.config, log: () => {} }).add('mods', [Cara]);
            h.world.enter(Ana);
            h.world.enter(Ben);
            h.world.enter(Cara);
            const ben = encodeURIComponent(`person:${Ben}`);
            const ana = encodeURIComponent(`person:${Ana}`);
            const get = async (path: string, who: string) => {
                const r = await h.call('GET', path, who);
                return { status: r.status, body: r.status < 300 && r.text.startsWith('{') ? JSON.parse(r.text) : r.text };
            };
            //  Cara may turn Ben's sound off on the whole hub, not in "her places" (she owns none)
            assert.deepEqual((await get(`/space/soundban?person=${ben}`, 'cara')).body.may, { here: true, mine: false, hub: true });
            assert.equal((await h.call('POST', '/space/soundban', 'cara', `person=${ben}&scope=hub&for=1d&reason=noise`)).status, 200);
            assert.match(JSON.parse((await h.call('POST', '/space/voice/pass', 'ben')).text).silenced, /its moderators turned your sound off \(noise\)/);
            //  not an admin's
            assert.equal((await h.call('POST', '/space/soundban', 'cara', `person=${ana}&scope=hub`)).status, 403);
            //  send out, and keep out for a week at most
            h.world.go(Ben, 'north');
            assert.equal((await h.call('POST', '/space/admin', 'cara', `person=${ben}&do=out`)).status, 200);
            assert.equal(h.world.where.get(Ben)?.place, h.world.entry.id);
            assert.equal((await h.call('POST', '/space/admin', 'cara', `person=${ben}&do=block&for=forever`)).status, 403);
            assert.equal((await h.call('POST', '/space/admin', 'cara', `person=${ana}&do=block&for=1d`)).status, 403);
            assert.equal((await h.call('POST', '/space/admin', 'ben', `person=${ana}&do=out`)).status, 403);
            assert.equal((await h.call('POST', '/space/admin', 'cara', `person=${ben}&do=block&for=1d`)).status, 200);
            //  Everyone: hers and the admins', not Ben's
            assert.equal((await get('/space/everyone.json', 'ben')).status, 403);
            assert.equal((await get('/space/everyone', 'ben')).status, 403);
            h.world.leave(Ben);
            const all = (await get('/space/everyone.json', 'cara')).body;
            assert.deepEqual(all.now.map((p: { label: string }) => p.label), ['@ana.test', '@cara.test']);
            assert.equal(all.lately[0].id, `person:${Ben}`);
            assert.match(all.lately[0].sub, /^left The Entryway 1 min ago$/);
            assert.deepEqual(all.bans.map((b: { label: string; scope: string }) => [b.label, b.scope]), [['@ben.test', 'hub']]);
            assert.deepEqual(all.blocks.map((b: { person: string }) => b.person), [`person:${Ben}`]);
            assert.match((await get('/space/everyone', 'cara')).body, /In the space now/);
            //  All places: every place, with who is there; she may set a place's sound
            const places = (await get('/space/places.json', 'cara')).body;
            assert.equal(places.all, true);
            const entry = places.places.find((p: { id: string }) => p.id === h.world.entry.id);
            assert.equal(entry.people.length, 2);
            const garden = places.places.find((p: { id: string }) => p.id !== h.world.entry.id);
            assert.equal((await h.call('POST', '/space/place/sound', 'cara', `place=${garden.id}&volume=40`)).status, 200);
            assert.match((await get('/space/places', 'cara')).body, /<title>All places/);
            //  a person's card about that place, from the page: "In" it
            const there = (await get(`/space/soundban?person=${ana}&place=${garden.id}`, 'cara')).body;
            assert.equal(there.place, garden.id);
            //  Ben has the say over nothing: Your places is empty
            assert.deepEqual((await get('/space/places.json', 'ben')).body.places, []);
            assert.match((await get('/space/places', 'ben')).body, /<title>Your places/);
        } finally {
            await h.close();
        }
    });

    it("sets a room's sound from a board's door, for a member with the say there (board.setRoomSound)", async () => {
        const h = await hub(true, true);
        try {
            const door = `bbs=coolbbs&did=${encodeURIComponent(Ana)}`;
            assert.equal((await h.asBbs('POST', `/api/bbs/roomsound?${door}`, { off: true })).status, 403, 'only for a member who confirmed the board');
            h.member(Ana);
            h.world.enter(Ana);
            //  the hub's admin has no say in the hub's places through a board
            //  (in the board's own rooms: board_places.test.ts)
            assert.equal((await h.asBbs('POST', `/api/bbs/roomsound?${door}`, { volume: 30, for: '1h' })).status, 403);
            assert.equal((await h.call('POST', '/space/place/sound', 'ana', 'volume=30&for=1h')).status, 200, "on the hub's own page");
            assert.match(h.announced.at(-1)!, /lowered voices here to 30%/);
            assert.equal((await h.asBbs('POST', `/api/bbs/roomsound?${door}`, { volume: 'loud' })).status, 400);
            //  Ben has no say over the entryway
            h.member(Ben);
            h.world.enter(Ben);
            assert.equal((await h.asBbs('POST', `/api/bbs/roomsound?bbs=coolbbs&did=${encodeURIComponent(Ben)}`, { off: true })).status, 403);
        } finally {
            await h.close();
        }
    });

    it("reads moderation typed in Resonite's words, on the chat page and from a door (H48)", async () => {
        const h = await hub(true, true);
        try {
            h.world.enter(Ana);
            h.world.enter(Ben);
            const cmd = (who: string, command: string, text: string) =>
                h.call('POST', '/space/moderate', who, `command=${command}&text=${encodeURIComponent(text)}`);
            const said = (r: { text: string }) => JSON.parse(r.text) as { said?: string; error?: string };
            const canPublish = (text: string) => JSON.parse(Buffer.from(JSON.parse(text).token.split('.')[1], 'base64url').toString()).video.canPublish;
            //  Ben, with no say anywhere, may do none of it
            const no = await cmd('ben', 'kick', '@ana.test');
            assert.equal(no.status, 403);
            assert.match(said(no).error!, /You don't have the say here/);
            //  the hub's admin: silence, by the name as shown, for a time and why
            const silenced = await cmd('ana', 'silence', '@ben.test 1h music');
            assert.equal(silenced.status, 200, silenced.text);
            assert.match(said(silenced).said!, /^Their sound is off on the hub until .* UTC\.$/);
            assert.equal(canPublish((await h.call('POST', '/space/voice/pass', 'ben')).text), false);
            //  back on, named without the @
            assert.equal((await cmd('ana', 'unsilence', 'ben.test')).status, 200);
            assert.equal(canPublish((await h.call('POST', '/space/voice/pass', 'ben')).text), true);
            assert.match(said(await cmd('ana', 'unsilence', 'ben.test')).error!, /isn't off on the hub/);
            //  respawn: in their place, where one comes in
            h.world.go(Ben, 'north');
            const respawned = await cmd('ana', 'respawn', '@ben.test');
            assert.equal(respawned.status, 200, respawned.text);
            assert.equal(h.world.where.get(Ben)!.place, 'garden');
            //  kick: to the entryway
            assert.equal((await cmd('ana', 'kick', '@ben.test')).status, 200);
            assert.equal(h.world.where.get(Ben)!.place, 'entry');
            //  ban for a time, with why; unban by handle
            const moderation = new Moderation(h.registry.db);
            assert.equal((await cmd('ana', 'ban', '@ben.test 1h spam')).status, 200);
            assert.match(moderation.blockOf([Ben], 'space')!.reason, /spam/);
            assert.ok(moderation.blockOf([Ben], 'space')!.until, 'for the time given');
            assert.equal((await cmd('ana', 'unban', '@ben.test')).status, 200);
            assert.equal(moderation.blockOf([Ben], 'space'), null);
            //  each logged with who did it
            const log = moderation.history(20).map(e => e.action);
            for (const a of ['sound-ban', 'sound-unban', 'respawn', 'move']) {
                assert.ok(log.includes(a), a);
            }
            //  not understood
            assert.match(said(await cmd('ana', 'kick', 'nobody')).error!, /Nobody here is called nobody/);
            assert.equal((await cmd('ana', 'kick', '@ben.test now')).status, 400, 'nothing after the name');
            assert.equal((await cmd('ana', 'shout', '@ben.test')).status, 400);
            assert.equal((await cmd('ana', 'kick', '@ana.test')).status, 400, 'not oneself');
            //  from a board's door, for a member who confirmed it
            const door = `bbs=coolbbs&did=${encodeURIComponent(Ana)}`;
            const ask = { command: 'silence', text: '@ben.test 1d' };
            assert.equal((await h.asBbs('POST', `/api/bbs/moderate?${door}`, ask)).status, 403, 'only for a member who confirmed the board');
            h.member(Ana);
            //  even the hub's root admin has no hub-wide power through a board
            for (const command of ['silence', 'kick', 'ban', 'respawn']) {
                const fromDoor = await h.asBbs('POST', `/api/bbs/moderate?${door}`, { command, text: '@ben.test' });
                assert.equal(fromDoor.status, 403, command);
                assert.match(String(fromDoor.body.message), /From coolbbs, only its sysops/);
            }
            assert.equal(canPublish((await h.call('POST', '/space/voice/pass', 'ben')).text), true);
            assert.equal(moderation.blockOf([Ben], 'space'), null);
            assert.equal((await h.asBbs('POST', `/api/bbs/moderate?${door}`, { command: 'kick' })).status, 400);
        } finally {
            await h.close();
        }
    });

    it("gives hub-wide powers as hub.json's space.moderation.hubWide says, each as far as it goes (H48 step 3)", async () => {
        const h = await hub(true, true);
        try {
            //  Ben may kick and ban for a day at most; Cara only silence, for an hour at most
            const groups = new Groups({ db: h.registry.db, config: h.config, log: () => {} });
            groups.add('staff', [Ben]);
            groups.add('hush', [Cara]);
            h.config.space.moderation.hubWide = [
                { title: 'event staff', who: ['group:staff'], kick: true, ban: '1d', silence: false },
                { title: 'quiet keeper', who: ['group:hush'], kick: false, ban: false, silence: '1h' },
            ];
            const Dan = 'did:plc:dandandandandandandandan';
            h.profiles.signedIn({ did: Dan, handle: 'dan.test' });
            for (const d of [Ana, Ben, Cara, Dan]) {
                h.world.enter(d);
            }
            const cmd = (who: string, command: string, text: string) =>
                h.call('POST', '/space/moderate', who, `command=${command}&text=${encodeURIComponent(text)}`);
            const said = (r: { text: string }) => JSON.parse(r.text) as { said?: string; error?: string };
            const moderation = new Moderation(h.registry.db);
            //  Ben: a ban of a day by default, longer refused; kick anywhere
            h.world.go(Dan, 'north');
            const k = await cmd('ben', 'kick', '@dan.test'); assert.equal(k.status, 200, k.text);
            assert.equal(h.world.where.get(Dan)!.place, 'entry');
            assert.match(said(await cmd('ben', 'ban', '@dan.test 7d')).error!, /As this hub's event staff, you ban someone a day at most/);
            assert.equal((await cmd('ben', 'ban', '@dan.test')).status, 200);
            const until = Date.parse(moderation.blockOf([Dan], 'space')!.until!);
            assert.ok(until - Date.now() > 23 * 3_600_000 && until - Date.now() <= 24 * 3_600_000, 'a day');
            assert.equal((await cmd('ben', 'unban', '@dan.test')).status, 200);
            //  but not silence: Ben has no say where he stands
            assert.equal((await cmd('ben', 'silence', '@dan.test')).status, 403);
            //  Cara: silence for an hour by default, a day refused; no kick
            assert.match(said(await cmd('cara', 'silence', '@dan.test 1d')).error!, /an hour at most/);
            assert.match(said(await cmd('cara', 'silence', '@dan.test')).said!, /^Their sound is off on the hub until/);
            assert.equal((await cmd('cara', 'kick', '@dan.test')).status, 403);
            //  neither acts on the other, nor on the admin; the admin on both
            assert.match(said(await cmd('ben', 'kick', '@cara.test')).error!, /quiet keepers too: ask an admin/);
            assert.equal((await cmd('cara', 'silence', '@ben.test')).status, 403);
            assert.equal((await cmd('ben', 'ban', '@ana.test')).status, 403);
            assert.equal((await cmd('ana', 'kick', '@ben.test')).status, 200);
            //  the card offers each only theirs
            const card = async (who: string) => (await h.call('GET', '/space', who)).text;
            const ben = await card('ben');
            assert.match(ben, /As this hub's event staff/);
            assert.match(ben, /id="who-a-respawn"/);
            const banFor = /<select id="who-a-for">([^]*?)<\/select>/.exec(ben)![1]!;
            assert.equal(banFor, '\n<option value="1h">for an hour</option><option value="1d" selected>for a day</option>', 'up to a day');
            const cara = await card('cara');
            assert.equal(cara.includes('id="who-admin"'), false, 'no kick or ban for Cara');
            assert.deepEqual(JSON.parse((await h.call('GET', `/space/soundban?person=${encodeURIComponent(`person:${Dan}`)}`, 'cara')).text).may.hub, true);
            //  by default, the moderators' group as before
            h.config.space.moderation.hubWide = null;
            groups.add('mods', [Cara]);
            assert.match(said(await cmd('cara', 'ban', '@dan.test 30d')).error!, /a week at most/);
            assert.equal((await cmd('cara', 'kick', '@dan.test')).status, 200);
        } finally {
            await h.close();
        }
    });

    it("lets a place's moderators kick, silence and respawn there, and its owners keep people out of their places (H48 steps 4 and 5)", async () => {
        const h = await hub(true, true);
        try {
            const store = new WorldStore(h.registry.db);
            store.setPlaceSets(h.config, 'garden', 'owners', [Ben], 'test');
            store.setPlaceSets(h.config, 'garden', 'mods', [Cara], 'test');
            const Dan = 'did:plc:dandandandandandandandan';
            h.profiles.signedIn({ did: Dan, handle: 'dan.test' });
            for (const d of [Ben, Cara, Dan]) {
                h.world.enter(d);
                h.world.go(d, 'north');
            }
            const cmd = (who: string, command: string, text: string) =>
                h.call('POST', '/space/moderate', who, `command=${command}&text=${encodeURIComponent(text)}`);
            const said = (r: { text: string }) => JSON.parse(r.text) as { said?: string; error?: string };
            //  Cara, its moderator: kick, respawn, silence there; not keep out, nor act on its owner
            assert.equal((await cmd('cara', 'kick', '@dan.test')).status, 200);
            assert.equal(h.world.where.get(Dan)!.place, 'entry');
            h.world.go(Dan, 'north');
            assert.equal((await cmd('cara', 'respawn', '@dan.test')).status, 200);
            const quiet = await cmd('cara', 'silence', '@dan.test 1h');
            assert.equal(quiet.status, 200, quiet.text);
            assert.match(said(quiet).said!, /off in The Garden/);
            assert.equal((await cmd('cara', 'unsilence', '@dan.test')).status, 200);
            assert.match(said(await cmd('cara', 'ban', '@dan.test')).error!, /Only this place's owners keep people out/);
            assert.match(said(await cmd('cara', 'kick', '@ben.test')).error!, /owners too/);
            //  elsewhere she has no say
            h.world.go(Cara, 'south');
            assert.equal((await cmd('cara', 'kick', '@dan.test')).status, 403);
            //  Ben, its owner: keeps Dan out of his places; Dan goes to the entryway, and is told why at the door
            const out = await cmd('ben', 'ban', '@dan.test 1h rude');
            assert.equal(out.status, 200, out.text);
            assert.match(said(out).said!, /^Kept out of your places until/);
            assert.equal(h.world.where.get(Dan)!.place, 'entry');
            assert.match(h.world.go(Dan, 'north')!, /^@ben\.test has asked you to keep out of their places until .* UTC \(rude\)\.$/);
            //  never the hub's admin
            assert.match(said(await cmd('ben', 'ban', '@ana.test')).error!, /admins or moderators/);
            //  let back in
            assert.equal((await cmd('ben', 'unban', '@dan.test')).status, 200);
            assert.equal(h.world.go(Dan, 'north'), null);
            assert.match(said(await cmd('ben', 'unban', '@dan.test')).error!, /aren't kept out/);
            const log = new Moderation(h.registry.db).history(30).map(e => e.action);
            assert.ok(log.includes('place-ban') && log.includes('place-unban') && log.includes('place-out'));
            //  the card: In your places, keeping out for owners alone
            const ben = (await h.call('GET', '/space', 'ben')).text;
            assert.match(ben, /id="who-p-ban"/);
            const cara = (await h.call('GET', '/space', 'cara')).text;
            assert.match(cara, /id="who-p-kick"/);
            assert.equal(cara.includes('id="who-p-ban"'), false);
        } finally {
            await h.close();
        }
    });

    it('has steps short of a ban: spectators, who may not build, and starting silenced (H48 step 6)', async () => {
        const h = await hub(true, true);
        try {
            const store = new WorldStore(h.registry.db);
            store.setPlaceSets(h.config, 'garden', 'owners', [Cara], 'test');
            const Dan = 'did:plc:dandandandandandandandan';
            h.profiles.signedIn({ did: Dan, handle: 'dan.test' });
            for (const d of [Ana, Ben, Cara, Dan]) {
                h.world.enter(d);
            }
            h.world.go(Cara, 'north');
            h.world.go(Dan, 'north');
            const cmd = (who: string, command: string, text: string) =>
                h.call('POST', '/space/moderate', who, `command=${command}&text=${encodeURIComponent(text)}`);
            const said = (r: { text: string }) => JSON.parse(r.text) as { said?: string; error?: string };
            const builds = new BuildBans(h.registry.db);
            //  the hub's admin: a spectator on the whole hub, then a guest again
            const made = await cmd('ana', 'role', '@ben.test spectator 1h griefing');
            assert.equal(made.status, 200, made.text);
            assert.match(said(made).said!, /^They may look and play, not build, until/);
            assert.deepEqual(builds.active(Ben).map(b => [b.scope, b.reason]), [['hub', 'griefing']]);
            assert.match(said(await cmd('ana', 'role', '@ben.test guest')).said!, /may build again/);
            assert.equal(builds.active(Ben).length, 0);
            assert.equal((await cmd('ana', 'role', '@ben.test boss')).status, 400);
            //  an owner: a spectator in her places; her place's moderator, then a guest again
            assert.match(said(await cmd('cara', 'role', '@dan.test spectator')).said!, /in your places, not build/);
            assert.equal(builds.active(Dan)[0]!.scope, 'owner');
            assert.match(said(await cmd('cara', 'role', '@dan.test moderator')).said!, /The Garden's moderators now/);
            assert.ok((store.rawPlaces() as { id: string; mods?: string[] }[]).find(p => 'garden' === p.id)!.mods!.includes(Dan));
            assert.match(said(await cmd('cara', 'role', '@dan.test guest')).said!, /may build again, and no longer moderates The Garden/);
            assert.match(said(await cmd('cara', 'role', '@dan.test guest')).error!, /a guest already/);
            //  starting silenced: everywhere, but where an owner lets them be heard
            const canPublish = (text: string) => JSON.parse(Buffer.from(JSON.parse(text).token.split('.')[1], 'base64url').toString()).video.canPublish;
            h.world.go(Ben, 'north');
            const soft = await cmd('ana', 'silence', '@ben.test soft 1h noise');
            assert.equal(soft.status, 200, soft.text);
            assert.match(said(soft).said!, /start silenced in every place/);
            const pass = JSON.parse((await h.call('POST', '/space/voice/pass', 'ben')).text);
            assert.match(pass.silenced, /^You start silenced in each place on this hub until .* \(noise\): its moderators or owners may let you be heard there/);
            assert.equal(said(await cmd('cara', 'unsilence', '@ben.test')).said, 'They can be heard here.');
            assert.equal(canPublish((await h.call('POST', '/space/voice/pass', 'ben')).text), true, 'heard in the garden');
            assert.match(said(await cmd('cara', 'unsilence', '@ben.test')).error!, /isn't off here/, 'once is enough');
            h.world.go(Ben, 'south');
            assert.equal(canPublish((await h.call('POST', '/space/voice/pass', 'ben')).text), false, 'still silenced elsewhere');
            assert.match(said(await cmd('ana', 'unsilence', '@ben.test')).said!, /no longer start silenced/);
            assert.equal(canPublish((await h.call('POST', '/space/voice/pass', 'ben')).text), true);
            //  soft is the hub's moderators' alone
            assert.match(said(await cmd('cara', 'silence', '@dan.test soft')).error!, /on the whole hub/);
        } finally {
            await h.close();
        }
    });

    it("stops people at a place's door with its house rules until they agree (H48 step 7)", async () => {
        const h = await hub(true, true);
        try {
            const store = new WorldStore(h.registry.db);
            store.setPlaceSets(h.config, 'garden', 'owners', [Cara], 'test');
            h.world.place('garden')!.houseRules = 'Be kind. No spam.';
            for (const d of [Ana, Ben, Cara]) {
                h.world.enter(d);
            }
            //  Ben is stopped and shown them; its owner and the admin are not
            assert.equal(h.world.go(Ben, 'north'), "The Garden's house rules: Be kind. No spam.\nTo agree and go in, type /agree.");
            assert.equal(h.world.where.get(Ben)!.place, 'entry');
            assert.equal(h.world.go(Cara, 'north'), null, 'its owner');
            assert.equal(h.world.go(Ana, 'north'), null, 'the admin');
            //  agreed, he goes in; and again only when the wording changes
            const rules = new HouseRules(h.registry.db);
            rules.agree(Ben, 'garden', 'Be kind. No spam.');
            assert.equal(h.world.go(Ben, 'north'), null);
            h.world.go(Ben, 'south');
            h.world.place('garden')!.houseRules = 'Be kind. No spam. No shouting.';
            assert.match(h.world.go(Ben, 'north')!, /No shouting/);
            //  once inside, never put out by them (voice stays)
            rules.agree(Ben, 'garden', 'Be kind. No spam. No shouting.');
            h.world.go(Ben, 'north');
            h.world.place('garden')!.houseRules = 'Changed again.';
            assert.equal((await h.call('POST', '/space/voice/pass', 'ben')).status, 200);
        } finally {
            await h.close();
        }
    });

    it('gives someone what the hub holds about them, once an hour, and keeps bans when they remove their profile (H40)', async () => {
        const h = await hub(true, true);
        try {
            h.world.enter(Ben);
            const moderation = new Moderation(h.registry.db);
            moderation.block(Ben, 'room', { forMs: 3_600_000, reason: 'flooding' });
            new SoundBans(h.registry.db).ban(Ben, 'hub', {}, { did: Ana, label: '@ana.test' }, null, 'noise');
            const got = await h.call('GET', '/me/data', 'ben');
            assert.equal(got.status, 200);
            assert.ok(got.text.startsWith('PK'), 'a ZIP');
            assert.equal((await h.call('GET', '/me/data', 'ben')).status, 429, 'once an hour');
            assert.match((await h.call('GET', '/me', 'ben')).text, /Download what this hub holds about you/);
            //  removing his profile: gone, but not what was done about him
            assert.equal((await h.call('POST', '/me/forget', 'ben', '')).status, 303);
            assert.equal(h.profiles.get(Ben), null);
            assert.ok(moderation.blockOf([Ben], 'room'), 'his ban stays');
            assert.equal(new SoundBans(h.registry.db).active(Ben).length, 1, 'his silence stays');
        } finally {
            await h.close();
        }
    });

    it("lets a member choose from their BBS's door what they get of voices, and tells the door", async () => {
        const h = await hub();
        try {
            const door = `bbs=coolbbs&did=${encodeURIComponent(Ana)}`;
            assert.equal((await h.asBbs('POST', `/api/bbs/voice?${door}`, { hear: 'audio' })).status, 403, 'only for a member who confirmed the board');
            h.member(Ana);
            const set = await h.asBbs('POST', `/api/bbs/voice?${door}`, { hear: 'audio' });
            assert.equal(set.status, 200, JSON.stringify(set.body));
            assert.deepEqual(set.body, { hear: 'audio', speak: true });
            checkInput('nexus.cyberspace.board.setVoice', { hear: 'audio' });
            checkOutput('nexus.cyberspace.board.setVoice', set.body);
            assert.equal(h.profiles.voice(Ana).hear, 'audio');
            assert.equal((await h.asBbs('POST', `/api/bbs/voice?${door}`, { hear: 'loud' })).status, 400);
            //  the door's chat is told, to leave out lines said aloud
            const people = await h.asBbs('GET', `/api/bbs/chat/people?${door}`);
            assert.equal(people.status, 200);
            assert.equal(people.body.hear, 'audio');
            assert.equal(people.body.speak, true, 'where the hub speaks typed lines');
            checkOutput('nexus.cyberspace.board.listChatPeople', people.body);
            //  typed lines spoken to them, or not (board 1.3): alone, or with hear
            const quiet = await h.asBbs('POST', `/api/bbs/voice?${door}`, { speak: false });
            assert.deepEqual(quiet.body, { hear: 'audio', speak: false });
            checkInput('nexus.cyberspace.board.setVoice', { speak: false });
            checkOutput('nexus.cyberspace.board.setVoice', quiet.body);
            assert.equal(h.profiles.voice(Ana).speak, false);
            assert.equal((await h.asBbs('GET', `/api/bbs/chat/people?${door}`)).body.speak, false);
            assert.equal((await h.asBbs('POST', `/api/bbs/voice?${door}`, { speak: 'yes' })).status, 400);
            assert.equal((await h.asBbs('POST', `/api/bbs/voice?${door}`, {})).status, 400, 'something to set');
            //  the chat's ticket carries it, for /voice
            assert.equal(JSON.parse((await h.call('POST', '/space/chat/token', 'ana')).text).speak, false);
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
            for (const p of ['/voice/space_words.js', '/voice/words_capture.js', '/voice/voice_devices.js', '/voice/mic_test.js']) {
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
