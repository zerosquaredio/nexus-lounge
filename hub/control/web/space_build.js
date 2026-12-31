//  Build mode in the 3D view: its bar and panel, handles, dragging, turning and
//  resizing what is built, and shaping the room.

import {
    BoxGeometry, ConeGeometry, CylinderGeometry, DoubleSide, EdgesGeometry, Group, LineBasicMaterial,
    LineSegments, Mesh, MeshBasicMaterial, OctahedronGeometry, Plane, Raycaster, RingGeometry, SphereGeometry, Vector2,
    Vector3,
} from '../vendor/three/build/three.module.js';
import { outlineOf, turnOf as wallTurn } from './room_shape.js';
import {
    lines, onTop, rad, unseen, WalkHelp, WallHeight,
} from './space_common.js';
import { label } from './space_labels.js';
import { PartHandles } from './space_parts.js';
import { standsAt, standsFrom } from './stands.js';

const Grid = 0.25;
//  how far one holds a thing off in play (building_ops.ts ToolReach), metres
const HandReach = 12;

const TurnStep = 15;
//  held by a hand in a headset: leaned by so many degrees, and so far at most;
//  this near a level, on it; moved less than this, not moved (metres)
const LeanStep = 5;
const LeanMost = 90;
const NearLevel = 0.08;
const HardlyMoved = 0.02;
//  this near the top of something beneath it, set down on it: by the pointer,
//  whose steps are coarse, and by a hand; looked for no more often than this
const SetsDown = 0.15;
const SetsDownByHand = 0.06;
const TopMs = 60;

const snapTo = (v, fine) => (fine ? Math.round(v * 100) / 100 : Math.round(v / Grid) * Grid);

//  facing as the hub has it (degrees clockwise from north, north -z) from
//  a way across the floor, and a figure's turn for it (looks face +z)
const facingTo = (dx, dz) => ((((Math.atan2(dx, -dz) * 180) / Math.PI) % 360) + 360) % 360;

//  what a press takes before the thing itself or the floor: its handles
const HandleKinds = /^(turn|lift|corner|anchor|front|leanF|leanS|sizeX|sizeY|sizeZ|partMove|partTurn|partSize)$/;

//  the drags of one thing that take along what's under it
const TakesAlong = /^(thing|turn|lift|leanF|leanS)$/;
//  whether two ways round, or two leans, in degrees, are the same as the hub
//  says them (whole degrees)
const sameWay = (a, b) => Math.abs(((((a - b) % 360) + 540) % 360) - 180) < 0.6;
const sameLean = (a, b) => ['forward', 'side'].every(k => sameWay(a?.[k] || 0, b?.[k] || 0));

//  Whether |o| is put away, itself or with what it's in
const hidden = o => !!o && (!o.visible || hidden(o.parent));

const BuildHelp =
    'Building: move and look round as you always do; P first person. G flies the view by itself, your figure staying put: the same keys fly it, Space up, C down, Shift faster, the wheel ahead or back, right-drag or Shift-drag to slide; G again comes back to you. Click a thing to choose it, drag it to move it, its ring to turn it, its arrow to raise it (Alt: finer). Hold the right button on it to carry it, the mouse wheel then taking it farther or nearer. Right-click it, or press R, for its wheel: copy, turn, inspect, remove; the middle button, for what there is to add. A part of it chosen in its panel has arrows to move it, rings to turn it and a knob to size it. Hold or right-click the floor to walk there.';

const BuildHelpTouch =
    'Building: drag empty space to look round, two fingers to come nearer. Fly takes the view off by itself: two fingers then fly it ahead and slide it. Tap a thing to choose it; drag it, its ring or its arrow to move, turn or raise it; hold it for its wheel. A part chosen in its panel has arrows, rings and a knob to drag. Hold the floor to walk there.';

export class Builder {
    //  |v|: the view it is a part of (space_3d.js)
    constructor(v) {
        this.v = v;
        this.parts = new PartHandles(v);
    }

    //  In build mode or not, as the hub says (space.building) and one is in
    //  the place shown: the orange border, the builder's camera; |quiet|
    //  from sync, which draws the rest itself
    showBuild(quiet = false) {
        if (this.v.stopped) {
            return;
        }
        const b = this.v.map.building ? this.v.map.building() : null;
        const zone = this.v.map.zone();
        const on = !!(b && b.on && zone && zone.layout && this.v.map.here());
        if (on !== this.v.build.on) {
            this.v.build.on = on;
            this.v.press = null;
            this.v.drag = null;
            this.v.pinch = null;
            this.v.look.held = false;
            //  (the camera stays as it was; space_fly.js, by itself)
            this.v.fly.stop();
            this.v.fly.show();
            //  the buttons for what fingers do (nearer and farther) put away,
            //  so a phone's row of them fits
            for (const b of this.v.zoomButtons) {
                b.hidden = on && !!this.v.map.coarse;
            }
            this.v.stage.classList.toggle('building', on);
            this.v.help.textContent = on ? (this.v.map.coarse ? BuildHelpTouch : BuildHelp) : WalkHelp;
            if (!quiet) {
                this.v.people.syncMovers();
                const z = this.v.map.zone();
                if (z && z.layout) {
                    this.syncBuild(z);
                }
            }
        }
        this.v.canvas.style.cursor = on && this.v.map.armed() ? 'crosshair' : '';
    }

