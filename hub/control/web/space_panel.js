//  The panels standing in the place in build mode (build_inspect.md, step
//  5.3): the page's own, their fields and all, each drawn over the view as if
//  it stood in the room, beside its thing. Grabbed with the right button (or
//  by its top edge) and carried, nearer and farther with the mouse wheel. Seen
//  by the viewer alone; the page makes and fills them (web/pages/map_stood.js).

import { MathUtils, Vector3 } from '../vendor/three/build/three.module.js';

//  a view narrower than this has no room for one beside its thing
export const NarrowView = 640;

//  how small and how large one may look, times its own size: always to be
//  read, and never all there is to see
const Smallest = 0.5;
const Largest = 1.25;

//  how near and how far one may be carried, metres
const Nearest = 0.8;
const Farthest = 40;

//  past this far round from its front (a cosine) it turns to face the view
const TurnsAt = Math.cos((20 * Math.PI) / 180);
const Turned = Math.cos((4 * Math.PI) / 180);

//  its lean toward one looking from above, at most (a sine)
const MostLean = Math.sin((70 * Math.PI) / 180);

const Up = new Vector3(0, 1, 0);

//  The way (a unit vector) a panel looks to be square to a view whose camera's
//  back is toward |back|: a plain upright box there, till one looks round it
export function facing(back) {
    if (Math.abs(back.y) <= MostLean) {
        return back.clone().normalize();
    }
    const flat = Math.hypot(back.x, back.z);
    const k = Math.sqrt(1 - MostLean * MostLean);
    return flat < 0.0001 ? new Vector3(0, Math.sign(back.y) * MostLean, k) : new Vector3((back.x / flat) * k, Math.sign(back.y) * MostLean, (back.z / flat) * k);
}

//  The CSS matrix3d (its 16 numbers) that puts a flat box |wide| pixels wide,
//  its top's middle at |top|, facing |face|, |s| metres to its pixel, where the
//  camera's |m| (projection by view, column by column) sees it in a view |w| by
//  |h|; null where any of it (|high| pixels) is behind the camera
export function placed(m, w, h, top, face, s, wide, high) {
    const right = new Vector3().crossVectors(Up, face).normalize();
    const up = new Vector3().crossVectors(face, right);
    const screen = (v, one) => {
        const [x, y, k] = [0, 1, 3].map(r => m[r] * v.x + m[r + 4] * v.y + m[r + 8] * v.z + m[r + 12] * one);
        return [(w / 2) * (x + k), (h / 2) * (k - y), k];
    };
    const a = screen(right.clone().multiplyScalar(s), 0);
    const d = screen(up.clone().multiplyScalar(-s), 0);
    const o = screen(top.clone().addScaledVector(right, (-wide / 2) * s), 1);
    for (const [x, y] of [[0, 0], [wide, 0], [0, high], [wide, high]]) {
        if (o[2] + a[2] * x + d[2] * y < 0.05) {
            return null;
        }
    }
    return [a[0], a[1], 0, a[2], d[0], d[1], 0, d[2], 0, 0, 1, 0, o[0], o[1], 0, o[2]].map(n => n / o[2]);
}

//  Where a panel |wide| by |high| opens beside what's at |x|, |y| on the view,
//  |half| pixels to its side: right of it, else left, clear of |others|
//  ({ x, y, w, h }) where it can be; its left top corner
export function beside({ x, y, half }, wide, high, w, h, others = []) {
    const keep = (v, most) => Math.max(8, Math.min(v, most - 8));
    const top = keep(y - high / 2, h - high);
    const spots = [x + half + 20, x - half - 20 - wide].filter(l => l >= 8 && l + wide <= w - 8);
    spots.push(w - wide - 8, 8);
    const clear = l => others.every(o => l + wide <= o.x || o.x + o.w <= l || top + high <= o.y || o.y + o.h <= top);
    return { x: Math.max(8, spots.find(clear) ?? spots[0]), y: top };
}

export class StandingPanels {
    //  |v|: the view it is a part of (space_3d.js)
    constructor(v) {
        this.v = v;
        this.all = new Map();
        this.held = null;
        this.layer = document.createElement('div');
        this.layer.className = 'stood';
        v.view.append(this.layer);
        //  carried on, wherever the pointer goes, and let go
        v.on(window, 'pointermove', e => this.move(e));
        v.on(window, 'pointerup', e => this.release(e));
        v.on(window, 'pointercancel', e => this.release(e));
    }

