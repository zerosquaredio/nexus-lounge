import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it } from 'node:test';
import { makeConfig } from '../src/config.ts';
import { caddyfile } from '../src/generate.ts';
import { Profiles } from '../src/profiles.ts';
import { Registry } from '../src/registry.ts';
import { createSite } from '../src/site.ts';
import { PassSeconds, placeOfRoom, signJwt, Voice, voiceHost, voiceRoomOf, type VoiceApi } from '../src/voice.ts';
import { Moderation } from '../src/moderation.ts';
import { World } from '../src/world.ts';
import { OtherSysopDid, SysopDid, draftConfig } from './helpers.ts';

const Ana = SysopDid;
const Ben = OtherSysopDid;
const Secret = 'a-voice-secret-of-thirty-two-chars-or-more';
const Url = 'wss://voice.hub.test';

function settings(voice = true) {
    return draftConfig({
        domain: 'hub.test',
        database: ':memory:',
        site: { publicUrl: 'https://hub.test' },
        space: {
            enabled: true,
            join: 'anyone',
            chat: { enabled: true },
            live: { enabled: true },
            voice: { enabled: voice, url: Url },
            places: [
                { id: 'entry', title: 'The Entryway', exits: [{ name: 'north', to: 'garden', back: 'south' }] },
                { id: 'garden', title: 'The Garden' },
            ],
        },
    });
}