    //  The room's parts for building (its named spots, the corner that
    //  sizes it) and the handles on the thing selected: made again when
    //  what they show changes
    syncBuild(zone) {
        const c = this.v.colours;
        const big = this.v.map.coarse ? 1.5 : 1;
        const layerKey = this.v.build.on ? JSON.stringify([zone.id, zone.layout.size, zone.features || {}, big]) : '';
        if (layerKey !== this.v.buildLayerKey) {
            this.v.buildLayerKey = layerKey;
            if (this.v.buildLayer) {
                this.v.scene.remove(this.v.buildLayer);
                this.v.dispose(this.v.buildLayer);
                this.v.buildLayer = null;
                this.v.sizeOutline = null;
            }
            if (layerKey) {
                const layer = new Group();
                const features = zone.features || {};
                for (const name of Object.keys(features)) {
                    const f = features[name];
                    const spot = new Group();
                    spot.position.set(f.x, 0, f.z);
                    const gem = new Mesh(new OctahedronGeometry(0.32 * big), new MeshBasicMaterial({ color: c.build, transparent: true, opacity: 0.85 }));
                    gem.position.y = 0.5;
                    spot.add(gem);
                    spot.add(lines([0, 0.02, 0, 0, 0.3, 0], c.build, 0.8));
                    const tag = label(name, c.build, 0.24, 'build');
                    tag.position.y = 0.95;
                    spot.add(tag);
                    spot.userData = { kind: 'feature', name };
                    layer.add(spot);
                }
                //  the corner: dragged out or in, about the middle
                const hx = zone.layout.size.x / 2;
                const hz = zone.layout.size.z / 2;
                const corner = new Group();
                corner.position.set(hx, 0, hz);
                const post = new Mesh(new CylinderGeometry(0.08 * big, 0.08 * big, 1.2, 10), new MeshBasicMaterial({ color: c.build }));
                post.position.y = 0.6;
                const knob = new Mesh(new SphereGeometry(0.3 * big, 14, 10), new MeshBasicMaterial({ color: c.build }));
                knob.position.y = 1.25;
                corner.add(post, knob);
                corner.userData = { kind: 'corner' };
                layer.add(corner);
                //  the room's new outline while the corner is dragged
                const outline = lines([-1, 0.05, -1, 1, 0.05, -1, 1, 0.05, -1, 1, 0.05, 1, 1, 0.05, 1, -1, 0.05, 1, -1, 0.05, 1, -1, 0.05, -1], c.build, 1);
                outline.visible = false;
                layer.add(outline);
                this.v.sizeOutline = outline;
                this.v.buildLayer = layer;
                this.v.scene.add(layer);
            }
        }
        //  the handles: a ring round the thing's foot to turn it (not a
        //  light), an arrow beside it to raise it, a mark that it's chosen
        const sel = this.v.build.on ? this.v.map.selected() : null;
        const t = sel && this.v.map.state().entities.get(sel);
        //  (several at once: one ring and arrow for them all, at their middle,
        //  and each marked; shape mode is one thing's)
        const all = this.several();
        const shape = this.v.shape && !all;
        //  (the ring outside them all, so it's not in the way of taking one)
        const reach = all ? this.reachOf(all) : 0;
        this.v.shapeButton.hidden = !(t && 'built' === t.type) || !!all;
        const handlesKey = t && 'built' === t.type ? JSON.stringify([t.id, t.kind, big, shape, shape ? [t.size, t.front, t.tilt] : 0, all, reach, this.v.vr.on]) : '';
        if (handlesKey !== this.v.handlesKey) {
            this.v.handlesKey = handlesKey;
            if (this.v.handles) {
                this.v.scene.remove(this.v.handles);
                this.v.dispose(this.v.handles);
                this.v.handles = null;
                this.v.turner = null;
                this.v.shapeParts = null;
            }
            if (handlesKey) {
                const h = new Group();
                h.userData = { id: t.id, all, marks: [] };
                const mark = () => new Mesh(new RingGeometry(0.6, 0.66, 32, 1), new MeshBasicMaterial({ color: c.build, side: DoubleSide, transparent: true, opacity: 0.9, depthWrite: false }));
                for (const id of all || [t.id]) {
                    const chosen = mark();
                    chosen.rotation.x = -Math.PI / 2;
                    chosen.position.y = 0.025;
                    h.add(chosen);
                    h.userData.marks.push([id, chosen]);
                }
                if (shape) {
                    this.makeShape(t, h, big);
                } else if ((all || 'light' !== t.kind) && !this.v.vr.on) {
                    //  (not in a headset: a hand can't drag them yet)
                    const turner = new Group();
                    const ring = new Mesh(new RingGeometry(0.75 + reach, 0.75 + reach + 0.35 * big, all ? 72 : 40, 1), new MeshBasicMaterial({ color: c.build, side: DoubleSide, transparent: true, opacity: 0.45, depthWrite: false }));
                    ring.rotation.x = -Math.PI / 2;
                    ring.position.y = 0.03;
                    ring.userData = { kind: 'turn' };
                    turner.add(ring);
                    //  its knob, the way it faces
                    const knob = new Mesh(new SphereGeometry(0.17 * big, 14, 10), new MeshBasicMaterial({ color: c.build }));
                    knob.position.set(0, 0.06, 0.75 + reach + 0.18 * big);
                    knob.userData = { kind: 'turn' };
                    turner.add(knob);
                    h.add(turner);
                    this.v.turner = turner;
                }
                const lift = new Group();
                lift.visible = !shape && !this.v.vr.on;
                lift.position.set(1.3 + reach + 0.35 * big, 0, 0);
                const shaft = new Mesh(new CylinderGeometry(0.07 * big, 0.07 * big, 1, 8), new MeshBasicMaterial({ color: c.build }));
                shaft.position.y = 0.5;
                const head = new Mesh(new ConeGeometry(0.2 * big, 0.35, 14), new MeshBasicMaterial({ color: c.build }));
                head.position.y = 1.15;
                lift.add(shaft, head);
                lift.userData = { kind: 'lift' };
                const liftTag = label('height', c.build, 0.18, 'build');
                liftTag.position.y = 1.5;
                lift.add(liftTag);
                h.add(lift);
                this.v.handles = h;
                this.v.scene.add(h);
            }
        }
    }

    //  Those selected at once, by id, where there are more than one; else null
    //  (as the map has them: some may not be drawn here yet)
    several() {
        const ids = this.v.build.on ? this.v.map.picked() : [];
        return ids.length > 1 ? ids : null;
    }

    //  How far out the farthest of |ids|, and of what's under them, is from
    //  their middle, as the hub has them, to the half metre
    reachOf(ids) {
        const at = this.v.map.withUnder(ids).map(id => this.v.map.state().entities.get(id)).filter(t => t && t.at).map(t => t.at);
        const x = at.reduce((n, p) => n + p.x, 0) / (at.length || 1);
        const z = at.reduce((n, p) => n + p.z, 0) / (at.length || 1);
        return Math.ceil(Math.max(0, ...at.map(p => Math.hypot(p.x - x, p.z - z))) * 2) / 2;
    }

    //  Where each of |ids|, and of what's under them, stands as drawn, and their
    //  middle: the mean of them, as the hub turns them round (building_group.ts)
    middleOf(ids) {
        const at = new Map();
        const middle = new Vector3();
        for (const id of this.v.map.withUnder(ids)) {
            const m = this.v.movers.get(id);
            if (m) {
                const t = this.v.map.state().entities.get(id);
                at.set(id, { p: m.group.position.clone(), facing: (t && t.facing) || 0, turns: !(t && 'light' === t.kind) });
                middle.add(m.group.position);
            }
        }
        return { at, middle: middle.divideScalar(at.size || 1) };
    }

    //  Where drag |d| of several would put each: moved |by|, turned |deg|
    //  round their middle
    groupTo(d, by, deg) {
        const [sin, cos] = [Math.sin(rad(deg)), Math.cos(rad(deg))];
        const to = new Map();
        for (const [id, was] of d.group.at) {
            const [x, z] = [was.p.x - d.group.middle.x, was.p.z - d.group.middle.z];
            to.set(id, {
                x: d.group.middle.x + x * cos - z * sin + by.x,
                y: was.p.y + (by.y || 0),
                z: d.group.middle.z + x * sin + z * cos + by.z,
                ...(deg && was.turns ? { facing: (was.facing + deg) % 360 } : {}),
            });
        }
        d.by = by;
        d.deg = deg;
        d.all = to;
    }

