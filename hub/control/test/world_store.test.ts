import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { BoardPlaces } from '../src/board_places.ts';
import { makeConfig } from '../src/config.ts';
import { Registry } from '../src/registry.ts';
import { placesOf } from '../src/world.ts';
import { FoldMs, foldNote, KeepVersions, storeDoors, WorldStore } from '../src/world_store.ts';

const Places = [
    { id: 'entry', title: 'The Entryway', exits: [{ name: 'north', to: 'garden', back: 'south' }] },
    { id: 'garden', title: 'The Garden' },
];
const config = (places: unknown[] | null = Places) => makeConfig({ space: { enabled: true, ...(places ? { places } : {}) } });

function made(now = () => Date.UTC(2026, 11, 10)) {
    const registry = new Registry(':memory:', config().registration);
    return { registry, store: new WorldStore(registry.db, now) };
}

describe('the world store: places', () => {
    it("takes hub.json's places the first time, then is what the world is made from", () => {
        const { store } = made();
        const logs: string[] = [];
        const first = store.configFor(config(), l => logs.push(l));
        assert.deepEqual(placesOf(first).map(p => p.id), ['entry', 'garden']);
        assert.match(logs[0]!, /2 places imported from hub\.json/);
        assert.deepEqual(store.history('entry').map(v => [v.version, v.by, v.note]), [[1, 'hub.json', 'imported from hub.json']]);

        //  later, the store's places are used, whatever hub.json says, and it says so
        logs.length = 0;
        const later = store.configFor(config([{ id: 'other', title: 'Other' }]), l => logs.push(l));
        assert.deepEqual(placesOf(later).map(p => p.id), ['entry', 'garden']);
        assert.match(logs[0]!, /isn't what the world store holds/);
        //  and hub.json without places says nothing
        logs.length = 0;
        store.configFor(config(null), l => logs.push(l));
        assert.deepEqual(logs, []);
    });

    it('without places anywhere, the world keeps its one lounge and the store stays empty', () => {
        const { store } = made();
        assert.deepEqual(placesOf(store.configFor(config(null))).map(p => p.id), ['lounge']);
        assert.equal(store.hasPlaces(), false);
        assert.equal(store.entryId(), 'lounge');
    });

    it('imports checked as hub.json was, each change a version; nothing written when refused', () => {
        const { store } = made();
        store.importPlaces(config(), Places, 'hub.json');
        assert.throws(() => store.importPlaces(config(), [{ id: 'Bad Id', title: 'x' }], 'hubctl'), /id/);
        assert.throws(() => store.importPlaces(config(), [...Places, { id: 'island', title: 'Island' }], 'hubctl'), /can't be reached/);
        assert.deepEqual(store.rawPlaces(), Places);

        const next = [
            { ...Places[0], description: 'A wide hall.' },
            { id: 'lane', title: 'A Lane' },
        ];
        (next[0] as { exits: unknown[] }).exits = [{ name: 'north', to: 'lane', back: 'south' }];
        const done = store.importPlaces(config(), next, 'hubctl', 'imported from places.json');
        assert.deepEqual(done, { changed: ['entry'], added: ['lane'], removed: ['garden'] });
        assert.deepEqual(store.rawPlaces(), next);
        assert.deepEqual(store.history('garden').map(v => v.version), [2, 1]);
        assert.deepEqual(store.history('entry')[0], {
            place: 'entry',
            version: 2,
            at: '2026-12-10T00:00:00.000Z',
            by: 'hubctl',
            note: 'imported from places.json',
        });
        //  importing the same again changes nothing, and keeps no version
        assert.deepEqual(store.importPlaces(config(), next, 'hubctl'), { changed: [], added: [], removed: [] });
        assert.equal(store.history('entry').length, 2);
    });

    it(`keeps the last ${KeepVersions} versions of a place`, () => {
        const { store } = made();
        for (let i = 0; i < KeepVersions + 5; i++) {
            store.importPlaces(config(), [{ ...Places[0], description: `Version ${i}` }, Places[1]], 'hubctl');
        }
        const versions = store.history('entry').map(v => v.version);
        assert.equal(versions.length, KeepVersions);
        assert.equal(versions[0], KeepVersions + 5);
    });

    it("keeps a run of one person's edits as one version, numbered on, and only theirs and only close together", () => {
        let now = Date.UTC(2026, 11, 10);
        const { store } = made(() => now);
        store.importPlaces(config(), Places, 'hub.json');
        const Ana = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
        const Ben = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
        const before = store.versionOf('garden');
        const a = store.add('kind:seat', 'garden', { kind: 'seat', title: 'stool' }, Ana, 'made stool (seat)');
        for (let i = 0; i < 30; i++) {
            now += 10_000;
            store.update(a.id, 'garden', { ...a.data, facing: i }, Ana, 'turned stool');
        }
        const run = store.history('garden');
        assert.equal(run[0]!.note, 'made stool (seat) (and 30 more)');
        assert.equal(run[0]!.version, before + 31, 'numbered on: a change is seen');
        assert.equal(run.filter(v => v.by === Ana).length, 1, 'one version for the whole run');
        //  someone else's edit starts a version of its own, and so does a pause
        store.update(a.id, 'garden', { ...a.data, facing: 90 }, Ben, 'turned stool');
        store.update(a.id, 'garden', { ...a.data, facing: 45 }, Ana, 'turned stool');
        now += FoldMs;
        store.update(a.id, 'garden', { ...a.data, facing: 0 }, Ana, 'moved stool');
        assert.deepEqual(store.history('garden').slice(0, 4).map(v => [v.by, v.note]), [
            [Ana, 'moved stool'],
            [Ana, 'turned stool'],
            [Ben, 'turned stool'],
            [Ana, 'made stool (seat) (and 30 more)'],
        ]);
        //  the hub's own changes and publishing never fold
        store.update(a.id, 'garden', { ...a.data, facing: 10 }, Ana, 'published a draft');
        assert.equal(store.history('garden')[0]!.note, 'published a draft');
        assert.equal(foldNote('x (and 2 more)'), 'x (and 3 more)');
    });
});

describe('the world store: instances', () => {
    it('gives each thing an id of its own that is never used again, and keeps a version when one moves', () => {
        const { store } = made();
        store.importPlaces(config(), Places, 'hub.json');
        const cat = store.ensure('object:did:plc:a/cat', 'at://did:plc:a/nexus.cyberspace.world.object/cat', 'entry', { kind: 'mob' }, 'hub');
        assert.equal(cat.id, 'i1');
        const versions = store.history('entry').length;
        //  the same again: nothing changes, no version
        assert.equal(store.ensure(cat.key!, cat.type, 'entry', { kind: 'mob' }, 'hub').id, 'i1');
        assert.equal(store.history('entry').length, versions);
        //  moved: a version of each place it touched, the same id
        const moved = store.ensure(cat.key!, cat.type, 'garden', { kind: 'mob' }, 'admin');
        assert.equal(moved.id, 'i1');
        assert.equal(store.history('entry')[0]!.note, 'object:did:plc:a/cat moved to garden');
        assert.equal(store.history('garden')[0]!.note, 'object:did:plc:a/cat moved here');
        assert.deepEqual(store.instances('garden').map(i => i.id), ['i1']);
        //  taken away, and a new one doesn't get its id
        assert.equal(store.remove(cat.key!, 'hub'), true);
        assert.equal(store.byId('i1'), null);
        assert.equal(store.ensure('object:did:plc:a/dog', 'at://x', 'entry', { kind: 'mob' }, 'hub').id, 'i2');
        assert.equal(store.remove('object:nothing', 'hub'), false);
    });

    it('puts a place back as a version had it: its own data, and what stood in it', () => {
        const { store } = made();
        store.importPlaces(config(), Places, 'hub.json');
        store.ensure('door:test2', 'board:test2', 'entry', { kind: 'door' }, 'hub');
        const good = store.history('entry')[0]!.version;
        store.importPlaces(config(), [{ ...Places[0], title: 'The Hall' }, Places[1]], 'hubctl');
        store.ensure('door:test2', 'board:test2', 'garden', { kind: 'door' }, 'admin');
        store.ensure('object:did:plc:a/lamp', 'at://lamp', 'entry', { kind: 'object' }, 'hub');

        assert.equal(store.revert(config(), 'entry', good, 'hubctl'), null);
        assert.equal((store.rawPlaces()[0] as { title: string }).title, 'The Entryway');
        //  the door is back; the lamp, placed since, is gone
        assert.equal(store.byKey('door:test2')!.place, 'entry');
        assert.equal(store.byKey('object:did:plc:a/lamp'), null);
        assert.equal(store.history('entry')[0]!.note, `back to version ${good}`);
        assert.match(store.revert(config(), 'entry', 99, 'hubctl')!, /no version 99/);
    });
});

describe("the world store: boards' doors", () => {
    it('keeps each door as an instance, back to the entryway when set to none, and none in a place gone', () => {
        const { store } = made();
        store.importPlaces(config(), Places, 'hub.json');
        const doors = storeDoors(store);
        assert.equal(doors.get('test2'), null);
        doors.set('test2', 'garden');
        assert.equal(doors.get('test2'), 'garden');
        assert.equal(store.byKey('door:test2')!.type, 'board:test2');
        doors.set('test2', null);
        assert.equal(doors.get('test2'), 'entry');
        doors.set('test2', 'nowhere');
        assert.equal(doors.get('test2'), null);
    });

    it("moves doors that board-places.json kept into the store, once", () => {
        const { registry, store } = made();
        store.importPlaces(config(), Places, 'hub.json');
        const dir = mkdtempSync(join(tmpdir(), 'world-store-'));
        try {
            const file = join(dir, 'board-places.json');
            writeFileSync(file, JSON.stringify({ rooms: {}, status: {}, doors: { test2: 'garden' }, blocks: {} }));
            const logs: string[] = [];
            const places = new BoardPlaces({
                config: config(),
                list: () => registry.list(),
                at: null,
                linked: () => true,
                file,
                log: l => logs.push(l),
                doors: storeDoors(store),
            });
            assert.equal(places.doorOf('test2'), 'garden');
            assert.deepEqual((JSON.parse(readFileSync(file, 'utf8')) as { doors: object }).doors, {});
            assert.match(logs.join('\n'), /1 doors moved into the world store/);
            places.setDoor('test2', null);
            assert.equal(places.doorOf('test2'), 'entry');
            assert.deepEqual(
                store.history('garden').map(v => v.note),
                ['door:test2 moved to entry', 'door:test2 placed', 'added']
            );
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});
