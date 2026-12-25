//  Someone's light look giving way to their full one (web/space_wear.js):
//  what they were doing goes on

import test from 'node:test';
import assert from 'node:assert/strict';
//  @ts-expect-error: the page's own script, plain JavaScript
import * as wear from '../web/space_wear.js';
//  @ts-expect-error: as above
import { AnimationClip, AnimationMixer, Object3D } from '../vendor/three/build/three.module.js';

const { carryOn } = wear as unknown as { carryOn: (moves: Record<string, any>, was: Record<string, any>) => void };

function movesOf(names: Record<string, number>): Record<string, any> {
    const mixer = new AnimationMixer(new Object3D());
    const moves: Record<string, any> = { mixer, jump: null };
    for (const [name, seconds] of Object.entries(names)) {
        moves[name] = mixer.clipAction(new AnimationClip(name, seconds, []));
    }
    moves.idle.play();
    return Object.assign(moves, { now: moves.idle, seated: false, until: 0 });
}

test('a walk goes on from the same moment in the look that takes its place', () => {
    const was = movesOf({ idle: 2, walk: 1 });
    was.now = was.walk.play();
    was.walk.time = 0.4;
    const moves = movesOf({ idle: 2, walk: 1 });
    carryOn(moves, was);
    assert.equal(moves.now, moves.walk);
    assert.equal(moves.walk.time, 0.4);
    assert.ok(moves.walk.isRunning() && !moves.idle.isRunning());
});

test('one sitting stays sat, and a wave is not begun again', () => {
    const was = Object.assign(movesOf({ idle: 2, sit: 3, wave: 1 }), { seated: true, until: 1234, waved: 99, waving: true });
    const moves = movesOf({ idle: 2, sit: 3, wave: 1 });
    carryOn(moves, was);
    assert.deepEqual([moves.seated, moves.until, moves.waved, moves.waving], [true, 1234, 99, true]);
});

test('a look without that motion stands', () => {
    const was = movesOf({ idle: 2, dance: 4 });
    was.now = was.dance;
    const moves = movesOf({ idle: 2 });
    carryOn(moves, was);
    assert.equal(moves.now, moves.idle);
    assert.ok(moves.idle.isRunning());
});
