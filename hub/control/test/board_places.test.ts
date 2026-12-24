import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { BoardPlaces, furnitureSeatAt, placesOf, roomRecordOf, roomsOf, type BoardRoom } from '../src/board_places.ts';
import { hideMuted, type LiveState } from '../src/live.ts';
import { Moderation } from '../src/moderation.ts';
import { Registry } from '../src/registry.ts';
import { createSite } from '../src/site.ts';
import { World } from '../src/world.ts';
import { Profiles } from '../src/profiles.ts';
import { Presence } from '../src/presence.ts';
import { Voice } from '../src/voice.ts';
import { BoardHeader, boardPath, OtherSysopDid, SysopDid, draftConfig } from './helpers.ts';
import { checkInput, checkOutput } from './lexicon_check.ts';

const Ana = SysopDid;
const Ben = OtherSysopDid;
const Limits = { rooms: 12, title: 80, description: 1000, exits: 10 };
const Board = 'did:plc:coolboardcoolboardcoolbo';

const reading = {
    title: 'The Reading Room',
    description: 'Shelves of old disks.',
    size: [20, 14],
    exits: [{ name: 'east', to: 'hall' }],
    door: { name: 'the reading room' },
};
const hall = { title: 'The Hall', exits: [{ name: 'west', to: 'reading' }] };

