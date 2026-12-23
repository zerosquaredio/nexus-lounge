import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BuildRights } from '../src/build_rights.ts';
import { Building } from '../src/building.ts';
import { makeConfig } from '../src/config.ts';
import { Drafts } from '../src/drafts.ts';
import type { GroupPerson, GroupSet } from '../src/groups.ts';
import { Registry } from '../src/registry.ts';
import { point } from '../src/space.ts';
import { LocalesDir, Strings } from '../src/strings.ts';
import { World } from '../src/world.ts';
import { WorldStore } from '../src/world_store.ts';
import { blockHit, blocksOf, openingsOf, openingWords, passable, piecesOf } from '../web/partition.js';

const Ana = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';

function inAny(p: GroupPerson, sets: readonly GroupSet[]): boolean {
    return sets.some(s => ('person' === s.kind && s.did === p.did) || ('builtin' === s.kind && 'signed-in' === s.group && !!p.did));
}

function made() {
    const config = makeConfig({
        space: {
            enabled: true,
            places: [
                { id: 'entry', title: 'The Entryway', exits: [{ name: 'north', to: 'hall', back: 'south' }] },
                { id: 'hall', title: 'The Hall', size: [10, 8], owners: [Ana] },
            ],
        },
    });
    const registry = new Registry(':memory:', config.registration);
    const store = new WorldStore(registry.db, () => Date.UTC(2026, 11, 23));
    const world = new World(store.configFor(config));
    world.later = (_ms, fn) => fn();
    const rights = new BuildRights({ store, config, inAny, isAdmin: () => false });
    const building = new Building({
        drafts: new Drafts(registry.db, () => Date.UTC(2026, 11, 23)),
        config,
        store,
        rights,
        world,
        strings: Strings.fromDir(LocalesDir),
        changed: () => {},
        tell: () => {},
        nameOf: () => '@ana',
        later: () => {},
        building: () => {},
    });
    return { building, world, store };
}

describe('partitions: the shape (web/partition.js)', () => {
    //  3 m long, 2.6 m high, facing north: its length east to west
    const wall = { at: { x: 0, z: 0 }, facing: 0, size: { x: 3, y: 2.6, z: 0.15 } };

    it('is whole where it has no openings, and cut where it has', () => {
        assert.deepEqual(piecesOf(wall), [{ from: -1.5, to: 1.5, low: 0, high: 2.6 }]);
        const door = { ...wall, openings: [{ at: 0.5, width: 1, height: 2.1, sill: 0 }] };
        assert.deepEqual(
            piecesOf(door).map(p => [p.from, p.to, p.low, p.high]),
            [
                [-1.5, 0, 0, 2.6],
                [1, 1.5, 0, 2.6],
                [0, 1, 2.1, 2.6],
            ],
            'either side whole, a lintel over it',
        );
        const window = { ...wall, openings: [{ at: 0, width: 1.2, height: 1.2, sill: 0.9 }] };
        const pieces = piecesOf(window).map(p => [p.from, p.to, p.low, p.high].map(n => Math.round(n * 100) / 100));
        assert.deepEqual(pieces[2], [-0.6, 0.6, 0, 0.9], 'its sill');
        assert.deepEqual(pieces[3], [-0.6, 0.6, 2.1, 2.6], 'over it');
    });

    it('keeps openings within it, and knows a doorway from a window', () => {
        const [o] = openingsOf({ ...wall, openings: [{ at: 9, width: 1, height: 9 }] });
        assert.deepEqual(o, { at: 1, width: 1, height: 2.6, sill: 0 }, 'at its end, no taller than it');
        assert.equal(passable({ at: 0, width: 1, height: 2.1, sill: 0 }), true);
        assert.equal(passable({ at: 0, width: 1, height: 1.2, sill: 0.9 }), false, 'a window');
        assert.equal(passable({ at: 0, width: 1, height: 1.2, sill: 0 }), false, 'too low to walk through');
        assert.equal(openingWords({ ...wall, openings: [{ at: -1, width: 1, height: 2.1 }, { at: 1, width: 1, height: 1, sill: 1 }] }), 'a doorway and a window');
        assert.equal(openingWords(wall), '');
    });

    it('stops one walking into it, but not through a doorway', () => {
        const solid = blocksOf(wall);
        //  from the north, walking south: stopped short of its face
        const t = blockHit(solid, { x: 0, z: -3 }, { x: 0, z: 1 });
        assert.ok(Math.abs(t - (3 - 0.075 - 0.3)) < 1e-9, `stopped at ${t}`);
        //  past its end, not stopped
        assert.equal(blockHit(solid, { x: 2, z: -3 }, { x: 0, z: 1 }), Infinity);
        //  turned to face east (its length north to south), met walking east
        const turned = blocksOf({ ...wall, facing: 90 });
        assert.ok(blockHit(turned, { x: -3, z: 0 }, { x: 1, z: 0 }) < 3);
        assert.equal(blockHit(turned, { x: 0, z: -3 }, { x: 0, z: -1 }), Infinity, 'walking away');
        //  a doorway in its middle: through it
        const door = blocksOf({ ...wall, openings: [{ at: 0, width: 1.2, height: 2.1, sill: 0 }] });
        assert.equal(blockHit(door, { x: 0, z: -3 }, { x: 0, z: 1 }), Infinity);
        assert.ok(blockHit(door, { x: 1.2, z: -3 }, { x: 0, z: 1 }) < 3, 'beside it, stopped');
        //  a window doesn't let one through
        const window = blocksOf({ ...wall, openings: [{ at: 0, width: 1.2, height: 1.2, sill: 0.9 }] });
        assert.ok(blockHit(window, { x: 0, z: -3 }, { x: 0, z: 1 }) < 3);
        //  one already against it may walk away
        assert.equal(blockHit(solid, { x: 0, z: -0.2 }, { x: 0, z: -1 }), Infinity);
    });
});