    //  The handles kept with their thing (as it moves, or is dragged)
    placeHandles() {
        const parted = this.parts.show();
        const h = this.v.handles;
        if (!h) {
            return;
        }
        const m = this.v.movers.get(h.userData.id);
        //  (a part of it chosen: that has the handles)
        if (!m || parted === h.userData.id) {
            h.visible = false;
            return;
        }
        h.visible = true;
        if (h.userData.all) {
            //  at their middle, the knob to the north; round as they're turned
            const { at, middle } = this.middleOf(h.userData.all);
            const d = this.v.drag;
            h.position.copy(middle);
            for (const [id, mark] of h.userData.marks) {
                const was = at.get(id);
                mark.visible = !!was;
                if (was) {
                    mark.position.set(was.p.x - middle.x, was.p.y - middle.y + 0.025, was.p.z - middle.z);
                }
            }
            //  (none in a headset)
            if (this.v.turner) {
                this.v.turner.rotation.y = Math.PI - rad((d && 'turn' === d.kind && d.deg) || 0);
            }
            return;
        }
        h.position.copy(m.group.position);
        if (this.v.turner) {
            this.v.turner.rotation.y = m.group.rotation.y;
        }
        //  shape mode's frame turns with the thing, and leans with it but
        //  while its lean is being dragged
        const s = this.v.shapeParts;
        if (s) {
            s.frame.rotation.y = m.group.rotation.y;
            const d = this.v.drag;
            if (!(d && ('leanF' === d.kind || 'leanS' === d.kind) && d.moved)) {
                const t = this.v.map.state().entities.get(h.userData.id);
                s.lean.rotation.x = rad((t && t.tilt && t.tilt.forward) || 0);
                s.lean.rotation.z = rad((t && t.tilt && t.tilt.side) || 0);
            }
        }
    }

    //  How the thing |id| stands as drawn (stands.js)
    standOf(id, at = this.v.movers.get(id)?.group.position) {
        const t = this.v.map.state().entities.get(id);
        return at && t ? { at: { x: at.x, y: at.y, z: at.z }, facing: t.facing || 0, tilt: t.tilt } : null;
    }

    //  What's under the one thing drag |d| has, and where each stands from it,
    //  as they were when it was taken (in build mode; in play, by itself)
    alongWith(d) {
        if (!d.along) {
            d.along = new Map();
            const top = !d.play && !d.group && TakesAlong.test(d.kind) ? this.standOf(d.id, d.from) : null;
            for (const id of top ? this.v.map.withUnder([d.id]).slice(1) : []) {
                const stand = this.standOf(id);
                if (stand) {
                    d.along.set(id, standsFrom(top, stand));
                }
            }
        }
        return d.along;
    }

    //  Where |id|, along with what drag |d| has, is just now; null if it
    //  doesn't go along
    alongAt(d, id) {
        const from = this.alongWith(d).get(id);
        const top = from && this.standOf(d.id, d.preview || d.from);
        if (!top) {
            return null;
        }
        const s = standsAt({ at: top.at, facing: d.preview?.facing ?? top.facing, tilt: d.tilt || top.tilt }, from);
        return { ...s.at, facing: s.facing, tilt: s.tilt || { forward: 0, side: 0 } };
    }

    //  Drag |d| of one thing let go: it, and what goes along with it, drawn
    //  where they were left until the hub's answer comes
    settle(d) {
        const all = new Map(d.preview ? [[d.id, d.preview]] : []);
        for (const id of this.alongWith(d).keys()) {
            const at = this.alongAt(d, id);
            if (at) {
                all.set(id, at);
            }
        }
        this.v.settle = all.size ? { all, until: performance.now() + 2000 } : null;
    }

    //  Where a thing being dragged, or what goes along with it (or just let go, until the hub's answer
    //  comes) is drawn, in place of where the hub has it
    heldAt(id, p) {
        const d = this.v.drag;
        if (d && d.moved) {
            const at = d.all?.get(id) || this.alongAt(d, id) || (d.id === id && d.preview);
            if (at) {
                return at;
            }
        }
        const s = this.v.settle;
        if (s && (s.all ? s.all.has(id) : s.id === id)) {
            const q = s.all ? s.all.get(id) : s.preview;
            //  let go in play: till it's out of one's hands (it falls from there)
            if (s.letGo) {
                if ((s.answered && !this.v.movers.get(id)?.item.heldBy) || performance.now() > s.until) {
                    this.v.settle = null;
                    return null;
                }
                //  (thrown: on its way meanwhile, for as long as an answer takes)
                const t = s.swing ? Math.min(0.4, (performance.now() - s.began) / 1000) : 0;
                return t ? { ...q, x: q.x + s.swing.x * t, y: Math.max(0, q.y + s.swing.y * t - 4.9 * t * t), z: q.z + s.swing.z * t } : q;
            }
            const arrived = Math.abs(p.x - q.x) < 0.02 && Math.abs(p.z - q.z) < 0.02 && Math.abs((p.y || 0) - (q.y || 0)) < 0.02;
            const m = this.v.movers.get(id);
            const turned = undefined === q.facing || (m && ('light' === m.item.kind || ('number' === typeof m.item.facing && sameWay(m.item.facing, q.facing))));
            const leaned = !q.tilt || !m || sameLean(m.item.tilt, q.tilt);
            if ((arrived && turned && leaned) || performance.now() > s.until) {
                //  (of several, each as its own answer comes)
                if (s.all) {
                    s.all.delete(id);
                }
                if (!s.all || !s.all.size) {
                    this.v.settle = null;
                }
                return null;
            }
            return q;
        }
        return null;
    }

    //  The ray under a pointer (a hand in a headset has its own: space_vr.js)
    rayAt(e) {
        if (e.ray) {
            this.v.raycaster.ray.copy(e.ray);
            this.v.raycaster.camera = this.v.camera;
            return this.v.raycaster.ray;
        }
        const r = this.v.canvas.getBoundingClientRect();
        const at = new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        this.v.raycaster.setFromCamera(at, this.v.camera);
        return this.v.raycaster.ray;
    }

    //  Where the pointer meets the level |y| (the floor, or a thing's height)
    onLevel(e, y = 0) {
        const hit = new Vector3();
        return this.rayAt(e).intersectPlane(new Plane(new Vector3(0, 1, 0), -y), hit) ? hit : null;
    }

    //  What a press in build mode is on: a handle, a thing built, a door,
    //  a named spot, the corner, or the floor (with where)
    pick(e) {
        this.rayAt(e);
        const parts = [this.parts.handles, this.v.handles, this.v.buildLayer, ...[...this.v.movers.values()].map(m => m.group), this.v.room].filter(Boolean);
        const hits = this.v.raycaster.intersectObjects(parts, true);
        //  a handle anywhere under the pointer first, even behind its thing
        for (const hit of hits) {
            let o = hit.object;
            while (o && !o.userData.kind) {
                o = o.parent;
            }
            if (o && HandleKinds.test(o.userData.kind) && !hidden(o)) {
                return { kind: o.userData.kind, o, point: hit.point };
            }
        }
        for (const hit of hits) {
            let o = hit.object;
            while (o && !o.userData.kind) {
                o = o.parent;
            }
            if (!o || unseen(hit, o.userData.kind)) {
                continue;
            }
            const k = o.userData.kind;
            if (/^(turn|lift|corner|feature|door|gate|built|anchor|front|leanF|leanS|sizeX|sizeY|sizeZ)$/.test(k)) {
                //  (a part of a door's or gate's look: the whole of it)
                while (('door' === k || 'gate' === k) && o.parent && o.parent.userData.kind === k) {
                    o = o.parent;
                }
                return { kind: k, o, point: hit.point, on: hit.object };
            }
            if ('floor' === k) {
                return { kind: 'floor', point: hit.point };
            }
        }
        return { kind: null, point: this.onLevel(e, 0) };
    }