describe("a board's room records", () => {
    it('takes a room as written, and nothing it cannot hold to', () => {
        const r = roomRecordOf('coolbbs', 'reading', reading, Limits)!;
        assert.deepEqual(r, {
            bbs: 'coolbbs',
            id: 'reading',
            title: 'The Reading Room',
            description: 'Shelves of old disks.',
            size: { x: 20, z: 14 },
            spots: {},
            exits: [{ name: 'east', to: 'hall' }],
            door: 'the reading room',
        });
        const bad: [string, unknown][] = [
            ['Has Caps', reading],
            ['reading', { ...reading, title: '' }],
            ['reading', { ...reading, title: 'x'.repeat(81) }],
            ['reading', { ...reading, size: [2, 2] }],
            ['reading', { ...reading, exits: [{ name: 'out', to: 'hall' }] }],
            ['reading', { ...reading, exits: [{ name: 'east', to: 'Bad Room' }] }],
            ['reading', { ...reading, door: { name: '' } }],
            ['reading', { ...reading, spots: { 'exit:north': [1, 1] } }],
            ['reading', { ...reading, exits: Array.from({ length: 11 }, (_, i) => ({ name: `e${i}`, to: 'hall' })) }],
        ];
        for (const [rkey, value] of bad) {
            assert.equal(roomRecordOf('coolbbs', rkey, value, Limits), null, `${rkey} ${JSON.stringify(value)}`);
        }
        assert.ok(roomRecordOf('coolbbs', 'reading', { ...reading, spots: { 'exit:out': [0, 6], 'exit:east': [9, 0] } }, Limits));
    });

    it('takes what may be carried in and out, the mobs it takes, and its resets (10c), and gives them its place', () => {
        const r = roomRecordOf('coolbbs', 'reading', { ...reading, items: { in: true, max: 5 }, mobs: { visitors: 'any', max: 3 }, reset: { empty: 30 } }, Limits)!;
        assert.deepEqual([r.items, r.mobs, r.reset], [{ out: true, in: true, max: 5 }, { visitors: 'any', max: 3 }, { empty: 30 }]);
        const [p] = placesOf([r], 'entry');
        assert.deepEqual([p!.items, p!.mobs, p!.reset], [{ out: true, in: true, max: 5 }, { visitors: 'any', max: 3 }, { empty: 30 }]);
        //  none said: nothing from outside, the default mobs, never reset
        const [plain] = placesOf([roomRecordOf('coolbbs', 'reading', reading, Limits)!], 'entry');
        assert.deepEqual([plain!.items, plain!.mobs.visitors, plain!.reset], [{ out: true, in: false, max: 20 }, 'own', undefined]);
        for (const bad of [{ items: { in: 'yes' } }, { items: { max: 99 } }, { mobs: { visitors: 'some' } }, { reset: {} }, { reset: { every: 0 } }, { reset: { empty: 2000 } }]) {
            assert.equal(roomRecordOf('coolbbs', 'reading', { ...reading, ...bad }, Limits), null, JSON.stringify(bad));
        }
    });

    it("takes a room's own model and sound by hash, and carries them to its place", () => {
        const m = 'a'.repeat(64);
        const o = 'b'.repeat(64);
        const model = { sha256: m, size: 100, mediaType: 'model/gltf-binary' };
        const sound = { sha256: o, size: 50, mediaType: 'audio/ogg' };
        const r = roomRecordOf('coolbbs', 'reading', { ...reading, model, sound }, Limits)!;
        assert.deepEqual(r.own, { room: m, sound: o });
        assert.deepEqual(roomRecordOf('coolbbs', 'reading', { ...reading, sound }, Limits)!.own, { sound: o });
        assert.equal(roomRecordOf('coolbbs', 'reading', reading, Limits)!.own, undefined);
        for (const bad of [
            { model: { ...model, sha256: 'short' } },
            { model: { ...model, mediaType: 'image/png' } },
            { sound: { ...sound, mediaType: 'audio/mpeg' } },
            { sound: { ...sound, size: 0 } },
            { model: 'a'.repeat(64) },
        ]) {
            assert.equal(roomRecordOf('coolbbs', 'reading', { ...reading, ...bad }, Limits), null, JSON.stringify(bad));
        }
        const [place] = placesOf([{ ...r, exits: [] }], 'entry');
        assert.deepEqual(place!.own, { room: m, sound: o });
    });

    it('takes its furniture, each piece where it stands, leaving out one that isn\'t one; in centimetres under the final names', () => {
        const sofa = { sha256: 'e'.repeat(64), size: 900, mediaType: 'model/gltf-binary' };
        const credit = { text: 'Futuristic Room by denis_cliofas', licence: 'CC-BY-4.0' };
        const r = roomRecordOf('coolbbs', 'reading', {
            ...reading,
            furniture: [
                { name: 'Sofa', model: sofa, modelCredit: credit, at: [-4.04, 0.2], turn: 90, seatTurning: 30, seats: [{ at: [-0.6, 0.45, 0.1], turning: [-60, 0] }, { at: [0.6, 0.45, 0.1], facing: 10 }] },
                { name: 'stool', model: sofa, at: [1, 1], seats: [{ at: [0, 1] }] },
                { name: 'pouf', model: sofa, at: [1, 1], seats: [{ at: [0, 0.4, 0], turning: [10, 20] }] },
                { name: 'bench', model: sofa, at: [1, 1], seatTurning: 200, seats: [{ at: [0, 0.4, 0] }] },
                { name: 'shelf', model: sofa, at: [2.5, -1], up: 1.2 },
                { name: 'sofa', model: sofa, at: [0, 0] },
                { name: 'lamp', model: { ...sofa, mediaType: 'image/png' }, at: [1, 1] },
                { name: 'rug', model: sofa, at: [1, 1], turn: 720 },
                { name: 'table', model: sofa, at: 'here' },
            ],
        }, Limits)!;
        assert.deepEqual(r.furniture, [
            {
                name: 'sofa',
                model: sofa.sha256,
                credit,
                at: { x: -4.04, z: 0.2 },
                up: 0,
                turn: 90,
                seats: [
                    { at: { x: -0.6, y: 0.45, z: 0.1 }, facing: 0, turning: [-60, 0] },
                    { at: { x: 0.6, y: 0.45, z: 0.1 }, facing: 10 },
                ],
                seatTurning: [-30, 30],
            },
            { name: 'shelf', model: sofa.sha256, at: { x: 2.5, z: -1 }, up: 1.2, turn: 0 },
        ], 'a name twice, not a model, turned too far, nowhere, a seat not [x, y, z], or a turning not a number to 180 or [left, right] round 0: left out');
        //  where each seat is, and how far one may turn there: its own, else the piece's
        assert.deepEqual(furnitureSeatAt(r.furniture![0]!, 0)!.turning, [-60, 0]);
        assert.deepEqual(furnitureSeatAt(r.furniture![0]!, 1)!.turning, [-30, 30]);
        assert.deepEqual(placesOf([r], 'entry')[0]!.furniture, r.furniture);
        const final = roomRecordOf('coolbbs', 'reading', {
            ...reading,
            size: [2000, 1400],
            furniture: [{ name: 'sofa', model: sofa, at: [-404, 20], up: 120, turn: 90, seats: [{ at: [-60, 45, 10], facing: 10 }] }, { name: 'odd', model: sofa, at: [1.5, 2] }],
        }, Limits, '', 'nexus.cyberspace')!;
        assert.deepEqual(final.furniture, [{ name: 'sofa', model: sofa.sha256, at: { x: -4.04, z: 0.2 }, up: 1.2, turn: 90, seats: [{ at: { x: -0.6, y: 0.45, z: 0.1 }, facing: 10 }] }]);
    });

    it("takes a credit with its file, its links https only, and refuses one with no text", () => {
        const o = 'b'.repeat(64);
        const sound = { sha256: o, size: 50, mediaType: 'audio/ogg' };
        const credit = {
            text: 'Ambient Wave 34 by Erokia',
            url: 'https://freesound.org/s/422094/',
            licence: 'CC-BY-4.0',
            licenceUrl: 'javascript:alert(1)',
        };
        const r = roomRecordOf('coolbbs', 'reading', { ...reading, sound, soundCredit: credit, modelCredit: credit }, Limits)!;
        assert.deepEqual(r.own, {
            sound: o,
            credits: { sound: { text: credit.text, url: credit.url, licence: 'CC-BY-4.0' } },
        }, 'no model: its credit left out, and the licence link not https');
        //  its maker's lighter model, with its own credit; only with the
        //  model, and one that isn't a model left out
        const model = { sha256: 'c'.repeat(64), size: 900, mediaType: 'model/gltf-binary' };
        const modelLow = { sha256: 'd'.repeat(64), size: 90, mediaType: 'model/gltf-binary' };
        const lowCredit = { text: 'Low hall by Ben', licence: 'CC0-1.0' };
        assert.deepEqual(roomRecordOf('coolbbs', 'reading', { ...reading, model, modelLow, modelLowCredit: lowCredit }, Limits)!.own, {
            room: model.sha256,
            roomLow: modelLow.sha256,
            credits: { roomLow: lowCredit },
        });
        assert.equal(roomRecordOf('coolbbs', 'reading', { ...reading, modelLow }, Limits)!.own, undefined, 'without the model');
        assert.deepEqual(roomRecordOf('coolbbs', 'reading', { ...reading, model, modelLow: { ...modelLow, mediaType: 'image/png' } }, Limits)!.own, { room: model.sha256 });
        assert.equal(roomRecordOf('coolbbs', 'reading', { ...reading, sound, soundCredit: { licence: 'CC0-1.0' } }, Limits), null);
        assert.equal(roomRecordOf('coolbbs', 'reading', { ...reading, sound, soundCredit: 'Erokia' }, Limits), null);
    });

    it('keeps one way in, the rooms reached from it, and exits only to those', () => {
        const of = (id: string, v: object) => roomRecordOf('coolbbs', id, v, Limits)!;
        const rooms = roomsOf(
            [
                of('reading', reading),
                of('hall', { ...hall, door: { name: 'a second way in' }, exits: [{ name: 'west', to: 'reading' }, { name: 'down', to: 'gone' }] }),
                of('attic', { title: 'The Attic' }),
            ],
            12
        );
        //  the first by id with a door is the way in: here the hall
        assert.deepEqual(rooms.map(r => [r.id, r.door, r.exits.map(e => e.to)]), [
            ['hall', 'a second way in', ['reading']],
            ['reading', null, ['hall']],
        ]);
        assert.deepEqual(roomsOf([of('hall', hall)], 12), [], 'no way in: none');
        assert.deepEqual(roomsOf([of('reading', reading), of('hall', hall)], 1).map(r => r.id), [], 'only the first, which is no way in');
        const places = placesOf(roomsOf([of('reading', reading), of('hall', hall)], 12), 'entry');
        assert.deepEqual(places.map(p => [p.id, p.owner, p.exits, p.room.startsWith('#b-')]), [
            ['coolbbs.hall', 'coolbbs', [{ name: 'west', to: 'coolbbs.reading' }], true],
            ['coolbbs.reading', 'coolbbs', [{ name: 'out', to: 'entry' }, { name: 'east', to: 'coolbbs.hall' }], true],
        ]);
    });
});