    //  Its thing's middle, and about how far it reaches from there; null
    //  where it isn't drawn
    thing(id) {
        const m = this.v.movers.get(id);
        const t = this.v.map.state()?.entities.get(id);
        if (!m || !t) {
            return null;
        }
        const size = t.size || this.v.map.kindSizes[t.kind] || { x: 0.5, y: 0.5, z: 0.5 };
        return { at: m.group.position.clone().setY(m.group.position.y + size.y / 2), reach: Math.hypot(size.x, size.z) / 2 };
    }

    //  pixels to a metre, |depth| metres into the view
    scaleAt(depth) {
        return this.v.h / 2 / Math.tan(MathUtils.degToRad(this.v.camera.fov) / 2) / depth;
    }

    //  the way a panel looks that is square to the view now
    square() {
        return facing(new Vector3().setFromMatrixColumn(this.v.camera.matrixWorld, 2));
    }

    depthOf(at) {
        return -at.clone().applyMatrix4(this.v.camera.matrixWorldInverse).z;
    }

    //  what's |depth| metres into the view at |x|, |y| of it
    pointAt(x, y, depth) {
        const k = this.scaleAt(depth);
        return new Vector3((x - this.v.w / 2) / k, (this.v.h / 2 - y) / k, -depth).applyMatrix4(this.v.camera.matrixWorld);
    }

    onView(at) {
        const p = at.clone().project(this.v.camera);
        return { x: ((p.x + 1) / 2) * this.v.w, y: ((1 - p.y) / 2) * this.v.h };
    }

    //  |el| stands beside the thing |id|; left where it is if it stands
    //  already, in sight, unless |again|. False where the view is too narrow for one
    stand(el, id, again = false) {
        if (this.v.w < NarrowView) {
            return false;
        }
        const was = this.all.get(el);
        if (was) {
            //  (another thing's from now on, maybe: chosen in its tree)
            was.id = id;
        }
        if (was?.seen && !again) {
            return true;
        }
        if (!was) {
            const line = document.createElement('i');
            line.setAttribute('aria-hidden', 'true');
            this.layer.append(line, el);
            el.addEventListener('pointerdown', e => this.grab(el, e));
            el.addEventListener('contextmenu', e => this.menu(el, e));
            el.addEventListener('wheel', e => this.farther(el, e), { passive: false });
            this.all.set(el, { id, line });
        }
        const p = this.all.get(el);
        el.style.maxHeight = `${Math.round(this.v.h * 0.8)}px`;
        this.v.camera.updateMatrixWorld();
        const wide = el.offsetWidth;
        const high = el.offsetHeight;
        const t = this.thing(id);
        let depth = t ? this.depthOf(t.at) : 0;
        const ahead = depth > Nearest;
        depth = ahead ? Math.min(depth, Farthest) : 4;
        const on = ahead ? this.onView(t.at) : { x: this.v.w / 2, y: this.v.h / 2 };
        const half = ahead ? Math.min(t.reach * this.scaleAt(depth), this.v.w * 0.3) : 0;
        const others = [...this.all.values()].filter(o => o !== p && o.box).map(o => o.box);
        const at = beside({ ...on, half }, wide, high, this.v.w, this.v.h, others);
        //  as large as the page would have it, from here
        p.s = 1 / this.scaleAt(depth);
        p.top = this.pointAt(at.x + wide / 2, at.y, depth);
        p.face = this.square();
        this.draw();
        return true;
    }

    drop(el) {
        const p = this.all.get(el);
        if (!p) {
            return;
        }
        if (this.held?.el === el) {
            this.held = null;
        }
        p.line.remove();
        el.remove();
        this.all.delete(el);
    }

    //  Taken with the right button anywhere on it, or by its top edge
    grab(el, e) {
        const bar = e.target.closest('.top') && !e.target.closest('button');
        if ('mouse' === e.pointerType ? !(2 === e.button || (0 === e.button && bar)) : !bar) {
            return;
        }
        const p = this.all.get(el);
        if (!p || this.held || !p.seen) {
            return;
        }
        if (bar) {
            e.preventDefault();
        }
        const box = this.v.canvas.getBoundingClientRect();
        const depth = this.depthOf(p.top);
        const on = this.onView(p.top);
        const k = p.looks;
        //  where on it it was taken, in its own pixels from its top's middle
        this.held = { el, id: e.pointerId, x: e.clientX, y: e.clientY, depth, by: { x: (e.clientX - box.left - on.x) / k, y: (e.clientY - box.top - on.y) / k }, moved: false };
        el.moved = false;
    }

