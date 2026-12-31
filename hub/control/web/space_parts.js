//  The part of a thing's model chosen in its panel (building_parts.ts), in the
//  3D view: a box of lines round it, and its handles, an arrow to move it, a
//  ring to turn it for each way, and a knob to size it. What's dragged is drawn
//  as it goes just as the hub's answer will be (model_parts.js), and sent once,
//  when let go.

import { ConeGeometry, CylinderGeometry, Group, Mesh, Plane, SphereGeometry, TorusGeometry, Vector3 } from '../vendor/three/build/three.module.js';
import { movePart, nodeOf, outlineOfPart, partPlace, turnedBy } from './model_parts.js';
import { onTop, rad } from './space_common.js';

//  the ways a part is moved along and turned about, in its model's own space
//  (which faces +z, so its right is -x), in the order of |at|
const Ways = [
    { along: new Vector3(-1, 0, 0), sign: -1, colour: '#ff5a5a' },
    { along: new Vector3(0, 1, 0), sign: 1, colour: '#6fdc5a' },
    { along: new Vector3(0, 0, 1), sign: 1, colour: '#5a9bff' },
];
//  how large they're drawn: this share of the view's height, whatever the
//  part's size and however far
const Share = 0.13;
//  a ring's radius, an arrow being a little over 1
const RingSize = 0.75;
//  metres, degrees and times one goes by; and finer (Alt)
const Steps = { move: [0.01, 0.001], turn: [15, 1], size: [0.05, 0.01] };
const Sizes = [0.05, 20];

const to = (v, step) => Math.round(v / step) * step;

export class PartHandles {
    //  |v|: the view it is a part of (space_3d.js)
    constructor(v) {
        this.v = v;
        //  the box of lines, and what it's round
        this.lines = null;
        this.handles = null;
    }

    //  The model a thing's group wears, where its nodes are its file's own: a
    //  light copy's are merged, unless made for its changed parts
    model(group) {
        let model = null;
        group.traverse(o => {
            const look = o.userData.wornLook;
            if (!model && look && (look.parts || look.materials || look.paint || o.userData.wornUrl === look.url)) {
                model = o;
            }
        });
        return model;
    }

    //  The parts of its file that |hit|, on the thing |id|, is of: the
    //  smallest first
    at(hit, id) {
        const m = this.v.movers.get(id);
        const model = m && hit && this.model(m.group);
        const on = [];
        for (let o = hit; model && o && o !== model; o = o.parent) {
            if (Number.isInteger(o.userData.hubNode)) {
                on.push(o.userData.hubNode);
            }
        }
        return on;
    }

    //  Shown round the part chosen, each frame (made again as its model is).
    //  The thing whose part has the handles, if one does
    show() {
        const on = this.v.build.on ? this.v.map.partOn() : null;
        const m = on && this.v.movers.get(on.thing);
        const was = this.lines;
        const model = m && (was && was.n === on.n && was.group === m.group && was.lines.parent && was.model.parent ? was.model : this.model(m.group));
        if (m && !model) {
            this.v.wearing.whole(m.group);
        }
        if (was && (!model || was.model !== model || was.n !== on.n)) {
            this.unline();
        }
        if (model && !this.lines) {
            const node = nodeOf(model, on.n);
            const lines = node && outlineOfPart(model, node, this.v.colours.accent);
            if (lines) {
                model.add(lines);
                this.lines = { lines, model, node, n: on.n, group: m.group };
            }
        }
        //  (one held by bones stays where they put it;
        //  nor in a headset, whose hands can't drag them yet)
        const shown = !!this.lines && !!on.per && !on.held && !this.v.vr?.on;
        if (shown) {
            this.place(on);
        }
        if (this.handles) {
            this.handles.visible = shown;
        }
        return shown ? on.thing : null;
    }

    unline() {
        const { lines } = this.lines;
        lines.removeFromParent();
        lines.geometry.dispose();
        lines.material.dispose();
        this.lines = null;
    }