describe('partitions in a place', () => {
    it('are made, given doorways and windows, read in words, and stop walking', async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        const r = await building.edit(Ana, { op: 'make', kind: 'partition', title: 'screen', at: { x: 0, z: 0 }, facing: 0 });
        assert.deepEqual([r.ok, r.ids], [true, ['i1']]);
        //  a walk across it stops short; nothing in the way, it's left as is
        const stopped = world.unblocked('hall', point(0, -3), point(0, 3));
        assert.ok(Math.abs(stopped.z + 0.375) < 0.01, `stopped at ${stopped.z}`);
        assert.deepEqual(world.unblocked('hall', point(3, -3), point(3, 3)), point(3, 3));
        //  a doorway in it, by its words
        assert.equal(await building.say(Ana, '/doorway screen'), 'The screen now has a doorway.');
        assert.deepEqual(store.byId('i1')!.data.openings, [{ at: 0, width: 1, height: 2.1 }]);
        assert.deepEqual(world.unblocked('hall', point(0, -3), point(0, 3)), point(0, 3), 'through the doorway');
        assert.equal(await building.say(Ana, '/window screen at 1 wide 0.8'), 'The screen now has a doorway and a window.');
        const seen = building.entities().find(e => 'built:i1' === e.id)!;
        assert.equal(seen.openings?.length, 2);
        assert.match(seen.said, /, with a doorway and a window\.$/);
        //  in the builder's units, unless one is typed
        await building.say(Ana, '/openings screen none');
        await building.say(Ana, '/doorway screen at -3 wide 4 high 7', 'en-us', 'imperial');
        assert.deepEqual(store.byId('i1')!.data.openings, [{ at: -0.89, width: 1.22, height: 2.13 }], '3 ft along, but kept within its 3 m');
        await building.say(Ana, '/window screen at 1 m wide 80 cm sill 1m', 'en-us', 'imperial');
        assert.deepEqual((store.byId('i1')!.data.openings as unknown[])[1], { at: 1, width: 0.8, height: 1.2, sill: 1 });
        //  only a partition has them
        await building.edit(Ana, { op: 'make', kind: 'seat', title: 'stool', at: { x: 3, z: 2 }, facing: 0 });
        const refused = await building.edit(Ana, { op: 'facts', thing: 'i2', openings: [{ at: 0, width: 1, height: 2, sill: 0 }] });
        assert.deepEqual([refused.ok, refused.code], [false, 'build.facts.openings.only']);
        //  taken away
        assert.equal(await building.say(Ana, '/openings screen none'), 'The screen has no doorways or windows now.');
        assert.equal(store.byId('i1')!.data.openings, undefined);
        assert.ok(world.unblocked('hall', point(0, -3), point(0, 3)).z < 0, 'stopped again');
        //  moved out of the way, it no longer stops one there
        await building.edit(Ana, { op: 'move', thing: 'i1', at: { x: -3, z: 0 } });
        assert.deepEqual(world.unblocked('hall', point(0, -3), point(0, 3)), point(0, 3));
    });

    it('checks the openings an edit gives', async () => {
        const { building, world } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.edit(Ana, { op: 'make', kind: 'partition', title: 'screen', at: { x: 0, z: 0 }, facing: 0 });
        const bad = await building.edit(Ana, { op: 'facts', thing: 'i1', openings: [{ at: 'middle' }] } as never);
        assert.equal(bad.ok, false);
    });
});