//  a token's parts, its signature checked as LiveKit checks it
function opened(token: string, secret = Secret): Record<string, any> {
    const [head, body, sig] = token.split('.');
    assert.equal(createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url'), sig, 'signed with the secret');
    assert.deepEqual(JSON.parse(Buffer.from(head!, 'base64url').toString()), { alg: 'HS256', typ: 'JWT' });
    return JSON.parse(Buffer.from(body!, 'base64url').toString());
}

describe('voice passes', () => {
    it('signs a JWT as LiveKit reads one', () => {
        const t = signJwt({ a: 1 }, 'k');
        assert.deepEqual(opened(t, 'k'), { a: 1 });
    });

    it("lets one person into one place's room, to hear and be heard, for a few minutes", () => {
        const now = Date.UTC(2026, 11, 15, 12);
        const voice = new Voice(settings(), 'APIkey', Secret, () => now);
        const pass = voice.pass({ did: Ana, name: '@ana.test' }, 'garden');
        assert.equal(pass.url, Url);
        assert.equal(pass.room, voiceRoomOf('garden'));
        assert.equal(pass.expires, now + PassSeconds * 1000);
        const p = opened(pass.token);
        assert.equal(p.iss, 'APIkey');
        assert.equal(p.sub, Ana);
        assert.equal(p.name, '@ana.test');
        assert.equal(p.exp, now / 1000 + PassSeconds);
        assert.deepEqual(p.video, {
            room: 'place-garden',
            roomJoin: true,
            canPublish: true,
            canSubscribe: true,
            canPublishData: false,
            canPublishSources: ['microphone'],
        });
    });

    it("names the voice server's host where voice is on, for Caddy and its certificate", () => {
        assert.equal(voiceHost(settings()), 'voice.hub.test');
        assert.equal(voiceHost(settings(false)), null);
        const edge = caddyfile(settings());
        assert.match(edge, /@voice host voice\.hub\.test\n\t\thandle @voice \{\n\t\t\treverse_proxy 127\.0\.0\.1:7880\n/);
        assert.doesNotMatch(caddyfile(settings(false)), /@voice/);
    });

    it('is checked in hub.json: off by default, its address a socket, with live on', () => {
        assert.deepEqual(makeConfig({ domain: 'hub.test' }).space.voice, { enabled: false, url: '', port: 7880 });
        assert.throws(() => draftConfig({ domain: 'hub.test', space: { enabled: true, live: { enabled: true }, voice: { enabled: true, url: 'https://x' } } }), /space\.voice/);
        assert.throws(() => draftConfig({ domain: 'hub.test', space: { enabled: true, voice: { enabled: true, url: Url } } }), /space\.voice needs space\.live/);
    });

    it("keeps the voice server's name from boards, whatever hub.json reserves", () => {
        const config = makeConfig({ domain: 'hub.test', database: ':memory:', registration: { ...makeConfig({ domain: 'hub.test' }).registration, reservedNames: [] } });
        const registry = new Registry(':memory:', config.registration);
        assert.throws(() => registry.add('voice', Ana, null, { web: 8080, ws: 8810 }), /reserved|not available|can't/i);
    });
});

//  A stand-in voice server: its rooms and who's in each, and every call
function fakeServer(rooms: Record<string, string[]>) {
    const calls: { method: string; body: any; token: Record<string, any> }[] = [];
    const silenced = new Set<string>();
    const api: VoiceApi = async (method, body: any, token) => {
        calls.push({ method, body, token: opened(token) });
        if ('ListRooms' === method) {
            return { rooms: Object.keys(rooms).map(name => ({ name })) };
        }
        if ('ListParticipants' === method) {
            //  (as the server sends them: its protocol's names, what's false left out)
            return { participants: (rooms[body.room] ?? []).map(identity => ({ identity, permission: silenced.has(`${body.room} ${identity}`) ? { can_subscribe: true } : { can_publish: true, can_subscribe: true } })) };
        }
        if ('RemoveParticipant' === method) {
            rooms[body.room] = (rooms[body.room] ?? []).filter(d => d !== body.identity);
            return {};
        }
        //  someone's sound off, or on again (build_voice.md §2f): marked, as LiveKit would
        if ('UpdateParticipant' === method) {
            if (body.permission.canPublish) {
                silenced.delete(`${body.room} ${body.identity}`);
            } else {
                silenced.add(`${body.room} ${body.identity}`);
            }
            return {};
        }
        throw new Error(`no ${method}`);
    };
    return { rooms, calls, api, silenced };
}

describe("keeping voice rooms to who may be in them", () => {
    it("sends out of each place's room whoever may not be in that place, by the hub's own admin token", async () => {
        const server = fakeServer({ 'place-entry': [Ana, Ben], 'place-garden': [Ana], 'someone-elses': [Ben] });
        const voice = new Voice(settings(), 'APIkey', Secret, Date.now, server.api);
        //  Ana stands in the garden, Ben in the entry
        const at: Record<string, string> = { [Ana]: 'garden', [Ben]: 'entry' };
        const logs: string[] = [];
        const out = await voice.sweep((did, place) => at[did] === place, l => logs.push(l));
        assert.deepEqual(out, [{ room: 'place-entry', did: Ana }]);
        assert.deepEqual(server.rooms, { 'place-entry': [Ben], 'place-garden': [Ana], 'someone-elses': [Ben] }, 'a room not the hub\'s left alone');
        assert.deepEqual(logs, [`voice: ${Ana} sent out of place-entry`]);
        const removal = server.calls.find(c => 'RemoveParticipant' === c.method)!;
        assert.deepEqual(removal.body, { room: 'place-entry', identity: Ana });
        assert.deepEqual(removal.token.video, { roomList: true, roomAdmin: true, room: 'place-entry' });
        assert.equal(removal.token.iss, 'APIkey');
        assert.equal(placeOfRoom('place-garden'), 'garden');
        assert.equal(placeOfRoom('someone-elses'), null);
    });

    it("silences, once, whoever may stay but not be heard there (a sound ban), without sending them out", async () => {
        const server = fakeServer({ 'place-entry': [Ana, Ben] });
        const voice = new Voice(settings(), 'APIkey', Secret, Date.now, server.api);
        const logs: string[] = [];
        const out = await voice.sweep(() => true, l => logs.push(l), did => did !== Ben);
        assert.deepEqual(out, []);
        assert.deepEqual(server.rooms['place-entry'], [Ana, Ben], 'still there, still hearing');
        const update = server.calls.find(c => 'UpdateParticipant' === c.method)!;
        assert.deepEqual(update.body, { room: 'place-entry', identity: Ben, permission: { canSubscribe: true, canPublish: false, canPublishData: false } });
        assert.deepEqual(logs, [`voice: ${Ben} silenced in place-entry`]);
        //  already silenced: left be
        await voice.sweep(() => true, () => {}, did => did !== Ben);
        assert.equal(server.calls.filter(c => 'UpdateParticipant' === c.method).length, 1);
        //  lifted: heard again, the mic alone
        await voice.sweep(() => true, l => logs.push(l));
        const back = server.calls.filter(c => 'UpdateParticipant' === c.method)[1]!;
        assert.deepEqual(back.body.permission, { canSubscribe: true, canPublish: true, canPublishData: false, canPublishSources: ['MICROPHONE'] });
        assert.equal(logs.at(-1), `voice: ${Ben} heard again in place-entry`);
        await voice.sweep(() => true, () => {});
        assert.equal(server.calls.filter(c => 'UpdateParticipant' === c.method).length, 2, 'once');
        //  a listen-only pass
        const pass = voice.pass({ did: Ben, name: '@ben.test' }, 'entry', false);
        assert.equal(JSON.parse(Buffer.from(pass.token.split('.')[1]!, 'base64url').toString()).video.canPublish, false);
    });

        it('looks once at a time', async () => {
        let release = () => {};
        const slow: VoiceApi = method => (method === 'ListRooms' ? new Promise(r => (release = () => r({ rooms: [] }))) : Promise.resolve({}));
        const voice = new Voice(settings(), 'APIkey', Secret, Date.now, slow);
        const first = voice.sweep(() => false);
        assert.deepEqual(await voice.sweep(() => false), [], 'the second, while the first runs, does nothing');
        release();
        assert.deepEqual(await first, []);
    });
});

describe('voice on the running hub', () => {
    async function hub(voiceOn = true, api?: VoiceApi) {
        const config = settings(voiceOn);
        const registry = new Registry(':memory:', config.registration);
        const profiles = new Profiles(registry.db);
        profiles.signedIn({ did: Ana, handle: 'ana.test' });
        profiles.signedIn({ did: Ben, handle: 'ben.test' });
        const world = new World(config);
        world.later = (_ms, fn) => fn();
        const chat = {
            rooms: [] as string[], bind() {}, present: () => [], connected: () => [], sweep() {}, recent: () => [],
            roomsOf: () => [], relocate() {}, activeAt: () => null, connections: () => 0, setRooms() {}, holds: () => true,
        };
        const sessions: Record<string, { did: string; handle: string }> = { ana: { did: Ana, handle: 'ana.test' }, ben: { did: Ben, handle: 'ben.test' } };
        const signin = {
            async start() { return ''; }, async finish() { throw new Error('unused'); }, createSession() { return ''; },
            session: (t?: string) => (t && sessions[t] ? { ...sessions[t]!, expiresAt: Date.now() + 3_600_000 } : null), endSession() {},
        };
        const voice = voiceOn ? new Voice(config, 'APIkey', Secret, Date.now, api) : null;
        const site = createSite({ config, registry, signin: signin as never, chat: chat as never, world, voice, log: () => {} });
        await new Promise<void>(r => site.listen(0, '127.0.0.1', () => r()));
        const port = (site.address() as AddressInfo).port;
        const call = (method: string, path: string, session?: string, origin = 'https://hub.test') =>
            new Promise<{ status: number; headers: Record<string, unknown>; text: string }>((resolve, reject) => {
                const headers: Record<string, string> = { Origin: origin };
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
                req.end();
            });
        return { site, world, call, registry, close: async () => { site.closeAllConnections(); await new Promise(r => site.close(r)); } };
    }

    it('gives a pass to the room of the place someone stands in, and none to anyone else', async () => {
        const h = await hub();
        try {
            assert.equal((await h.call('POST', '/space/voice/pass')).status, 401, 'signed in first');
            assert.equal((await h.call('POST', '/space/voice/pass', 'ana')).status, 409, 'in the world first');
            h.world.enter(Ana);
            const at = await h.call('POST', '/space/voice/pass', 'ana');
            assert.equal(at.status, 200);
            const pass = JSON.parse(at.text);
            assert.equal(pass.place, 'entry');
            assert.equal(pass.room, 'place-entry');
            assert.equal(pass.url, Url);
            assert.equal(opened(pass.token).sub, Ana);
            assert.equal(opened(pass.token).name, '@ana.test');
            //  moved on: the next room's
            assert.equal(h.world.go(Ana, 'north'), null);
            assert.equal(JSON.parse((await h.call('POST', '/space/voice/pass', 'ana')).text).room, 'place-garden');
            assert.equal((await h.call('POST', '/space/voice/pass', 'ana', 'https://evil.example')).status, 403, 'from the hub\'s pages alone');
        } finally {
            await h.close();
        }
    });

    it('lets the map page reach the voice server, shows its bar, and serves its scripts', async () => {
        const h = await hub();
        try {
            const page = await h.call('GET', '/space', 'ana');
            assert.match(String(page.headers['content-security-policy']), /connect-src 'self' wss:\/\/hub\.test wss:\/\/voice\.hub\.test https:\/\/voice\.hub\.test;/);
            assert.match(page.text, /id="voice-bar" hidden data-voice="on"/);
            //  a failed join says so, with a way to try again (design pass step 3)
            assert.match(page.text, /id="voice-retry" class="small" hidden>Try again</);
            const script = await h.call('GET', '/voice/space_voice.js');
            assert.equal(script.status, 200);
            assert.match(String(script.headers['content-type']), /^text\/javascript/);
            assert.match(script.text, /from '\.\.\/vendor\/livekit\/livekit-client\.esm\.mjs'/);
            assert.equal((await h.call('GET', '/vendor/livekit/livekit-client.esm.mjs')).status, 200);
        } finally {
            await h.close();
        }
    });

    it('sends out of a room anyone who walked away or was blocked, whatever their browser does', async () => {
        const server = fakeServer({ 'place-entry': [], 'place-garden': [] });
        const h = await hub(true, server.api);
        const until = async (done: () => boolean) => {
            for (let i = 0; i < 80 && !done(); i++) {
                await new Promise(r => setTimeout(r, 100));
            }
            assert.ok(done());
        };
        try {
            h.world.enter(Ana);
            h.world.enter(Ben);
            //  both joined the entry's room
            server.rooms['place-entry'] = [Ana, Ben];
            //  Ana walks to the garden, her browser staying in the entry's room
            assert.equal(h.world.go(Ana, 'north'), null);
            await until(() => !server.rooms['place-entry']!.includes(Ana));
            assert.deepEqual(server.rooms['place-entry'], [Ben], 'Ben may stay');
            //  Ben blocked from the space's rooms by an admin: sent out too
            new Moderation(h.registry.db).block(Ben, 'room', { reason: 'test' });
            await until(() => !server.rooms['place-entry']!.includes(Ben));
        } finally {
            await h.close();
        }
    });

    it('has none of it where voice is off', async () => {
        const h = await hub(false);
        try {
            h.world.enter(Ana);
            assert.equal((await h.call('POST', '/space/voice/pass', 'ana')).status, 404);
            const page = await h.call('GET', '/space', 'ana');
            assert.doesNotMatch(String(page.headers['content-security-policy']), /voice/);
            assert.doesNotMatch(page.text, /data-voice/);
            assert.equal((await h.call('GET', '/voice/space_voice.js')).status, 404);
            //  nor the listening page
            assert.equal((await h.call('GET', '/listen', 'ana')).status, 404);
            assert.equal((await h.call('GET', '/listen.js')).status, 404);
            assert.equal((await h.call('GET', '/space/voice/near', 'ana')).status, 404);
            //  nor /me's mic test, and /me keeps the plain page's policy
            const me = await h.call('GET', '/me', 'ana');
            assert.doesNotMatch(me.text, /voice-devices|mic_test/);
            assert.doesNotMatch(String(me.headers['content-security-policy']), /script-src/);
            assert.equal((await h.call('GET', '/voice/mic_test.js')).status, 404);
        } finally {
            await h.close();
        }
    });
});
