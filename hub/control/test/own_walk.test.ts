//  One's own steps drawn at once (web/own_walk.js, hub plan H53)

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { HeadSteps, headingOf, HubClock, OwnWalk, type HubWord, type P3, type Room } from '../web/own_walk.js';

const room = (over: Partial<Room> = {}): Room => ({ size: { x: 30, z: 20 }, mode: 'gravity', fly: false, height: 10, blocks: [], walkSpeed: 4, maxSpeed: 10, ...over });
const near = (a: number, b: number, by = 0.01) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const East = { x: 1, y: 0, z: 0 };
const T0 = Date.UTC(2026, 11, 24);

interface Word extends HubWord {
    from: P3;
    v: P3;
}
const word = (at: number, from: P3, v: P3, step?: string, more: Partial<Word> = {}): Word => ({ place: 'garden', since: new Date(at).toISOString(), from, v, ...(step ? { step } : {}), ...more });
const posAt = (s: Word, when: number) => {
    const t = Math.max(0, when - Date.parse(s.since)) / 1000;
    return { x: s.from.x + s.v.x * t, y: 0, z: s.from.z + s.v.z * t, moving: !!(s.v.x || s.v.z) };
};
const O = { x: 0, y: 0, z: 0 };

describe('which way a step goes', () => {
    it('goes to the wall, in one of HeadSteps ways, at quarter speeds', () => {
        const h = headingOf(O, East, false, room())!;
        near(h.t, 15);
        assert.equal(h.speed, 4);
        assert.equal(headingOf(O, East, true, room())!.speed, 8);
        assert.equal(headingOf(O, { x: 0.4, y: 0, z: 0 }, false, room())!.speed, 2);
        assert.equal(headingOf(O, { x: 0.501, y: 0, z: 0 }, false, room())!.speed, 2, 'a hair over a half is a half');
        const a = headingOf(O, { x: Math.cos(0.12), y: 0, z: Math.sin(0.12) }, false, room())!;
        near(Math.atan2(a.u.z, a.u.x), (2 * Math.PI) / HeadSteps, 1e-6);
    });
    it("doesn't go up without flying, or on at a wall", () => {
        assert.equal(headingOf(O, { x: 0, y: 1, z: 0 }, false, room()), null);
        assert.equal(headingOf(O, { x: 0, y: 1, z: 0 }, false, room({ fly: true }))!.t, 10);
        assert.equal(headingOf({ x: 15, y: 0, z: 0 }, East, false, room()), null);
    });
});

describe("one's own walk", () => {
    const start = () => {
        const w = new OwnWalk<Word>(posAt);
        w.heard(word(T0, O, O), T0);
        return w;
    };

    it('moves at once, and goes on without a jump when the hub answers late', () => {
        const w = start();
        w.sent('a:1', T0 + 1000, East, false, room());
        near(w.at(T0 + 1250)!.x, 1);
        assert.equal(w.at(T0 + 1250)!.moving, true);
        //  the hub set off 200 ms after it was sent
        w.heard(word(T0 + 1200, O, { x: 4, y: 0, z: 0 }, 'a:1'), T0 + 1400);
        near(w.lead, 200);
        near(w.at(T0 + 1400)!.x, 1.6);
        near(w.at(T0 + 2000)!.x, 4);
    });

    it('stops where one let go, though the hub stops a little differently', () => {
        const w = start();
        w.sent('a:1', T0, East, false, room());
        w.heard(word(T0 + 100, O, { x: 4, y: 0, z: 0 }, 'a:1'), T0 + 150);
        w.sent('a:2', T0 + 1000, null, false, room());
        near(w.at(T0 + 1000)!.x, 4);
        near(w.at(T0 + 1200)!.x, 4);
        w.heard(word(T0 + 1150, { x: 4.2, y: 0, z: 0 }, O, 'a:2'), T0 + 1250);
        near(w.at(T0 + 1250)!.x, 4);
        near(w.at(T0 + 2250)!.x, 4.2);
    });

    it('replays the steps an answer leaves out, and takes one that skips some', () => {
        const w = start();
        w.sent('a:1', T0, East, false, room());
        w.sent('a:2', T0 + 500, { x: 0, y: 0, z: 1 }, false, room());
        w.sent('a:3', T0 + 1000, null, false, room());
        w.heard(word(T0, O, { x: 4, y: 0, z: 0 }, 'a:1'), T0 + 1100);
        near(w.at(T0 + 1100)!.x, 2);
        near(w.at(T0 + 1100)!.z, 2);
        w.heard(word(T0 + 1000, { x: 2, y: 0, z: 2 }, O, 'a:3'), T0 + 1200);
        assert.equal(w.steps.length, 0);
    });

    it("goes back to the hub's word when a step is never answered", () => {
        const w = start();
        w.sent('a:1', T0, East, false, room());
        near(w.at(T0 + 500)!.x, 2);
        w.at(T0 + 3100);
        near(w.at(T0 + 5000)!.x, 0);
    });

    it('takes the hub at its word on a new place, a seat and the air', () => {
        const w = start();
        w.sent('a:1', T0, East, false, room());
        w.heard(word(T0 + 100, { x: 9, y: 0, z: 9 }, O, undefined, { place: 'cellar' }), T0 + 200);
        near(w.at(T0 + 200)!.x, 9);
        w.heard(word(T0 + 300, O, O, undefined, { place: 'cellar', seat: { thing: 'sofa' } }), T0 + 300);
        w.sent('a:2', T0 + 400, East, false, room());
        assert.equal(w.steps.length, 0);
        w.heard(word(T0 + 500, O, O, undefined, { place: 'cellar', flight: [{ t: 900 }] }), T0 + 500);
        w.sent('a:3', T0 + 600, East, false, room());
        assert.equal(w.steps.length, 0, 'not in the air');
        w.sent('a:4', T0 + 1500, East, false, room());
        assert.equal(w.steps.length, 1, 'landed');
    });
});

describe("the hub's clock", () => {
    it('goes by the least late message of the last minute', () => {
        const c = new HubClock();
        assert.equal(c.hear(10_050, 10_100), -50);
        assert.equal(c.hear(10_920, 11_100), -50, 'a late one changes nothing');
        assert.equal(c.hear(12_080, 12_100), -20);
        assert.equal(c.hear(80_000, 80_100), -100, 'the old ones forgotten');
    });
});
