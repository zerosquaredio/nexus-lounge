//  What can't be walked into: a place's own buildings, things said to be
//  solid, and going along them (web/partition.js, web/own_walk.js)

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { makeConfig } from '../src/config.ts';
import { point } from '../src/space.ts';
import { World } from '../src/world.ts';
import { headingOf, slideOf, Slider, type Room } from '../web/own_walk.js';
import { blockHit, solidBlocks, thingBlocks, within } from '../web/partition.js';
import { clearWay, wayRound } from '../web/way_round.js';

const near = (a: number, b: number, by = 0.01) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const street = (over: object = {}) =>
    makeConfig({
        space: {
            enabled: true,
            places: [
                { id: 'entry', title: 'The Entryway', exits: [{ name: 'north', to: 'street', back: 'south' }] },
                { id: 'street', title: 'The Street', size: [30, 40], solids: [{ from: [-15, -20], to: [-7, -2] }, { from: [-7, 20], to: [-15, 2] }, { from: [-11, -1], to: [-9, 0], height: 1.3 }], ...over },
            ],
        },
    });
const room = (blocks: Room['blocks']): Room => ({ size: { x: 30, z: 40 }, mode: 'gravity', fly: false, height: 10, blocks, walkSpeed: 4, maxSpeed: 10 });

describe("a place's own buildings", () => {
    it('stop one walking in, and let one into the alley between', () => {
        const w = new World(street());
        near(w.unblocked('street', point(0, -10), point(-12, -10)).x, -6.7);
        assert.deepEqual(w.unblocked('street', point(0, 1), point(-12, 1)), point(-12, 1));
        near(w.unblocked('street', point(-5, -0.5), point(-14, -0.5)).x, -8.7);
    });

    it('are said right', () => {
        const wrong = (solids: unknown) => assert.throws(() => new World(street({ solids })), /solids are/);
        wrong({});
        wrong([{ from: [0, 0] }]);
        wrong([{ from: [0, 0], to: [16, 0] }]);
        wrong([{ from: [0, 0], to: [1, 1], height: 0 }]);
        wrong(Array.from({ length: 101 }, () => ({ from: [0, 0], to: [1, 1] })));
        new World(street({ solids: [] }));
    });

    it('nobody comes in inside one', () => {
        const w = new World(street({ start: { at: [0, 0], facing: 0 }, solids: [{ from: [-1, -1], to: [1, 1] }] }));
        const at = w.standingAt('street', null, 'person:did:plc:aaaaaaaaaaaaaaaaaaaaaaaa', null).at;
        assert.ok(Math.max(Math.abs(at.x), Math.abs(at.z)) >= 1.3, JSON.stringify(at));
    });
});

describe('a solid thing', () => {
    const v = { x: 0, z: -1 };
    it('stops one at its size box, or at each of its parts, turned as it is', () => {
        const box = thingBlocks({ kind: 'decoration', solid: true, at: { x: 0, z: 0 }, size: { x: 4, y: 1, z: 2 } });
        near(blockHit(box, { x: 0, z: 5 }, v), 3.7);
        near(blockHit(thingBlocks({ solid: true, at: { x: 0, z: 0 }, facing: 90, size: { x: 4, y: 1, z: 2 } }), { x: 0, z: 5 }, v), 2.7);
        //  two posts of a gate, facing north: between them one goes on
        const posts = thingBlocks({ solid: [{ at: { x: -2, z: 0 }, size: { x: 0.5, z: 0.5 } }, { at: { x: 2, z: 1 }, size: { x: 0.5, z: 0.5 } }], at: { x: 0, z: 0 } });
        assert.equal(blockHit(posts, { x: 0, z: 5 }, v), Infinity);
        near(blockHit(posts, { x: -2, z: 5 }, v), 5 - 0.55);
        //  ahead of it is north, its right east
        near(blockHit(posts, { x: 2, z: 5 }, v), 5 + 1 - 0.55);
    });
    it('not one that is held, or not said to be', () => {
        assert.deepEqual(thingBlocks({ solid: true, heldBy: 'someone' }), []);
        assert.deepEqual(thingBlocks({ kind: 'decoration' }), []);
    });
});