    move(e) {
        const g = this.held;
        if (!g || g.id !== e.pointerId) {
            return;
        }
        if (!g.moved && Math.abs(e.clientX - g.x) + Math.abs(e.clientY - g.y) <= 4) {
            return;
        }
        g.x = e.clientX;
        g.y = e.clientY;
        this.carried();
    }

    carried() {
        const g = this.held;
        const p = this.all.get(g.el);
        if (!g.moved) {
            g.moved = true;
            g.el.classList.add('held');
            this.carriedAt = 0;
        }
        const box = this.v.canvas.getBoundingClientRect();
        const k = this.looks(p, g.depth);
        this.v.camera.updateMatrixWorld();
        //  never out of the view altogether
        const x = Math.max(0, Math.min(this.v.w, g.x - box.left - g.by.x * k));
        const y = Math.max(0, Math.min(this.v.h - 30, g.y - box.top - g.by.y * k));
        p.top = this.pointAt(x, y, g.depth);
        p.face = this.square();
    }

    release(e) {
        const g = this.held;
        if (!g || g.id !== e.pointerId) {
            return;
        }
        this.held = null;
        g.el.classList.remove('held');
        if (g.moved) {
            this.carriedAt = performance.now();
        }
    }

    //  the mouse wheel while it's held: away, or nearer (else its own, to
    //  read down it)
    farther(el, e) {
        if (this.held?.el !== el) {
            return;
        }
        e.preventDefault();
        this.held.depth = Math.max(Nearest, Math.min(Farthest, this.held.depth * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
        this.carried();
    }

    //  no menu of the browser's on it, but in a field (to paste there), and
    //  not there either as it's let go
    menu(el, e) {
        const carried = this.held?.moved || performance.now() - (this.carriedAt || -1000) < 300;
        if (carried || !e.target.closest('input, textarea')) {
            e.preventDefault();
        }
    }

    //  how large it looks |depth| metres in, times its own size
    looks(p, depth) {
        return Math.max(Smallest, Math.min(Largest, p.s * this.scaleAt(depth)));
    }

    //  Each frame: where each is as the camera sees it now
    draw() {
        if (!this.all.size) {
            return;
        }
        const { camera, w, h } = this.v;
        camera.updateMatrixWorld();
        const m = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse).elements;
        const to = this.square();
        for (const [el, p] of this.all) {
            const depth = this.depthOf(p.top);
            const wide = el.offsetWidth;
            const high = el.offsetHeight;
            const on = p.face.dot(to);
            if (on < TurnsAt) {
                p.turning = true;
            }
            if (p.turning) {
                //  (from right behind it there's no way between the two)
                p.face = on < -0.9 ? to.clone() : p.face.clone().lerp(to, 0.18).normalize();
                p.turning = p.face.dot(to) < Turned;
            }
            p.looks = depth > 0.1 ? this.looks(p, depth) : 1;
            const at = depth > 0.1 ? placed(m, w, h, p.top, p.face, p.looks / this.scaleAt(depth), wide, high) : null;
            const top = at && this.onView(p.top);
            p.seen = !!at && top.x > -wide * 0.4 && top.x < w + wide * 0.4 && top.y > -high * 0.7 && top.y < h - 20;
            p.box = at && { x: top.x - (wide / 2) * p.looks, y: top.y, w: wide * p.looks, h: high * p.looks };
            el.style.visibility = at ? '' : 'hidden';
            p.line.hidden = !at;
            if (!at) {
                continue;
            }
            el.style.transform = `matrix3d(${at.map(n => n.toFixed(8)).join(',')})`;
            //  the nearer over the farther
            el.style.zIndex = String(this.held?.el === el ? 5000 : Math.max(1, Math.round(4000 - depth * 90)));
            this.lead(p, top.y + 16 * p.looks);
        }
    }

    //  The line from a panel to its thing, so it's plain whose it is
    lead(p, y) {
        const t = this.thing(p.id);
        const ahead = t && this.depthOf(t.at) > 0.1;
        p.line.hidden = !ahead;
        if (!ahead) {
            return;
        }
        const to = this.onView(t.at);
        const x = to.x < p.box.x + p.box.w / 2 ? p.box.x : p.box.x + p.box.w;
        const long = Math.hypot(to.x - x, to.y - y);
        p.line.style.width = `${long.toFixed(1)}px`;
        p.line.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${Math.atan2(to.y - y, to.x - x).toFixed(4)}rad)`;
    }

    stop() {
        this.held = null;
        this.all.clear();
        this.layer.remove();
    }
}
