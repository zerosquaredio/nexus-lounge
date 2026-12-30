//  Inspect's panel in a headset (web/space_slate.js, H56): where its buttons
//  are, what a trigger does there, and its being carried. How it looks, and
//  what the page puts on it, are tried in a browser with an emulated headset.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
// @ts-expect-error (plain JS, no types)
import { Mesh, Object3D, Ray, Vector3 } from '../vendor/three/build/three.module.js';
// @ts-expect-error (plain JS, no types)
import { HandSlate, slateCell, slateLayout, typedLines, lineMove } from '../web/space_slate.js';

const Em = 0.019;
const does = () => {};
const rows = [
    { name: 'Size', cells: [{ words: '−', does, again: true }, { words: '1.00', wide: 2 }, { words: '+', does, again: true }] },
    { name: 'Solid', cells: [{ words: 'no', does, on: true }, { words: 'yes', does, off: true }] },
];

//  the panel open 0.9 m ahead of eyes 1.6 m up, without its picture
function opened() {
    const said: any[] = [];
    const v: any = { grab: { heldBy: () => null }, movers: new Map() };
    v.vr = { head: { at: new Vector3(0, 1.6, 0), turn: 0 }, floor: { at: new Vector3() }, toolHand: null, wheel: { far: () => null } };
    const s = new HandSlate(v);
    s.make = () => {
        s.face = new Object3D();
        s.lit = [new Object3D(), new Object3D()];
        s.line = new Mesh();
    };
    s.draw = () => Object.assign(s, { wide: 32, em: Em }, slateLayout(s.what.rows, 0));
    const hand = () => ({ source: {}, held: false, felt: 0, ray: new Ray(new Vector3(0.2, 1.2, -0.2), new Vector3(0, 0, -1)), trigger() { return this.held; }, tick() { this.felt++; } });
    const [right, left] = [hand(), hand()];
    left.ray.direction.set(0, 0, 1);
    s.show({ id: 'built:i1', title: 'A cup', rows }, { press: (r: number, c: number) => said.push([r, c]), release: (r: number, c: number) => said.push(['up', r, c]), closed: () => said.push('closed') }, true);
    //  |h| pointed at the middle of the button |r|, |c|
    const aim = (h: any, r: number, c: number) => {
        const b = s.cells.find((x: any) => x.r === r && x.c === c);
        const to = new Vector3((b.x + b.w / 2 - 16) * Em, (s.high / 2 - b.y - b.h / 2) * Em, 0).applyQuaternion(s.face.quaternion).add(s.face.position);
        h.ray.direction.copy(to).sub(h.ray.origin).normalize();
    };
    const pass = (dt = 0.02) => s.along([right, left], dt);
    return { s, v, right, left, said, aim, pass };
}

