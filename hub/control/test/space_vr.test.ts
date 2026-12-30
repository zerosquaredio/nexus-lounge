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
function worn(me: { x: number; y?: number; z: number }, standing: any = { facing: 90 }, moves = 'jumps') {
    const sent: any[] = [];
    const turned: any[] = [];
    const steered: any[] = [];
    const v: any = {
        map: {
            vrMoves: () => moves,
            steerBy: (way: any) => steered.push(way),
            standing: () => standing,
            here: () => true,
            state: () => ({ entities: new Map([['built:i1', { at: { x: 4, y: 0, z: 4 } }]]) }),
            physicsOf: () => ({ mode: 'normal' }),
            send: (kind: string, fields: any) => sent.push([kind, fields]),
        },
        grab: { heldBy: () => null },
        build: { on: false },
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
    //  a hand with its stick pushed |x| right and |y| forward
    const hand = (handedness: string, x: number, y: number, button = false) => ({ source: { handedness }, look: () => {}, stick: () => ({ x, y }), pressed: () => button, menu: () => false, trigger: () => false });
    //  |ms| with the |hands|' sticks so, one's figure going |by| a frame
    const push = (ms: number, hands: any[], by = { x: 0, z: 0 }) => {
        for (const x of hands) {
            Object.assign(x, h.hands.find((o: any) => o.source.handedness === x.source.handedness), { stick: x.stick, pressed: x.pressed });
        }
        h.hands = hands;
        h.point = () => {};
        for (let k = 0; k < ms; k += 50) {
            clock.now += 50;
            me.x += by.x;
            me.z += by.z;
            at(() => h.look(clock.now, 0.05));
            at(() => h.follow(zone, me, 0.05));
        }
    };
    return { h, v, sent, turned, steered, me, zone, clock, pass, at, hand, push };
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

    it('glides one along with one\'s figure by the left stick, gently, and stops with it', () => {
        const { h, me, pass, steered, sent, hand, push } = worn({ x: 0, z: 0 }, undefined, 'smooth');
        pass(3000);
        push(1000, [hand('left', 0, 1)], { x: 0.1, z: 0 });
        //  slowly at first, up to three quarters of walking speed
        const sizes = steered.map(w => -w.z);
        near(sizes[0]!, 0.075);
        assert.ok(sizes.every((n, i) => !i || n >= sizes[i - 1]!));
        assert.deepEqual(steered.at(-1), { x: 0, z: -0.75, run: false });
        //  a little after one's figure
        assert.ok(h.head.at.x > 1.6 && h.head.at.x < 2, String(h.head.at.x));
        near(h.head.at.z, 0);
        //  let go: told once, and along till one's figure rests
        push(100, [hand('left', 0, 0.1)], { x: 0.1, z: 0 });
        push(3000, [hand('left', 0, 0)]);
        assert.equal(steered.filter(x => null === x).length, 1);
        assert.equal(steered.at(-1), null);
        const close = (a: number, b: number) => assert.ok(Math.abs(a - b) <= 0.006, `${a} is about ${b}`);
        close(h.head.at.x, me.x);
        //  (as far as one's eyes went: not back with a small mending of it)
        push(50, [hand('left', 0, 1)], { x: 0.1, z: 0 });
        const got = h.head.at.x;
        push(50, [hand('left', 0, 0)], { x: -0.05, z: 0 });
        assert.ok(h.head.at.x >= got);
        push(3000, [hand('left', 0, 0)]);
        assert.ok(h.head.at.x > got);
        assert.equal(h.riding, false);
        assert.equal(sent.length, 0);
    });

    it('runs by the stick pressed in, till it is let go', () => {
        const { h, pass, steered, hand, push } = worn({ x: 0, z: 0 }, undefined, 'smooth-open'); // (as kept from 2026-12-29)
        pass(3000);
        push(50, [hand('left', 0, 1, true)]);
        push(50, [hand('left', 0, 1)]);
        assert.equal(steered.at(-1).run, true);
        push(50, [hand('left', 0, 0)]);
        push(50, [hand('left', 0, 1)]);
        assert.equal(steered.at(-1).run, false);
    });

    it('turns one evenly by the right stick, where one stands, and never by the left', () => {
        const { h, pass, steered, hand, push } = worn({ x: 3, z: -2 }, undefined, 'smooth');
        pass(3000);
        const was = h.head.turn;
        push(1000, [hand('right', 1, 0.9)]);
        push(1000, [hand('right', 0, 0)]);
        const by = Math.atan2(Math.sin(was - h.head.turn), Math.cos(was - h.head.turn));
        assert.ok(Math.abs(by - Math.PI / 2) < 0.02, String(by));
        near(h.head.at.x, 3);
        near(h.head.at.z, -2);
        assert.equal(steered.length, 0);
        //  (and by steps, either hand, for who moves by jumps)
        const j = worn({ x: 3, z: -2 });
        j.pass(3000);
        const at = j.h.head.turn;
        j.push(1000, [j.hand('left', 1, 0)]);
        near(at - j.h.head.turn, Math.PI / 6);
        assert.equal(j.steered.length, 0);
    });

    it('does not glide until one\'s figure has come to where one jumped, nor while the headset\'s menu is open', () => {
        const { h, me, pass, at, steered, hand, push } = worn({ x: 0, z: 0 }, undefined, 'smooth');
        pass(3000);
        at(() => {
            h.stand(5, 0, 0);
            h.walk({ x: 5, z: 0 });
        });
        push(500, [hand('left', 0, 1)], { x: 0.2, z: 0 });
        assert.equal(steered.length, 0);
        near(h.head.at.x, 5);
        push(1200, [hand('left', 0, 1)], { x: 0.2, z: 0 });
        assert.ok(steered.at(-1).z < 0);
        assert.ok(Math.abs(h.head.at.x + h.owed.x - me.x) <= 0.3 + 1e-6);
        h.letGo();
        assert.equal(steered.at(-1), null);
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

describe('how high one is in a headset, and its sticks with something held', () => {
    it('lifts one sitting at home to standing height, and not one who stands', () => {
        const sat = worn({ x: 5, z: 5 });
        for (let k = 0; k < 60; k++) {
            sat.h.measure(1.15, 0.05);
        }
        near(Math.round((1.15 + sat.h.lift) * 100) / 100, 1.6);
        //  a look under a table is one's own still
        for (let k = 0; k < 60; k++) {
            sat.h.measure(0.7, 0.05);
        }
        near(Math.round(sat.h.lift * 100) / 100, 0.45);
        //  got up: as high as one is
        for (let k = 0; k < 60; k++) {
            sat.h.measure(1.72, 0.05);
        }
        near(Math.round(sat.h.lift * 100) / 100, 0);
        //  as much higher as one chose
        sat.v.map.vrHeight = () => 0.2;
        for (let k = 0; k < 60; k++) {
            sat.h.measure(1.72, 0.05);
        }
        near(Math.round(sat.h.lift * 100) / 100, 0.2);
    });

    it('turns oneself with the hand that holds something, and the thing with its trigger held too', () => {
        const w = worn({ x: 5, z: 5 });
        const held = { far: 2, by: 0 };
        w.v.grab.heldBy = () => held;
        w.pass(50);
        const before = w.h.floor.turn;
        const right: any = w.hand('right', 1, 0);
        w.push(100, [right]);
        near(held.by, 0);
        near(Math.round(((w.h.floor.turn - before) * 180) / Math.PI), -30);
        right.trigger = () => true;
        const turn = w.h.floor.turn;
        for (let k = 0; k < 2; k++) {
            w.h.steer(right, 0.05);
        }
        near(held.by, 12);
        near(w.h.floor.turn, turn);
        //  let go of, the stick still pushed: not a turn of oneself
        right.trigger = () => false;
        w.h.steer(right, 0.05);
        near(w.h.floor.turn, turn);
    });

    it('has the dev tool in one hand while one builds: the one that took it, else the right', () => {
        const w = worn({ x: 5, z: 5 });
        const hand = (handedness: string): any => ({ source: { handedness }, grip: { add: () => {} }, body: { visible: true }, beam: { material: { color: { set: () => {} } } } });
        const [left, right] = [hand('left'), hand('right')];
        w.h.hands = [left, right];
        w.v.colours = {};
        w.v.devTools = { make: () => ({ removeFromParent: () => {} }) };
        const which = () => {
            w.h.toolIn();
            return [left, right].map(h => w.h.tools(h) && !!h.tool && !h.body.visible);
        };
        assert.deepEqual(which(), [false, false]);
        w.v.build.on = true;
        assert.deepEqual(which(), [false, true]);
        w.h.toolHand = left;
        assert.deepEqual(which(), [true, false]);
        //  that controller asleep
        left.source = null;
        assert.deepEqual(which(), [false, true]);
        w.v.build.on = false;
        assert.deepEqual([which(), !!right.tool, right.body.visible], [[false, false], false, true]);
        //  taken out by the left one, before the hub has said so
        left.source = { handedness: 'left' };
        w.h.toolHand = left;
        assert.deepEqual(which(), [false, false]);
        w.v.build.on = true;
        assert.deepEqual(which(), [true, false]);
    });

    it('with something built held: turned by steps with its own trigger, leaned by the other hand with its trigger', () => {
        const w = worn({ x: 5, z: 5 });
        const done: any[] = [];
        const built = { built: true, far: 2 };
        const stick = (h: any, x: number, y: number, trigger: boolean) => Object.assign(h, { stick: () => ({ x, y }), trigger: () => trigger, tick: () => {} });
        const [left, right] = [w.hand('left', 0, 0) as any, w.hand('right', 0, 0) as any];
        w.v.grab = { heldBy: (h: any) => (h === right ? built : null), built: () => built };
        w.v.builder = { turnHeld: (_: any, deg: number) => done.push(['turn', deg]), leanHeld: (_: any, x: number, y: number) => done.push(['lean', x, y]) };
        stick(right, 1, 0, true);
        w.h.steer(right, 0.05);
        w.h.steer(right, 0.05);
        assert.deepEqual(done.splice(0), [['turn', 15]], 'a step at once, the next only after a while');
        for (let k = 0; k < 5; k++) {
            w.h.steer(right, 0.05);
        }
        assert.deepEqual(done.splice(0), [['turn', 15]]);
        stick(left, 0, 1, true);
        w.h.steer(left, 0.05);
        assert.deepEqual(done.splice(0), [['lean', 0, 1]]);
        //  without its trigger that stick is one's own
        stick(left, 1, 0, false);
        left.turned = false;
        const turn = w.h.floor.turn;
        w.h.steer(left, 0.05);
        assert.deepEqual(done, []);
        assert.notEqual(w.h.floor.turn, turn);
    });
});