describe('against a wall', () => {
    const wall = solidBlocks([{ from: [2, -20], to: [8, 5] }]);
    it("one stopped at it, a centimetre in by rounding, can't push on through", () => {
        for (const x of [1.695, 1.7, 1.71]) {
            assert.equal(headingOf({ x, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, false, room(wall)), null, String(x));
            assert.ok(headingOf({ x, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }, false, room(wall)), 'away again');
            assert.ok(headingOf({ x, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, false, room(wall)), 'along it');
        }
        //  one deep inside may still walk out
        assert.ok(headingOf({ x: 5, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, false, room(wall)));
    });
    it('walking at a slant goes along it, slower the straighter one meets it', () => {
        const at = { x: 1.7, y: 0, z: 0 };
        const slant = slideOf(at, { x: Math.SQRT1_2, y: 0, z: -Math.SQRT1_2 }, room(wall));
        near(slant.x, 0);
        near(slant.z, -Math.SQRT1_2);
        const clear = { x: -1, y: 0, z: 0 };
        assert.equal(slideOf(at, clear, room(wall)), clear, 'as asked where nothing is in the way');
        const straight = { x: 1, y: 0, z: 0 };
        assert.equal(slideOf(at, straight, room(wall)), straight, 'straight at it, one stands');
        //  the place's own walls too
        near(slideOf({ x: 15, y: 0, z: 0 }, { x: 0.6, y: 0, z: 0.8 }, room([])).x, 0);
    });
});

//  Keys held for |secs|, as the page does it: looked at every 60 ms, a new
//  way at most every 100; where one gets to, and how long one stood still
function held(at: { x: number; z: number }, dir: { x: number; z: number }, blocks: Room['blocks'], secs: number, run = false) {
    const r = room(blocks);
    const slider = new Slider();
    let p = { x: at.x, y: 0, z: at.z };
    let [still, sent, look, key] = [0, -1000, 0, ''];
    let going: ReturnType<typeof headingOf> = null;
    let left = 0;
    //  how far one walks in the last while, and how far one gets by it
    let late = 0;
    let was = p;
    for (let ms = 0; ms < secs * 1000; ms += 20) {
        if (ms >= look && ms - sent >= 100) {
            const way = slider.way(p, { x: dir.x, y: 0, z: dir.z }, r, run, ms);
            look = ms + 60;
            if (JSON.stringify(way) !== key) {
                key = JSON.stringify(way);
                going = headingOf(p, way, run, r);
                left = going ? going.t : 0;
                sent = ms;
            }
        }
        const go = going ? Math.min(left, going.speed * 0.02) : 0;
        left -= go;
        if (ms < secs * 700) {
            was = p;
        } else {
            late += go;
        }
        p = { x: p.x + (going?.u.x ?? 0) * go, y: 0, z: p.z + (going?.u.z ?? 0) * go };
        still += go < 0.005 ? 20 : 0;
        assert.ok(!blocks.some(b => within({ ...b, half: b.half - 0.03, thick: b.thick - 0.03 }, p)), `inside at ${JSON.stringify(p)}`);
    }
    return { p, still, late, net: Math.hypot(p.x - was.x, p.z - was.z) };
}

describe('brushing past something', () => {
    const north = { x: 0, z: -1 };
    for (const [name, facing] of [['square on', 0], ['turned', 33]] as const) {
        it(`one goes on past its end without stopping, ${name}`, () => {
            const cart = thingBlocks({ solid: true, at: { x: 0, z: 0 }, facing, size: { x: 4, y: 2, z: 2.4 } });
            const wide = Math.max(...cart.map(b => Math.abs(b.along.x) * b.half + Math.abs(b.front.x) * b.thick));
            for (const run of [false, true]) {
                for (const side of [1, -1]) {
                    for (const in_ of [0.02, 0.1, 0.25, 0.4, 0.55]) {
                        const { p, still } = held({ x: side * (wide - in_), z: 6 }, north, cart, run ? 2 : 4, run);
                        assert.ok(p.z < -4, `${name} ${side} ${in_} ${run}: got to ${JSON.stringify(p)}`);
                        assert.ok(still <= 40, `stood still ${still} ms`);
                    }
                }
            }
        });
    }
    it('round a post met head on', () => {
        const post = solidBlocks([{ from: [-0.25, -0.25], to: [0.25, 0.25] }]);
        for (const x of [0, 0.1, -0.3]) {
            const { p, still } = held({ x, z: 5 }, north, post, 3);
            assert.ok(p.z < -3 && still <= 40, `${x}: ${JSON.stringify(p)}, still ${still}`);
        }
    });
    it('out of the corner between a shop and a pole beside it', () => {
        const street = solidBlocks([{ from: [7, -20], to: [15, 20] }, { from: [6.25, -0.15], to: [6.55, 0.15] }]);
        for (const deg of [5, 15, 25, 35, 45]) {
            const a = (deg * Math.PI) / 180;
            const { p, still } = held({ x: 5.9, z: 4 }, { x: Math.sin(a), z: -Math.cos(a) }, street, 4);
            assert.ok(p.z < -2 && still <= 60, `${deg}: ${JSON.stringify(p)}, still ${still}`);
        }
    });
    it('along a wall at any slant, without stopping; straight at it, one stands', () => {
        const wall = solidBlocks([{ from: [-15, -8], to: [15, -6] }]);
        for (const deg of [20, 45, 70]) {
            const a = (deg * Math.PI) / 180;
            const { p, still } = held({ x: -10, z: 0 }, { x: Math.cos(a), z: -Math.sin(a) }, wall, 4);
            assert.ok(p.x > -10 + 5.5 && still <= 40, `${deg}: ${JSON.stringify(p)}, still ${still}`);
        }
        const { p } = held({ x: 0, z: 0 }, north, wall, 4);
        near(p.z, -5.7, 0.02);
        near(p.x, 0, 0.02);
    });
    it('never sends one to and fro on one spot, whatever is about', () => {
        let seed = 7;
        const some = (low: number, high: number) => low + ((seed = (seed * 16807) % 2147483647) / 2147483647) * (high - low);
        const about = [
            ...solidBlocks([{ from: [-15, -20], to: [-7, -2] }, { from: [-15, 2], to: [-7, 20] }, { from: [-11, -1.9], to: [-9, -0.4] }]),
            ...solidBlocks([[-6.4, 8], [-6.4, -12], [6.4, 3], [2.5, 6]].map(([x, z]) => ({ from: [x! - 0.15, z! - 0.15] as [number, number], to: [x! + 0.15, z! + 0.15] as [number, number] }))),
            ...thingBlocks({ solid: true, at: { x: 2, z: -6 }, facing: 30, size: { x: 4, y: 2, z: 2 } }),
            ...thingBlocks({ solid: true, at: { x: 4.5, z: -9 }, facing: 100, size: { x: 3, y: 2, z: 1 } }),
        ];
        for (let n = 0; n < 150; n++) {
            const at = { x: some(-14, 14), z: some(-19, 19) };
            const a = some(0, 2 * Math.PI);
            if (about.some(b => within(b, at))) {
                continue;
            }
            const { p, late, net } = held(at, { x: Math.cos(a), z: Math.sin(a) }, about, 5, n % 3 === 0);
            assert.ok(late < 1 || net > late * 0.4, `${JSON.stringify(at)} ${a}: ${late} m walked for ${net}, at ${JSON.stringify(p)}`);
        }
    });
    it('up to the middle of a machine, one stands before it', () => {
        const machine = thingBlocks({ solid: true, at: { x: 0, z: 0 }, size: { x: 1.44, y: 2, z: 0.96 } });
        const { p } = held({ x: 0.1, z: 4 }, north, machine, 3);
        near(p.z, 0.78, 0.02);
    });
});

describe('a click past something', () => {
    const size = { x: 30, z: 40 };
    const cart = solidBlocks([{ from: [-2, -1], to: [2, 1] }]);
    it('goes straight where it may, else round its corner', () => {
        assert.deepEqual(wayRound({ x: 5, z: 5 }, { x: 5, z: -5 }, cart, size), [{ x: 5, z: -5 }]);
        const from = { x: 0.5, z: 5 };
        const way = wayRound(from, { x: 0.5, z: -5 }, cart, size);
        assert.equal(way.length, 3);
        near(way[0]!.x, 2.38);
        [from, ...way].slice(0, -1).forEach((p, i) => assert.ok(clearWay(cart, p, way[i]!)));
    });
    it('onto it: up to its nearest side; shut in: straight at it', () => {
        const [end] = wayRound({ x: 0, z: 5 }, { x: 0.3, z: 0.8 }, cart, size).slice(-1);
        near(end!.z, 1.31, 0.02);
        const shut = solidBlocks([{ from: [-15, -6], to: [15, -5] }]);
        assert.deepEqual(wayRound({ x: 0, z: 0 }, { x: 0, z: -10 }, shut, size), [{ x: 0, z: -10 }]);
    });
    it('is quick with a hundred things about', () => {
        const many = solidBlocks(Array.from({ length: 100 }, (_, i) => ({ from: [-14 + (i % 10) * 3, -18 + Math.floor(i / 10) * 3.6] as [number, number], to: [-12.4 + (i % 10) * 3, -16 + Math.floor(i / 10) * 3.6] as [number, number] })));
        const t0 = performance.now();
        assert.ok(wayRound({ x: 14.8, z: 19 }, { x: -14.8, z: -19 }, many, size).length > 1);
        assert.ok(performance.now() - t0 < 500, `${performance.now() - t0} ms`);
    });
});
