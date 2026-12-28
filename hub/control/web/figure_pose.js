//  An avatar standing as a thing (build_inspect.md §4): limp, as a suit on a
//  hanger, till it's given a pose; or still, in one moment of a motion.
//
//  Limp: held by its middle, each limb is a rod hung from the one before,
//  falling, swinging as the whole is carried or turned, and kept to what its
//  joint can do: a cone about a way of its own. It costs nothing at rest.

import { AnimationMixer, Matrix4, Quaternion, Vector3 } from '../vendor/three/build/three.module.js';

//  A pose: the motion it's taken from, and how far through it (0 to 1), or
//  its widest stride, wherever that comes in an avatar's own walk. (The
//  hub's list, building_figures.ts, is these and floppy)
export const PoseMoments = {
    stand: ['idle', 0],
    walk: ['walk', 'widest'],
    run: ['run', 'widest'],
    sit: ['sit', 0],
    wave: ['wave', 0.45],
    talk: ['talk', 0.3],
    dance: ['dance', 0.3],
    jump: ['jump', 0.4],
};

//  |model| held still in |pose|, one moment of whichever of |clips| it's from
//  (standing, where it has no such motion); what plays it, or null
export function holdPose(model, clips, pose, vrm = null) {
    const [name, part] = PoseMoments[pose] || PoseMoments.stand;
    const clip = clips.find(c => name === c.name);
    const shown = clip || clips.find(c => 'idle' === c.name) || clips[0];
    if (!shown) {
        return null;
    }
    const mixer = new AnimationMixer(model);
    const action = mixer.clipAction(shown);
    action.play();
    const at = part => {
        action.time = part * clip.duration;
        mixer.update(0);
    };
    if (clip) {
        at('widest' === part ? widest(model, vrm, at) : part);
    } else {
        mixer.update(0);
    }
    return mixer;
}

//  How far through a motion, set by |at|, |model|'s feet are furthest apart
function widest(model, vrm, at) {
    const named = [];
    if (!vrm) {
        model.traverse(o => {
            if (!o.isMesh && /foot|ankle/i.test(o.name)) {
                named.push(o);
            }
        });
    }
    const foot = (bone, side) => (vrm ? vrm.humanoid && vrm.humanoid.getNormalizedBoneNode(bone) : named.find(o => side.test(o.name)));
    const [a, b] = [foot('leftFoot', /left|l$|^l[_ ]/i), foot('rightFoot', /right|r$|^r[_ ]/i)];
    if (!a || !b) {
        return 0.25;
    }
    let [best, most] = [0, -1];
    for (let i = 0; i < Strides; i++) {
        at(i / Strides);
        model.updateWorldMatrix(true, true);
        const apart = a.getWorldPosition(v).distanceTo(b.getWorldPosition(want));
        if (apart > most) {
            [best, most] = [i / Strides, apart];
        }
    }
    return best;
}
const Strides = 16;

const Gravity = 9.8;
const Step = 1 / 90;
//  what's left of its speed after a second's swinging
const Kept = 0.12;
//  the most steps caught up in one frame; carried further than this in one
//  (metres), it was put there, not swung
const MostSteps = 5;
const Jumped = 1.5;
//  still, once nothing has moved this far in a step (metres) for so many
const Still = 0.00004;
const StillSteps = 40;

const rad = deg => (deg * Math.PI) / 180;