//  A stand-in for the network: |records| as a board's account has them
function fakeAt(records: Record<string, unknown>) {
    return {
        listRecords: async () => Object.entries(records).map(([rkey, value]) => ({ rkey, cid: 'c', value })),
    } as never;
}

function setting(rooms: 'free' | 'approve', whileOffline = true) {
    return draftConfig({
        domain: 'hub.test',
        database: ':memory:',
        site: { publicUrl: 'https://hub.test' },
        notices: { dmTo: [Ana] },
        space: {
            enabled: true,
            join: 'anyone',
            chat: { enabled: true },
            live: { enabled: true },
            places: [
                { id: 'entry', title: 'The Entryway', exits: [{ name: 'north', to: 'garden', back: 'south' }] },
                { id: 'garden', title: 'The Garden' },
            ],
            boardPlaces: { coolbbs: { rooms, whileOffline } },
        },
    });
}

describe('the rooms the hub takes', () => {
    it('has new and changed rooms wait for an admin on "approve", and keeps a suspension', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'places-'));
        try {
            const config = setting('approve');
            const registry = new Registry(':memory:', config.registration);
            registry.add('coolbbs', SysopDid, Board, { web: 8080, ws: 8810 });
            const records: Record<string, unknown> = { reading, hall };
            const make = () =>
                new BoardPlaces({ config, list: () => registry.list(), at: fakeAt(records), linked: () => true, file: join(dir, 'p.json') });
            const places = make();
            const told: string[] = [];
            places.onChange(b => told.push(b));
            await places.refresh();
            assert.deepEqual(places.roomsOf('coolbbs').map(r => r.id), ['hall', 'reading']);
            assert.equal(places.statusOf('coolbbs.reading'), 'waiting');
            assert.deepEqual(told, ['coolbbs']);
            assert.equal(places.setStatus('coolbbs.reading', 'open'), null);
            assert.match(places.setStatus('coolbbs.nowhere', 'open')!, /no board room/);
            //  read again, unchanged: still open; changed: waits again
            await places.refresh();
            assert.equal(places.statusOf('coolbbs.reading'), 'open');
            records.reading = { ...reading, title: 'The New Reading Room' };
            await places.refresh();
            assert.equal(places.statusOf('coolbbs.reading'), 'waiting');
            //  ...while its last version let open stays open, shown as it was,
            //  the admin told what changed; across a restart too
            assert.equal(places.isOpen('coolbbs.reading'), true);
            assert.equal(places.shown('coolbbs.reading')!.title, 'The Reading Room');
            assert.equal(places.shownOf('coolbbs').find(r => 'reading' === r.id)!.title, 'The Reading Room');
            assert.equal(places.find('coolbbs.reading')!.title, 'The New Reading Room');
            assert.deepEqual(places.changesOf('coolbbs.reading'), ['title']);
            assert.equal(make().shown('coolbbs.reading')!.title, 'The Reading Room');
            assert.equal(places.isOpen('coolbbs.hall'), false, 'never let open: shut while it waits');
            assert.equal(places.changesOf('coolbbs.hall'), null);
            //  the change let open: shown as it is now
            places.setStatus('coolbbs.reading', 'open');
            assert.equal(places.shown('coolbbs.reading')!.title, 'The New Reading Room');
            assert.deepEqual(places.changesOf('coolbbs.reading'), []);
            records.reading = { ...reading, title: 'The Newer Reading Room' };
            await places.refresh();
            assert.equal(places.shown('coolbbs.reading')!.title, 'The New Reading Room');
            //  suspended stays so, changed or not, and across a restart
            places.setStatus('coolbbs.hall', 'suspended');
            records.hall = { ...hall, title: 'A Hall' };
            await places.refresh();
            assert.equal(make().statusOf('coolbbs.hall'), 'suspended');
            //  withdrawn: gone, and its say-so with it
            delete records.hall;
            await places.refresh();
            assert.deepEqual(places.roomsOf('coolbbs').map(r => r.id), ['reading']);
            assert.equal(places.saved.status['coolbbs.hall'], undefined);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it("keeps an admin's say-so on a suspended board's rooms, for when it's resumed", async () => {
        const config = setting('approve');
        const registry = new Registry(':memory:', config.registration);
        registry.add('coolbbs', SysopDid, Board, { web: 8080, ws: 8810 });
        const places = new BoardPlaces({ config, list: () => registry.list(), at: fakeAt({ reading, hall }), linked: () => true });
        await places.refresh();
        places.setStatus('coolbbs.reading', 'open');
        registry.setState('coolbbs', 'suspended');
        await places.refresh();
        assert.deepEqual(places.roomsOf('coolbbs'), [], 'gone while suspended');
        registry.setState('coolbbs', 'active');
        await places.refresh();
        assert.equal(places.statusOf('coolbbs.reading'), 'open', 'still approved');
        assert.equal(places.statusOf('coolbbs.hall'), 'waiting');
    });

    it('opens rooms at once on "free"; takes none from a board not named', async () => {
        const config = setting('free');
        const registry = new Registry(':memory:', config.registration);
        registry.add('coolbbs', SysopDid, Board, { web: 8080, ws: 8810 });
        registry.add('otherbbs', OtherSysopDid, 'did:plc:otherboardotherboardothe', { web: 8081, ws: 8811 });
        const places = new BoardPlaces({ config, list: () => registry.list(), at: fakeAt({ reading, hall }), linked: () => true });
        await places.refresh();
        assert.equal(places.statusOf('coolbbs.reading'), 'open');
        assert.deepEqual(places.roomsOf('otherbbs'), []);
    });
});