    buildDown(e) {
        //  the first finger of a new touch (or the mouse): any finger still
        //  counted from before was lifted without a word (over a button,
        //  or the browser took it), so it isn't a pinch
        if (e.isPrimary) {
            this.v.fingers.clear();
            this.v.pinch = null;
        }
        this.v.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        this.v.capture(e.pointerId);
        //  a second finger: zoom and slide, whatever the first was doing
        if (this.v.fingers.size >= 2) {
            this.cancelDrag();
            this.v.press = null;
            this.v.pinch = this.v.pinchFrom();
            return;
        }
        const mouse = 'mouse' === e.pointerType;
        //  the right or middle button, or Shift: look round oneself, or slide
        //  the camera as it flies (or, a
        //  right-click not moved, walk there as it's let go)
        if (mouse && (2 === e.button || 1 === e.button || e.shiftKey)) {
            e.preventDefault();
            this.v.press = { x: e.clientX, y: e.clientY, moved: false, at: performance.now(), slide: true, button: e.button, more: 0 === e.button, at: this.v.fly.at.clone(), look: { yaw: this.v.look.yaw, pitch: this.v.look.pitch } };
            //  the right button on a thing: held and moved, it's carried
            if (2 === e.button) {
                this.v.drag = this.carry(e);
            }
            return;
        }
        if (mouse && 0 !== e.button) {
            return;
        }
        const hit = this.pick(e);
        this.v.press = { x: e.clientX, y: e.clientY, moved: false, at: performance.now(), hit, yaw: this.v.yaw, pitch: this.v.lookedUp() };
        const sel = this.v.map.selected();
        const t = sel && this.v.map.state().entities.get(sel);
        const mover = t && this.v.movers.get(t.id);
        //  dragging what's under it
        const shaped = this.shapeDrag(hit, e, t && 'built' === t.type ? t : null);
        const all = this.several();
        const parted = this.parts.begin(hit, e);
        if (parted || shaped) {
            this.v.drag = parted || shaped;
        } else if (all && ('turn' === hit.kind || 'lift' === hit.kind || ('built' === hit.kind && all.includes(hit.o.userData.id)))) {
            //  several selected: one of them, or their ring or arrow, takes
            //  them all
            const group = this.middleOf(all);
            const kind = 'built' === hit.kind ? 'thing' : hit.kind;
            const from = 'thing' === kind ? group.at.get(hit.o.userData.id).p : group.middle;
            const level = this.onLevel(e, from.y);
            this.v.drag = { kind, id: 'thing' === kind ? hit.o.userData.id : null, group, from: from.clone(), grab: level ? level.sub(from) : new Vector3(), y0: e.clientY, facing: 0, moved: false };
        } else if ('built' === hit.kind && hit.o.userData.id === sel) {
            //  (one not selected isn't moved by a drag that looks round)
            const id = hit.o.userData.id;
            const m = this.v.movers.get(id);
            const p = m ? m.group.position.clone() : new Vector3();
            const level = this.onLevel(e, p.y);
            this.v.drag = { kind: 'thing', id, from: p, grab: level ? level.sub(p) : new Vector3(), moved: false };
        } else if ('turn' === hit.kind && mover) {
            this.v.drag = { kind: 'turn', id: t.id, from: mover.group.position.clone(), facing: t.facing || 0, moved: false };
        } else if ('lift' === hit.kind && mover) {
            this.v.drag = { kind: 'lift', id: t.id, from: mover.group.position.clone(), y0: e.clientY, moved: false };
        } else if ('door' === hit.kind || 'gate' === hit.kind || 'feature' === hit.kind || 'corner' === hit.kind) {
            //  held where it was taken, at the height it was taken (the
            //  pointer measured there, not on the floor below)
            const level = hit.point ? hit.point.y : 0;
            const taken = this.onLevel(e, level);
            this.v.drag = {
                kind: 'corner' === hit.kind ? 'size' : hit.kind,
                name: hit.o.userData.name,
                o: hit.o,
                from: hit.o.position.clone(),
                level,
                grab: taken ? taken.sub(hit.o.position).setY(0) : new Vector3(),
                moved: false,
            };
        } else {
            this.v.drag = null;
        }
    }

    //  The view flown to the thing |id|, near enough to see it well
    lookAt(id) {
        const m = this.v.movers.get(id);
        const t = this.v.map.state()?.entities.get(id);
        if (!this.v.build.on || !m || !t) {
            return;
        }
        const size = t.size || this.v.map.kindSizes[t.kind] || { x: 0.5, y: 0.5, z: 0.5 };
        this.v.fly.goTo(m.group.position.clone().add(new Vector3(0, size.y / 2, 0)), Math.min(30, Math.max(3, Math.hypot(size.x, size.y, size.z) * 1.8)));
    }

    //  What the right button takes hold of, to carry it (the owner's,
    //  2026-12-27, as Resonite's): the thing under it, or all those selected
    //  if it's one of them; as far off as it was taken, wherever it's pointed
    carry(e) {
        const hit = this.pick(e);
        return 'built' === hit.kind && !this.v.map.armed() ? this.take(hit.o.userData.id, hit.point) : null;
    }

    //  |id| taken hold of at |point|, or all those selected with it
    take(id, point) {
        const all = this.several();
        const group = all && all.includes(id) ? this.middleOf(all) : null;
        const m = this.v.movers.get(id);
        const from = group ? group.at.get(id).p.clone() : m ? m.group.position.clone() : null;
        if (!from) {
            return null;
        }
        return { ...this.hold(id, point, from), ...(group ? { group } : {}) };
    }

    //  |id| held by the |point| of it pointed at (in play too: space_grab.js)
    hold(id, point, from = this.v.movers.get(id)?.group.position.clone()) {
        return from ? { kind: 'thing', carry: true, id, from, far: this.v.camera.position.distanceTo(point), grab: point.clone().sub(from), moved: false } : null;
    }

    carryTo(e) {
        const d = this.v.drag;
        const zone = this.v.map.zone();
        if (!zone || !zone.layout) {
            return;
        }
        d.moved = true;
        d.last = { clientX: e.clientX, clientY: e.clientY, altKey: e.altKey };
        //  (in play, no farther than what's behind it)
        const at = this.rayAt(e).at(d.near ?? d.far, new Vector3()).sub(d.grab);
        const fine = e.altKey || !!d.play;
        //  (by a hand in a headset, as smoothly as it moves)
        const snap = v => (e.ray ? v : snapTo(v, fine));
        const me = d.play && this.v.me;
        if (me) {
            //  in play, no farther than one reaches
            const k = Math.min(1, HandReach / (Math.hypot(at.x - me.x, at.z - me.z) || 1));
            at.x = me.x + (at.x - me.x) * k;
            at.z = me.z + (at.z - me.z) * k;
        }
        const p = outlineOf(zone.layout.size).inside({ x: snap(at.x), z: snap(at.z) });
        let y = snap(Math.max(this.v.low || 0, Math.min(this.v.ceiling || WallHeight, at.y)));
        //  (while building: set down on what's close beneath it)
        const top = d.play || d.group || e.altKey ? null : this.topNear(d, p.x, at.y, p.z, e.ray ? SetsDownByHand : SetsDown);
        if (null !== top) {
            y = top;
        } else if (d.built) {
            //  (by a hand: on the floor, or as high as it was, when near that)
            y = [d.from.y, 0].find(n => Math.abs(y - n) < NearLevel) ?? y;
        }
        if (d.group) {
            this.groupTo(d, { x: p.x - d.from.x, y: y - d.from.y, z: p.z - d.from.z }, d.turned || 0);
            return;
        }
        d.preview = { x: p.x, y, z: p.z, ...(undefined !== d.shown ? { facing: d.shown } : {}) };
    }

