//  A thing that wakes as someone comes (2026-12-19; build_looks_content.md
//  §13): a look of any kind with clips named "wake", "awake" and "sleep"
//  rests in its idle (its "idle", or its first other clip), plays its
//  wake once as someone comes near, its awake on a loop while anyone is,
//  and its sleep once as the last goes, then rests again. A projector's
//  rings rising and spreading, say. Or, where its builder says (a built
//  thing's wakes: room, 2026-12-20), awake while anyone is in the room.
//  space_3d.js says when (doorsAt), as it does for doors.

import { AnimationMixer, LoopOnce } from '../vendor/three/build/three.module.js';

//  how far beyond its footprint someone comes for it to wake, in metres
export const WakeNear = 1.2;
//  seconds one clip fades into the next when the change comes part way
//  through (a sleep before the wake is done); one following another as
//  made, at its end, needs none
const Fade = 0.3;

export class Waker {
    //  |model|'s waker, or null without all three clips
    static of(model, clips) {
        const named = name => clips.find(c => name === c.name);
        const [wake, awake, sleep] = ['wake', 'awake', 'sleep'].map(named);
        if (!wake || !awake || !sleep) {
            return null;
        }
        const idle = named('idle') || clips.find(c => ![wake, awake, sleep].includes(c));
        return new Waker(new AnimationMixer(model), idle, wake, awake, sleep);
    }

    constructor(mixer, idle, wake, awake, sleep) {
        this.mixer = mixer;
        const once = clip => {
            const a = mixer.clipAction(clip);
            a.setLoop(LoopOnce, 1);
            a.clampWhenFinished = true;
            return a;
        };
        this.idle = idle ? mixer.clipAction(idle) : null;
        this.wake = once(wake);
        this.awake = mixer.clipAction(awake);
        this.sleep = once(sleep);
        //  whether anyone is near; doorsAt sets it by set()
        this.isOpen = false;
        //  'near', or 'room': awake while anyone is in the room
        this.opens = 'near';
        //  how near, from its middle: space_3d.js sets it by its size
        this.reach = WakeNear;
        //  resting: its idle, or without one its sleep's end
        this.playing = this.idle || this.sleep;
        this.playing.play();
        if (!this.idle) {
            this.sleep.time = this.sleep.getClip().duration;
        }
        mixer.addEventListener('finished', e => this.finished(e.action));
    }

    //  someone near, or no one
    set(near) {
        if (near === this.isOpen) {
            return;
        }
        this.isOpen = near;
        this.go(near ? this.wake : this.sleep);
    }

    //  |next| played from its start, what played before faded out
    go(next) {
        const now = this.playing;
        this.playing = next;
        next.reset().play();
        if (now !== next) {
            next.crossFadeFrom(now, Fade, false);
        }
    }

    //  a clip played once come to its end: the next after it, as made
    finished(action) {
        if (action !== this.playing) {
            return;
        }
        const next = this.wake === action ? this.awake : this.sleep === action ? this.idle : null;
        if (next) {
            action.stop();
            this.playing = next;
            next.reset().play();
        }
    }
}