//  Each limb, from the body out: its bone and where it ends; the middle of
//  its joint's cone, as turns from the way it was made pointing (|down|: from
//  straight down the body instead): degrees forward and outward; and how far
//  either way of that it goes
const Limbs = [
    { bone: 'neck', to: ['head'], forward: 16, reach: 14 },
    { bone: 'head', to: [], forward: 12, reach: 14 },
    ...['left', 'right'].flatMap(s => [
        { bone: s + 'UpperArm', to: [s + 'LowerArm'], down: true, side: s, forward: 6, outward: 62, reach: 52 },
        { bone: s + 'LowerArm', to: [s + 'Hand'], side: s, bend: 42, reach: 34 },
        { bone: s + 'Hand', to: [s + 'MiddleProximal', s + 'IndexProximal'], side: s, reach: 28 },
        { bone: s + 'UpperLeg', to: [s + 'LowerLeg'], down: true, side: s, forward: 34, outward: 5, reach: 32 },
        { bone: s + 'LowerLeg', to: [s + 'Foot'], down: true, side: s, forward: -46, reach: 42 },
        { bone: s + 'Foot', to: [s + 'Toes'], side: s, reach: 38 },
    ]),
];
//  the back a little bowed, the hands half closed: these don't swing
const Bowed = { spine: 4, chest: 5, upperChest: 3 };
const Curl = 26;
const Fingers = ['Index', 'Middle', 'Ring', 'Little'].flatMap(f => ['Proximal', 'Intermediate', 'Distal'].map(j => f + j));

const Up = new Vector3(0, 1, 0);
const q = new Quaternion();
const v = new Vector3();
const want = new Vector3();

//  |dir| (unit) brought within |reach| (radians) of |axis| (unit), in place
export function withinCone(dir, axis, reach) {
    const angle = dir.angleTo(axis);
    if (angle <= reach) {
        return dir;
    }
    const about = v.crossVectors(axis, dir);
    if (about.lengthSq() < 1e-10) {
        //  straight away from it: any way round is as near
        about.set(1, 0, 0).cross(axis);
        if (about.lengthSq() < 1e-6) {
            about.set(0, 0, 1).cross(axis);
        }
    }
    return dir.copy(axis).applyAxisAngle(about.normalize(), reach);
}

export class Limp {
    //  |vrm|, drawn as |model|, already stood where it's to be; |still|: for
    //  those who'd rather nothing swung
    constructor(vrm, model, still = false) {
        this.model = model;
        this.stands = still;
        const node = name => (vrm.humanoid && vrm.humanoid.getNormalizedBoneNode(name)) || null;
        this.limbs = [];
        const [l, r] = [node('leftUpperLeg'), node('rightUpperLeg')];
        if (!l || !r) {
            return;
        }
        //  its own ways: to its left, and ahead (one made facing either way)
        const left = new Vector3(Math.sign(l.position.x - r.position.x) || 1, 0, 0);
        const ahead = new Vector3().crossVectors(left, Up);
        for (const [name, deg] of Object.entries(Bowed)) {
            const b = node(name);
            if (b) {
                b.quaternion.setFromAxisAngle(left, rad(deg));
            }
        }
        for (const side of ['left', 'right']) {
            const out = 'left' === side ? left : left.clone().negate();
            const curl = v.crossVectors(out, Up).negate().normalize().clone();
            for (const f of Fingers) {
                const b = node(side + f);
                if (b) {
                    b.quaternion.setFromAxisAngle(curl, rad(Curl));
                }
            }
        }
        for (const limb of Limbs) {
            const bone = node(limb.bone);
            if (!bone) {
                continue;
            }
            const end = limb.to.map(node).find(Boolean);
            //  (as made, its ends are straight out from its bone: a head's
            //  above it, a foot with no toes ahead)
            const rest = end ? end.position.clone() : limb.bone.endsWith('Foot') ? ahead.clone().multiplyScalar(0.12) : 'head' === limb.bone ? Up.clone().multiplyScalar(0.12) : null;
            if (!rest || rest.lengthSq() < 1e-8) {
                continue;
            }
            const long = rest.length();
            rest.divideScalar(long);
            const out = 'right' === limb.side ? left.clone().negate() : left;
            const axis = limb.down ? new Vector3(0, -1, 0) : rest.clone();
            if (limb.bend) {
                //  an elbow: the forearm brought forward
                axis.multiplyScalar(Math.cos(rad(limb.bend))).addScaledVector(ahead, Math.sin(rad(limb.bend)));
            } else {
                const tip = Math.tan(rad(limb.forward || 0));
                axis.multiplyScalar(Math.cos(rad(limb.outward || 0))).addScaledVector(out, Math.sin(rad(limb.outward || 0))).addScaledVector(ahead, tip);
            }
            this.limbs.push({ bone, rest, long, axis: axis.normalize(), reach: rad(limb.reach), tip: new Vector3(), was: new Vector3(), foot: limb.bone.endsWith('Foot') });
        }
        this.place = new Matrix4();
        this.over = 0;
        this.hang();
        //  its toes point down: up by as much, so it hangs clear of the floor
        model.updateWorldMatrix(true, true);
        const low = Math.min(...this.limbs.filter(x => x.foot).map(x => x.tip.y)) - (model.parent ? model.parent.getWorldPosition(v).y : 0);
        if (low < 0.03) {
            model.position.y += 0.03 - low;
        }
        this.hang();
    }