    //  The handles put at the part's middle, along its model's own ways as
    //  what it's on is turned
    place(on) {
        const h = (this.handles ??= this.make());
        const { model, node } = this.lines;
        const { world, middle, change } = partPlace(model, node);
        const [right, up, ahead] = change.at || [0, 0, 0];
        world.decompose(h.position, h.quaternion, h.scale);
        h.position.set(middle.x - right, middle.y + up, middle.z + ahead).applyMatrix4(world);
        const camera = this.v.camera;
        const far = camera.position.distanceTo(h.position);
        h.scale.setScalar(Math.max(1e-3, 2 * far * Math.tan(rad(camera.fov) / 2) * Share * (this.v.map.coarse ? 1.4 : 1)));
        h.userData.on = on;
        //  no arrow seen end on, which can't be dragged to any purpose
        const sight = h.position.clone().sub(camera.position).normalize();
        Ways.forEach((w, i) => {
            h.userData.arrows[i].visible = Math.abs(w.along.clone().applyQuaternion(h.quaternion).dot(sight)) < 0.97;
        });
        //  the size's knob up and to the right on the screen, past the rest
        const side = new Vector3(0.95, 0.95, 0).applyQuaternion(camera.quaternion).applyQuaternion(h.quaternion.clone().invert());
        h.userData.knob.position.copy(side);
    }