    //  The top of something built no more than |by| above or below |y| at
    //  |x|, |z|, for what drag |d| has to be set down on; null if there's none
    topNear(d, x, y, z, by) {
        const now = performance.now();
        const was = d.top;
        if (was && was.x === x && was.z === z && was.y === y) {
            return was.top;
        }
        if (was && now - was.t < TopMs) {
            return null !== was.top && Math.abs(was.top - y) <= by ? was.top : null;
        }
        this.down ??= new Raycaster();
        this.down.camera = this.v.camera;
        this.down.set(new Vector3(x, y + by, z), new Vector3(0, -1, 0));
        this.down.far = 2 * by;
        const along = this.alongWith(d);
        const near = [...this.v.movers].filter(([id, m]) => {
            const s = m.item.size;
            return id !== d.id && !along.has(id) && 'built' === m.group.userData.kind && 'figure' !== m.item.kind && (!s || Math.hypot(m.group.position.x - x, m.group.position.z - z) <= Math.hypot(s.x, s.y, s.z));
        });
        const hit = this.down.intersectObjects(near.map(([, m]) => m.group), true).find(h => h.object.isMesh && h.face && !unseen(h, 'built') && Math.abs(h.face.normal.clone().transformDirection(h.object.matrixWorld).y) > 0.7);
        d.top = { x, y, z, t: now, top: hit ? Math.round(hit.point.y * 100) / 100 : null };
        return d.top.top;
    }

    //  A hand's hold: what it holds turned |deg| further
    turnHeld(d, deg) {
        const t = this.v.map.state().entities.get(d.id);
        if (d.group) {
            d.turned = (((d.turned || 0) + deg) % 360 + 360) % 360;
        } else if (t && 'light' !== t.kind) {
            d.shown = ((Math.round((d.shown ?? t.facing ?? 0) / deg) * deg + deg) % 360 + 360) % 360;
        }
    }

    //  And its top leaned |x| to the right or |y| away, as one looks (|turn|):
    //  the way it can lean that's nearest that (not several at once)
    leanHeld(d, x, y, turn) {
        const m = this.v.movers.get(d.id);
        const t = this.v.map.state().entities.get(d.id);
        const lean = this.v.people.leanOf(d.id);
        if (d.group || !m || !t || !lean) {
            return;
        }
        const way = new Vector3(x, 0, -y).applyAxisAngle(new Vector3(0, 1, 0), turn - m.group.rotation.y);
        const was = d.tilt || { forward: 0, side: 0, ...t.tilt };
        const next = (n, by) => Math.max(-LeanMost, Math.min(LeanMost, Math.round(n / LeanStep) * LeanStep + Math.sign(by) * LeanStep));
        d.tilt = Math.abs(way.z) >= Math.abs(way.x) ? { ...was, forward: next(was.forward, way.z) } : { ...was, side: next(was.side, -way.x) };
        this.drawLean(d.id, d.tilt);
    }

    drawLean(id, tilt) {
        const lean = this.v.people.leanOf(id);
        if (lean) {
            lean.rotation.x = rad(tilt?.forward || 0);
            lean.rotation.z = rad(tilt?.side || 0);
        }
    }

    //  Let go by the hand: put there, all in one edit; or back, if |over|
    letGo(d, over) {
        const by = d.group ? d.by : d.preview && new Vector3().copy(d.preview).sub(d.from);
        const went = by && Math.hypot(by.x, by.y, by.z) >= HardlyMoved;
        if (over || !(went || undefined !== d.shown || d.turned || d.tilt)) {
            if (d.tilt) {
                this.drawLean(d.id, this.v.map.state().entities.get(d.id)?.tilt);
            }
            if (!over && !d.group) {
                this.v.map.select(d.id);
            }
            return;
        }
        for (const p of [d.by, d.preview].filter(Boolean)) {
            for (const k of ['x', 'y', 'z']) {
                p[k] = snapTo(p[k], true);
            }
        }
        this.finishDrag(d);
    }

    //  The mouse wheel while one's carried: farther, or nearer. Whether it was
    carryBy(e) {
        const d = this.v.drag;
        if (!d?.carry) {
            return false;
        }
        d.far = Math.max(1, Math.min(60, d.far * (e.deltaY < 0 ? 1.08 : 1 / 1.08)));
        this.carryTo(e);
        return true;
    }

    //  Where a dragged part of the room is to go: the pointer, at the
    //  height it was taken, less where on it it was taken
    grabbed(e, d) {
        const at = this.onLevel(e, d.level || 0);
        return at ? at.sub(d.grab).setY(0) : null;
    }

    //  Whether the camera is being turned by a drag of empty space
    looking() {
        const p = this.v.press;
        return this.v.build.on && !!p && p.moved && !p.slide && !this.v.drag;
    }

