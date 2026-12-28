import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { Arcade, AwayMs, LapseMs, loadHubGames, MostStory, savesOf, type Terminal, TurnMs } from '../src/arcade.ts';
import { HubServer, savesFromStories } from '../src/game_server.ts';
import { BuildRights } from '../src/build_rights.ts';
import { applyEdits, Building, HubActor } from '../src/building.ts';
import { cableOf } from '../src/building_ops.ts';
import { hideMuted, linksOf, type LiveState } from '../src/live.ts';
import { Profiles } from '../src/profiles.ts';
import { Registry } from '../src/registry.ts';
import { createSite } from '../src/site.ts';
import { LocalesDir, Strings } from '../src/strings.ts';
import { GameBridge, readGameManifest, ViewPackages } from '../src/view_packages.ts';
import { castIdentity, placeOfRoom, placeOfScreens, screensRoomOf, screensWho, Voice, type VoiceApi } from '../src/voice.ts';
import { World } from '../src/world.ts';
import { WorldStore } from '../src/world_store.ts';
// @ts-expect-error: a viewer script, plain JavaScript
import { CastPace } from '../web/arcade_play.js';
// @ts-expect-error: a page script, plain JavaScript
import { watchWords } from '../web/arcade_watch.js';
// @ts-expect-error: a viewer script, plain JavaScript
import { plugOf, usesIn } from '../web/space_cables.js';
import { OtherSysopDid, SysopDid, draftConfig } from './helpers.ts';

const Ana = SysopDid;
const Ben = OtherSysopDid;
const Secret = 'a-voice-secret-of-thirty-two-chars-or-more';
const inside = (token: string) => JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString());
const views = () => loadHubGames(new ViewPackages({ log: l => assert.fail(l) }));

const settings = () =>
    draftConfig({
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
                { id: 'arcade', title: 'The Arcade', size: [24, 24], owners: [Ana] },
            ],
        },
    });

const Edits = [
    { in: 'arcade', op: 'make', kind: 'decoration', title: 'big screen', at: { x: 0, z: -11 } },
    { op: 'facts', thing: 'big screen', size: { x: 8, y: 4.5, z: 0.1 }, screen: 'cast' },
    { op: 'make', kind: 'decoration', title: 'terminal', at: { x: 0, z: -4 } },
    { op: 'facts', thing: 'terminal', size: { x: 0.7, y: 1.8, z: 0.7 }, arcade: 'neon-drift', casts: 'big screen' },
    { op: 'make', kind: 'decoration', title: 'old machine', at: { x: 8, z: 8 } },
    { op: 'facts', thing: 'old machine', size: { x: 0.7, y: 1.8, z: 0.7 }, arcade: 'Neon-Drift' },
    { op: 'make', kind: 'decoration', title: 'story terminal', at: { x: -8, z: 0 } },
    { op: 'facts', thing: 'story terminal', size: { x: 0.7, y: 1.8, z: 0.7 }, arcade: 'zork-1', casts: 'big screen' },
];

function building(config: ReturnType<typeof settings>, store: WorldStore) {
    const world = new World(store.configFor(config));
    world.later = (_ms, fn) => fn();
    const rights = new BuildRights({ store, config, inAny: () => false, isAdmin: did => did === HubActor });
    return new Building({ config, store, rights, world, strings: Strings.fromDir(LocalesDir), later: (_ms, fn) => fn(), arcade: new Arcade([new HubServer(views())]) });
}