describe("boards' rooms in the world", () => {
    const rooms = (): BoardRoom[] =>
        roomsOf(
            [roomRecordOf('coolbbs', 'reading', reading, Limits)!, roomRecordOf('coolbbs', 'hall', hall, Limits)!],
            12
        );

    it('puts the door in the hub place, lets in whom it may, and sends people out when a room goes', () => {
        const w = new World(setting('free'));
        w.later = (_ms, fn) => fn();
        let changes = 0;
        w.onPlaces(() => changes++);
        w.setBoard('coolbbs', placesOf(rooms(), 'entry'), 'entry', 'the reading room');
        assert.equal(changes, 1);
        assert.deepEqual(w.place('entry')!.exits.map(e => e.name), ['north', 'the reading room']);
        const shut = new Set(['coolbbs.hall']);
        w.mayEnter = (did, place) => (shut.has(place) && did !== Ana ? 'That door is shut.' : null);
        w.enter(Ana);
        w.enter(Ben);
        assert.equal(w.go(Ben, 'the reading room'), null);
        assert.equal(w.where.get(Ben)!.place, 'coolbbs.reading');
        assert.equal(w.go(Ben, 'east'), 'That door is shut.');
        w.go(Ana, 'the reading room');
        w.go(Ana, 'east');
        assert.equal(w.where.get(Ana)!.place, 'coolbbs.hall', 'an admin may');
        //  out the way they came
        w.go(Ben, 'out');
        assert.deepEqual([w.where.get(Ben)!.place, w.where.get(Ben)!.near], ['entry', 'exit:the reading room']);
        //  the door moved to the garden: through it from there
        w.go(Ben, 'the reading room');
        w.setBoard('coolbbs', placesOf(rooms(), 'garden'), 'garden', 'the reading room');
        assert.deepEqual(w.place('entry')!.exits.map(e => e.name), ['north']);
        assert.ok(w.place('garden')!.exits.some(e => e.name === 'the reading room'));
        assert.deepEqual(w.place('coolbbs.reading')!.exits[0], { name: 'out', to: 'garden' });
        //  the hall cleared: Ana goes out to the garden, by the door
        w.clear('coolbbs.hall', () => false);
        assert.deepEqual([w.where.get(Ana)!.place, w.where.get(Ana)!.near], ['garden', 'exit:the reading room']);
        //  all gone: Ben, inside, goes to the garden too
        w.setBoard('coolbbs', [], null, null);
        assert.equal(w.where.get(Ben)!.place, 'garden');
        assert.equal(w.place('coolbbs.reading'), null);
        assert.deepEqual(w.place('garden')!.exits.map(e => e.name), ['south']);
    });

    it("hides rooms not open from all but admins, with their doors and who's in them", () => {
        const state: LiveState = {
            entities: [
                { id: 'zone:entry', type: 'zone', exits: [{ name: 'in', to: 'zone:coolbbs.reading' }], open: true } as never,
                { id: 'zone:coolbbs.reading', type: 'zone', exits: [], open: false } as never,
                { id: 'object:x', type: 'object', zone: 'zone:coolbbs.reading' } as never,
            ],
            presence: [{ id: 'p@zone:coolbbs.reading', person: 'person:a', place: 'zone:coolbbs.reading', since: '', source: 'world' }],
            groups: [],
            links: [],
        };
        assert.equal(hideMuted(state, new Set(), true), state, 'an admin sees all');
        const view = hideMuted(state, new Set(), false);
        assert.deepEqual(view.entities.map(e => e.id), ['zone:entry']);
        assert.deepEqual((view.entities[0] as { exits: unknown[] }).exits, []);
        assert.deepEqual(view.presence, []);
        //  shut places a viewer may see (a draft's, shared with them): shown
        const sees = hideMuted(state, new Set(), zone => 'zone:coolbbs.reading' === zone);
        assert.deepEqual(sees.entities.map(e => e.id), ['zone:entry', 'zone:coolbbs.reading', 'object:x']);
        assert.equal(sees.presence.length, 1);
    });
});

describe("boards' rooms on the running hub", () => {
    it('opens a room to admins first, to everyone once approved, and shuts a suspended one', async () => {
        const config = setting('approve', false);
        const registry = new Registry(':memory:', config.registration);
        registry.add('coolbbs', SysopDid, Board, { web: 8080, ws: 8810 });
        registry.proxyOpened('coolbbs', 'web', null);
        const profiles = new Profiles(registry.db);
        for (const did of [Ana, Ben]) {
            profiles.signedIn({ did, handle: did === Ana ? 'ana.example' : 'ben.example' });
        }
        const world = new World(config);
        world.later = (_ms, fn) => fn();
        let held = new Set<string>();
        const chat = {
            rooms: [] as string[], bind() {}, present: () => [], connected: () => [], sweep() {}, recent: () => [],
            roomsOf: () => [], relocate() {}, activeAt: () => null, connections: () => 0,
            setRooms(rooms: string[]) { held = new Set(rooms); },
            holds: (room: string) => held.has(room),
        };
        const signin = {
            async start() { return ''; }, async finish() { throw new Error('unused'); }, createSession() { return ''; },
            session: () => null, endSession() {},
        };
        const records: Record<string, unknown> = { reading, hall };
        const boardPlaces = new BoardPlaces({ config, list: () => registry.list(), at: fakeAt(records), linked: () => true });
        const logs: string[] = [];
        const site = createSite({ config, registry, signin: signin as never, chat: chat as never, world, boardPlaces, log: l => logs.push(l) });
        await new Promise<void>(r => site.listen(0, '127.0.0.1', () => r()));
        const until = async (done: () => boolean) => {
            for (let i = 0; i < 40 && !done(); i++) {
                await new Promise(r => setTimeout(r, 100));
            }
            assert.ok(done());
        };
        try {
            await boardPlaces.refresh();
            assert.ok(world.place('coolbbs.reading'), 'hosted, waiting');
            assert.ok(held.has(world.place('coolbbs.reading')!.room), 'its chat room held');
            assert.equal(world.isOpen('coolbbs.reading'), false);
            world.enter(Ana);
            world.enter(Ben);
            assert.equal(world.go(Ben, 'the reading room'), 'That door is shut.');
            assert.equal(world.go(Ana, 'the reading room'), null, 'an admin looks round first');
            assert.equal(world.where.get(Ana)!.place, 'coolbbs.reading');
            //  approved from the command line
            const moderation = new Moderation(registry.db);
            moderation.log('room-say', 'coolbbs.reading', 'approve');
            await until(() => world.isOpen('coolbbs.reading'));
            assert.equal(world.go(Ben, 'the reading room'), null);
            assert.equal(world.where.get(Ben)!.place, 'coolbbs.reading');
            //  suspended: Ben goes out, Ana (an admin) stays
            moderation.log('room-say', 'coolbbs.reading', 'suspend');
            await until(() => world.where.get(Ben)!.place === 'entry');
            assert.equal(world.where.get(Ana)!.place, 'coolbbs.reading');
            //  restored; then the board goes offline: shut while it is
            moderation.log('room-say', 'coolbbs.reading', 'restore');
            await until(() => world.isOpen('coolbbs.reading'));
            //  changed by its board: still open, as it was, while the change waits
            records.reading = { ...reading, title: 'The New Reading Room' };
            await boardPlaces.refresh();
            assert.equal(boardPlaces.statusOf('coolbbs.reading'), 'waiting');
            assert.equal(world.isOpen('coolbbs.reading'), true);
            assert.equal(world.place('coolbbs.reading')!.title, 'The Reading Room');
            moderation.log('room-say', 'coolbbs.reading', 'approve');
            await until(() => 'The New Reading Room' === world.place('coolbbs.reading')?.title);
            registry.proxyClosed('coolbbs', 'web');
            assert.equal(world.isOpen('coolbbs.reading'), false);
            assert.equal(world.go(Ben, 'the reading room'), 'That door is shut while coolbbs is offline.');
            registry.proxyOpened('coolbbs', 'web', null);
            //  withdrawn: gone, Ana out by the door's place
            delete records.reading;
            delete records.hall;
            await boardPlaces.refresh();
            assert.equal(world.place('coolbbs.reading'), null);
            assert.equal(world.where.get(Ana)!.place, 'entry');
            assert.ok(logs.some(l => l.includes("the admin's approve of coolbbs.reading")));
        } finally {
            site.closeAllConnections();
            await new Promise(r => site.close(r));
        }
    });
});