    //  Hung as it comes to rest where it is now, at once
    hang() {
        this.model.updateWorldMatrix(true, true);
        this.place.copy(this.model.matrixWorld);
        for (const x of this.limbs) {
            //  from the middle of its cone, let fall
            x.bone.parent.getWorldQuaternion(q);
            x.long3 = x.long * this.model.getWorldScale(v).x;
            x.tip.copy(x.axis).applyQuaternion(q).multiplyScalar(x.long3).add(x.bone.getWorldPosition(v));
            this.point(x);
            x.was.copy(x.tip);
        }
        for (let i = 0; i < 150; i++) {
            this.step(0.8);
        }
        for (const x of this.limbs) {
            x.was.copy(x.tip);
        }
        this.calm = 0;
    }

    //  |x|'s bone turned so it ends at its tip, brought within its joint's
    //  reach and its own length
    point(x) {
        x.bone.parent.getWorldQuaternion(q).invert();
        const from = x.bone.getWorldPosition(v).clone();
        want.copy(x.tip).sub(from).applyQuaternion(q);
        if (want.lengthSq() < 1e-10) {
            want.copy(x.axis);
        }
        withinCone(want.normalize(), x.axis, x.reach);
        x.bone.quaternion.setFromUnitVectors(x.rest, want);
        x.tip.copy(want).applyQuaternion(q.invert()).multiplyScalar(x.long3).add(from);
        x.bone.updateWorldMatrix(false, true);
    }

    //  One step of its falling and swinging; the furthest any end went
    step(kept) {
        let most = 0;
        for (const x of this.limbs) {
            const to = want.copy(x.tip).sub(x.was).multiplyScalar(kept).add(x.tip);
            to.y -= Gravity * Step * Step;
            x.was.copy(x.tip);
            x.tip.copy(to);
            this.point(x);
            most = Math.max(most, x.tip.distanceTo(x.was));
        }
        return most;
    }

    //  Each frame, |dt| seconds on
    tick(dt) {
        if (!this.limbs.length) {
            return;
        }
        this.model.updateWorldMatrix(true, false);
        const now = this.model.matrixWorld;
        const moved = now.elements.some((n, i) => Math.abs(n - this.place.elements[i]) > 1e-5);
        if (moved) {
            const [a, b] = [now.elements, this.place.elements];
            const far = Math.hypot(a[12] - b[12], a[13] - b[13], a[14] - b[14]);
            if (this.stands || far > Jumped) {
                this.hang();
                return;
            }
            this.model.updateWorldMatrix(false, true);
            this.place.copy(now);
            this.calm = 0;
        }
        if (this.calm >= StillSteps) {
            return;
        }
        this.over = Math.min(this.over + dt, MostSteps * Step);
        for (; this.over >= Step; this.over -= Step) {
            this.calm = this.step(Kept ** Step) < Still ? this.calm + 1 : 0;
        }
    }
}
