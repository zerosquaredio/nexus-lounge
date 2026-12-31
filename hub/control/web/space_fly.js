//  Fly mode, while building (the owner's, 2026-12-30): the view leaves one's
//  figure where it stands and goes about by itself, by the keys, the stick and
//  the pointer one moves with otherwise. Nobody else sees it: the hub is told
//  nothing. Out of it, the camera is one's own again (space_3d.js,
//  placeCamera), as outside build mode.

import { Vector3 } from '../vendor/three/build/three.module.js';

//  metres a second, and with Run held
const Speed = 5;
const FastSpeed = 16;
//  how soon it's up to speed, and stops
const Ease = 10;
//  looking straight up or down, all but
const MaxPitch = 1.5;
//  no lower than this over the floor; no farther than this past the walls or up
const Lowest = 0.2;
const Past = 40;
//  metres nearer for each turn of the wheel, for each time a pinch is spread,
//  and slid for each pixel
const WheelStep = 1;
const PinchStep = 4;
const SlideStep = 0.012;

export class Fly {
    //  |v|: the view it is a part of (space_3d.js)
    constructor(v) {
        this.v = v;
        this.on = false;
        this.at = new Vector3();
        this.pitch = 0;
        this.speed = new Vector3();
        //  the place it's in
        this.zone = null;
    }

    toggle() {
        this.on ? this.stop() : this.start();
    }

    //  From where the camera is, looking the same way
    start() {
        const { v } = this;
        if (this.on || !v.build.on || v.vr.on) {
            return;
        }
        const way = v.camera.getWorldDirection(new Vector3());
        this.on = true;
        this.zone = v.map.zone()?.id ?? null;
        this.at.copy(v.camera.position);
        this.speed.set(0, 0, 0);
        this.look(Math.asin(Math.min(1, Math.max(-1, way.y))));
        v.dropLook();
        v.yawTarget = null;
        v.setYaw(Math.atan2(way.x, -way.z), true);
        this.v.map.fliesBy?.(true);
        this.show();
    }

    //  Back to one's own view, the way one's figure faces
    stop() {
        if (!this.on) {
            return;
        }
        const { v } = this;
        const mine = v.map.standing();
        this.on = false;
        v.yawTarget = null;
        if (mine && 'number' === typeof mine.facing) {
            v.setYaw((mine.facing * Math.PI) / 180, true);
        }
        this.v.map.fliesBy?.(false);
        this.show();
    }

    //  The buttons as it is, and one's figure, seen while flying
    show() {
        const { flyButton, fpButton, build } = this.v;
        flyButton.hidden = !build.on;
        flyButton.setAttribute('aria-pressed', this.on ? 'true' : 'false');
        //  (one's own eyes are left behind)
        fpButton.hidden = this.on;
        if (!this.v.stopped) {
            this.v.people.syncMovers();
        }
    }

    look(pitch) {
        this.pitch = Math.min(MaxPitch, Math.max(-MaxPitch, pitch));
    }

    //  The way it looks, and to its right
    ways() {
        const { yaw } = this.v;
        const level = Math.cos(this.pitch);
        return {
            ahead: new Vector3(Math.sin(yaw) * level, Math.sin(this.pitch), -Math.cos(yaw) * level),
            right: new Vector3(Math.cos(yaw), 0, Math.sin(yaw)),
        };
    }

    //  |n| turns of the wheel nearer
    nearer(n) {
        this.at.addScaledVector(this.ways().ahead, n * WheelStep);
    }

    //  Two fingers spread |k| times as far apart, from |from|
    spread(from, k) {
        this.at.copy(from).addScaledVector(this.ways().ahead, PinchStep * Math.log(k));
    }

    //  Slid by a pointer's move of |dx|, |dy| pixels, from |from|: what's
    //  seen goes with the pointer
    slide(from, dx, dy) {
        const { ahead, right } = this.ways();
        const up = new Vector3().crossVectors(right, ahead);
        this.at.copy(from).addScaledVector(right, -dx * SlideStep).addScaledVector(up, dy * SlideStep);
    }

    //  In front of |middle|, |far| from it, looking a little down on it
    goTo(middle, far) {
        this.start();
        if (this.on) {
            this.look(-0.45);
            this.speed.set(0, 0, 0);
            this.at.copy(middle).addScaledVector(this.ways().ahead, -far);
        }
    }

    //  The camera, |dt| seconds on; false: it isn't flying (any more)
    place(zone, dt) {
        if (this.on && (!zone?.layout || zone.id !== this.zone)) {
            this.stop();
        }
        if (!this.on) {
            return false;
        }
        const { v } = this;
        const { ahead, right } = this.ways();
        const go = this.v.map.moving?.() || { x: 0, y: 0, z: 0 };
        const want = ahead.clone().multiplyScalar(-go.z).addScaledVector(right, go.x);
        want.y += go.y;
        want.multiplyScalar(go.run ? FastSpeed : Speed);
        this.speed.lerp(want, v.still ? 1 : 1 - Math.exp(-dt * Ease));
        this.at.addScaledVector(this.speed, dt);
        const { size } = zone.layout;
        const [x, z] = [size.x / 2 + Past, size.z / 2 + Past];
        this.at.set(
            Math.min(x, Math.max(-x, this.at.x)),
            Math.min(Math.max(size.y || 0, v.ceiling || 0) + Past, Math.max((v.low || 0) + Lowest, this.at.y)),
            Math.min(z, Math.max(-z, this.at.z)),
        );
        v.camera.position.copy(this.at);
        v.camera.lookAt(ahead.add(this.at));
        return true;
    }
}
