//  The page's wheel in a headset (web/space_wheel.js, H56): which choice a
//  hand or its stick is on, and what its trigger does there. How it looks is
//  tried in a browser with an emulated headset.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
// @ts-expect-error (plain JS, no types)
import { Group, Matrix4, Object3D, Ray, Vector3 } from '../vendor/three/build/three.module.js';
// @ts-expect-error (plain JS, no types)
import { choiceAt, HandWheel, wheelSpot } from '../web/space_wheel.js';

const items = (n: number, off = -1) => Array.from({ length: n }, (_, i) => ({ icon: 'x', label: `choice ${i}`, ...(i === off ? { off: 'not now' } : {}) }));

//  a wheel open by the right hand, without its picture: it stands 0.2 m ahead
//  of that hand, facing back at the eyes
function opened(rings = [{ from: 3, to: 6, items: items(4, 2) }]) {
    const floor = { at: new Vector3(), turn: 0 };
    const w = new HandWheel({ vr: { floor }, scene: new Group() });
    w.make = () => {
        w.frame = new Group();
        w.face = new Object3D();
        w.frame.add(w.face);
    };
    w.draw = () => {};
    const hand = (x: number) => ({
        source: {},
        ray: new Ray(new Vector3(x, 1.2, -0.4), new Vector3(0, 0, -1)),
        stick: () => ({ x: 0, y: 0 }),
        felt: 0,
        tick() {
            this.felt++;
        },
    });
    const [right, left] = [hand(0), hand(-0.3)];
    const said: any[] = [];
    w.by = right;
    w.show('Test', rings, { choose: (r: number, i: number) => said.push([r, i]), closed: () => said.push('closed') }, new Vector3(0, 1.2, 0));
    //  |h| pointed at |x| right and |y| up on it, in ems
    const aim = (h: any, x: number, y: number) => {
        w.frame.updateWorldMatrix(true, true);
        const to = new Vector3(x * 0.017, y * 0.017, 0).applyMatrix4(w.face.matrixWorld as typeof Matrix4);
        h.ray.direction.copy(to).sub(h.ray.origin).normalize();
        w.along(floor, [right, left]);
    };
    return { w, right, left, said, aim, floor };
}

describe('the wheel in a headset', () => {
    it('has its first choice at the top and the rest with the clock', () => {
        assert.deepEqual([[0, 1], [1, 0], [0, -1], [-1, 0]].map(([x, y]) => choiceAt(4, x!, y!)), [0, 1, 2, 3]);
        assert.equal(choiceAt(12, -0.05, 1), 0);
        assert.equal(choiceAt(1, -1, -1), 0);
    });

    it('knows its middle, its rings, and what is off it', () => {
        const rings = [{ from: 2.4, to: 4.9, items: items(8) }, { from: 5.2, to: 7.8, items: items(12) }];
        assert.equal(wheelSpot(rings, 1, 1), 'middle');
        assert.deepEqual(wheelSpot(rings, 0, 3), { ring: 0, i: 0 });
        assert.deepEqual(wheelSpot(rings, 6, 0), { ring: 1, i: 3 });
        assert.deepEqual(wheelSpot(rings, 0, 10), { ring: 1, i: 0 }, 'a little past it is still meant');
        assert.equal(wheelSpot(rings, 0, 13), null);
    });

    it('chooses what either hand points at, felt once as it comes on it', () => {
        const { w, right, left, said, aim } = opened();
        aim(right, 4.5, 0);
        assert.deepEqual(w.on, { ring: 0, i: 1 });
        aim(right, 4.6, 0.2);
        assert.equal(right.felt, 1);
        assert.ok(w.far(right)! > 0);
        assert.equal(w.press(right), true);
        assert.deepEqual(said, [[0, 1]]);
        aim(right, 0, 0);
        aim(left, 0, 4.5);
        assert.equal(w.press(left), true);
        assert.deepEqual(said, [[0, 1], [0, 0]]);
    });

    it('leaves what is greyed alone, and stays', () => {
        const { w, right, said, aim } = opened();
        aim(right, 0, -4.5);
        assert.equal(w.press(right), true);
        assert.deepEqual([said, w.open], [[], true]);
    });

    it('closes at its middle, or off it by its own hand; the other hand is free there', () => {
        const a = opened();
        a.aim(a.right, 0, 0);
        assert.equal(a.w.press(a.right), true);
        assert.deepEqual([a.said, a.w.open], [['closed'], false]);
        const b = opened();
        b.aim(b.left, -40, 0);
        assert.equal(b.w.press(b.left), false);
        assert.equal(b.w.open, true);
        b.aim(b.right, 40, 0);
        assert.equal(b.w.press(b.right), true);
        assert.equal(b.w.open, false);
    });

    it('is chosen from by its own hand\'s stick too', () => {
        const { w, right, said, floor, left } = opened();
        right.stick = () => ({ x: -1, y: 0 });
        w.along(floor, [right, left]);
        assert.equal(w.press(right), true);
        assert.deepEqual(said, [[0, 3]]);
    });

    it('goes with one, and closes when its hand is taken away', () => {
        const { w, right, left, said, floor } = opened();
        floor.at.x = 5;
        right.ray.origin.x += 5;
        w.along(floor, [right, left]);
        assert.equal(w.open, true);
        right.ray.origin.y -= 0.6;
        w.along(floor, [right, left]);
        assert.deepEqual([said, w.open], [['closed'], false]);
    });
});