    buildMove(e) {
        if (this.v.fingers.has(e.pointerId)) {
            this.v.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }
        if (this.v.pinch && this.v.fingers.size >= 2) {
            this.v.pinched();
            return;
        }
        const p = this.v.press;
        if (!p) {
            return;
        }
        const dx = e.clientX - p.x;
        const dy = e.clientY - p.y;
        if (Math.abs(dx) + Math.abs(dy) > 6) {
            p.moved = true;
        }
        if (!p.moved) {
            return;
        }
        if (this.v.drag?.carry) {
            this.carryTo(e);
            return;
        }
        if (p.slide) {
            this.v.fly.on ? this.v.fly.slide(p.at, dx, dy) : this.v.lookBy(p.look, dx, dy);
            return;
        }
        const d = this.v.drag;
        const zone = this.v.map.zone();
        if (!d || !zone || !zone.layout) {
            //  looking round, as outside build mode
            this.v.yawTarget = null;
            this.v.turnedAt = performance.now();
            this.v.setYaw(p.yaw + dx * 0.006, this.v.fly.on);
            this.v.lookUp(p.pitch - dy * 0.005);
            return;
        }
        d.moved = true;
        if (/^(anchor|shape|front|leanF|leanS)$/.test(d.kind)) {
            this.shapeMove(d, e);
            return;
        }
        if (/^part/.test(d.kind)) {
            this.parts.move(d, e);
            return;
        }
        const fine = e.altKey;
        //  kept within the walls, whatever the place's shape
        const within = (x, z) => outlineOf(zone.layout.size).inside({ x: snapTo(x, fine), z: snapTo(z, fine) });
        if ('thing' === d.kind) {
            const at = this.onLevel(e, d.from.y);
            if (at) {
                at.sub(d.grab);
                const p = within(at.x, at.z);
                if (d.group) {
                    this.groupTo(d, { x: p.x - d.from.x, z: p.z - d.from.z }, 0);
                    return;
                }
                d.preview = { x: p.x, y: d.from.y, z: p.z };
            }
        } else if ('turn' === d.kind) {
            const at = this.onLevel(e, d.from.y);
            if (at) {
                const f = facingTo(at.x - d.from.x, at.z - d.from.z);
                d.facing = (((fine ? Math.round(f) : Math.round(f / TurnStep) * TurnStep) % 360) + 360) % 360;
                if (d.group) {
                    this.groupTo(d, { x: 0, z: 0 }, d.facing);
                    return;
                }
                d.preview = { x: d.from.x, y: d.from.y, z: d.from.z, facing: d.facing };
            }
        } else if ('lift' === d.kind) {
            //  up the screen is up, about as fast as the arrow seems to go
            //  at this distance
            const k = this.v.camera.position.distanceTo(d.from) / (this.v.h || 500);
            const y = Math.max(this.v.low || 0, Math.min(this.v.ceiling || WallHeight, d.from.y + (d.y0 - e.clientY) * k * 1.2));
            if (d.group) {
                this.groupTo(d, { x: 0, y: snapTo(y - d.from.y, fine), z: 0 }, 0);
                return;
            }
            d.preview = { x: d.from.x, y: (fine ? null : this.topNear(d, d.from.x, y, d.from.z, SetsDown)) ?? snapTo(y, fine), z: d.from.z };
        } else if ('gate' === d.kind) {
            //  along any wall
            const at = this.grabbed(e, d);
            const g = (zone.gates || []).find(x => x.name === d.name);
            if (at && g) {
                const o = outlineOf(zone.layout.size);
                const near = o.nearest(at);
                const most = Math.max(0, o.halfOf(near.wall) - g.width / 2);
                const p = o.spot(near.wall, Math.max(-most, Math.min(most, snapTo(near.at, fine))));
                d.o.position.set(p.x, 0, p.z);
                d.o.rotation.y = wallTurn(p.n);
            }
        } else if ('door' === d.kind) {
            //  along its own wall only
            const at = this.grabbed(e, d);
            if (at) {
                const o = outlineOf(zone.layout.size);
                const wall = o.nearest(d.from).wall;
                const most = Math.max(0, o.halfOf(wall) - 0.7);
                const along = Math.max(-most, Math.min(most, snapTo(o.nearest(at, wall).at, fine)));
                const p = o.spot(wall, along);
                d.o.position.x = p.x;
                d.o.position.z = p.z;
                d.o.rotation.y = wallTurn(p.n);
            }
        } else if ('feature' === d.kind) {
            const at = this.grabbed(e, d);
            if (at) {
                const p = within(at.x, at.z);
                d.o.position.set(p.x, 0, p.z);
            }
        } else if ('size' === d.kind) {
            //  to the half metre (Alt: the cm), about the middle, as the map
            const at = this.grabbed(e, d);
            if (at && this.v.sizeOutline) {
                const half = v => (fine ? Math.round(v * 200) / 200 : Math.max(0.5, Math.round(v * 4) / 4));
                d.x = half(Math.abs(at.x));
                d.z = half(Math.abs(at.z));
                this.v.sizeOutline.visible = true;
                this.v.sizeOutline.scale.set(d.x, 1, d.z);
                d.o.position.set(d.x, 0, d.z);
            }
        }
    }

    buildUp(e) {
        this.v.fingers.delete(e.pointerId);
        if (this.v.pinch) {
            //  the last finger up ends it, doing nothing else
            if (!this.v.fingers.size) {
                this.v.pinch = null;
            }
            return;
        }
        const p = this.v.press;
        const d = this.v.drag;
        this.v.press = null;
        this.v.drag = null;
        if (!p) {
            return;
        }
        const zone = this.v.map.zone();
        if (!zone || !zone.layout) {
            return;
        }
        const held = performance.now() - p.at >= (this.v.map.holdMs || 450);
        if (d?.carry && d.moved) {
            this.finishDrag(d);
            return;
        }
        if (p.slide) {
            if (p.moved && !this.v.fly.on) {
                this.v.keepLook();
            }
            //  the middle button, not moved: one's own wheel
            if (!p.moved && 1 === p.button) {
                this.v.map.ownWheel(this.v.canvas, { x: e.clientX, y: e.clientY });
                return;
            }
            //  Shift-click: this one too, or no longer
            if (!p.moved && p.more) {
                const on = this.pick(e);
                if ('built' === on.kind && !this.v.map.armed()) {
                    this.v.map.selectMore(on.o.userData.id);
                }
                return;
            }
            //  a right-click: walk there
            if (!p.moved && 2 === p.button) {
                //  on a thing: its wheel, there
                const on = this.pick(e);
                if ('built' === on.kind) {
                    this.v.map.wheelOn(on.o.userData.id, this.v.canvas, { x: e.clientX, y: e.clientY });
                    return;
                }
                const at = this.onLevel(e, 0);
                if (at) {
                    this.v.map.walkTo(at);
                }
            }
            return;
        }
        if (d && d.moved) {
            this.finishDrag(d);
            return;
        }
        if (p.moved) {
            //  looked round
            return;
        }
        this.tap(e, p.hit || { kind: null }, held);
    }

    //  What was pressed at |e|, not dragged: |hit| (pick), |held| a while
    tap(e, hit, held) {
        const zone = this.v.map.zone();
        if ('gate' === hit.kind && !held) {
            this.v.map.select('gate:' + hit.o.userData.name);
            return;
        }
        if ('door' === hit.kind || 'gate' === hit.kind) {
            //  held: through it, as outside build mode
            if (held) {
                this.v.map.send('go', { exit: hit.o.userData.name });
            }
            return;
        }
        if ('built' === hit.kind) {
            //  a finger held on it: its wheel, as a right-click
            if (held && 'mouse' !== e.pointerType) {
                this.v.map.wheelOn(hit.o.userData.id, this.v.canvas, { x: e.clientX, y: e.clientY });
                return;
            }
            if (this.v.map.picking() && !this.v.map.armed()) {
                this.v.map.selectMore(hit.o.userData.id);
                return;
            }
            //  the bar's brush: the part of its model clicked
            if ('paint' === this.v.map.armed()) {
                const id = hit.o.userData.id;
                this.v.painting.on(e, id, at => this.v.map.brushOn(id, at));
                return;
            }
            //  the one selected already: the part of it clicked, while its
            //  panel shows its parts
            if (hit.o.userData.id === this.v.map.selected() && !this.v.map.armed() && this.v.map.pickPart(hit.o.userData.id, this.parts.at(hit.on, hit.o.userData.id))) {
                return;
            }
            this.v.map.select(hit.o.userData.id);
            return;
        }
        //  (while adding to them, a miss does nothing)
        if (this.v.map.picking()) {
            return;
        }
        if ('feature' === hit.kind) {
            this.v.map.select('feature:' + hit.o.userData.name);
            return;
        }
        if ('anchor' === hit.kind) {
            this.v.map.select(hit.o.userData.id);
            return;
        }
        if (HandleKinds.test(hit.kind)) {
            return;
        }
        const at = hit.point;
        if (!at) {
            this.v.map.select(null);
            return;
        }
        if (held) {
            this.v.map.walkTo(at);
            return;
        }
        this.v.map.buildAt(outlineOf(zone.layout.size).inside({ x: snapTo(at.x, e.altKey), z: snapTo(at.z, e.altKey) }));
        this.showBuild();
    }

