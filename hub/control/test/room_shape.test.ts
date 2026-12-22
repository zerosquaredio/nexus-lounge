//  Room shapes (web/room_shape.js; hub_development_plan.md, "Room
//  shapes"): a rectangle as ever, an octagon and a round place, their walls
//  by compass names; and the hub keeping to them

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Outline, outlineOf, turnOf } from '../web/room_shape.js';
import { DefaultPhysics, flight } from '../src/physics.ts';
import { inside, layoutOf } from '../src/space.ts';
import { featuresOf, placeByRule } from '../src/placement.ts';

const near = (a: number, b: number, by = 0.001) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);

describe('a room shape', () => {
    it('is a rectangle as places have always been: four walls, at along x or z from the middle', () => {
        const o = new Outline('rectangle', 30, 20);
        assert.deepEqual(o.walls, ['north', 'east', 'south', 'west']);
        assert.equal(o.halfOf('north'), 15);
        assert.equal(o.halfOf('east'), 10);
        for (const [wall, at, x, z, turn] of [
            ['north', 2, 2, -10, 0],
            ['south', 2, 2, 10, Math.PI],
            ['east', 3, 15, 3, -Math.PI / 2],
            ['west', 3, -15, 3, Math.PI / 2],
        ] as const) {
            const s = o.spot(wall, at);
            near(s.x, x);
            near(s.z, z);
            near(s.turn, turn);
        }
        assert.deepEqual(o.inside({ x: 40, z: -40 }, 0.5), { x: 14.5, z: -9.5 });
        assert.equal(o.has('northeast'), false);
    });

    it('is an octagon with eight walls, its corners cut at 45 degrees, regular when square', () => {
        const o = new Outline('octagon', 10, 10);
        assert.deepEqual(o.walls, ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest']);
        //  a regular octagon: every wall the same length
        const side = 10 / (1 + Math.SQRT2);
        for (const w of o.walls) {
            near(o.lengthOf(w), side);
        }
        //  the northeast wall faces northeast, its middle out along that way
        const ne = o.spot('northeast', 0);
        near(ne.n.x, Math.SQRT1_2);
        near(ne.n.z, -Math.SQRT1_2);
        near(Math.hypot(ne.x, ne.z), 5);
        //  at grows towards the east on it too
        assert.ok(o.spot('northeast', 1).x > ne.x);
        //  the old corner is outside; kept in, it comes to the cut wall
        assert.equal(o.contains({ x: 4.9, z: -4.9 }), false);
        const q = o.inside({ x: 5, z: -5 });
        near(q.x - q.z, 5 * Math.SQRT2 * Math.SQRT2 - (10 / (2 + Math.SQRT2)) * 1, 0.01);
        assert.ok(o.contains(q));
        //  a long one: the same cut, from the shorter side
        const long = new Outline('octagon', 20, 10);
        near(long.lengthOf('northeast'), long.lengthOf('southwest'));
        assert.ok(long.lengthOf('north') > long.lengthOf('east'));
    });

    it('is round: a circle (or an oval) in four arcs named as a rectangle has, or eight as an octagon has', () => {
        const four = new Outline('round', 10, 10);
        assert.deepEqual(four.walls, ['north', 'east', 'south', 'west']);
        near(four.lengthOf('north'), (2 * Math.PI * 5) / 4, 0.02);
        near(four.spot('west', 0).x, -5);
        near(four.spot('west', 0).z, 0);
        assert.equal(four.has('northeast'), false);
        const o = new Outline('round8', 10, 10);
        assert.equal(o.walls.length, 8);
        //  every corner on the circle, and the whole as long as it is, near enough
        for (const p of o.points) {
            near(Math.hypot(p.x, p.z), 5);
        }
        const all = o.walls.reduce((s, w) => s + o.lengthOf(w), 0);
        near(all, 2 * Math.PI * 5, 0.05);
        //  each arc's middle on its bearing
        const n = o.spot('north', 0);
        near(n.x, 0);
        near(n.z, -5);
        const e = o.spot('east', 0);
        near(e.x, 5);
        near(e.z, 0);
        near(turnOf(e.n), -Math.PI / 2, 0.01);
        //  kept within the circle
        const q = o.inside({ x: 10, z: 10 }, 0.5);
        assert.ok(Math.hypot(q.x, q.z) <= 4.5 + 1e-6);
        //  an oval when not square
        const oval = new Outline('round8', 20, 10);
        near(oval.spot('east', 0).x, 10);
        near(oval.spot('north', 0).z, -5);
    });

    it('finds the nearest wall, where along it, and a line across within it', () => {
        const o = new Outline('octagon', 10, 10);
        const w = o.nearest({ x: 3.6, z: -3.6 });
        assert.equal(w.wall, 'northeast');
        near(w.at, 0, 0.01);
        const s = o.spot('east', 0.5);
        assert.equal(o.nearest(s).wall, 'east');
        near(o.nearest(s).at, 0.5);
        //  only the wall asked for
        assert.equal(o.nearest({ x: 0, z: 0 }, 'west').wall, 'west');
        //  the middle line north to south crosses wall to wall
        const c = o.chord({ x: 0, z: -9 }, { x: 0, z: 9 })!;
        near(c[0].z, -5);
        near(c[1].z, 5);
        //  one near the side is shorter, cut by the corners
        const d = o.chord({ x: 4.5, z: -9 }, { x: 4.5, z: 9 })!;
        assert.ok(d[1].z - d[0].z < 10);
        assert.equal(o.chord({ x: 6, z: -9 }, { x: 6, z: 9 }), null);
    });

    it('is kept by its size, one outline to each', () => {
        assert.equal(outlineOf({ x: 10, z: 10, shape: 'octagon' }), outlineOf({ x: 10, z: 10, shape: 'octagon' }));
        assert.equal(outlineOf({ x: 10, z: 10 }).shape, 'rectangle');
    });
});

describe('the hub in a place of a shape', () => {
    it('keeps one within an octagon and a round place, and a rectangle as it did', () => {
        assert.deepEqual(inside({ x: 30, z: 20 }, { x: 99, y: 0, z: -99 }), { x: 14.5, y: 0, z: -9.5 });
        const p = inside({ x: 10, z: 10, shape: 'round' }, { x: 9, y: 0, z: 9 });
        assert.ok(Math.hypot(p.x, p.z) <= 4.51);
        const q = inside({ x: 10, z: 10, shape: 'octagon' }, { x: 9, y: 0, z: -9 });
        assert.ok(outlineOf({ x: 10, z: 10, shape: 'octagon' }).contains(q, 0.49));
    });

    it("puts a door named for a corner by an octagon's cut wall, inside it", () => {
        const l = layoutOf({ x: 10, z: 10, shape: 'octagon' }, ['northeast', 'north'], []);
        const o = outlineOf({ x: 10, z: 10, shape: 'octagon' });
        const ne = l.spots['exit:northeast']!;
        assert.ok(o.contains(ne, 0.49));
        assert.equal(o.nearest(ne).wall, 'northeast');
        //  a rectangle's as ever
        assert.deepEqual(layoutOf({ x: 30, z: 20 }, ['northeast'], []).spots['exit:northeast'], { x: 12, y: 0, z: -8 });
    });

    it('stops a throw at a cut wall, sliding it off as off any wall', () => {
        const box = { hx: 5, hz: 5, height: 10, shape: 'octagon' as const };
        const f = flight({ ...DefaultPhysics, mode: 'weightless', damping: 0.2 }, box, { x: 0, y: 1, z: 0 }, { x: 4, y: 0, z: -4 });
        assert.ok(outlineOf({ x: 10, z: 10, shape: 'octagon' }).contains(f.rest, -0.002), 'at rest within');
        near(Math.hypot(f.rest.x, f.rest.z), 5, 0.01);
        //  under gravity, against the round wall it falls straight down
        const g = flight({ ...DefaultPhysics, bounces: 0 }, { hx: 5, hz: 5, height: 10, shape: 'round' }, { x: 0, y: 2, z: 0 }, { x: 20, y: 0, z: 0 });
        assert.ok(Math.hypot(g.rest.x, g.rest.z) <= 5.01);
        near(g.rest.x, 5, 0.02);
    });

    it("names an octagon's eight walls as features, and hangs a sign facing in from a cut wall", () => {
        const size = { x: 10, z: 10, shape: 'octagon' as const };
        const fs = featuresOf(size, {});
        const walls = fs.filter(f => 'wall' === f.kind).map(f => f.name);
        assert.equal(walls.length, 8);
        assert.ok(walls.includes('the northeast wall'));
        const ne = fs.find(f => 'the northeast wall' === f.name)!;
        const sign = placeByRule('sign', size, ne, []);
        //  facing southwest, into the room
        assert.equal(sign.facing, 225);
        assert.equal(outlineOf(size).nearest(sign.at).wall, 'northeast');
        //  a rectangle's sign as ever: on the north wall, facing south
        const rect = featuresOf({ x: 30, z: 20 }, {});
        const n = placeByRule('sign', { x: 30, z: 20 }, rect.find(f => 'the north wall' === f.name)!, []);
        assert.deepEqual([n.at.x, n.at.z, n.facing], [0, -9.95, 180]);
    });
});

describe('a place of a shape in the settings', () => {
    it('takes a shape, and gates on the walls it has', async () => {
        const { makeConfig } = await import('../src/config.ts');
        const { placesOf, gateCentre } = await import('../src/world.ts');
        const Hall = {
            id: 'hall',
            title: 'The Hall',
            size: [12, 12],
            shape: 'octagon',
            gates: [{ name: 'arch', title: 'an arch', wall: 'northeast', at: 0, to: { place: 'dome', gate: 'arch' } }],
        };
        const Dome = { id: 'dome', title: 'The Dome', size: [16, 16], shape: 'round8', gates: [{ name: 'arch', title: 'an arch', wall: 'southwest', at: 0, to: { place: 'hall', gate: 'arch' } }] };
        const places = placesOf(makeConfig({ space: { enabled: true, places: [Hall, Dome] } }));
        assert.equal(places[0]!.size.shape, 'octagon');
        assert.equal(places[1]!.size.shape, 'round8');
        const c = gateCentre(places[0]!.size, places[0]!.gates![0]!);
        near(Math.hypot(c.x, c.z), 6, 0.01);
        assert.ok(c.x > 0 && c.z < 0);
        const bad = (ps: unknown[], why: RegExp) => assert.throws(() => makeConfig({ space: { enabled: true, places: ps } }), why);
        bad([{ ...Hall, shape: 'star' }, Dome], /shape is rectangle, octagon, round/);
        bad([{ ...Hall, shape: undefined }, Dome], /north, east, south or west/);
        //  round with four walls has no southwest
        bad([Hall, { ...Dome, shape: 'round' }], /north, east, south or west/);
        //  a round place's arc is short: a wide gate doesn't fit on it
        bad([Hall, { ...Dome, gates: [{ ...Dome.gates[0], width: 8 }] }], /on the wall/);
    });
});

describe('a sphere', () => {
    it('is a ball round its middle on the floor\'s level: weightless, no floor; under gravity, a glass one', async () => {
        const { makeConfig } = await import('../src/config.ts');
        const { World, placesOf } = await import('../src/world.ts');
        const Ball = { id: 'ball', title: 'The Ball', size: [20, 20], shape: 'sphere', physics: { mode: 'weightless' }, exits: [{ name: 'down', to: 'dome' }] };
        const Dome = { id: 'dome', title: 'The Dome', size: [20, 20], shape: 'sphere8' };
        const config = makeConfig({ space: { enabled: true, places: [Ball, Dome] } });
        const [ball, dome] = placesOf(config);
        //  as high above its middle as it is wide to its wall
        assert.equal(ball!.height, 10);
        assert.equal(dome!.size.shape, 'sphere8');
        assert.throws(() => makeConfig({ space: { enabled: true, places: [{ ...Ball, size: [20, 12] }] } }), /sphere: its size the same across and deep/);
        const w = new World(config, () => Date.UTC(2026, 11, 22));
        assert.equal(w.physicsIn('ball').box.low, -10, 'weightless: down to its bottom');
        assert.equal(w.physicsIn('dome').box.low, undefined, 'under gravity: the glass floor');
    });

    it('stops a glide at the ball, up and down too, and keeps one inside it', () => {
        const box = { hx: 10, hz: 10, height: 10, shape: 'sphere' as const, low: -10 };
        const physics = { ...DefaultPhysics, mode: 'weightless' as const, damping: 0.1 };
        //  straight down and out: it meets the ball below the floor's level
        const f = flight(physics, box, { x: 0, y: 0, z: 0 }, { x: 6, y: -6, z: 0 });
        near(Math.hypot(f.rest.x, f.rest.y, f.rest.z), 10, 0.01);
        assert.ok(f.rest.y < -5);
        //  near the top, the ball is narrower than at its middle
        const q = inside({ x: 20, z: 20, shape: 'sphere' }, { x: 9, y: 8, z: 0 });
        assert.ok(Math.hypot(q.x, q.y, q.z) <= 9.51);
        //  under gravity, thrown up and across, it comes down on the glass
        //  floor, inside the dome
        const g = flight({ ...DefaultPhysics, bounces: 0 }, { hx: 10, hz: 10, height: 10, shape: 'sphere8' }, { x: 0, y: 1, z: 0 }, { x: 12, y: 8, z: 0 });
        assert.equal(g.rest.y, 0);
        assert.ok(Math.hypot(g.rest.x, g.rest.z) <= 10.01);
        for (const p of g.pieces) {
            assert.ok(Math.hypot(p.at.x, p.at.y, p.at.z) <= 10.02, 'never outside the dome');
        }
    });
});
