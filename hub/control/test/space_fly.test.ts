//  Fly mode while building (web/space_fly.js): the view by itself, one's
//  figure staying where it is

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
// @ts-expect-error: a plain script, with no types of its own
import { PerspectiveCamera } from '../vendor/three/build/three.module.js';
// @ts-expect-error: a plain script, with no types of its own
import { Fly } from '../web/space_fly.js';

function made() {
    const said: string[] = [];
    const go = { x: 0, y: 0, z: 0, run: false };
    const zone = { id: 'room', layout: { size: { x: 20, z: 10 } } };
    const button = () => ({ hidden: false, setAttribute() {} });
    const v = {
        build: { on: true }, vr: { on: false }, still: true, yaw: 0, camera: new PerspectiveCamera(),
        flyButton: button(), fpButton: button(), people: { syncMovers() {} }, dropLook() {},
        setYaw(y: number) { this.yaw = y; },
        map: { zone: () => zone, standing: () => ({ facing: 90 }), fliesBy: (on: boolean) => said.push(on ? 'flies' : 'back'), moving: () => go },
    };
    v.camera.position.set(1, 2, 3);
    v.camera.lookAt(1, 2, -7);
    return { v, fly: new Fly(v), said, go, zone };
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

describe('flying the view while building', () => {
    it('starts where the camera is, goes the way it looks, and comes back to the way one faces', () => {
        const { v, fly, said, go, zone } = made();
        assert.equal(fly.place(zone, 1), false, 'not till asked');
        fly.toggle();
        assert.ok(fly.place(zone, 1));
        assert.deepEqual(v.camera.position.toArray(), [1, 2, 3]);
        assert.ok(v.fpButton.hidden);
        go.z = -1;
        fly.place(zone, 1);
        near(v.camera.position.z, -2);
        go.z = 0;
        go.x = 1;
        go.run = true;
        fly.place(zone, 0.5);
        near(v.camera.position.x, 9);
        fly.toggle();
        assert.equal(fly.place(zone, 1), false);
        near(v.yaw, Math.PI / 2);
        assert.deepEqual(said, ['flies', 'back']);
    });

    it('stays above the floor and not far from the place, and lands in another', () => {
        const { v, fly, go, zone } = made();
        fly.start();
        go.y = -1;
        fly.place(zone, 100);
        near(v.camera.position.y, 0.2);
        go.y = 0;
        go.z = -1;
        fly.place(zone, 100);
        near(v.camera.position.z, -45);
        assert.equal(fly.place({ ...zone, id: 'other' }, 1), false);
        assert.equal(fly.on, false);
    });

    it('is for building, and not in a headset', () => {
        const { v, fly } = made();
        v.vr.on = true;
        fly.start();
        assert.equal(fly.on, false);
        v.vr.on = false;
        v.build.on = false;
        fly.start();
        assert.equal(fly.on, false);
    });

    it('goes in front of a thing, looking at it', () => {
        const { v, fly, zone } = made();
        fly.goTo(v.camera.position.clone().set(4, 1, 0), 3);
        fly.place(zone, 0.01);
        near(v.camera.position.distanceTo(v.camera.position.clone().set(4, 1, 0)), 3);
        const p = v.camera.position.clone().set(4, 1, 0);
        v.camera.updateMatrixWorld();
        p.project(v.camera);
        near(p.x, 0);
        near(p.y, 0);
    });
});