describe("a board's other sysops, and those its rooms give rights (build_voice.md §2f part 6)", () => {
    it('reads room rights from a record, and a change of them waits for no admin', async () => {
        const r = roomRecordOf('coolbbs', 'reading', { ...reading, rights: ['did:plc:eveeveeveeveeveeveeveeve', 'board:coolbbs'] }, Limits)!;
        assert.deepEqual(r.rights, ['did:plc:eveeveeveeveeveeveeveeve', 'board:coolbbs']);
        assert.equal(roomRecordOf('coolbbs', 'reading', { ...reading, rights: ['@someone.example'] }, Limits), null, 'no handles');
        //  approved, then its rights change: still open
        const config = setting('approve');
        const registry = new Registry(':memory:', config.registration);
        registry.add('coolbbs', Ben, Board, { web: 8080, ws: 8810 });
        registry.proxyOpened('coolbbs', 'web', null);
        const records: Record<string, unknown> = { reading, hall };
        const boardPlaces = new BoardPlaces({ config, list: () => registry.list(), at: fakeAt(records), linked: () => true });
        await boardPlaces.refresh();
        boardPlaces.setStatus('coolbbs.reading', 'open');
        records.reading = { ...reading, rights: ['did:plc:eveeveeveeveeveeveeveeve'] };
        await boardPlaces.refresh();
        assert.equal(boardPlaces.statusOf('coolbbs.reading'), 'open');
        assert.deepEqual(boardPlaces.shown('coolbbs.reading')?.rights, ['did:plc:eveeveeveeveeveeveeveeve']);
    });

    it("gives the board's reported sysops its owner's say, and room rights the sound and sending out", async () => {
        const Carl = 'did:plc:carlcarlcarlcarlcarlcarl';
        const Dee = 'did:plc:deedeedeedeedeedeedeedee';
        const Eve = 'did:plc:eveeveeveeveeveeveeveeve';
        const base = setting('free');
        const config = { ...base, space: { ...base.space, voice: { ...base.space.voice, enabled: true, url: 'wss://voice.hub.test' } } };
        const registry = new Registry(':memory:', config.registration);
        const { token } = registry.add('coolbbs', Ben, Board, { web: 8080, ws: 8810 });
        registry.proxyOpened('coolbbs', 'web', null);
        const profiles = new Profiles(registry.db);
        for (const did of [Ana, Ben, Carl, Dee, Eve]) {
            profiles.signedIn({ did, handle: `${did.slice(8, 12)}.example` });
        }
        //  Dee: one of coolbbs's sysops, as it reports
        new Presence(registry, config, profiles).report(registry.mustGet('coolbbs'), [
            { did: Dee, name: 'dee', memberSince: '2026-01-01T00:00:00.000Z', online: true, sysop: true },
            { did: Carl, name: 'carl', memberSince: '2026-01-01T00:00:00.000Z', online: true },
        ]);
        const world = new World(config);
        world.later = (_ms, fn) => fn();
        let held = new Set<string>();
        const chat = {
            rooms: [] as string[], bind() {}, present: () => [], connected: () => [], sweep() {}, recent: () => [],
            roomsOf: () => [], relocate() {}, activeAt: () => null, connections: () => 0, announce: () => true,
            setRooms(rooms: string[]) { held = new Set(rooms); },
            holds: (room: string) => held.has(room),
        };
        let as = Dee;
        const signin = {
            async start() { return ''; }, async finish() { throw new Error('unused'); }, createSession() { return ''; },
            session: () => ({ did: as, handle: 'someone.example', expiresAt: Date.now() + 60_000 }), endSession() {},
        };
        //  Eve has room rights in the reading room alone
        const records: Record<string, unknown> = { reading: { ...reading, rights: [Eve] }, hall };
        const boardPlaces = new BoardPlaces({ config, list: () => registry.list(), at: fakeAt(records), linked: () => true });
        const voice = new Voice(config, 'APIkey', 'a-voice-secret-of-thirty-two-chars-or-more', Date.now, { rooms: async () => [], participants: async () => [], remove: async () => {} } as never);
        const site = createSite({ config, registry, signin: signin as never, chat: chat as never, world, boardPlaces, voice });
        await new Promise<void>(r => site.listen(0, '127.0.0.1', () => r()));
        const { port } = site.address() as { port: number };
        const post = async (path: string, fields: Record<string, string>) => {
            const r = await fetch(`http://127.0.0.1:${port}${path}`, {
                method: 'POST',
                headers: { Origin: 'https://hub.test', Cookie: 'hub_session=x', Host: 'hub.test' },
                body: new URLSearchParams(fields),
            });
            return { status: r.status, body: (await r.json()) as { said?: string; error?: string } };
        };
        const get = async (path: string) =>
            (await fetch(`http://127.0.0.1:${port}${path}`, { headers: { Cookie: 'hub_session=x', Host: 'hub.test' } }));
        try {
            await boardPlaces.refresh();
            for (const did of [Carl, Dee, Eve]) {
                world.enter(did);
                world.go(did, 'the reading room');
            }
            //  Dee, a reported sysop: the room's sound, sending out, keeping out, its reports
            assert.equal((await post('/space/place/sound', { volume: '40' })).status, 200);
            assert.equal((await post('/space/room', { person: `person:${Carl}`, do: 'block', for: '1h' })).status, 200);
            assert.equal((await post('/space/room', { person: `person:${Carl}`, do: 'unblock' })).status, 200);
            //  keeping out sent him out; back in
            world.go(Carl, 'the reading room');
            assert.equal((await get('/space/reports')).status, 200);
            //  the same through the board's own door (through_board.ts): Dee
            //  has her say in its rooms; and through another board, none
            const presence = new Presence(registry, config, profiles);
            presence.answer(Dee, 'coolbbs', 'confirmed');
            const other = registry.add('otherbbs', Ana, null, { web: 8080, ws: 8810 }).token;
            registry.proxyOpened('otherbbs', 'web', null);
            presence.report(registry.mustGet('otherbbs'), [{ did: Dee, name: 'dee', memberSince: '2026-01-01T00:00:00.000Z', online: true }]);
            presence.answer(Dee, 'otherbbs', 'confirmed');
            const through = async (bbs: string, call: 'roomsound' | 'moderate', body: object) => {
                const r = await fetch(`http://127.0.0.1:${port}${boardPath(`/api/bbs/${call}?bbs=${bbs}&did=${encodeURIComponent(Dee)}`)}`, {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${'coolbbs' === bbs ? token : other}`, 'Content-Type': 'application/json', Host: 'hub.test', ...BoardHeader },
                    body: JSON.stringify(body),
                });
                return { status: r.status, body: (await r.json()) as Record<string, unknown> };
            };
            const sound = { volume: 30, for: '1h' };
            const kick = { command: 'kick', text: '@carl.example' };
            assert.equal((await through('otherbbs', 'roomsound', sound)).status, 403);
            assert.equal((await through('otherbbs', 'moderate', kick)).status, 403);
            assert.equal(world.where.get(Carl)!.place, 'coolbbs.reading');
            const set = await through('coolbbs', 'roomsound', sound);
            assert.equal(set.status, 200, JSON.stringify(set.body));
            checkInput('nexus.cyberspace.board.setRoomSound', sound);
            checkOutput('nexus.cyberspace.board.setRoomSound', set.body);
            assert.equal((set.body.sound as { volume: number }).volume, 30);
            const kicked = await through('coolbbs', 'moderate', kick);
            assert.equal(kicked.status, 200, JSON.stringify(kicked.body));
            checkInput('nexus.cyberspace.board.moderate', kick);
            checkOutput('nexus.cyberspace.board.moderate', kicked.body);
            assert.equal(world.where.get(Carl)!.place, 'entry');
            world.go(Carl, 'the reading room');
            //  Eve, with room rights: the sound and someone's sound off there, and sending out
            as = Eve;
            assert.equal((await post('/space/place/sound', { off: 'yes' })).status, 200);
            assert.equal((await post('/space/soundban', { person: `person:${Carl}`, scope: 'here' })).status, 200);
            assert.match((await post('/space/room', { person: `person:${Carl}`, do: 'block' })).body.error!, /Only coolbbs's sysops keep people out/);
            assert.match((await post('/space/room', { person: `person:${Dee}`, do: 'out' })).body.error!, /one of coolbbs's sysops/);
            assert.equal((await post('/space/room', { person: `person:${Carl}`, do: 'out' })).status, 200);
            assert.equal(world.where.get(Carl)!.place, 'entry');
            assert.equal((await get('/space/reports')).status, 404, "the reports are its sysops'");
            //  not in the hall, where she has no rights
            world.go(Eve, 'east');
            assert.equal((await post('/space/place/sound', { volume: '50' })).status, 403);
            //  Your places: the reading room alone
            const places = (await (await get('/space/places.json')).json()) as { places: { id: string }[] };
            assert.deepEqual(places.places.map(p => p.id), ['coolbbs.reading']);
            //  Carl has no say anywhere
            as = Carl;
            world.go(Carl, 'the reading room');
            assert.equal((await post('/space/place/sound', { volume: '50' })).status, 403);
            assert.equal((await post('/space/room', { person: `person:${Eve}`, do: 'out' })).status, 403);
        } finally {
            site.closeAllConnections();
            await new Promise(r => site.close(r));
        }
    });
});

describe("a board's sysop, in its rooms", () => {
    it('sends someone out, keeps them out for a time, and lets them back; never an admin', async () => {
        const Carl = 'did:plc:carlcarlcarlcarlcarlcarl';
        const config = setting('free');
        const registry = new Registry(':memory:', config.registration);
        //  Ben is coolbbs's sysop; Ana the hub's admin; Carl a visitor
        registry.add('coolbbs', Ben, Board, { web: 8080, ws: 8810 });
        registry.proxyOpened('coolbbs', 'web', null);
        const profiles = new Profiles(registry.db);
        for (const did of [Ana, Ben, Carl]) {
            profiles.signedIn({ did, handle: `${did.slice(8, 12)}.example` });
        }
        const world = new World(config);
        world.later = (_ms, fn) => fn();
        let held = new Set<string>();
        const chat = {
            rooms: [] as string[], bind() {}, present: () => [], connected: () => [], sweep() {}, recent: () => [],
            roomsOf: () => [], relocate() {}, activeAt: () => null, connections: () => 0,
            setRooms(rooms: string[]) { held = new Set(rooms); },
            holds: (room: string) => held.has(room),
        };
        let as = Ben;
        const signin = {
            async start() { return ''; }, async finish() { throw new Error('unused'); }, createSession() { return ''; },
            session: () => ({ did: as, handle: 'someone.example', expiresAt: Date.now() + 60_000 }), endSession() {},
        };
        const records: Record<string, unknown> = { reading, hall };
        const boardPlaces = new BoardPlaces({ config, list: () => registry.list(), at: fakeAt(records), linked: () => true });
        const site = createSite({ config, registry, signin: signin as never, chat: chat as never, world, boardPlaces });
        await new Promise<void>(r => site.listen(0, '127.0.0.1', () => r()));
        const { port } = site.address() as { port: number };
        const act = async (person: string, what: string, forText = '1d') => {
            const r = await fetch(`http://127.0.0.1:${port}/space/room`, {
                method: 'POST',
                headers: { Origin: 'https://hub.test', Cookie: 'hub_session=x', Host: 'hub.test' },
                body: new URLSearchParams({ person: `person:${person}`, do: what, for: forText }),
            });
            return { status: r.status, body: (await r.json()) as { said?: string; error?: string } };
        };
        try {
            await boardPlaces.refresh();
            world.enter(Ana);
            world.enter(Carl);
            world.go(Carl, 'the reading room');
            world.go(Carl, 'east');
            assert.equal(world.where.get(Carl)!.place, 'coolbbs.hall');
            //  out, by the board's door
            assert.equal((await act(Carl, 'out')).status, 200);
            assert.deepEqual([world.where.get(Carl)!.place, world.where.get(Carl)!.near], ['entry', 'exit:the reading room']);
            assert.match((await act(Carl, 'out')).body.error!, /aren't in your rooms/);
            //  kept out
            assert.equal((await act(Carl, 'block', '1h')).status, 200);
            assert.match(world.go(Carl, 'the reading room')!, /asked to keep out of coolbbs's rooms/);
            assert.match((await act(Carl, 'block', 'soon')).body.error!, /For how long/);
            //  never an admin; and only a sysop with rooms
            assert.match((await act(Ana, 'block')).body.error!, /admins/);
            as = Carl;
            assert.equal((await act(Ben, 'out')).status, 403);
            as = Ben;
            //  let back in
            assert.equal((await act(Carl, 'unblock')).status, 200);
            assert.equal(world.go(Carl, 'the reading room'), null);
            const log = new Moderation(registry.db).history(10).map(e => e.action);
            assert.deepEqual(log.filter(a => a.startsWith('room-')), ['room-out', 'room-block', 'room-unblock']);

            //  a report about Carl, made in the reading room, reaches its
            //  sysop's page: what for, not who reported
            const post = (path: string, fields: Record<string, string>) =>
                fetch(`http://127.0.0.1:${port}${path}`, {
                    method: 'POST',
                    headers: { Origin: 'https://hub.test', Cookie: 'hub_session=x', Host: 'hub.test' },
                    body: new URLSearchParams(fields),
                });
            as = Ana;
            world.go(Ana, 'the reading room');
            assert.equal((await post('/space/report', { person: `person:${Carl}`, note: 'Shouting in the reading room.' })).status, 200);
            const report = new Moderation(registry.db).reports()[0]!;
            assert.deepEqual([report.place, report.board], ['coolbbs.reading', 'coolbbs']);
            //  one about the sysop himself, in his rooms: the admins' alone
            world.enter(Ben);
            world.go(Ben, 'the reading room');
            assert.equal((await post('/space/report', { person: `person:${Ben}`, note: 'The sysop was rude.' })).status, 200);
            as = Ben;
            const reports = await (await fetch(`http://127.0.0.1:${port}/space/reports`, { headers: { Cookie: 'hub_session=x', Host: 'hub.test' } })).text();
            assert.match(reports, /Shouting in the reading room/);
            assert.match(reports, /in The Reading Room/);
            assert.equal(reports.includes('The sysop was rude'), false, "not about the sysop, to the sysop");
            assert.equal(reports.includes(Ana), false, 'who reported is not shown');
            const space = await (await fetch(`http://127.0.0.1:${port}/space`, { headers: { Cookie: 'hub_session=x', Host: 'hub.test' } })).text();
            assert.match(space, /href="\/space\/reports">Reports in coolbbs's rooms/, 'linked from the space page');
            as = Carl;
            assert.equal((await fetch(`http://127.0.0.1:${port}/space/reports`, { headers: { Cookie: 'hub_session=x', Host: 'hub.test' } })).status, 404);

            //  the hub's admin, anywhere: to the entryway, blocked, unblocked
            assert.equal((await post('/space/admin', { person: `person:${Ben}`, do: 'out' })).status, 403, 'not an admin');
            as = Ana;
            world.go(Carl, 'the reading room');
            assert.equal((await post('/space/admin', { person: `person:${Carl}`, do: 'out' })).status, 200);
            assert.equal(world.where.get(Carl)!.place, 'entry');
            assert.equal((await post('/space/admin', { person: `person:${Carl}`, do: 'block', for: '1h' })).status, 200);
            const moderation = new Moderation(registry.db);
            assert.ok(moderation.blockOf([Carl], 'space'));
            assert.equal((await post('/space/admin', { person: `person:${Carl}`, do: 'unblock' })).status, 200);
            assert.equal(moderation.blockOf([Carl], 'space'), null);
            assert.equal((await post('/space/admin', { person: `person:${Ana}`, do: 'block' })).status, 400, 'not yourself');

            //  the same, typed (H48): a sysop in his rooms kicks, bans,
            //  respawns and unbans there; never the hub's admin
            const typed = async (command: string, text: string) => {
                const r = await post('/space/moderate', { command, text });
                return { status: r.status, body: (await r.json()) as { said?: string; error?: string } };
            };
            as = Ben;
            world.go(Ben, 'the reading room');
            world.go(Carl, 'the reading room');
            assert.equal((await typed('respawn', '@carl.example')).status, 200);
            assert.equal(world.where.get(Carl)!.place, 'coolbbs.reading');
            assert.equal((await typed('kick', '@carl.example')).body.said, 'Sent out of your rooms.');
            assert.equal(world.where.get(Carl)!.place, 'entry');
            assert.equal((await typed('ban', '@carl.example 1h')).body.said, 'Kept out of your rooms.');
            assert.match(world.go(Carl, 'the reading room')!, /asked to keep out of coolbbs's rooms/);
            assert.equal((await typed('unban', '@carl.example')).body.said, 'Let back into your rooms.');
            assert.equal(world.go(Carl, 'the reading room'), null);
            world.go(Ana, 'the reading room');
            assert.match((await typed('kick', '@aaaa.example')).body.error!, /admins or moderators/);
            world.go(Carl, 'out');

            //  a room open only to those its board names (build_groups.md
            //  stage 3): its sysop and those named may; others not
            records.hall = { ...hall, enter: ['board:otherbbs'] };
            await boardPlaces.refresh();
            world.go(Carl, 'the reading room');
            assert.match(world.go(Carl, 'east')!, /The Hall is open only to those coolbbs names/);
            world.go(Ben, 'east');
            assert.equal(world.where.get(Ben)!.place, 'coolbbs.hall', 'its sysop');
        } finally {
            site.closeAllConnections();
            await new Promise(r => site.close(r));
        }
    });
});

describe('portals into text worlds (places stage 3)', () => {
    const Limits = { rooms: 12, title: 80, description: 1000, exits: 10 };
    const room = {
        title: 'The Arcade',
        door: { name: 'the arcade' },
        portals: [{ name: 'mud', title: 'The Old MUD', description: 'A text world from 1994.' }],
        spots: { 'portal:mud': [6, -4] },
    };

    it("reads a room's portals, and puts them on its walls", () => {
        const r = roomRecordOf('coolbbs', 'arcade', room, Limits)!;
        assert.deepEqual(r.portals, [{ name: 'mud', title: 'The Old MUD', description: 'A text world from 1994.' }]);
        const bad: unknown[] = [
            { ...room, portals: [{ name: 'mud' }] },
            { ...room, portals: [{ name: 'Bad!', title: 'x' }] },
            { ...room, portals: Array.from({ length: 6 }, (_, i) => ({ name: `p${i}`, title: 'x' })) },
            { ...room, portals: [room.portals[0], room.portals[0]] },
            { ...room, spots: { 'portal:other': [1, 1] } },
        ];
        for (const v of bad) {
            assert.equal(roomRecordOf('coolbbs', 'arcade', v, Limits), null, JSON.stringify(v));
        }
        const [place] = placesOf(roomsOf([r], 12), 'entry');
        assert.deepEqual(place!.portals, [{ name: 'mud', title: 'The Old MUD', description: 'A text world from 1994.', board: 'coolbbs' }]);
        //  laid out: where the record says, or in a spare spot
        const w = new World(setting('free'));
        w.later = (_ms, fn) => fn();
        w.setBoard('coolbbs', [place!], 'entry', 'the arcade');
        assert.deepEqual(w.layout('coolbbs.arcade')!.spots['portal:mud'], { x: 6, y: 0, z: -4 });
        //  someone may step up to it, and stands by it
        w.enter(Ana);
        w.go(Ana, 'the arcade');
        assert.equal(w.approach(Ana, 'portal:mud', new Set()), null);
        assert.equal(w.where.get(Ana)!.near, 'portal:mud');
        assert.equal(w.approach(Ana, 'portal:nowhere', new Set()), "That isn't here.");
    });
});

describe("a portal whose room names who may go in", () => {
    it("tells someone it keeps out so, with the board's front door if the portal says 'join'", async () => {
        const Carl = 'did:plc:carlcarlcarlcarlcarlcarl';
        const config = setting('free');
        const registry = new Registry(':memory:', config.registration);
        //  Ben is coolbbs's sysop; Carl no member of it
        registry.add('coolbbs', Ben, Board, { web: 8080, ws: 8810 });
        registry.proxyOpened('coolbbs', 'web', null);
        const profiles = new Profiles(registry.db);
        for (const did of [Ben, Carl]) {
            profiles.signedIn({ did, handle: `${did.slice(8, 12)}.example` });
        }
        const world = new World(config);
        world.later = (_ms, fn) => fn();
        const chat = {
            rooms: [] as string[], bind() {}, present: () => [], connected: () => [], sweep() {}, recent: () => [],
            roomsOf: () => [], relocate() {}, activeAt: () => null, connections: () => 0,
            setRooms() {}, holds: () => true,
        };
        const sessions: Record<string, string> = { ben: Ben, carl: Carl };
        const signin = {
            async start() { return ''; }, async finish() { throw new Error('unused'); }, createSession() { return ''; },
            session: (token: string) =>
                sessions[token] ? { did: sessions[token]!, handle: null, expiresAt: Date.now() + 60_000 } : null,
            endSession() {},
        };
        const terminal = (outsiders?: string) => ({
            ...reading,
            exits: [],
            enter: ['board:coolbbs'],
            portals: [{ name: 'mud', title: 'The Old MUD', ...(outsiders ? { outsiders } : {}) }],
        });
        const records: Record<string, unknown> = { reading: terminal('join') };
        const boardPlaces = new BoardPlaces({ config, list: () => registry.list(), at: fakeAt(records), linked: () => true });
        const site = createSite({ config, registry, signin: signin as never, chat: chat as never, world, boardPlaces, log: () => {} });
        await new Promise<void>(r => site.listen(0, '127.0.0.1', () => r()));
        const port = (site.address() as { port: number }).port;
        const go = async (who?: string) => {
            const res = await fetch(`http://127.0.0.1:${port}/signon/coolbbs?portal=mud`, {
                redirect: 'manual',
                headers: who ? { Cookie: `hub_session=${who}` } : {},
            });
            return { status: res.status, body: await res.text() };
        };
        try {
            await boardPlaces.refresh();
            assert.equal(world.place('coolbbs.reading')?.portals?.[0]?.outsiders, 'join');

            const carl = await go('carl');
            assert.equal(carl.status, 403);
            assert.match(carl.body, /The Reading Room is open only to members of coolbbs\./);
            assert.match(carl.body, /<a href="\/signon\/coolbbs">Go to coolbbs's front door<\/a>/);
            assert.equal((await go()).status, 403, 'nobody signed in');
            assert.equal((await go('ben')).status, 303, 'its sysop goes through');

            //  'refuse', or unset: told no, and no more
            records.reading = terminal('refuse');
            await boardPlaces.refresh();
            const refused = await go('carl');
            assert.equal(refused.status, 403);
            assert.doesNotMatch(refused.body, /front door/);
        } finally {
            site.closeAllConnections();
            await new Promise(r => site.close(r));
        }
    });
});
