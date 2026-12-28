//  The 3D view's data connections (resource_node.md §1.2): a room's node
//  interface, an unseen sphere set halfway into the middle of a wall that
//  every node with anything in the room is merged into, and a wire from
//  each thing a node drives (and each node terminal) to it, in its node's
//  colour. How busy a wire has been lately shows as its thickness at Debug
//  and Low, and as packets moving along it at Medium and High; never what
//  passes. Drawn when the view's Wires switch is on (always at Debug), or
//  for the things traced alone.

import { floorWay } from './floor_way.js';
import { ifaceSpot, linkNodes, nodeHex, wireHex } from './wire_plan.js';
import { drawsAt } from './space_common.js';
import {
    AdditiveBlending,
    Box3,
    CatmullRomCurve3,
    Color,
    CurvePath,
    LineCurve3,
    QuadraticBezierCurve3,
    Group,
    Mesh,
    MeshBasicMaterial,
    SphereGeometry,
    TubeGeometry,
    Vector3,
} from '../vendor/three/build/three.module.js';

//  each node's colour, each wire's, and where the room's node interface
//  is: the map's wires too (wire_plan.js)
const White = 0xffffff;
const PulseWhite = new Color(0xffffff);
const IfaceRadius = 0.25;
const PacketSpeed = 1.2;

//  A node's colour, from its id and whose it is (|of|: hub, board or
//  person): the same in every room and every view
export const nodeColour = (id, of) => new Color(nodeHex(id, of));

//  A wire's colour: its node's; a node terminal's opening several, white;
//  a seat's link to its game (no node's), a soft gold
export const wireColour = link => new Color(wireHex(link));

//  The box round a group's meshes alone (not its sprites: a name tag)
export function meshBox(group) {
    const box = new Box3();
    group.updateWorldMatrix(true, true);
    group.traverse(o => {
        if (o.isMesh && o.visible !== false) {
            box.expandByObject(o);
        }
    });
    return box;
}

//  How far out |back| from |at|, and how far up, |group|'s model has the
//  corner of its back and its top: the highest of its points nearly as far
//  back as any (a top may slope, and its front stand higher)
const NearBack = 0.04;
export function backCorner(group, at, back) {
    const points = [];
    const v = new Vector3();
    let far = -Infinity;
    group.updateWorldMatrix(true, true);
    group.traverse(o => {
        const p = o.isMesh && o.visible !== false && o.geometry.attributes.position;
        for (let i = 0; i < (p ? p.count : 0); i++) {
            v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).sub(at);
            const out = v.dot(back);
            far = Math.max(far, out);
            points.push(out, v.y);
        }
    });
    let up = 0;
    for (let i = 0; i < points.length; i += 2) {
        if (points[i] > far - NearBack) {
            up = Math.max(up, points[i + 1]);
        }
    }
    return { out: points.length ? far : 0, up };
}

//  How far out |toward| from |at| the foot of |group|'s model comes: what a
//  cable along the floor meets
const FootHeight = 0.3;
export function footOut(group, at, toward) {
    const v = new Vector3();
    let far = 0;
    group.updateWorldMatrix(true, true);
    group.traverse(o => {
        const p = o.isMesh && o.visible !== false && o.geometry.attributes.position;
        for (let i = 0; i < (p ? p.count : 0); i++) {
            v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).sub(at);
            if (v.y < FootHeight) {
                far = Math.max(far, v.dot(toward));
            }
        }
    });
    return far;
}

//  A wire's thickness: thin with packets on it (Medium, High); at Debug
//  and Low, thicker as it's busier
//  (a cast's crosses a hall, over people's heads, and a game server's runs
//  across its floor: thicker)
const radiusOf = (link, packets) => ('cast' === link.kind || 'serve' === link.kind ? (link.streaming ? 0.022 : 0.014) : packets ? 0.008 : 0.006 + (link.busy || 0) * 0.006);

//  A cable along |points|: straight runs, each corner rounded by a curve
//  that stays within it (never below the floor it runs on)
function cable(points) {
    const path = new CurvePath();
    let from = points[0].clone();
    for (let i = 1; i < points.length - 1; i++) {
        const at = points[i];
        const inLen = from.distanceTo(at);
        const outLen = at.distanceTo(points[i + 1]);
        const r = Math.min(0.08, inLen / 2, outLen / 2);
        const a = at.clone().lerp(from, inLen ? r / inLen : 0);
        const b = at.clone().lerp(points[i + 1], outLen ? r / outLen : 0);
        if (from.distanceTo(a) > 1e-4) {
            path.add(new LineCurve3(from, a));
        }
        if (r > 1e-4) {
            path.add(new QuadraticBezierCurve3(a, at.clone(), b));
        }
        from = b;
    }
    const last = points[points.length - 1];
    if (from.distanceTo(last) > 1e-4 || !path.curves.length) {
        path.add(new LineCurve3(from, last.clone()));
    }
    return path;
}