    //  A drag let go: its edit sent; the thing kept where it was put until
    //  the hub's answer comes (drawn back if it's refused)
    finishDrag(d) {
        if (/^(anchor|shape|front|leanF|leanS)$/.test(d.kind)) {
            this.shapeFinish(d);
            return;
        }
        if (/^part/.test(d.kind)) {
            this.parts.finish(d);
            return;
        }
        const id = d.id ? d.id.replace(/^built:/, '') : null;
        if (d.group) {
            if (d.all && (d.deg || d.by.x || d.by.y || d.by.z)) {
                this.v.settle = { all: d.all, until: performance.now() + 2000 };
                this.v.map.groupEdit({ act: 'move', by: d.by, turn: d.deg }, r => this.answered(r));
            }
            return;
        }
        if ('thing' === d.kind && d.preview) {
            const at = d.preview.y > 0.001 ? { x: d.preview.x, y: d.preview.y, z: d.preview.z } : { x: d.preview.x, z: d.preview.z };
            this.settle(d);
            this.v.map.select(d.id);
            const more = { ...(undefined !== d.shown ? { facing: d.shown } : {}), ...(d.tilt ? { tilt: d.tilt } : {}) };
            this.v.map.edit({ op: 'move', thing: id, at, ...more }, r => {
                this.answered(r);
                if (d.tilt && !(r && r.ok)) {
                    this.drawLean(d.id, this.v.map.state().entities.get(d.id)?.tilt);
                }
            });
        } else if ('turn' === d.kind && d.preview) {
            this.settle(d);
            this.v.map.edit({ op: 'move', thing: id, facing: d.facing }, r => this.answered(r));
        } else if ('lift' === d.kind && d.preview) {
            this.settle(d);
            this.v.map.edit({ op: 'move', thing: id, at: { x: d.from.x, y: d.preview.y, z: d.from.z } }, r => this.answered(r));
        } else if ('door' === d.kind) {
            this.v.map.edit({ op: 'door', name: d.name, at: { x: d.o.position.x, z: d.o.position.z } }, r => this.answered(r, true));
        } else if ('gate' === d.kind) {
            this.v.map.select('gate:' + d.name);
            this.v.map.edit({ op: 'gate', name: d.name, at: { x: d.o.position.x, z: d.o.position.z } }, r => this.answered(r, true));
        } else if ('feature' === d.kind) {
            this.v.map.edit({ op: 'feature', name: d.name, at: { x: d.o.position.x, z: d.o.position.z } }, r => this.answered(r, true));
        } else if ('size' === d.kind && d.x) {
            this.v.map.edit({ op: 'size', x: d.x * 2, z: d.z * 2 }, r => this.answered(r, true));
        } else {
            this.cancelDrag(d);
        }
    }

    //  The hub's answer to a drag: refused, all put back as the hub has it
    answered(r, room = false) {
        if (r && r.ok) {
            return;
        }
        this.v.settle = null;
        if (room) {
            this.redrawRoom();
        }
    }

    //  the room and its parts drawn again from what the hub says
    redrawRoom() {
        this.v.roomKey = '';
        this.v.buildLayerKey = '';
        this.v.sync();
    }

    //  a drag given up: what it moved put back
    cancelDrag(d = this.v.drag) {
        this.v.drag = null;
        if (d && d.moved && ('door' === d.kind || 'gate' === d.kind || 'feature' === d.kind || 'size' === d.kind)) {
            this.redrawRoom();
        }
        if (d && /^part/.test(d.kind)) {
            this.parts.cancel(d);
        }
    }

    buildCancel(e) {
        this.v.fingers.delete(e.pointerId);
        if (!this.v.fingers.size) {
            this.v.pinch = null;
        }
        this.v.press = null;
        this.v.look.held = false;
        this.cancelDrag();
    }

    //  ── A thing's facts and lean (build_building.md §9.3, step 5b) ─────

    //  a kind's size box when a thing has none of its own (the hub's)
    kindSize(kind) {
        const s = this.v.map.kindSizes || {};
        return s[kind] || s.decoration || { x: 0.6, y: 0.8, z: 0.6 };
    }

    toggleShape() {
        this.v.shape = !this.v.shape;
        this.v.shapeButton.setAttribute('aria-pressed', this.v.shape ? 'true' : 'false');
        this.v.handlesKey = '';
        const zone = this.v.map.zone();
        if (zone && zone.layout) {
            this.syncBuild(zone);
        }
    }

    //  Shape mode's handles on thing |t|, in |h|: its size box with a knob
    //  on its right, top and front faces; an arrow on the floor for its
    //  look's front; two rings to lean it, forward and to the side
    makeShape(t, h, big) {
        const c = this.v.colours;
        const box = t.size || this.kindSize(t.kind);
        //  a sign hangs about its middle, the rest stand on their foot
        const base = 'sign' === t.kind ? -box.y / 2 : 0;
        const frame = new Group();
        const lean = new Group();
        if (t.tilt) {
            lean.rotation.x = rad(t.tilt.forward);
            lean.rotation.z = rad(t.tilt.side);
        }
        frame.add(lean);
        const wire = new LineSegments(new EdgesGeometry(new BoxGeometry(1, 1, 1)), new LineBasicMaterial({ color: c.build }));
        lean.add(wire);
        const knob = kind => {
            const k = new Mesh(new SphereGeometry(0.11 * big, 12, 8), onTop(c.build));
            k.renderOrder = 10;
            k.userData = { kind };
            lean.add(k);
            return k;
        };
        this.v.shapeParts = { frame, lean, wire, base, kx: knob('sizeX'), ky: knob('sizeY'), kz: knob('sizeZ') };
        this.reshape(box);
        //  the look's front: an arrow on the floor, turned round the thing
        const front = new Group();
        front.rotation.y = -rad(t.front || 0);
        const reach = Math.max(box.z / 2, 0.3) + 0.4;
        const arrow = new Mesh(new ConeGeometry(0.14 * big, 0.38, 12), onTop(c.warn));
        arrow.renderOrder = 10;
        arrow.rotation.x = Math.PI / 2;
        arrow.position.set(0, 0.06, reach);
        arrow.userData = { kind: 'front' };
        front.add(arrow, lines([0, 0.06, 0, 0, 0.06, reach], c.warn, 0.9));
        const frontTag = label('front', c.warn, 0.16, 'build');
        frontTag.position.set(0, 0.35, reach);
        front.add(frontTag);
        frame.add(front);
        this.v.shapeParts.front = front;
        //  leaning: a ring standing across it (forward and back) and one
        //  along it (to either side), round its middle
        const r = Math.max(box.x, box.y, box.z) / 2 + 0.35;
        const middle = base + box.y / 2;
        for (const [kind, turn] of [['leanF', Math.PI / 2], ['leanS', 0]]) {
            const ring = new Mesh(new RingGeometry(r, r + 0.1 * big, 48, 1), new MeshBasicMaterial({ color: c.accent, side: DoubleSide, transparent: true, opacity: 0.5, depthWrite: false }));
            ring.rotation.y = turn;
            ring.position.y = middle;
            ring.userData = { kind };
            frame.add(ring);
        }
        this.v.shapeParts.middle = middle;
        h.add(frame);
    }

