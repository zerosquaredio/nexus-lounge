//  The place seen in a headset (web/space_vr.js, H56): where one's eyes are
//  put, and how one's figure and they keep together. What's drawn, and the
//  hands, are tried in a browser with an emulated headset.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
// @ts-expect-error (plain JS, no types)
import { Headset } from '../web/space_vr.js';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is ${b}`);

//  a headset in a place 20 m square, one's figure at |me| (the test moves it);
//  the clock is the test's
function worn(me: { x: number; y?: number; z: number }, standing: any = { facing: 90 }) {
    const sent: any[] = [];
    const turned: any[] = [];
    const v: any = {
        map: {
            standing: () => standing,
            here: () => true,
            state: () => ({ entities: new Map([['built:i1', { at: { x: 4, y: 0, z: 4 } }]]) }),
            physicsOf: () => ({ mode: 'normal' }),
            send: (kind: string, fields: any) => sent.push([kind, fields]),
        },
        grounds: { heightAt: () => 0 },
        setYaw: (yaw: number, quiet: boolean) => turned.push([yaw, quiet]),
        renderer: { xr: { getFrame: () => null } },
    };
    const h = new Headset(v);
    h.setSpace = () => {};
    h.ringAt = () => {};
    h.showWords = () => {};
    h.dark = { position: { copy: () => {} }, material: { opacity: 0 }, visible: false };
    //  a head 1.6 m up, a little off the middle of its own room, turned
    h.head.own.set(0.3, 1.6, -0.2);
    h.head.ownTurn = 0.4;
    const zone = { id: 'zone:a', layout: { size: { x: 20, y: 3, z: 20 } } };
    const clock = { now: 10000 };
    const was = performance.now;
    const at = <T>(fn: () => T): T => {
        performance.now = () => clock.now;
        try {
            return fn();
        } finally {
            performance.now = was;
        }
    };
    const pass = (ms: number) => {
        for (let k = 0; k < ms; k += 50) {
            clock.now += 50;
            at(() => h.follow(zone, me, 0.05));
        }
    };
    return { h, v, sent, turned, me, zone, clock, pass, at };
}

describe('the place in a headset', () => {
    it('puts one where one\'s figure is, looking its way, wherever one stands in one\'s own room', () => {
        const { h, pass } = worn({ x: 3, z: -2 });
        pass(50);
        near(h.head.at.x, 3);
        near(h.head.at.z, -2);
        near(h.head.at.y, 1.6);
        near(h.head.turn, -Math.PI / 2);
    });

    it('turns one about one\'s head', () => {
        const { h, pass } = worn({ x: 3, z: -2 });
        pass(50);
        h.turnTo(1);
        near(h.head.turn, 1);
        near(h.head.at.x, 3);
        near(h.head.at.z, -2);
    });

    it('stays where one pointed as one\'s figure comes, and says no facing meanwhile', () => {
        const { h, me, pass, sent, turned, at, clock } = worn({ x: 0, z: 0 });
        pass(3000);
        at(() => {
            h.stand(5, 5, 0);
            h.walk({ x: 5, z: 5 });
        });
        assert.deepEqual(sent, [['walk', { x: 5, z: 5 }]]);
        for (let k = 1; k <= 10; k++) {
            me.x = me.z = k / 2;
            pass(100);
            near(h.head.at.x, 5);
        }
        at(() => h.look(clock.now, 0.05));
        assert.equal(turned.at(-1)[1], true);
        pass(3000);
        near(h.head.at.x, 5);
        assert.equal(sent.length, 1);
        at(() => h.look(clock.now, 0.05));
        assert.equal(turned.at(-1)[1], false);
    });

    it('brings one back to a figure that was stopped on its way, or never went', () => {
        for (const reached of [2, 0]) {
            const { h, me, pass, at } = worn({ x: 0, z: 0 });
            pass(3000);
            at(() => {
                h.stand(5, 0, 0);
                h.walk({ x: 5, z: 0 });
            });
            me.x = reached;
            pass(3000);
            near(h.head.at.x, reached);
        }
    });

    it('sends one\'s figure after a step in one\'s own room, once', () => {
        const { h, pass, sent } = worn({ x: 0, z: 0 });
        pass(3000);
        assert.equal(sent.length, 0);
        //  a step of 0.7 m (as the place has it, whichever way the room lies)
        h.head.own.x += 0.7;
        h.headAt();
        const { x, z } = h.head.at.clone();
        pass(4000);
        assert.equal(sent.length, 1);
        assert.ok(Math.hypot(sent[0][1].x - x, sent[0][1].z - z) < 0.01);
        near(h.head.at.x, x);
    });

    it('keeps the floor under a seat, not at its height', () => {
        const { h, pass } = worn({ x: 4, y: 0.45, z: 4 }, { facing: 0, seat: { thing: 'i1', index: 0, facing: 180 } });
        pass(1000);
        near(h.head.at.y, 1.6);
        near(Math.abs(h.head.turn), Math.PI);
    });
});

it('the headset is given its picture the older way, and let go if it cannot be started', () => {
    const js = readFileSync(new URL('../web/space_vr.js', import.meta.url), 'utf8');
    //  three.js asks this very thing before it takes the newer way
    const three = readFileSync(new URL('../vendor/three/build/three.module.js', import.meta.url), 'utf8');
    assert.match(three, /'createProjectionLayer' in XRWebGLBinding\.prototype/);
    assert.match(js, /delete XRWebGLBinding\.prototype\.createProjectionLayer/);
    assert.ok(js.indexOf('olderPicture();') < js.indexOf('await xr.setSession(session)'));
    assert.match(js, /this\.start\(session\)\.catch\(/);
});

it('a door one stands right up to is pointed at, but not from pointing back into the place', () => {
    const v: any = { boxOf: () => ({ getCenter: (c: any) => c.set(0, 1.5, 11.5) }) };
    const outward = (x: number, z: number) => Headset.prototype.outward.call({ v }, { direction: { x, y: 0, z } }, {});
    assert.equal(outward(0.1, 0.9), true);
    assert.equal(outward(0.1, -0.9), false);
});