export class Wires {
    constructor() {
        this.group = new Group();
        this.group.name = 'wires';
        //  by link id: { link, obj, colour, tube, packets, ends }
        this.list = new Map();
        this.sphere = null;
        this.spot = null;
        this.zone = null;
        this.detail = 'medium';
        this.shown = false;
    }

    //  What's drawn after each change: |links| those of the room |zone|,
    //  |show| whether all are, |traced| the ids of things whose own are
    //  (a node interface's id: all of them), |find| a thing's drawn object
    //  by its id; returns whether anything is drawn
    sync({ zone, links, show, traced, detail, find, ways, wallHeight, others = [], outlines = [] }) {
        //  what stands in the room, for what a wired thing stands on and
        //  what its wire goes round (a function: measured as models come)
        this.outlines = outlines;
        this.measured = null;
        const iface = 'iface:' + zone.id;
        const here = links.filter(l => l.zone === zone.id);
        //  each wire as the room shows them (Wires on, or Debug), routed as a
        //  cable; and what's traced (the tracer: a thing, a person, the node
        //  interface itself) drawn again straight and bright over everything,
        //  whatever the Wires switch says (build_building.md)
        const isTraced = l => traced.has(iface) || traced.has(l.from) || traced.has(l.to);
        const drawn = [
            ...(show ? here.map(l => ({ key: l.id, link: l, traced: false })) : []),
            ...here.filter(isTraced).map(l => ({ key: 'trace:' + l.id, link: l, traced: true })),
        ];
        const on = show || traced.has(iface) || drawn.length > 0;
        if (this.zone !== zone.id || this.detail !== detail) {
            this.clear();
            this.zone = zone.id;
            this.detail = detail;
        }
        this.shown = on;
        if (!on) {
            this.clear();
            return false;
        }
        //  the node interface itself: a faint sphere, its back half in the wall
        //  placed by all its wired things, not just those shown, and placed
        //  again as things come (their models are read after the room)
        const things = links.filter(l => l.zone === zone.id).map(l => find(l.from)).filter(Boolean).map(o => o.getWorldPosition(new Vector3()));
        const spot = ifaceSpot(zone, ways, wallHeight, things, others);
        if (this.sphere && JSON.stringify(spot) !== JSON.stringify(this.spot)) {
            this.sphere.position.set(spot.x, spot.y, spot.z);
            this.sphere.rotation.y = spot.turn;
            for (const w of this.list.values()) {
                w.ends = null;
            }
        }
        this.spot = spot;
        if (!this.sphere) {
            const sphere = new Group();
            const shell = new Mesh(
                new SphereGeometry(IfaceRadius, 24, 16),
                new MeshBasicMaterial({ color: 0xc8f0ff, transparent: true, opacity: 0.55, depthWrite: false })
            );
            const core = new Mesh(new SphereGeometry(IfaceRadius * 0.55, 12, 8), new MeshBasicMaterial({ color: White }));
            core.raycast = () => {};
            sphere.add(shell, core);
            sphere.position.set(this.spot.x, this.spot.y, this.spot.z);
            sphere.rotation.y = this.spot.turn;
            sphere.userData = { kind: 'iface', id: iface, zone: zone.id };
            this.group.add(sphere);
            this.sphere = sphere;
        }
        const keep = new Set();
        for (const { key: id, link, traced: bright } of drawn) {
            const obj = find(link.from);
            if (!obj) {
                continue;
            }
            keep.add(id);
            const was = this.list.get(id);
            //  its other end: the node interface, or a person whose deck
            //  carries its node (where they're drawn)
            const to = link.to && !link.to.startsWith('iface:') ? find(link.to) : null;
            const key = JSON.stringify([linkNodes(link), link.of, link.busy || 0, link.kind, link.to, link.colour]);
            if (was && was.key === key && was.obj === obj && was.toObj === to) {
                //  how hard its program works changes without laying it again
                was.link = link;
                continue;
            }
            if (was) {
                this.drop(was);
            }
            this.list.set(id, { link, obj, toObj: to, key, traced: bright, colour: wireColour(link), tube: null, packets: [], ends: null, height: null, measured: 0, toHeight: null });
        }
        for (const [id, w] of this.list) {
            if (!keep.has(id)) {
                this.drop(w);
                this.list.delete(id);
            }
        }
        return true;
    }

