//  What can't be walked into: a place's own buildings, things said to be
//  solid, and going along them (web/partition.js, web/own_walk.js)

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { makeConfig } from '../src/config.ts';
import { point } from '../src/space.ts';
import { World } from '../src/world.ts';
import { headingOf, slideOf, type Room } from '../web/own_walk.js';
import { blockHit, solidBlocks, thingBlocks } from '../web/partition.js';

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
