//  The grounds of the things in a place (ground.js), for the 3D view: how
//  high one stands at a spot, and whether a click on a thing is on its ground

import { Matrix4, Vector3 } from '../vendor/three/build/three.module.js';
import { groundOf, MaxRise } from './ground.js';

//  how fast one goes up or down onto it: two thirds of the way each this long
const EaseSeconds = 0.08;
//  how far from the ground a click may land and be on it (between its cells)
const ClickNear = 0.2;

//  how far from its middle a model's ground is looked for, before it's known
const Reach = 20;

export class Grounds {
    constructor(view) {
        this.v = view;
        //  by the group that wears each model: the thing's id (none: a
        //  gate's), the model, and its ground once wanted
        this.worn = new Map();
        this.back = new Matrix4();
        this.spot = new Vector3();
    }

    //  |model| is what |group|, of a built thing or a gate (|clickAs|), wears now
    put(group, model, clickAs) {
        this.worn.set(group, { model, id: 'built' === clickAs.kind ? clickAs.id : null, found: undefined });
    }

    //  How high the ground worn by |group| is at |x|, |z| of the place, or
    //  null: none for what is carried, or holds a game, or stands in another
    //  place, seen through a gate
    heightOn(group, x, z) {
        const w = this.worn.get(group);
        if (!w || null === w.found) {
            return null;
        }
        const e = group.matrixWorld.elements;
        if (Math.hypot(x - e[12], z - e[14]) > (w.found ? w.reach : Reach)) {
            return null;
        }
        let top = group;
        while (top.parent) {
            top = top.parent;
        }
        const mover = w.id && this.v.movers.get(w.id);
        const item = mover && mover.item;
        if (top !== this.v.scene || (w.id && (!item || item.carry || item.heldBy || item.game))) {
            return null;
        }
        group.updateWorldMatrix(true, false);
        this.back.copy(group.matrixWorld).invert();
        if (undefined === w.found) {
            w.found = this.find(w.model, this.back);
            w.reach = w.found ? w.found.reach + 0.5 : 0;
            if (!w.found) {
                return null;
            }
        }
        //  (things stand upright or lean a little: straight down is near enough)
        const p = this.spot.set(x, e[13], z).applyMatrix4(this.back);
        const h = w.found.at(p.x, p.z);
        return null === h ? null : h + e[13];
    }

    //  |model|'s ground, in the frame |back| takes the place's into
    find(model, back) {
        model.updateMatrixWorld(true);
        const list = [];
        const m = new Matrix4();
        const v = new Vector3();
        model.traverse(o => {
            const at = o.isMesh && !o.isSkinnedMesh && o.visible && o.geometry && o.geometry.attributes.position;
            if (!at) {
                return;
            }
            m.multiplyMatrices(back, o.matrixWorld);
            //  a mirrored part's corners go round the other way
            const order = m.determinant() < 0 ? [0, 2, 1] : [0, 1, 2];
            const index = o.geometry.index;
            const count = index ? index.count : at.count;
            const ys = new Float32Array(at.count);
            for (let i = 0; i < at.count; i++) {
                ys[i] = v.fromBufferAttribute(at, i).applyMatrix4(m).y;
            }
            for (let i = 0; i + 2 < count; i += 3) {
                const c = order.map(k => (index ? index.getX(i + k) : i + k));
                if (Math.min(ys[c[0]], ys[c[1]], ys[c[2]]) > MaxRise) {
                    continue;
                }
                for (const k of c) {
                    v.fromBufferAttribute(at, k).applyMatrix4(m);
                    list.push(v.x, v.y, v.z);
                }
            }
        });
        return groundOf(list);
    }

    //  The highest ground at |x|, |z|; 0 where it's the place's own floor
    heightAt(x, z) {
        let most = 0;
        for (const [group, w] of this.worn) {
            if (!w.model.parent || group.userData.gone) {
                this.worn.delete(group);
                continue;
            }
            const h = this.heightOn(group, x, z);
            if (null !== h && h > most && h <= MaxRise + 0.01) {
                most = h;
            }
        }
        return most;
    }

    //  Where to draw mover |m|, whom the hub has at |p|: on top of the
    //  ground there, a person as far above it as above the floor
    raised(m, p, dt) {
        const to = this.heightAt(p.x, p.z);
        const was = m.lift;
        //  come in, or no motion wanted: at once
        m.lift = undefined === was || this.v.still ? to : to + (was - to) * Math.exp(-dt / EaseSeconds);
        if (Math.abs(m.lift - to) < 0.002) {
            m.lift = to;
        }
        return m.lift ? { ...p, y: m.item.carry ? Math.max(p.y || 0, m.lift) : (p.y || 0) + m.lift } : p;
    }

    //  Whether |hit| is on the ground of what it's on
    clicked(hit) {
        let o = hit.object;
        while (o && !this.worn.has(o)) {
            o = o.parent;
        }
        const h = o ? this.heightOn(o, hit.point.x, hit.point.z) : null;
        return null !== h && h <= MaxRise + 0.01 && Math.abs(hit.point.y - h) <= ClickNear;
    }
}