    //  Each frame: wires follow their things, packets move along them
    tick(seconds) {
        if (!this.shown || !this.sphere) {
            return;
        }
        const packets = drawsAt(this.detail).lit;
        //  what stands on the floor changed (a model came, a thing moved):
        //  every wire laid again, checked every two seconds
        if (!this.blocksAt || seconds - this.blocksAt > 2) {
            this.blocksAt = seconds;
            const blocks = JSON.stringify(this.floorBlocks().map(b => [b.x0, b.z0, b.x1, b.z1].map(v => Math.round(v * 50))));
            if (blocks !== this.blocks) {
                this.blocks = blocks;
                for (const w of this.list.values()) {
                    w.ends = null;
                    w.cornerKey = null;
                }
            }
        }
        for (const w of this.list.values()) {
            this.pulse(w, seconds, packets);
            //  a deck's wire ends at its owner's hip, where a deck would hang
            const cast = 'cast' === w.link.kind && w.toObj;
            const served = 'serve' === w.link.kind && w.toObj;
            const end = cast ? this.foot(w, seconds) : served ? this.socket(w, 'to', w.toObj, w.obj, seconds) : w.toObj ? this.anchor(w, w.toObj, 'toHeight', seconds) : this.sphere.position;
            const start = cast ? this.top(w, end, seconds) : served ? this.socket(w, 'from', w.obj, w.toObj, seconds) : this.plug(w, end, seconds);
            if (!w.ends || w.ends[0].distanceToSquared(start) > 0.0004 || w.ends[1].distanceToSquared(end) > 0.0004) {
                w.ends = [start.clone(), end.clone()];
                this.lay(w, start, end, packets);
            }
            if (w.packets.length) {
                const length = w.curve.getLength() || 1;
                w.packets.forEach((p, i) => {
                    let t = (seconds * PacketSpeed) / length + p.userData.offset;
                    t -= Math.floor(t);
                    //  half going in to the node interface, half coming out;
                    //  a cast's all to its screen
                    p.position.copy(w.curve.getPointAt(i % 2 && !cast ? 1 - t : t));
                });
            }
        }
    }

    //  Compute on its node: the wire brightens with each step its program
    //  runs (a pulse each, so as often as it steps), more as it works harder;
    //  at Debug and Low a steady glow as bright as it works
    pulse(w, seconds, animated) {
        if (!w.material) {
            return;
        }
        const level = w.link.compute || 0;
        if (!level) {
            if (w.pulsing) {
                w.material.color.copy(w.colour);
                w.pulsing = false;
            }
            return;
        }
        w.pulsing = true;
        let k;
        if (animated) {
            const period = w.link.rate > 0 ? Math.max(0.5, 60 / w.link.rate) : 10;
            const phase = (seconds % period) / period;
            k = Math.exp(-phase * 5);
        } else {
            k = 0.6;
        }
        w.material.color.copy(w.colour).lerp(PulseWhite, Math.min(0.85, k * level * 0.22));
        w.material.opacity = 0.85 + 0.15 * k;
    }

    //  Where a wire leaves its thing: its middle, half its height up
    anchor(w, obj, key, seconds) {
        const at = obj.getWorldPosition(new Vector3());
        //  its height, measured again until its model has come
        if (null === w[key] || (w[key] < 0.05 && seconds - (w[key + 'At'] || 0) > 1)) {
            const box = meshBox(obj);
            w[key] = box.isEmpty() ? 0 : Math.max(0, box.max.y - at.y);
            w[key + 'At'] = seconds;
        }
        at.y += Math.max(0.1, w[key] * 0.5);
        return at;
    }

    //  Where a cast's wire leaves its terminal: the corner of its top and
    //  its back, the side |toward| its screen, found again as its model
    //  comes or it's moved
    top(w, toward, seconds) {
        const at = w.obj.getWorldPosition(new Vector3());
        this.outline(w, at, seconds);
        if (w.box.empty) {
            at.y += 1;
            return at;
        }
        const back = new Vector3(toward.x - at.x, 0, toward.z - at.z).normalize();
        const key = [w.obj.rotation.y, back.x, back.z].map(v => v.toFixed(3)).join();
        if (w.cornerKey !== key) {
            w.cornerKey = key;
            w.corner = backCorner(w.obj, at, back);
        }
        return at.addScaledVector(back, w.corner.out).setY(at.y + w.corner.up);
    }