describe("Inspect's panel in a headset", () => {
    it('lays its rows out inside it, none over another', () => {
        const { high, cells } = slateLayout(rows, 2);
        for (const a of cells) {
            assert.ok(a.x > 0 && a.x + a.w < 32 && a.y > 0 && a.y + a.h < high);
            assert.equal(slateCell(cells, a.x + a.w / 2, a.y + a.h / 2), a);
            for (const b of cells) {
                assert.ok(a === b || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
            }
        }
        assert.equal(slateCell(cells, 1, high - 1), null);
    });

    it('stands within reach of the eyes, off to the side its tool is not', () => {
        const { s, v } = opened();
        assert.ok(Math.abs(s.face.position.clone().setY(1.6).distanceTo(v.vr.head.at) - 0.9) < 1e-6);
        assert.ok(s.face.position.x < 0);
        v.vr.toolHand = { source: { handedness: 'left' } };
        s.show(s.what, s.told, true);
        assert.ok(s.face.position.x > 0);
    });

    it('is pressed where a button is; a number or a greyed one does nothing, and nothing past it is meant', () => {
        const { s, right, left, said, aim, pass } = opened();
        for (const [r, c] of [[0, 2], [0, 1], [1, 1]] as const) {
            aim(right, r, c);
            pass();
            assert.ok(s.far(right) > 0);
            assert.equal(s.press(right), true);
        }
        assert.deepEqual(said, [[0, 2]]);
        assert.equal(s.press(left), false);
        aim(right, -1, 0);
        pass();
        s.press(right);
        assert.deepEqual([said.at(-1), s.open, s.far(right)], ['closed', false, null]);
    });

    it('goes on while a trigger is held on a number, and stops as it leaves', () => {
        const { s, right, said, aim, pass } = opened();
        aim(right, 0, 2);
        pass();
        right.held = true;
        s.press(right);
        for (let k = 0; k < 44; k++) {
            pass();
        }
        assert.equal(said.length, 4);
        aim(right, 1, 0);
        pass();
        aim(right, 0, 2);
        for (let k = 0; k < 40; k++) {
            pass();
        }
        assert.equal(said.length, 4);
    });

    it('is carried by a grip, still under the beam and facing one, and stays where it is let go', () => {
        const { s, v, right, aim, pass } = opened();
        aim(right, 1, 0);
        pass();
        assert.equal(s.take(right), true);
        right.ray.origin.x += 0.5;
        pass();
        const on = s.meets(right.ray);
        assert.ok(Math.abs(on.x - s.held.x) < 1e-6 && Math.abs(on.y - s.held.y) < 1e-6);
        assert.equal(s.press(right), true, 'the trigger is for how far it is');
        s.farther(100);
        assert.equal(s.held.far, 4);
        s.farther(0.5);
        pass();
        assert.equal(s.letGo(right), true);
        const at = s.face.position.clone();
        right.ray.origin.x -= 1;
        pass();
        assert.ok(s.face.position.distanceTo(at) < 1e-9);
        assert.ok(new Vector3(0, 0, 1).applyQuaternion(s.face.quaternion).dot(v.vr.head.at.clone().sub(at).normalize()) > 0.9);
    });

    it('takes each hand\'s press by itself, whichever trigger is still held', () => {
        const { s, right, left, said, aim, pass } = opened();
        left.ray.origin.x = -0.4;
        aim(right, 0, 2);
        aim(left, 1, 0);
        pass();
        right.held = true;
        s.press(right);
        left.held = true;
        s.press(left);
        right.held = false;
        pass();
        right.held = true;
        s.press(right);
        assert.deepEqual(said, [[0, 2], [1, 0], [0, 2]]);
        //  and both are lit
        assert.deepEqual(s.lit.map((x: any) => x.visible), [true, true]);
    });

    it('leaves alone what a panel in front of it is pointed at for', () => {
        const { s, right, said, aim } = opened();
        s.over = [{ far: () => 0.4 }];
        aim(right, 0, 2);
        assert.equal(s.press(right), false);
        assert.deepEqual(said, []);
    });
});

describe('a key held for the other hand', () => {
    const held = () => {
        const o = opened();
        o.s.what = { ...o.s.what, rows: [rows[0], { name: '', cells: [{ words: 'Shift', does, up: true }, { words: 'a', does }] }] };
        o.aim(o.right, 1, 0);
        o.right.held = true;
        o.s.press(o.right);
        return o;
    };
    it('is let go once, with its trigger, wherever its hand points by then', () => {
        const { right, said, aim, pass } = held();
        pass();
        aim(right, 0, 2);
        pass();
        assert.deepEqual(said, [[1, 0]]);
        right.held = false;
        pass();
        pass();
        assert.deepEqual(said, [[1, 0], ['up', 1, 0]]);
    });
    it('is let go as the other hand takes the keyboard', () => {
        const { s, left, said, aim } = held();
        left.ray.origin.x = -0.4;
        aim(left, 1, 1);
        assert.equal(s.take(left), true);
        assert.deepEqual(said, [[1, 0], ['up', 1, 0]]);
    });
});

describe('what is typed, in lines', () => {
    it('is gone through by line, up and down keeping how far along', () => {
        const text = 'one two three\nab\nfour five';
        const size = (t: string) => t.length;
        const all = typedLines(size, text, 8);
        const go = (at: number, way: string, x: any = null) => lineMove(size, text, all, at, way, x);
        assert.deepEqual(all, [[0, 8], [8, 13], [14, 16], [17, 22], [22, 26]]);
        assert.equal(go(2, 'end').at, 7);
        assert.equal(go(9, 'end').at, 13);
        assert.equal(go(11, 'home').at, 8);
        assert.deepEqual(go(12, 'down'), { at: 16, x: 4 });
        assert.deepEqual(go(16, 'down', 4), { at: 21, x: 4 });
        assert.equal(go(10, 'up').at, 2);
        assert.equal(go(2, 'up').at, 0);
        assert.equal(go(23, 'down').at, 26);
    });

    const lines = (text: string, wide: number) => typedLines((t: string) => t.length, text, wide).map(([a, b]: number[]) => text.slice(a, b));
    it('breaks at spaces, at new lines, and in a word too long', () => {
        assert.deepEqual(lines('', 5), ['']);
        assert.deepEqual(lines('one two three', 8), ['one two ', 'three']);
        assert.deepEqual(lines('one\n\ntwo\n', 8), ['one', '', 'two', '']);
        assert.deepEqual(lines('abcdefghij', 4), ['abcd', 'efgh', 'ij']);
    });
});