    //  the size box drawn |box| (metres), its knobs on its faces
    reshape(box) {
        const s = this.v.shapeParts;
        s.wire.scale.set(box.x, box.y, box.z);
        s.wire.position.set(0, s.base + box.y / 2, 0);
        //  its right is -x here (figures face +z)
        s.kx.position.set(-box.x / 2, s.base + box.y / 2, 0);
        s.ky.position.set(0, s.base + box.y, 0);
        s.kz.position.set(0, s.base + box.y / 2, box.z / 2);
    }

    //  How far along the line from |origin| the way |dir| (a unit vector)
    //  the pointer is: the nearest point of that line to the pointer's ray
    along(e, origin, dir) {
        const ray = this.rayAt(e);
        const w0 = ray.origin.clone().sub(origin);
        const b = ray.direction.dot(dir);
        const den = 1 - b * b;
        if (Math.abs(den) < 1e-6) {
            return null;
        }
        return (dir.dot(w0) - b * ray.direction.dot(w0)) / den;
    }

    //  Shape mode's drags, begun (buildDown): its size, front, lean, or a
    //  seat or hold; null if |hit| isn't one
    shapeDrag(hit, e, t) {
        const k = hit.kind;
        if ('anchor' === k) {
            const lean = this.v.people.leanOf(hit.o.userData.id);
            const v = new Vector3();
            hit.o.getWorldPosition(v);
            return lean ? { kind: 'anchor', id: hit.o.userData.id, which: hit.o.userData.which, index: hit.o.userData.index, o: hit.o, lean, level: v.y, moved: false } : null;
        }
        if (!t || !this.v.shapeParts) {
            return null;
        }
        if ('sizeX' === k || 'sizeY' === k || 'sizeZ' === k) {
            const box = { ...(t.size || this.kindSize(t.kind)) };
            return { kind: 'shape', axis: k.slice(4).toLowerCase(), id: t.id, box0: box, box: { ...box }, moved: false };
        }
        if ('front' === k) {
            return { kind: 'front', id: t.id, front: t.front || 0, moved: false };
        }
        if ('leanF' === k || 'leanS' === k) {
            return { kind: k, id: t.id, tilt: { ...(t.tilt || { forward: 0, side: 0 }) }, moved: false };
        }
        return null;
    }

    //  ... carried on as the pointer moves (buildMove)
    shapeMove(d, e) {
        const fine = e.altKey;
        const step = v => (fine ? Math.round(v * 100) / 100 : Math.round(v * 20) / 20);
        const s = this.v.shapeParts;
        if ('anchor' === d.kind) {
            const at = this.onLevel(e, d.level);
            if (at) {
                const local = d.lean.worldToLocal(at);
                d.o.position.set(step(local.x), d.o.position.y, step(local.z));
            }
            return;
        }
        if (!s) {
            return;
        }
        s.frame.updateMatrixWorld(true);
        if ('shape' === d.kind) {
            const dir = new Vector3('x' === d.axis ? -1 : 0, 'y' === d.axis ? 1 : 0, 'z' === d.axis ? 1 : 0).transformDirection(s.lean.matrixWorld);
            const from = s.lean.localToWorld(new Vector3(0, 'y' === d.axis ? s.base : s.base + d.box0.y / 2, 0));
            const n = this.along(e, from, dir);
            if (null !== n) {
                const v = Math.max(0.02, step('y' === d.axis ? n : 2 * n));
                d.box = { ...d.box0, [d.axis]: v };
                this.reshape(d.box);
            }
        } else if ('front' === d.kind) {
            const base = new Vector3();
            s.frame.getWorldPosition(base);
            const at = this.onLevel(e, base.y);
            if (at) {
                const local = s.frame.worldToLocal(at);
                const a = (Math.atan2(-local.x, local.z) * 180) / Math.PI;
                d.front = ((((fine ? Math.round(a) : Math.round(a / TurnStep) * TurnStep) % 360) + 360) % 360);
                s.front.rotation.y = -rad(d.front);
            }
        } else if ('leanF' === d.kind || 'leanS' === d.kind) {
            const middle = s.frame.localToWorld(new Vector3(0, s.middle, 0));
            const normal = new Vector3('leanF' === d.kind ? 1 : 0, 0, 'leanS' === d.kind ? 1 : 0).transformDirection(s.frame.matrixWorld);
            const hit = new Vector3();
            if (!this.rayAt(e).intersectPlane(new Plane().setFromNormalAndCoplanarPoint(normal, middle), hit)) {
                return;
            }
            const local = s.frame.worldToLocal(hit);
            const up = local.y - s.middle;
            const a = (Math.atan2('leanF' === d.kind ? local.z : -local.x, up) * 180) / Math.PI;
            const deg = fine ? Math.round(a) : Math.round(a / TurnStep) * TurnStep;
            d.tilt = 'leanF' === d.kind ? { ...d.tilt, forward: deg } : { ...d.tilt, side: deg };
            s.lean.rotation.x = rad(d.tilt.forward);
            s.lean.rotation.z = rad(d.tilt.side);
            const lean = this.v.people.leanOf(d.id);
            if (lean) {
                lean.rotation.x = s.lean.rotation.x;
                lean.rotation.z = s.lean.rotation.z;
            }
        }
    }

    //  ... and let go (finishDrag): its edit sent
    shapeFinish(d) {
        const id = d.id.replace(/^built:/, '');
        const back = r => {
            //  refused: drawn again as the hub has it
            if (!(r && r.ok)) {
                this.v.settle = null;
                this.remake(d.id);
            }
        };
        if ('anchor' === d.kind) {
            const t = this.v.map.state().entities.get(d.id);
            const list = ((t && t[d.which]) || []).map(a => ({ ...a, at: { ...a.at } }));
            if (!list[d.index]) {
                return;
            }
            //  their right is -x here
            list[d.index].at = { x: -d.o.position.x, y: d.o.position.y, z: d.o.position.z };
            this.v.map.edit({ op: 'facts', thing: id, [d.which]: list }, back);
        } else if ('shape' === d.kind) {
            this.v.map.edit({ op: 'facts', thing: id, size: d.box }, back);
        } else if ('front' === d.kind) {
            this.v.map.edit({ op: 'facts', thing: id, front: d.front }, back);
        } else if ('leanF' === d.kind || 'leanS' === d.kind) {
            this.settle(d);
            this.v.map.edit({ op: 'move', thing: id, tilt: d.tilt }, back);
        }
    }

    //  a thing and its handles made again from what the hub has
    remake(id) {
        if (this.v.movers.has(id)) {
            this.v.people.dropMover(id, this.v.movers, this.v.scene);
        }
        this.v.handlesKey = '';
        this.v.sync();
    }
}