    //  and where it ends: the foot of its screen, clear of the picture
    foot(w, seconds) {
        const at = w.toObj.getWorldPosition(new Vector3());
        if (!w.toBox || (w.toBox.isEmpty() && seconds - w.toBoxAt > 1)) {
            w.toBox = meshBox(w.toObj);
            w.toBoxAt = seconds;
        }
        if (!w.toBox.isEmpty()) {
            at.y = w.toBox.min.y;
        }
        return at;
    }

    //  Where a server's cable leaves it, and goes into its terminal (|end|:
    //  from, to): low on the side of |obj| facing |other|, found again as its
    //  model comes or either is moved
    socket(w, end, obj, other, seconds) {
        const at = obj.getWorldPosition(new Vector3());
        const to = other.getWorldPosition(new Vector3()).sub(at).setY(0).normalize();
        const key = [obj.rotation.y, to.x, to.z].map(v => v.toFixed(3)).join();
        const was = w.sockets?.[end];
        if (!was || was.key !== key || (!was.out && seconds - was.at > 1)) {
            w.sockets = { ...w.sockets, [end]: { key, at: seconds, out: footOut(obj, at, to) } };
        }
        return at.addScaledVector(to, Math.max(0, w.sockets[end].out - 0.02)).setY(at.y + 0.05);
    }

    //  |w|'s thing's outline about where it is (|at|), measured again until
    //  its model has come
    outline(w, at, seconds) {
        if (!w.box || (w.box.empty && seconds - w.boxAt > 1)) {
            const box = meshBox(w.obj);
            w.box = box.isEmpty() ? { empty: true } : { min: box.min.clone().sub(at), max: box.max.clone().sub(at) };
            w.boxAt = seconds;
        }
    }

    //  Where a wire goes into its thing: on the side facing |toward|, just
    //  inside its outline, a little above its bottom (15% of its height, 5
    //  to 25 cm), as a cable plugged in low; its outline measured again
    //  until its model has come
    plug(w, toward, seconds) {
        const at = w.obj.getWorldPosition(new Vector3());
        this.outline(w, at, seconds);
        if (w.box.empty) {
            at.y += 0.1;
            return at;
        }
        const { min, max } = w.box;
        const h = max.y - min.y;
        //  just inside, by a tenth of its size each way
        const inX = (max.x - min.x) * 0.1;
        const inZ = (max.z - min.z) * 0.1;
        const x = Math.min(at.x + max.x - inX, Math.max(at.x + min.x + inX, toward.x));
        const z = Math.min(at.z + max.z - inZ, Math.max(at.z + min.z + inZ, toward.z));
        return new Vector3(x, at.y + min.y + Math.min(0.25, Math.max(0.05, h * 0.15)), z);
    }

    //  What stands in the room (|outlines|, or what a function of them gives
    //  now: models come after the room), measured again at most each second
    outlinesNow() {
        if ('function' !== typeof this.outlines) {
            return this.outlines || [];
        }
        const now = performance.now();
        if (!this.measured || now - this.measuredAt > 1000) {
            this.measured = this.outlines();
            this.measuredAt = now;
        }
        return this.measured;
    }

    //  What stands on the floor, as boxes on its plane, for floor runs to go
    //  round: things at least as high as a wire's run is worth going round
    //  (not a rug), from the floor up
    floorBlocks() {
        return this.outlinesNow().filter(b => b.min.y < 0.15 && b.max.y > 0.08).map(b => ({ x0: b.min.x, z0: b.min.z, x1: b.max.x, z1: b.max.z }));
    }