describe("the arcade's games", () => {
    it("are the hub's own and those its admin added, each given the script that hands out its picture, and none of them a view", () => {
        const dir = mkdtempSync(join(tmpdir(), 'games-'));
        try {
            mkdirSync(join(dir, 'mine'));
            writeFileSync(join(dir, 'mine', 'index.html'), `<script src="${GameBridge}"></script>`);
            writeFileSync(join(dir, 'mine', 'game.json'), JSON.stringify({ name: 'Mine', words: 'Dig.' }));
            const v = loadHubGames(new ViewPackages({ log: l => assert.fail(l) }), dir);
            assert.deepEqual([...v.games().keys()].sort(), ['mine', 'neon-drift', 'underrun', 'zork-1', 'zork-2', 'zork-3']);
            const mine = v.games().get('mine')!;
            assert.match(v.file(mine.hash, GameBridge)!.body.toString(), /cyberspace-game/);
            assert.deepEqual(v.list(null), []);
            //  a folder that isn't there holds none
            assert.equal(loadHubGames(new ViewPackages({ log: l => assert.fail(l) }), join(dir, 'none')).games().size, 5);
            //  a story file is given the page that plays it; no other game is
            const zork = v.games().get('zork-1')!;
            assert.ok(v.file(zork.hash, 'zmachine.js') && v.file(zork.hash, 'zork1.z3'));
            assert.equal(v.file(mine.hash, 'zmachine.js'), null);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('say what they are, their page and picture in the package', () => {
        const files = new Set(['index.html', 'a.jpg', 'a.txt']);
        assert.ok('manifest' in readGameManifest({ name: 'A', picture: 'a.jpg' }, files));
        for (const bad of [{}, { name: 'A', entry: 'b.html' }, { name: 'A', picture: 'b.jpg' }, { name: 'A', picture: 'a.txt' }]) {
            assert.ok('problem' in readGameManifest(bad, files), JSON.stringify(bad));
        }
    });
});

describe('a terminal', () => {
    const at = (thing: string, game = 'neon-drift', more: Partial<Terminal> = {}): Terminal => ({ thing, game, server: 'hub', slot: thing, casts: 'wall', ...more });

    it("keeps the room's own game as its builder says: with its own save, or one it shares, played at one of them at a time", () => {
        const a = new Arcade([new HubServer(views())], () => 1000);
        assert.equal(a.shared(at('t1', 'zork-1')), true);
        assert.equal(a.shared(at('t1', 'zork-1', { casts: null })), false);
        assert.equal(a.shared(at('t1', 'zork-1', { casts: null, saves: 'room' })), true);
        assert.equal(a.shared(at('t1', 'zork-1', { saves: 'own' })), false);
        assert.equal(a.shared(at('t1', 'neon-drift', { saves: 'room' })), false, 'not a game played by turns');
        assert.equal(a.shared(at('t1', 'zork-1', { server: null })), false);
        assert.ok(a.take(Ana, at('t1', 'zork-1', { slot: 'arcade/tale' }), 'arcade'));
        assert.equal(a.take(Ben, at('t2', 'zork-1', { slot: 'arcade/tale' }), 'arcade'), false);
        assert.equal(a.holder(Ben, at('t2', 'zork-1', { slot: 'arcade/tale' }))!.did, Ana);
        assert.ok(a.take(Ben, at('t2', 'zork-1'), 'arcade'), 'another save');
    });

    it('is held by one person, who holds one at a time, while their page says so', () => {
        let now = 1000;
        const a = new Arcade([new HubServer(views())], () => now);
        assert.ok(a.take(Ana, at('t1'), 'arcade'));
        assert.equal(a.take(Ben, at('t1'), 'arcade'), false);
        assert.ok(a.take(Ana, at('t2'), 'arcade'));
        assert.equal(a.holding('t1'), null, 'the first let go');
        assert.ok(a.take(Ben, at('t1'), 'arcade'));
        now += LapseMs - 1;
        assert.ok(a.keep(Ana));
        now += 1;
        assert.equal(a.keep(Ben), false, 'his page went quiet');
        assert.deepEqual(a.sweep(() => true).map(t => t.did), [Ben]);
        assert.deepEqual(a.sweep(t => t.did !== Ana).map(t => t.did), [Ana], 'who may no longer play');
        assert.equal(a.leave(Ana), false);
    });

    it('waits for one who steps away, then is anyone\'s; the room\'s own passes on once they do nothing for a while', () => {
        let now = 1000;
        const a = new Arcade([new HubServer(views())], () => now);
        const on = (ms: number, away: boolean) => {
            for (let t = 0; t < ms; t += 15_000) {
                now += 15_000;
                a.keep(Ana, away);
            }
        };
        a.take(Ana, at('t1'), 'arcade');
        on(2 * AwayMs, false);
        assert.equal(a.take(Ben, at('t1'), 'arcade'), false, 'she plays on');
        on(AwayMs - 15_000, true);
        assert.equal(a.take(Ben, at('t1'), 'arcade'), false, 'not away that long');
        a.keep(Ana);
        on(AwayMs, true);
        assert.equal(a.take(Ben, at('t1'), 'arcade'), false, 'she had come back, so it is counted anew');
        on(15_000, true);
        assert.equal(a.holding('t1')!.did, Ana, 'still hers while nobody asks');
        assert.ok(a.take(Ben, at('t1'), 'arcade'));
        assert.equal(a.keep(Ana), false);

        a.take(Ana, at('t2', 'zork-1'), 'arcade');
        on(TurnMs - 15_000, false);
        a.acted(Ana);
        on(TurnMs - 15_000, false);
        assert.equal(a.take(Ben, at('t2', 'zork-1'), 'arcade'), false);
        on(15_000, false);
        assert.ok(a.take(Ben, at('t2', 'zork-1'), 'arcade'));
    });

    it('takes only saves that are names and texts, and not too much', () => {
        assert.deepEqual(savesOf('{"a":"1"}'), { a: '1' });
        for (const bad of ['', 'null', '[]', '"a"', '{"a":1}', '{"a":{}}', JSON.stringify({ a: 'x'.repeat(MostStory) })]) {
            assert.equal(savesOf(bad), null, bad.slice(0, 20));
        }
    });

    it('is given its game and its screen by edits, the screen by its title; an unknown one refused', async () => {
        const config = settings();
        const store = new WorldStore(new Registry(':memory:', config.registration).db);
        const b = building(config, store);
        assert.equal((await applyEdits(b, Edits)).refused, null);
        const all = b.entities();
        const screen = all.find(e => 'big screen' === e.title)!;
        const terminal = all.find(e => 'terminal' === e.title)!;
        assert.equal(screen.screen, 'cast');
        assert.equal(terminal.arcade!.title, 'Neon Drift');
        assert.equal(terminal.arcade!.casts, screen.id);
        assert.equal(screen.input, terminal.id, 'the first of two that cast to it');
        assert.match(terminal.arcade!.url!, /\/index\.html$/);
        //  someone who muted who plays sees it's taken, and not by whom
        const state = { entities: [{ ...terminal, arcade: { ...terminal.arcade!, busy: true, player: `person:${Ben}` } }], presence: [], groups: [], links: [] } as unknown as LiveState;
        const seen = hideMuted(state, new Set([`person:${Ben}`])).entities[0] as typeof terminal;
        assert.equal(seen.arcade!.busy, true);
        assert.equal(seen.arcade!.player, undefined);
        //  and lines they typed, without their name
        const said = { ...terminal, arcade: { ...terminal.arcade!, lines: [['typed', '>go', '@ben'], ['typed', '>dig', '@ana']], whose: [`person:${Ben}`, `person:${Ana}`] } };
        const heard = hideMuted({ ...state, entities: [said] } as unknown as LiveState, new Set([`person:${Ben}`])).entities[0] as typeof terminal;
        assert.deepEqual(heard.arcade!.lines, [['typed', '>go'], ['typed', '>dig', '@ana']]);
        assert.deepEqual(heard.arcade!.whose, [null, `person:${Ana}`]);
        assert.equal(all.find(e => 'old machine' === e.title)!.arcade!.casts, undefined);
        assert.match((await applyEdits(b, [{ in: 'arcade', op: 'facts', thing: 'terminal', arcade: 'chess' }])).refused!, /neon-drift/);
        assert.match((await applyEdits(b, [{ in: 'arcade', op: 'facts', thing: 'terminal', casts: 'the moon' }])).refused!, /the moon/);
        assert.equal((await applyEdits(b, [{ in: 'arcade', op: 'facts', thing: 'terminal', arcade: 'none', casts: 'none' }])).refused, null);
        assert.equal(b.entities().find(e => 'terminal' === e.title)!.arcade, undefined);
    });
});

describe('a game server', () => {
    it('is a thing its terminals name, wired to them and to its node; one that serves no longer gives them nothing', async () => {
        const config = settings();
        const store = new WorldStore(new Registry(':memory:', config.registration).db);
        const b = building(config, store);
        assert.equal((await applyEdits(b, Edits)).refused, null);
        const edit = async (e: object) => (await applyEdits(b, [{ in: 'arcade', ...e }])).refused;
        assert.equal(await edit({ op: 'make', kind: 'decoration', title: 'server', at: { x: 0, z: 0 } }), null);
        assert.match((await edit({ op: 'facts', thing: 'terminal', server: 'server' }))!, /serves no games/);
        assert.match((await edit({ op: 'facts', thing: 'server', serves: 'moon' }))!, /The hub has: hub/);
        assert.equal(await edit({ op: 'facts', thing: 'server', serves: 'hub' }), null);
        assert.equal(await edit({ op: 'facts', thing: 'terminal', server: 'server' }), null);
        const of = (title: string) => b.entities().find(e => title === e.title)!;
        assert.equal(of('server').serves!.server, 'hub');
        assert.ok(of('server').serves!.games.includes('Neon Drift'));
        assert.equal(of('terminal').arcade!.server, of('server').id);
        const links = linksOf(b.entities() as unknown as Parameters<typeof linksOf>[0]);
        const served = links.filter(l => 'serve' === l.kind);
        assert.deepEqual(served.map(l => [l.from, l.to]), [[of('server').id, of('terminal').id]]);
        assert.ok(links.some(l => 'terminal' === l.kind && l.from === of('server').id && 'hub' === l.nodes![0]));
        assert.ok(b.terminalOf(of('terminal').id)!.slot.startsWith('built:'));
        assert.match((await edit({ op: 'facts', thing: 'terminal', slot: 'a b' }))!, /a b/);
        assert.match((await edit({ op: 'facts', thing: 'terminal', saves: 'mine' }))!, /mine/);
        assert.equal(await edit({ op: 'facts', thing: 'terminal', slot: 'Tale', saves: 'own' }), null);
        assert.equal(b.terminalOf(of('terminal').id)!.slot, 'arcade/tale');
        //  a copy keeps its server, game and screen, and begins a story of its own
        assert.deepEqual([of('terminal').arcade!.slot, of('terminal').arcade!.saves], ['tale', 'own']);
        assert.equal(await edit({ op: 'clone', thing: 'terminal' }), null);
        const [t1, t2] = [of('terminal'), of('terminal 2')];
        assert.deepEqual([t2.arcade!.game, t2.arcade!.server, t2.arcade!.casts, t2.arcade!.saves], [t1.arcade!.game, t1.arcade!.server, t1.arcade!.casts, 'own']);
        assert.equal(t2.arcade!.slot, undefined);
        assert.equal(b.terminalOf(t2.id)!.slot, t2.id);
        assert.equal(await edit({ op: 'remove', thing: 'terminal 2' }), null);
        //  copied with its screen and server, the copies are joined to each other
        assert.equal(await edit({ op: 'group', act: 'copy', things: ['terminal', 'big screen', 'server'] }), null);
        const [t3, s2, v2] = [of('terminal 2'), of('big screen 2'), of('server 2')];
        assert.deepEqual([t3.arcade!.casts, t3.arcade!.server, t3.arcade!.slot], [s2.id, v2.id, undefined]);
        assert.equal(of('terminal').arcade!.casts, of('big screen').id, 'and theirs left as it was');
        assert.equal(await edit({ op: 'group', act: 'remove', things: ['terminal 2', 'big screen 2', 'server 2'] }), null);
        assert.equal(await edit({ op: 'facts', thing: 'server', serves: 'none' }), null);
        assert.equal(of('terminal').arcade!.url, undefined);
        assert.equal(await edit({ op: 'facts', thing: 'terminal', server: 'none' }), null);
        assert.match(of('terminal').arcade!.url!, /index\.html$/);
    });

    it('keeps saves by slot and game, and takes over those kept by their terminal before', () => {
        const db = new Registry(':memory:', settings().registration).db;
        const s = new HubServer(views(), db);
        assert.deepEqual(s.read('a', 'zork-1'), { kept: {}, lines: [] });
        s.write('a', 'zork-1', { kept: { x: '1' }, lines: [['typed', '>go', Ana]] }, 0);
        s.write('a', 'zork-2', { kept: { x: '2' }, lines: [] }, 0);
        assert.deepEqual(s.read('a', 'zork-1'), { kept: { x: '1' }, lines: [['typed', '>go', Ana]] });
        assert.deepEqual(s.lines('a', 'zork-1'), [['typed', '>go', Ana]]);
        db.exec('CREATE TABLE arcade_story (thing TEXT PRIMARY KEY, game TEXT NOT NULL, kept TEXT NOT NULL, at TEXT NOT NULL)');
        const old = { 'story-now': JSON.stringify({ state: { pc: 1 }, shown: [['typed', '>dig', Ben]] }), 'story-kept': '{}' };
        const add = db.prepare('INSERT INTO arcade_story VALUES (?, ?, ?, ?)');
        add.run('built:i1', 'zork-1', JSON.stringify(old), 'then');
        add.run('built:i2', 'odd', '{"a":"b"}', 'then');
        savesFromStories(db);
        assert.deepEqual(s.read('built:i1', 'zork-1'), { kept: { 'story-now': '{"state":{"pc":1}}', 'story-kept': '{}' }, lines: [['typed', '>dig', Ben]] });
        assert.deepEqual(s.read('built:i2', 'odd'), { kept: { a: 'b' }, lines: [] });
    });
});

describe('the cable to a thing from whoever uses it', () => {
    it("is there for a terminal unless its builder says, in the colour they give; and for nothing else till they do", async () => {
        const config = settings();
        const store = new WorldStore(new Registry(':memory:', config.registration).db);
        const b = building(config, store);
        assert.equal((await applyEdits(b, Edits)).refused, null);
        const cable = (title: string) => b.entities().find(e => title === e.title)!.cable;
        assert.equal(cable('terminal'), 'on');
        assert.equal(cable('big screen'), undefined);
        const set = async (thing: string, to: string) => (await applyEdits(b, [{ in: 'arcade', op: 'facts', thing, cable: to }])).refused;
        assert.equal(await set('terminal', 'off'), null);
        assert.equal(cable('terminal'), undefined);
        assert.equal(await set('terminal', '#FF2F86'), null);
        assert.equal(cable('terminal'), '#ff2f86');
        assert.equal(await set('terminal', 'auto'), null);
        assert.equal(cable('terminal'), 'on');
        assert.equal(await set('big screen', 'on'), null);
        assert.equal(cable('big screen'), 'on');
        assert.match((await set('terminal', 'plaid'))!, /plaid/);
        assert.equal(cableOf({ terminal: 'all' }), 'on');
        assert.equal(cableOf({ player: 'radio' }), null);
    });

    it('is drawn for those in the room who use such a thing, or have the board they stand by open', () => {
        const zone = { id: 'zone:a', portals: [{ name: 'gate', board: 'far' }], layout: { spots: { 'leaf:near': { x: 1, z: 1 }, 'portal:gate': { x: 2, z: 2 } } } };
        const entities = new Map<string, object>([
            ['person:a', { id: 'person:a', using: 'built:1' }],
            ['person:b', { id: 'person:b' }],
            ['person:c', { id: 'person:c' }],
            ['person:d', { id: 'person:d', using: 'built:2' }],
            ['built:1', { id: 'built:1', zone: 'zone:a', cable: '#ff0000' }],
            ['built:2', { id: 'built:2', zone: 'zone:b', cable: 'on' }],
            ['leaf:near', { id: 'leaf:near', zone: 'zone:a' }],
        ]);
        const at = (person: string, place: string) => [person + place, { person, place }] as const;
        const presence = new Map([at('person:b', 'leaf:near'), at('person:c', 'leaf:far'), at('person:x', 'leaf:near'), at('person:d', 'leaf:elsewhere')]);
        const uses = usesIn({ entities, presence }, zone, new Set(['person:a', 'person:b', 'person:c', 'person:d']));
        assert.deepEqual(uses.map((u: { person: string; thing: string }) => [u.person, u.thing]), [['person:a', 'built:1'], ['person:b', 'leaf:near'], ['person:c', 'portal:gate']]);
        assert.equal(uses[0].colour, '#ff0000');
    });

    it('goes in where they chose, else at their deck, else at their hand', () => {
        assert.equal(plugOf({}, true), 'deck');
        assert.equal(plugOf({ deck: null }, false), 'hand');
        assert.equal(plugOf({ plug: 'deck' }, false), 'hand');
        assert.equal(plugOf({ plug: 'ear' }, true), 'ear');
        assert.equal(plugOf({ plug: 'none' }, true), null);
    });
});

describe("a room of screens' passes", () => {
    it('let one watch and send nothing, or cast one picture and see nobody', () => {
        const voice = new Voice(settings(), 'APIkey', Secret);
        const who = { did: Ana, name: '@ana.test' };
        const watch = inside(voice.screensPass(who, 'arcade', false).token);
        const again = inside(voice.screensPass(who, 'arcade', false).token);
        assert.deepEqual(watch.video, { room: 'screens-arcade', roomJoin: true, canPublish: false, canSubscribe: true, canPublishData: false });
        assert.notEqual(watch.sub, again.sub, 'each page of theirs its own');
        assert.deepEqual(screensWho(watch.sub), { did: Ana, casts: false });
        const cast = inside(voice.screensPass(who, 'arcade', true).token);
        assert.equal(cast.sub, castIdentity(Ana));
        assert.deepEqual(screensWho(cast.sub), { did: Ana, casts: true });
        assert.deepEqual(cast.video, { room: 'screens-arcade', roomJoin: true, canPublish: true, canSubscribe: false, canPublishData: false, canPublishSources: ['camera'] });
        assert.equal(screensWho(Ana), null);
    });

    it("are for its own room: a place's voices and screens never taken for each other's", () => {
        assert.equal(placeOfScreens(screensRoomOf('arcade')), 'arcade');
        assert.equal(placeOfRoom('screens-arcade'), null);
        assert.equal(placeOfScreens('place-arcade'), null);
    });
});

describe('playing on the running hub', () => {
    async function hub() {
        const config = settings();
        const registry = new Registry(':memory:', config.registration);
        const store = new WorldStore(registry.db);
        assert.equal((await applyEdits(building(config, store), Edits)).refused, null);
        const profiles = new Profiles(registry.db);
        profiles.signedIn({ did: Ana, handle: 'ana.test' });
        profiles.signedIn({ did: Ben, handle: 'ben.test' });
        const world = new World(store.configFor(config));
        world.later = (_ms, fn) => fn();
        const acts: string[] = [];
        const chat = {
            rooms: [] as string[], bind() {}, present: () => [], connected: () => [], sweep() {}, recent: () => [],
            roomsOf: () => [], relocate() {}, activeAt: () => null, connections: () => 0, setRooms() {}, holds: () => true,
            act: (did: string, _room: string, text: string) => acts.push(`${did} ${text}`),
        };
        const signin = {
            async start() { return ''; }, async finish() { throw new Error('unused'); }, createSession() { return ''; }, endSession() {},
            session: (t?: string) => ('ana' === t || 'ben' === t ? { did: 'ana' === t ? Ana : Ben, handle: `${t}.test`, expiresAt: Date.now() + 3_600_000 } : null),
        };
        const api: VoiceApi = async () => ({ rooms: [] });
        const voice = new Voice(config, 'APIkey', Secret, Date.now, api);
        const site = createSite({ config, registry, signin: signin as never, chat: chat as never, world, worldStore: store, voice, log: () => {} });
        await new Promise<void>(r => site.listen(0, '127.0.0.1', () => r()));
        const port = (site.address() as AddressInfo).port;
        const post = (path: string, session?: string, body = '', origin = 'https://hub.test') =>
            new Promise<{ status: number; json: any }>((resolve, reject) => {
                const req = request(
                    { host: '127.0.0.1', port, path, method: 'POST', agent: false, headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded', ...(session ? { Cookie: `hub_session=${session}` } : {}) } },
                    res => {
                        let text = '';
                        res.on('data', c => (text += c));
                        res.on('end', () => resolve({ status: res.statusCode ?? 0, json: text.startsWith('{') ? JSON.parse(text) : text }));
                    }
                );
                req.on('error', reject);
                req.end(body);
            });
        const ids = new Map(store.instances('arcade').map(i => [String(i.data.title ?? i.key), `built:${i.id}`]));
        const stand = (did: string, x: number, z: number) => {
            const w = world.where.get(did)!;
            w.at = { x, y: 0, z };
            delete (w as { path?: unknown }).path;
        };
        return { world, post, acts, stand, ids, close: async () => { site.closeAllConnections(); await new Promise(r => site.close(r)); } };
    }

    it('takes a terminal for one who stands at it, with a pass to cast; one player each; let go by them or by who has the say', async () => {
        const h = await hub();
        try {
            const thing = `thing=${encodeURIComponent([...h.ids].find(([t]) => 'terminal' === t)![1])}`;
            assert.equal((await h.post('/space/arcade/play', undefined, thing)).status, 401);
            assert.equal((await h.post('/space/arcade/play', 'ben', thing)).status, 404, 'in the world first');
            h.world.enter(Ana);
            h.world.enter(Ben);
            h.stand(Ben, 9, 9);
            assert.equal((await h.post('/space/arcade/play', 'ben', thing)).status, 409, 'walk up to it');
            h.stand(Ben, 0, -2.5);
            assert.equal((await h.post('/space/arcade/play', 'ben', thing, 'https://evil.example')).status, 403, "from the hub's pages alone");
            const got = await h.post('/space/arcade/play', 'ben', thing);
            assert.equal(got.status, 200);
            assert.equal(got.json.game.game, 'neon-drift');
            assert.equal(inside(got.json.casts.token).video.room, 'screens-arcade');
            assert.deepEqual(h.acts, [`${Ben} starts playing Neon Drift`]);
            assert.equal((await h.post('/space/arcade/keep', 'ben')).json.playing, true);
            assert.equal((await h.post('/space/arcade/keep', 'ana')).json.playing, false);

            h.stand(Ana, 0, -2.5);
            const taken = await h.post('/space/arcade/play', 'ana', thing);
            assert.equal(taken.status, 409);
            assert.match(taken.json.error, /@ben\.test/);
            //  the place's owner ends his turn, and has hers; he can't end it
            assert.equal((await h.post('/space/arcade/stop', 'ana', thing)).json.stopped, true);
            assert.equal((await h.post('/space/arcade/keep', 'ben')).json.playing, false);
            assert.equal((await h.post('/space/arcade/play', 'ana', thing)).status, 200);
            assert.equal((await h.post('/space/arcade/stop', 'ben', thing)).status, 403);
            assert.equal((await h.post('/space/arcade/stop', 'ana')).json.stopped, true);
        } finally {
            await h.close();
        }
    });

    it("keeps the room's own story with its terminal, from whoever plays it, for the next to go on from", async () => {
        const h = await hub();
        try {
            const id = h.ids.get('story terminal')!;
            const thing = `thing=${encodeURIComponent(id)}`;
            const kept = (saves: object, at = thing) => `${at}&kept=${encodeURIComponent(JSON.stringify(saves))}`;
            h.world.enter(Ana);
            h.world.enter(Ben);
            h.stand(Ana, -7, 0);
            h.stand(Ben, -7, 1);
            const first = await h.post('/space/arcade/play', 'ana', thing);
            assert.deepEqual(first.json.kept, {});
            assert.equal(first.json.game.shared, true);
            assert.match(h.acts[0]!, /takes a turn at Zork I/);
            assert.equal((await h.post('/space/arcade/story', 'ana', kept({ 'story-now': 'x'.repeat(12_000) }))).json.playing, true);
            assert.equal((await h.post('/space/arcade/story', 'ben', kept({ a: 'b' }))).json.playing, false, 'only who plays');
            assert.equal((await h.post('/space/arcade/story', undefined, kept({}))).status, 401);
            assert.equal((await h.post('/space/arcade/story', 'ana', `${thing}&kept=nonsense`)).status, 400);
            assert.equal((await h.post('/space/arcade/play', 'ben', thing)).status, 409);
            //  leaving one says which: not the one held since
            assert.equal((await h.post('/space/arcade/stop', 'ana', 'mine=built:999')).json.stopped, false);
            assert.equal((await h.post('/space/arcade/stop', 'ana', `mine=${encodeURIComponent(id)}`)).json.stopped, true);
            const next = await h.post('/space/arcade/play', 'ben', thing);
            assert.equal(next.json.kept['story-now'].length, 12_000);
            //  what it says goes beside it, signed by the hub, and to the wall
            const said = (lines: object, more = '') => `${kept({ a: 'b' })}&text=${encodeURIComponent(JSON.stringify(lines))}${more}`;
            assert.equal((await h.post('/space/arcade/story', 'ben', said([['', 'West of House'], ['typed', '>north', Ana]]))).json.playing, true);
            assert.equal((await h.post('/space/arcade/story', 'ben', said({ not: 'lines' }))).status, 400);
            assert.equal((await h.post('/space/arcade/story', 'ben', kept({ a: 'c' }))).json.playing, true, 'a page from before');
            assert.deepEqual((await h.post('/space/arcade/play', 'ben', thing)).json.text, [['', 'West of House'], ['typed', '>north', '@ben.test']]);
            //  a game that isn't the room's own keeps nothing here
            h.stand(Ana, 8, 7);
            const other = `thing=${encodeURIComponent(h.ids.get('old machine')!)}`;
            assert.equal((await h.post('/space/arcade/play', 'ana', other)).json.kept, undefined);
            assert.equal((await h.post('/space/arcade/story', 'ana', kept({ a: 'b' }, other))).json.playing, false);
        } finally {
            await h.close();
        }
    });

    it('plays without casting where a terminal has no screen, and lets those in the place watch', async () => {
        const h = await hub();
        try {
            assert.equal((await h.post('/space/screens/pass', 'ana')).status, 403, 'not in the world');
            h.world.enter(Ana);
            h.stand(Ana, 8, 7);
            const got = await h.post('/space/arcade/play', 'ana', `thing=${encodeURIComponent(h.ids.get('old machine')!)}`);
            assert.equal(got.status, 200);
            assert.equal(got.json.casts, undefined);
            const pass = await h.post('/space/screens/pass', 'ana');
            assert.equal(pass.json.place, 'arcade');
            assert.equal(inside(pass.json.token).video.canPublish, false);
            assert.equal((await h.post('/space/screens/pass')).status, 401);
        } finally {
            await h.close();
        }
    });
});

describe("a cast's pace", () => {
    it('slows while the game struggles, never for a hiccup or a still menu, and comes back once it runs easily', () => {
        const p = new CastPace();
        const hear = (fps: number, times: number) => Array.from({ length: times }, () => p.heard(fps)).filter(Boolean).length;
        assert.equal(hear(30, 2) + hear(60, 1) + hear(30, 2) + hear(0, 60), 0);
        assert.equal(p.fps, 30);
        assert.equal(hear(30, 6), 2);
        assert.equal(p.fps, 12);
        hear(20, 60);
        assert.equal(p.fps, 6, 'the least');
        const back = p.fps;
        hear(60, 400);
        assert.ok(p.fps > back);
    });

    it('is quickest only while someone watches the finest picture, and gives that up first', () => {
        const p = new CastPace();
        assert.equal(p.finest(false), false);
        assert.equal(p.fps, 30);
        assert.equal(p.finest(true), true);
        assert.equal(p.fps, 60);
        for (let i = 0; i < 3; i++) p.heard(30);
        assert.equal(p.fps, 30);
        assert.equal(p.finest(false), false, 'as quick as it would be');
        assert.equal(p.finest(true), true);
        for (let i = 0; i < 9; i++) p.heard(30);
        const slowed = p.fps;
        assert.ok(slowed < 30);
        p.finest(false);
        p.finest(true);
        assert.equal(p.fps, slowed, "slowed for the game's sake stays so");
    });
});

describe('watching a game full screen (web/arcade_watch.js)', () => {
    it('says whose it is, and how large and quick its picture comes', () => {
        assert.equal(watchWords('Neon Drift', '@ben', 'joining', null), 'Neon Drift · @ben is playing · Reaching the picture…');
        assert.equal(watchWords('Neon Drift', '@ben', 'on', { width: 1280, height: 720, rate: 30 }), 'Neon Drift · @ben is playing · 1280 × 720, 30 pictures a second');
        assert.match(watchWords('Neon Drift', '@ben', 'lost', null), /may come back/);
    });
});