    make() {
        const h = new Group();
        const drawn = (shape, colour, into, userData) => {
            const m = new Mesh(shape, onTop(colour, 0.9));
            m.renderOrder = 11;
            m.userData = userData;
            into.add(m);
            return m;
        };
        //  what a press takes: wider than what's drawn, and not drawn itself
        const taken = (shape, into, userData) => {
            drawn(shape, '#ffffff', into, userData).material.visible = false;
        };
        const wide = this.v.map.coarse ? 1.6 : 1;
        h.userData = { arrows: [], rings: [] };
        Ways.forEach((w, way) => {
            const arrow = new Group();
            arrow.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), w.along);
            const move = { kind: 'partMove', way };
            drawn(new CylinderGeometry(0.024, 0.024, 0.85, 8), w.colour, arrow, move).position.y = 0.575;
            drawn(new ConeGeometry(0.08, 0.24, 14), w.colour, arrow, move).position.y = 1.1;
            taken(new CylinderGeometry(0.09 * wide, 0.09 * wide, 1.05, 8), arrow, move);
            arrow.children[2].position.y = 0.7;
            const ring = new Group();
            ring.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), w.along);
            const turn = { kind: 'partTurn', way };
            drawn(new TorusGeometry(RingSize, 0.019, 8, 64), w.colour, ring, turn);
            taken(new TorusGeometry(RingSize, 0.06 * wide, 6, 40), ring, turn);
            h.add(arrow, ring);
            h.userData.arrows.push(arrow);
            h.userData.rings.push(ring);
        });
        const knob = new Group();
        drawn(new SphereGeometry(0.08, 14, 10), this.v.colours.build, knob, { kind: 'partSize' });
        taken(new SphereGeometry(0.14 * wide, 10, 8), knob, { kind: 'partSize' });
        h.add(knob);
        h.userData.knob = knob;
        this.v.scene.add(h);
        return h;
    }

    //  A drag begun on |hit| (Builder.buildDown); null if it isn't one of these
    begin(hit, e) {
        if (!/^part(Move|Turn|Size)$/.test(hit.kind) || !this.lines) {
            return null;
        }
        const h = this.handles;
        const { on } = h.userData;
        const { model, node } = this.lines;
        const { change, world } = partPlace(model, node);
        const d = { kind: hit.kind, way: hit.o.userData.way, id: on.thing, n: on.n, per: on.per, was: change, change, from: h.position.clone(), round: h.quaternion.clone(), moved: false };
        if ('partMove' === d.kind) {
            //  metres in the world one of the file's units goes, that way
            d.way3 = Ways[d.way].along.clone().transformDirection(world);
            d.unit = new Vector3().setFromMatrixColumn(world, d.way).length();
        }
        if ('partTurn' === d.kind) {
            //  a ring seen all but edge on is dragged along, as its near side
            //  goes, by its own size
            const about = Ways[d.way].along.clone().applyQuaternion(d.round);
            const near = this.v.camera.position.clone().sub(d.from).normalize();
            if (Math.abs(about.dot(near)) < 0.25) {
                near.projectOnPlane(about).normalize();
                d.edge = { from: near.clone().multiplyScalar(RingSize * h.scale.x).add(d.from), way: about.cross(near), size: RingSize * h.scale.x };
            }
        }
        d.start = this.reading(d, e);
        return null === d.start ? null : d;
    }

    //  What the pointer says of drag |d|: how far along its arrow, what angle
    //  on its ring, or how far from the middle; null where it says nothing
    reading(d, e) {
        if ('partMove' === d.kind) {
            return this.v.builder.along(e, d.from, d.way3);
        }
        if (d.edge) {
            const n = this.v.builder.along(e, d.edge.from, d.edge.way);
            return null === n ? null : (n / d.edge.size) * (180 / Math.PI);
        }
        if ('partTurn' === d.kind) {
            const about = Ways[d.way].along.clone().applyQuaternion(d.round);
            const hit = new Vector3();
            if (!this.v.builder.rayAt(e).intersectPlane(new Plane().setFromNormalAndCoplanarPoint(about, d.from), hit)) {
                return null;
            }
            hit.sub(d.from).applyQuaternion(d.round.clone().invert());
            const u = Ways[(d.way + 1) % 3].along;
            return (Math.atan2(hit.dot(Ways[d.way].along.clone().cross(u)), hit.dot(u)) * 180) / Math.PI;
        }
        const r = this.v.canvas.getBoundingClientRect();
        const p = d.from.clone().project(this.v.camera);
        return Math.hypot(e.clientX - r.left - ((p.x + 1) / 2) * r.width, e.clientY - r.top - ((1 - p.y) / 2) * r.height) || 1;
    }

    move(d, e) {
        const now = this.reading(d, e);
        if (null === now) {
            return;
        }
        const step = k => Steps[k][e.altKey ? 1 : 0];
        if ('partMove' === d.kind) {
            const at = [...(d.was.at || [0, 0, 0])];
            //  to the step in metres as the thing is drawn
            at[d.way] = to((at[d.way] + (now - d.start) / d.unit) * d.per, step('move')) / d.per;
            d.set = { at };
        } else if ('partTurn' === d.kind) {
            d.set = { turn: turnedBy(d.was.turn, Ways[d.way].along, to(now - d.start, step('turn'))) };
        } else {
            d.set = { size: Math.min(Sizes[1], Math.max(Sizes[0], to(((d.was.size || 1) * now) / d.start, step('size')))) };
        }
        this.draw({ ...d.was, ...d.set });
    }

    //  The part drawn |change|d, and its lines round it there
    draw(change) {
        if (this.lines) {
            movePart(this.lines.model, this.lines.node, change);
            this.unline();
        }
    }

    //  let go: sent as the panel's fields are; refused, drawn as the hub has it
    finish(d) {
        if (!d.set) {
            return;
        }
        const { at, turn, size } = d.set;
        const none = v => (v.some(Boolean) ? v : null);
        const set = at ? { at: none(at.map(v => v * d.per)) } : turn ? { turn: none(turn) } : { size };
        this.v.map.edit({ op: 'facts', thing: d.id.replace(/^built:/, ''), parts: { [d.n]: set } }, r => {
            if (!(r && r.ok)) {
                this.v.builder.remake(d.id);
            }
        });
    }

    //  given up: back where it was
    cancel(d) {
        const on = this.v.map.partOn();
        if (d.set && on && on.thing === d.id && on.n === d.n) {
            this.draw(d.was);
        }
    }
}