    //  A wire's way, as a cable runs: from where it plugs in, along the top
    //  of what its thing stands on to that one's edge, down to the floor,
    //  along the floor, and up to the node interface on the wall (|toWall|)
    //  or a person's hip
    route(start, end, toWall, radius = 0.008) {
        //  the floor run just above the floor, by the wire's own thickness
        const Floor = radius + 0.006;
        const dir = new Vector3(end.x - start.x, 0, end.z - start.z);
        const far = dir.length();
        if (far < 0.05) {
            return [start.clone(), end.clone()];
        }
        dir.divideScalar(far);
        const points = [start.clone()];
        if (start.y > Floor + 0.05) {
            //  what it stands on: an outline under it whose top it's at
            const on = this.outlinesNow().find(
                b =>
                    start.x >= b.min.x - 0.02 && start.x <= b.max.x + 0.02 && start.z >= b.min.z - 0.02 && start.z <= b.max.z + 0.02 &&
                    b.max.y <= start.y + 0.03 && b.max.y >= start.y - 0.3
            );
            let edge = start.clone().addScaledVector(dir, 0.04);
            if (on) {
                //  where heading toward the end leaves its top, a little past
                const tx = dir.x > 0 ? (on.max.x - start.x) / dir.x : dir.x < 0 ? (on.min.x - start.x) / dir.x : Infinity;
                const tz = dir.z > 0 ? (on.max.z - start.z) / dir.z : dir.z < 0 ? (on.min.z - start.z) / dir.z : Infinity;
                const t = Math.max(0, Math.min(tx, tz)) + 0.04;
                edge = new Vector3(start.x + dir.x * t, on.max.y + 0.01, start.z + dir.z * t);
                points.push(edge.clone());
            }
            points.push(new Vector3(edge.x, Floor, edge.z));
        }
        //  along the floor to below its end, around what stands on the
        //  floor in the way (floor_way.js), then up
        const foot = new Vector3(end.x - dir.x * (toWall ? 0.03 : 0), Floor, end.z - dir.z * (toWall ? 0.03 : 0));
        const last = points[points.length - 1];
        for (const p of floorWay({ x: last.x, z: last.z }, { x: foot.x, z: foot.z }, this.floorBlocks(), 0.05 + radius)) {
            points.push(new Vector3(p.x, Floor, p.z));
        }
        if (points[points.length - 1].distanceTo(foot) > 0.05) {
            points.push(foot);
        }
        points.push(end.clone());
        return points;
    }

    //  A wire from |start| to |end|, along the way route() finds
    lay(w, start, end, packets) {
        if (w.tube) {
            this.group.remove(w.tube);
            w.tube.geometry.dispose();
        }
        //  at Debug, straight across, hanging a little: what joins to what,
        //  plainly; else routed as a cable. A cast's hangs from its terminal's
        //  top to its screen's foot, over what stands between
        if ('cast' === w.link.kind) {
            const mid = start.clone().lerp(end, 0.5);
            mid.y -= 0.05 * start.distanceTo(end);
            w.curve = new CatmullRomCurve3([start.clone(), mid, end.clone()]);
        } else if ('debug' === this.detail || w.traced) {
            const mid = start.clone().lerp(end, 0.5);
            mid.y = Math.max(0.05, Math.min(start.y, end.y) - 0.15 * start.distanceTo(end));
            w.curve = new CatmullRomCurve3([start.clone(), mid, end.clone()]);
        } else {
            w.curve = cable(this.route(start, end, !w.toObj, radiusOf(w.link, packets)));
        }
        const busy = w.link.busy || 0;
        //  how busy, at Debug and Low: thicker; at Medium and High a thin
        //  wire, its packets saying it
        const radius = radiusOf(w.link, packets);
        if (!w.material) {
            w.material = w.traced
                ? //  traced: brighter, thicker, seen through whatever's in the way
                  new MeshBasicMaterial({ color: w.colour.clone().lerp(PulseWhite, 0.35), transparent: true, opacity: 1, depthTest: false })
                : new MeshBasicMaterial({ color: w.colour, transparent: true, opacity: 0.85 });
        }
        w.tube = new Mesh(new TubeGeometry(w.curve, 96, w.traced ? radius * 1.8 : radius, 6, false), w.material);
        if (w.traced) {
            w.tube.renderOrder = 10;
        }
        w.tube.raycast = () => {};
        this.group.add(w.tube);
        if ((packets || 'cast' === w.link.kind) && busy && !w.packets.length) {
            const n = busy * (drawsAt(this.detail).effects ? 3 : 2);
            const geometry = new SphereGeometry(drawsAt(this.detail).effects ? 0.045 : 0.035, 8, 6);
            const material = new MeshBasicMaterial({ color: w.colour.clone().lerp(new Color(White), 0.5), blending: AdditiveBlending, transparent: true, depthWrite: false });
            for (let i = 0; i < n; i++) {
                const p = new Mesh(geometry, material);
                p.raycast = () => {};
                p.userData.offset = i / n;
                this.group.add(p);
                w.packets.push(p);
            }
        }
    }

    drop(w) {
        if (w.tube) {
            this.group.remove(w.tube);
            w.tube.geometry.dispose();
        }
        w.material?.dispose();
        if (w.packets.length) {
            w.packets[0].geometry.dispose();
            w.packets[0].material.dispose();
            w.packets.forEach(p => this.group.remove(p));
        }
        w.packets = [];
    }

    clear() {
        for (const w of this.list.values()) {
            this.drop(w);
        }
        this.list.clear();
        if (this.sphere) {
            this.group.remove(this.sphere);
            this.sphere.traverse(o => {
                o.geometry?.dispose();
                o.material?.dispose();
            });
            this.sphere = null;
        }
        this.shown = false;
    }
}
