import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { makeConfig } from '../src/config.ts';
import { mobAskOf, mobRecordOf } from '../src/mobs.ts';
import { distance, layoutOf, point, spotBy, walkMs } from '../src/space.ts';
import { placesOf, World } from '../src/world.ts';

const Ana = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const Ben = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
const Cy = 'did:plc:cccccccccccccccccccccccc';

const Places = [
    {
        id: 'entry',
        title: 'The Entryway',
        exits: [
            { name: 'north', to: 'garden', back: 'south' },
            { name: 'the stairs', to: 'loft', back: 'down' },
        ],
    },
    { id: 'garden', title: 'The Garden', size: [40, 30] },
    { id: 'loft', title: 'The Loft', size: [10, 6], spots: { 'exit:down': [-4, 0] } },
];
const config = (space: Record<string, unknown> = {}) => makeConfig({ space: { enabled: true, places: Places, ...space } });

describe('a place laid out (Minecraft frame: the middle 0,0, x east, z south, metres)', () => {
    it('puts doors on the walls by their names, others in spare spots, boards round the middle', () => {
        const l = layoutOf({ x: 30, z: 20 }, ['north', 'south', 'east', 'the stairs'], ['beta', 'alpha', 'gamma']);
        assert.deepEqual(l.spots['exit:north'], point(0, -9));
        assert.deepEqual(l.spots['exit:south'], point(0, 9));
        assert.deepEqual(l.spots['exit:east'], point(12.75, 0));
        //  not a compass name: the first spare spot, north-west of north
        assert.deepEqual(l.spots['exit:the stairs'], point(-6, -9));
        //  three boards, by name: the first straight up (north)
        assert.deepEqual(l.spots['leaf:alpha'], point(0, -0.8 - 6.9));
        assert.ok(l.spots['leaf:beta']!.x > 0 && l.spots['leaf:gamma']!.x < 0);
    });

    it("takes the admin's spots, kept inside the walls", () => {
        const l = layoutOf({ x: 10, z: 6 }, ['down'], ['cool'], { 'exit:down': point(-4, 0), 'leaf:cool': point(99, 99) });
        assert.deepEqual(l.spots['exit:down'], point(-4, 0));
        assert.deepEqual(l.spots['leaf:cool'], point(4.5, 2.5));
    });

    it('reads sizes and spots from the settings, and refuses what it could not use', () => {
        const places = placesOf(config());
        assert.deepEqual(places[0]!.size, { x: 30, z: 20 }, 'the default');
        assert.deepEqual(places[1]!.size, { x: 40, z: 30 });
        assert.deepEqual(places[2]!.spots, { 'exit:down': point(-4, 0) });
        const bad: [unknown, RegExp][] = [
            [[{ id: 'a', title: 'A', size: [2, 10] }], /size/],
            [[{ id: 'a', title: 'A', size: '10x10' }], /size/],
            [[{ id: 'a', title: 'A', spots: { 'exit:north': [0, 0] } }], /isn't one of its exits/],
            [[{ id: 'a', title: 'A', spots: { fountain: [0, 0] } }], /spots/],
            [[{ id: 'a', title: 'A', spots: { 'leaf:cool': [0] } }], /spots/],
        ];
        for (const [places, why] of bad) {
            assert.throws(() => makeConfig({ space: { enabled: true, places } }), why, JSON.stringify(places));
        }
        assert.throws(() => config({ walkSpeed: 0 }), /walkSpeed/);
        assert.throws(() => config({ maxSpeed: 'fast' }), /maxSpeed/);
    });

    it('picks a free spot by something, a step towards the middle, never on top of anyone', () => {
        const size = { x: 30, z: 20 };
        const door = point(0, -9);
        const first = spotBy(size, door, []);
        assert.deepEqual(first, point(0, -7.8));
        const second = spotBy(size, door, [first]);
        const third = spotBy(size, door, [first, second]);
        for (const [a, b] of [[first, second], [first, third], [second, third]] as const) {
            assert.ok(distance(a, b) >= 0.8, `${JSON.stringify(a)} ${JSON.stringify(b)}`);
        }
        assert.ok(distance(second, door) < 2.1 && distance(third, door) < 2.1, 'still by the door');
        //  in a corner, still inside the walls
        const corner = spotBy({ x: 4, z: 4 }, point(1.9, 1.9), []);
        assert.ok(Math.abs(corner.x) <= 1.5 && Math.abs(corner.z) <= 1.5);
        //  by a board: in front of it, along it
        const board = point(0, -7);
        assert.deepEqual(spotBy(size, board, [], true), point(0, -5.4));
        assert.deepEqual(spotBy(size, board, [point(0, -5.4)], true), point(1.1, -5.4));
        assert.equal(walkMs(point(0, 0), point(3, 4), 2.5), 2000);
        assert.equal(walkMs(null, point(3, 4), 2.5), 0);
    });
});

describe('where people stand, exactly', () => {
    function world(space: Record<string, unknown> = {}) {
        const w = new World(config(space), () => Date.UTC(2026, 11, 1, 12));
        w.boardsIn = place => ('entry' === place ? ['coolbbs'] : []);
        return w;
    }

    it('walks them up to what they step up to, at the hub’s walking speed, from where they were', () => {
        const w = world({ walkSpeed: 2 });
        const start = w.enter(Ana);
        assert.deepEqual(start.at, point(0, 2.2));
        assert.equal(w.approach(Ana, 'exit:north', new Set()), null);
        const there = w.where.get(Ana)!;
        assert.deepEqual(there.at, point(0, -7.8));
        assert.deepEqual(there.from, start.at);
        assert.equal(there.speed, 2);
        //  by the board: in front of it
        w.approach(Ana, 'leaf:coolbbs', new Set(['leaf:coolbbs']));
        const board = w.layout('entry')!.spots['leaf:coolbbs']!;
        assert.deepEqual(w.where.get(Ana)!.at, point(board.x, board.z + 1.6));
    });

    it('puts two people by the same thing side by side, and someone by a person beside them', () => {
        const w = world();
        for (const did of [Ana, Ben, Cy]) {
            w.enter(did);
        }
        const all = new Set([`person:${Ana}`, `person:${Ben}`, `person:${Cy}`]);
        w.approach(Ana, 'exit:north', all);
        w.approach(Ben, 'exit:north', all);
        w.approach(Cy, `person:${Ana}`, all);
        const [a, b, c] = [Ana, Ben, Cy].map(d => w.where.get(d)!.at);
        assert.ok(distance(a!, b!) >= 0.8);
        assert.ok(distance(c!, a!) >= 0.8 && distance(c!, a!) <= 2.1, 'beside Ana');
        assert.ok(distance(c!, b!) >= 0.8);
    });

    it('arrives by a door a step inside it, and stands still when what it was by goes', () => {
        const w = world();
        w.enter(Ana);
        w.enter(Ben);
        w.go(Ana, 'the stairs');
        //  the admin put the loft's way down on its west wall
        const loft = w.where.get(Ana)!;
        assert.equal(loft.near, 'exit:down');
        assert.deepEqual(loft.at, point(-2.8, 0));
        assert.equal(loft.from, null);
        w.go(Ana, 'down');
        w.approach(Ben, `person:${Ana}`, new Set([`person:${Ana}`]));
        const by = w.where.get(Ben)!.at;
        w.go(Ana, 'north');
        assert.equal(w.where.get(Ben)!.near, null);
        assert.deepEqual(w.where.get(Ben)!.at, by, "didn't move");
    });
});

describe("a mob's speed", () => {
    const mob = { home: 'garden', short: 'A dog.' };
    it('reads walking and running speeds, or takes a small robot’s', () => {
        assert.deepEqual(mobRecordOf(mob, 'did:plc:x')?.speed, { walk: 1.4, run: 4 });
        assert.deepEqual(mobRecordOf({ ...mob, speed: { walk: 2, run: 8 } }, 'did:plc:x')?.speed, { walk: 2, run: 8 });
        assert.deepEqual(mobRecordOf({ ...mob, speed: { walk: 6 } }, 'did:plc:x')?.speed, { walk: 6, run: 6 });
        for (const speed of [{ walk: 0 }, { walk: 'fast' }, { walk: 3, run: 2 }, 5]) {
            assert.equal(mobRecordOf({ ...mob, speed }, 'did:plc:x'), null, JSON.stringify(speed));
        }
        assert.deepEqual(mobAskOf({ approach: 'exit:north', pace: 'run' }), { approach: 'exit:north', pace: 'run' });
        assert.deepEqual(mobAskOf({ approach: 'exit:north', pace: 'warp' }), { approach: 'exit:north', pace: 'walk' });
    });
});
