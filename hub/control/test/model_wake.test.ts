//  A thing that wakes as someone comes (web/model_wake.js): resting in its
//  idle, its wake once, its awake on a loop while anyone is near, its
//  sleep once as the last goes, then its idle again.

import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error: three.js as the viewer has it, plain JavaScript
import { AnimationClip, NumberKeyframeTrack, Object3D } from '../vendor/three/build/three.module.js';
// @ts-expect-error: a viewer script, plain JavaScript
import { Waker } from '../web/model_wake.js';

//  each clip holds the thing at its own height, so where it stands says
//  which is playing
const clip = (name: string, y: number, seconds: number) => new AnimationClip(name, seconds, [new NumberKeyframeTrack('.position[y]', [0, seconds], [y, y])]);
const clips = () => [clip('idle', 1, 2), clip('wake', 2, 1), clip('awake', 3, 2), clip('sleep', 4, 1)];
const height = (w: { mixer: { update(dt: number): void } }, thing: { position: { y: number } }, dt = 0) => {
    w.mixer.update(dt);
    return Math.round(thing.position.y * 100) / 100;
};

test('without all three of wake, awake and sleep, nothing wakes', () => {
    assert.equal(Waker.of(new Object3D(), clips().filter(c => 'awake' !== c.name)), null);
    assert.equal(Waker.of(new Object3D(), []), null);
});

test('it rests in its idle, wakes, stays awake while someone is near, sleeps, and rests again', () => {
    const thing = new Object3D();
    const w = Waker.of(thing, clips());
    assert.equal(height(w, thing), 1);
    w.set(true);
    assert.equal(w.isOpen, true);
    //  the wake fading in over the idle, then the wake alone
    assert.ok(height(w, thing, 0.1) > 1);
    assert.equal(height(w, thing, 0.5), 2);
    //  its end come: awake, on a loop, as long as anyone is near
    height(w, thing, 0.5);
    assert.equal(height(w, thing, 0.01), 3);
    assert.equal(height(w, thing, 5), 3);
    //  set again as near changes nothing
    w.set(true);
    assert.equal(height(w, thing, 0.01), 3);
    w.set(false);
    assert.equal(height(w, thing, 0.5), 4);
    height(w, thing, 0.6);
    assert.equal(height(w, thing, 0.01), 1);
});

test('gone before it is awake, it goes to sleep from where it was', () => {
    const thing = new Object3D();
    const w = Waker.of(thing, clips());
    w.set(true);
    height(w, thing, 0.5);
    w.set(false);
    //  the wake's end, faded out, doesn't bring the awake on
    assert.equal(height(w, thing, 0.6), 4);
    height(w, thing, 0.5);
    assert.equal(height(w, thing, 0.01), 1);
});

test('without an idle it rests where its sleep ends; its first other clip serves as idle', () => {
    const still = new Object3D();
    const w = Waker.of(still, clips().filter(c => 'idle' !== c.name));
    assert.equal(height(w, still), 4);
    const other = new Object3D();
    const v = Waker.of(other, [clip('turning', 7, 2), ...clips().filter(c => 'idle' !== c.name)]);
    assert.equal(height(v, other), 7);
});
