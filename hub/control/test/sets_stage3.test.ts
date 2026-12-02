import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { objectRecordOf } from '../src/board_objects.ts';
import { roomRecordOf } from '../src/board_places.ts';
import { makeConfig } from '../src/config.ts';
import { recordSets, settingSets } from '../src/groups.ts';
import { Live } from '../src/live.ts';
import { Mobs } from '../src/mobs.ts';
import { World } from '../src/world.ts';

//  Sets of people in more permissions (build_groups.md stage 3)
const Board = `did:plc:${'b'.repeat(24)}`;
const Other = `did:plc:${'c'.repeat(24)}`;
const Ana = `did:plc:${'d'.repeat(24)}`;
const own = `list:at://${Board}/app.bsky.graph.list/3kfriends`;
const theirs = `list:at://${Other}/app.bsky.graph.list/3kfriends`;

describe('sets a record or a setting names', () => {
    it("takes a record's sets: no handles, and only its own account's lists", () => {
        assert.deepEqual(recordSets([Ana, 'board:coolbbs', own], Board), [Ana, 'board:coolbbs', own]);
        assert.equal(recordSets([theirs], Board), null);
        assert.equal(recordSets(['@ana.example.com'], Board), null);
        assert.equal(recordSets(['nonsense'], Board), null);
        assert.equal(recordSets(Array(11).fill(Ana), Board), null);
        assert.equal(recordSets('board:coolbbs', Board), null);
        //  the admin may name anyone's list; still no handles
        assert.deepEqual(settingSets([theirs], 'x'), [theirs]);
        assert.throws(() => settingSets(['@ana.example.com'], 'x'), /by their DID/);
    });
});

describe("a place's visiting mobs, by sets", () => {
    it('takes a mob whose keeper is in a set it names', () => {
        const config = makeConfig({
            space: {
                enabled: true,
                places: [
                    { id: 'entry', title: 'The Entryway', exits: [{ name: 'north', to: 'garden', back: 'south' }] },
                    { id: 'garden', title: 'The Garden', mobs: { visitors: ['board:coolbbs/sysop'], max: 3 } },
                ],
            },
        });
        const world = new World(config);
        assert.deepEqual(world.place('garden')!.mobs.visitors, ['board:coolbbs/sysop']);
        const dog = { bbs: 'coolbbs', mob: { home: 'entry', roams: 'any', short: 'A dog.', long: '', handlers: [] } } as never;
        let inSet = true;
        const mobs = new Mobs({
            config,
            world,
            objects: () => [dog],
            labelOf: () => null,
            things: () => [],
            keeperOf: () => Ana,
            inSets: (did, sets) => inSet && did === Ana && sets.includes('board:coolbbs/sysop'),
        });
        assert.equal(mobs.takes(world.place('garden')!, dog), null);
        inSet = false;
        assert.match(mobs.takes(world.place('garden')!, dog)!, /doesn't take/);
        assert.throws(
            () => makeConfig({ space: { enabled: true, places: [{ id: 'x', title: 'X', mobs: { visitors: ['@a.example.com'] } }] } }) && new World(makeConfig({ space: { enabled: true, places: [{ id: 'x', title: 'X', mobs: { visitors: ['@a.example.com'] } }] } })),
            /by their DID/
        );
    });
});

describe("the hub's own mobs (build_mobs.md stage 2)", () => {
    it("count as the hub's own, where a place takes its own", () => {
        const config = makeConfig({
            space: { enabled: true, places: [{ id: 'entry', title: 'The Entryway', exits: [{ name: 'up', to: 'loft', back: 'down' }] }, { id: 'loft', title: 'The Loft', mobs: { visitors: 'own', max: 2 } }] },
        });
        const world = new World(config);
        const cat = { bbs: 'hub', mob: { home: 'entry', roams: 'any', short: 'A cat.', long: '', handlers: [] } } as never;
        const dog = { bbs: 'coolbbs', mob: { home: 'entry', roams: 'any', short: 'A dog.', long: '', handlers: [] } } as never;
        const mobs = new Mobs({ config, world, objects: () => [cat, dog], labelOf: () => null, things: () => [], keeperOf: () => null });
        assert.equal(mobs.takes(world.place('loft')!, cat), null);
        assert.match(mobs.takes(world.place('loft')!, dog)!, /doesn't take/);
    });
});

describe("a board's room, open to those it names", () => {
    it('reads who may go in, its own lists alone', () => {
        const limits = { rooms: 12, title: 80, description: 1000, exits: 10 };
        const room = { title: 'The Club', door: { name: 'the club' }, enter: ['board:coolbbs', own] };
        assert.deepEqual(roomRecordOf('coolbbs', 'club', room, limits, Board)!.enter, ['board:coolbbs', own]);
        assert.equal(roomRecordOf('coolbbs', 'club', { ...room, enter: [theirs] }, limits, Board), null);
        assert.equal(roomRecordOf('coolbbs', 'club', { title: 'Open' }, limits, Board)!.enter, undefined);
    });
});

describe("an object's actions, for those its record names", () => {
    const record = (more: object) => ({
        title: 'The pond',
        program: { sha256: 'a'.repeat(64), uri: `at://${Board}/nexus.cyberspace.dev.asset.item/${'a'.repeat(64)}` },
        ...more,
    });

    it('reads who may use each action, and checks it', () => {
        const r = objectRecordOf(record({ who: { cast: ['board:coolbbs', own] } }), 'nexus.cyberspace.dev', 60, Board)!;
        assert.deepEqual(r.who, { cast: ['board:coolbbs', own] });
        assert.equal(objectRecordOf(record({ who: { cast: [theirs] } }), 'nexus.cyberspace.dev', 60, Board), null);
        assert.equal(objectRecordOf(record({ who: { 'Bad Name': [Ana] } }), 'nexus.cyberspace.dev', 60, Board), null);
        assert.equal(objectRecordOf(record({ who: [Ana] }), 'nexus.cyberspace.dev', 60, Board), null);
        //  the check: the hub's answer for those the record names
        let listed = false;
        const live = { sources: { registry: { get: () => null }, mayListed: () => listed } };
        const object = { title: 'The pond', owner: 'leaf:coolbbs', id: 'object:x' } as never;
        const check = (Live.prototype.mayUse as (...a: unknown[]) => string | null).bind(live);
        assert.match(check(Ana, object, 'listed', 'cast')!, /Only those The pond's owner names/);
        listed = true;
        assert.equal(check(Ana, object, 'listed', 'cast'), null);
    });
});
