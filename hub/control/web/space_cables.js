//  Cables from people to what they use (the owner's, 2026-12-25), for the
//  3D view: while someone has a terminal open (a person's using, a thing's
//  cable) or a board (where they stand by it or its portal), one runs to it
//  from their deck, their hand, or a port on their neck, as they chose
//  (plug). And while a game is played at a terminal that casts, a lit line
//  along the floor from it to its screen. It shows that something is used,
//  never what for; the Wires switch (data connections) is another matter.

import { Box3, BufferAttribute, BufferGeometry, Color, CubicBezierCurve3, CylinderGeometry, Group, Mesh, MeshStandardMaterial, PlaneGeometry, Raycaster, SphereGeometry, Vector3 } from '../vendor/three/build/three.module.js';
import { isAncestor } from './space_common.js';
import { meshBox } from './space_wires.js';

//  its glow where its thing gives no colour, and its sheath
const Glow = '#35d6ff';
const Radius = 0.011;
const Along = 24;
const Round = 6;
//  no longer than this: whoever has walked further off shows none (m)
const Reach = 7;
//  where it goes into a thing: this share of its height up, at most so high
const SocketShare = 0.36;
const SocketMost = 0.95;
//  pulses along it, and along a floor line, a second and how many
const PulseSpeed = 1.4;
const Pulses = 3;
const LineWide = 0.12;

const Up = new Vector3(0, 1, 0);
const HandName = /(?:^|[:_.\s-])(?:right_?hand|hand[._\s-]?(?:r|right)|wrist[._\s-]?(?:r|right))$/i;
const ArmName = /(?:^|[:_.\s-])(?:arm[._\s-]?(?:r|right)|right_?(?:lower_?|fore)?arm|(?:lower|fore)_?arm[._\s-]?(?:r|right))$/i;
const HeadName = /(?:^|[:_.\s-])head$/i;

//  Where a cable goes in on |person|: as they chose, else their deck, or
//  their hand where they carry none; null for none
export function plugOf(person, hasDeck) {
    const p = person.plug || (null === person.deck ? 'hand' : 'deck');
    return 'none' === p ? null : 'deck' === p && !hasDeck ? 'hand' : p;
}

//  Who uses what in |zone|, of those |here| (person ids drawn in it), as
//  the live model |state| says: [{ person, thing, colour }], thing a built
//  thing's id, a board's (leaf:NAME) or a portal's (portal:NAME)
export function usesIn(state, zone, here) {
    const out = [];
    for (const id of here) {
        const e = state.entities.get(id);
        const t = e && e.using ? state.entities.get(e.using) : null;
        if (t && t.cable && t.zone === zone.id) {
            out.push({ person: id, thing: t.id, colour: 'on' === t.cable ? Glow : t.cable });
        }
    }
    for (const p of state.presence.values()) {
        if (!here.has(p.person) || !p.place.startsWith('leaf:') || out.some(u => u.person === p.person)) {
            continue;
        }
        const leaf = state.entities.get(p.place);
        const portal = (zone.portals || []).find(x => 'leaf:' + x.board === p.place);
        const spot = zone.layout && zone.layout.spots && zone.layout.spots[p.place];
        const thing = portal ? 'portal:' + portal.name : leaf && spot && (!leaf.zone || leaf.zone === zone.id) ? p.place : null;
        if (thing) {
            out.push({ person: p.person, thing, colour: Glow });
        }
    }
    return out;
}

//  A cable's own shape: a tube whose points are worked out anew as its ends
//  move, never made again
class Tube {
    constructor(material) {
        const geometry = new BufferGeometry();
        this.at = new BufferAttribute(new Float32Array((Along + 1) * Round * 3), 3);
        this.out = new BufferAttribute(new Float32Array((Along + 1) * Round * 3), 3);
        geometry.setAttribute('position', this.at);
        geometry.setAttribute('normal', this.out);
        const index = [];
        for (let i = 0; i < Along; i++) {
            for (let k = 0; k < Round; k++) {
                const a = i * Round + k;
                const b = i * Round + ((k + 1) % Round);
                index.push(a, b, a + Round, b, b + Round, a + Round);
            }
        }
        geometry.setIndex(index);
        this.mesh = new Mesh(geometry, material);
        this.mesh.frustumCulled = false;
        this.mesh.raycast = () => {};
    }

    lay(curve, floor) {
        const p = new Vector3();
        const t = new Vector3();
        const side = new Vector3();
        const over = new Vector3();
        const n = new Vector3();
        for (let i = 0; i <= Along; i++) {
            curve.getPoint(i / Along, p);
            p.y = Math.max(p.y, floor + Radius);
            curve.getTangent(i / Along, t);
            side.crossVectors(t, Up);
            if (side.lengthSq() < 1e-6) {
                side.set(1, 0, 0);
            }
            side.normalize();
            over.crossVectors(side, t).normalize();
            for (let k = 0; k < Round; k++) {
                const a = (k / Round) * Math.PI * 2;
                n.copy(side).multiplyScalar(Math.cos(a)).addScaledVector(over, Math.sin(a));
                this.out.setXYZ(i * Round + k, n.x, n.y, n.z);
                this.at.setXYZ(i * Round + k, p.x + n.x * Radius, p.y + n.y * Radius, p.z + n.z * Radius);
            }
        }
        this.at.needsUpdate = true;
        this.out.needsUpdate = true;
    }
}

const glowing = (colour, strength) => new MeshStandardMaterial({ color: 0x050507, roughness: 0.6, emissive: new Color(colour), emissiveIntensity: strength });

export class Cables {
    //  |v|: the view it is a part of (space_3d.js)
    constructor(v) {
        this.v = v;
        this.group = new Group();
        this.group.name = 'cables';
        //  by person's id; by terminal's id
        this.cables = new Map();
        this.lines = new Map();
        this.ray = new Raycaster();
    }

    clear() {
        for (const list of [this.cables, this.lines]) {
            for (const id of [...list.keys()]) {
                this.drop(list, id);
            }
        }
    }

    drop(list, id) {
        const c = list.get(id);
        list.delete(id);
        this.group.remove(c.group);
        c.group.traverse(o => {
            o.geometry?.dispose();
            o.material?.dispose();
        });
    }

    //  Each frame, once everyone stands as they're drawn
    tick(zone, seconds) {
        const state = this.v.map.state();
        if (!zone || !zone.layout || !state) {
            this.clear();
            return;
        }
        if (this.group.parent !== this.v.scene) {
            this.v.scene.add(this.group);
        }
        const movers = this.v.movers;
        const here = new Set([...movers.keys()].filter(id => id.startsWith('person:')));
        const seen = new Set();
        for (const u of usesIn(state, zone, here)) {
            if (this.cable(u, state, zone, seconds)) {
                seen.add(u.person);
            }
        }
        for (const id of [...this.cables.keys()]) {
            if (!seen.has(id)) {
                this.drop(this.cables, id);
            }
        }
        this.floorLines(state, seconds);
    }

    //  What |thing| is drawn as
    drawn(thing, zone) {
        if (thing.startsWith('portal:')) {
            const spot = zone.layout.spots && zone.layout.spots[thing];
            return spot ? { spot, key: thing } : null;
        }
        const m = this.v.movers.get(thing) || this.v.boards.get(thing);
        return m ? { group: m.group, key: m.group.children.map(o => o.id).join() } : null;
    }

    cable(u, state, zone, seconds) {
        const m = this.v.movers.get(u.person);
        const to = this.drawn(u.thing, zone);
        const deck = m.group.getObjectByName('deck');
        const plug = plugOf(state.entities.get(u.person), !!deck);
        if (!to || !plug) {
            return false;
        }
        const feet = m.group.position;
        const thing = to.group ? to.group.position : new Vector3(to.spot.x, to.spot.y || 0, to.spot.z);
        if (Math.hypot(feet.x - thing.x, feet.z - thing.z) > Reach) {
            return false;
        }
        const key = [u.thing, u.colour].join();
        let c = this.cables.get(u.person);
        if (c && c.key !== key) {
            this.drop(this.cables, u.person);
            c = null;
        }
        if (!c) {
            c = this.make(u.colour);
            c.key = key;
            this.cables.set(u.person, c);
        }
        const from = this.plugAt(c, m, plug, deck, seconds);
        const into = this.socketAt(c, to, thing, feet, seconds);
        if (!from || !into) {
            c.group.visible = false;
            return true;
        }
        c.group.visible = true;
        //  slack: out of each end a little way, then hanging
        const far = from.at.distanceTo(into.at);
        const reach = 0.12 + far * 0.3;
        const sag = 0.3 + Math.min(0.35, far * 0.12);
        const a = from.at.clone().addScaledVector(from.out, reach + (from.clear || 0));
        const b = into.at.clone().addScaledVector(into.out, reach);
        a.y -= sag;
        b.y -= sag;
        const curve = new CubicBezierCurve3(from.at, a, b, into.at);
        const floor = Math.min(feet.y, thing.y);
        c.tube.lay(curve, floor);
        c.ends[0].position.copy(from.at);
        c.ends[0].quaternion.setFromUnitVectors(Up, from.out);
        c.ends[1].position.copy(into.at);
        c.ends[1].quaternion.setFromUnitVectors(Up, into.out);
        c.beads.forEach((bead, i) => {
            const t = this.v.still ? (i + 1) / (Pulses + 1) : (((seconds * PulseSpeed) / Math.max(1, far * 1.3) + i / Pulses) % 1);
            curve.getPoint(t, bead.position);
            bead.position.y = Math.max(bead.position.y, floor + Radius);
        });
        return true;
    }

    make(colour) {
        const group = new Group();
        const tube = new Tube(glowing(colour, 0.45));
        group.add(tube.mesh);
        //  a plug at each end, a ring of its colour round it
        const dark = new MeshStandardMaterial({ color: 0x15161c, roughness: 0.45, metalness: 0.4 });
        const bright = glowing(colour, 1.6);
        const ends = [0, 1].map(() => {
            const end = new Group();
            const body = new Mesh(new CylinderGeometry(0.018, 0.024, 0.06, 10), dark);
            const ring = new Mesh(new CylinderGeometry(0.0255, 0.0255, 0.01, 12), bright);
            body.position.y = 0.02;
            ring.position.y = 0.012;
            end.add(body, ring);
            group.add(end);
            return end;
        });
        const beads = Array.from({ length: Pulses }, () => {
            const bead = new Mesh(new SphereGeometry(Radius * 1.9, 8, 6), bright);
            group.add(bead);
            return bead;
        });
        group.traverse(o => {
            o.raycast = () => {};
        });
        this.group.add(group);
        return { group, tube, ends, beads };
    }

    //  Where it goes in on them, and the way it leaves
    plugAt(c, m, plug, deck, seconds) {
        const g = m.group;
        g.updateWorldMatrix(true, true);
        const yaw = g.rotation.y;
        const ahead = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
        const right = new Vector3(-ahead.z, 0, ahead.x);
        //  one's own port, seen from one's own eyes: from below them, not
        //  out of the picture's middle
        const mine = this.v.firstPerson && g === this.v.movers.get(this.v.map.you())?.group;
        if (mine && 'deck' !== plug && 'hand' !== plug) {
            const at = this.v.camera.position.clone().addScaledVector(right, 0.18);
            at.y -= 0.35;
            return { at, out: ahead };
        }
        if ('deck' === plug) {
            const at = deck.getWorldPosition(new Vector3());
            const out = at.clone().sub(g.position).setY(0);
            return { at, out: (out.lengthSq() > 1e-4 ? out.normalize() : ahead).clone() };
        }
        const spot = this.spotOn(c, m, plug, ahead, right, seconds);
        const at = spot.node.localToWorld(spot.local.clone());
        //  (from behind, round their right side rather than through them)
        const out = 'hand' === plug ? ahead.clone() : 'ear' === plug ? right.clone() : right.clone().multiplyScalar(1.1).sub(ahead);
        out.y = -0.35;
        return { at, out: out.normalize(), clear: 'neck' === plug ? 0.35 : 0 };
    }

    //  The spot on their look, kept in its bone's own frame so it goes with
    //  it: found again when what they're drawn as changes
    spotOn(c, m, plug, ahead, right, seconds) {
        const g = m.group;
        const key = plug + g.children.map(o => o.id).join();
        if (c.spot && (c.spot.key === key || seconds - c.spotSince < 0.5)) {
            return c.spot;
        }
        c.spotSince = seconds;
        const tall = Math.max(0.5, Math.min(3, this.bodyBox(g).max.y - g.position.y || 1.5));
        const vrm = g.userData.vrm && this.v.vrms.has(g.userData.vrm) ? g.userData.vrm : null;
        const bone = n => vrm?.humanoid?.getRawBoneNode(n) || null;
        //  a joint first, else a node, else a part named so (whose own
        //  middle may be anywhere: its box says where it is)
        const named = re => {
            const found = [];
            g.traverse(o => {
                if (!o.isSprite && re.test(String(o.name || ''))) {
                    found[o.isBone ? 0 : o.isMesh ? 2 : 1] ??= o;
                }
            });
            return found[0] || found[1] || found[2] || null;
        };
        const low = part => {
            const box = meshBox(part);
            return box.isEmpty() ? part.getWorldPosition(new Vector3()) : box.getCenter(new Vector3()).setY(box.min.y + 0.03);
        };
        let node = null;
        let at = null;
        if ('hand' === plug) {
            node = bone('rightHand') || named(HandName);
            at = node && (this.v.people.palmOf(g) || (node.isMesh ? low(node) : node.getWorldPosition(new Vector3())));
            if (!node && (node = named(ArmName))) {
                //  an arm in one part: its lower end
                at = low(node);
            }
        } else {
            node = bone('head') || named(HeadName);
            if (node) {
                //  the skull's base is where a head's joint is: from beside
                //  or behind it, to the first of them there is
                at = node.isBone ? node.getWorldPosition(new Vector3()) : low(node);
                at.y += 'ear' === plug ? tall * 0.025 : -tall * 0.012;
                const way = ('ear' === plug ? right.clone() : ahead.clone().negate()).normalize();
                if ('ear' === plug) {
                    at.addScaledVector(ahead, -tall * 0.015);
                }
                at = this.surface(g, at.clone().addScaledVector(way, tall * 0.4), at, tall * 0.4) || at.addScaledVector(way, tall * 0.045);
            }
        }
        if (!node || !at) {
            //  no such joint: the middle of them
            node = g;
            at = g.position.clone().addScaledVector(ahead, 0.1);
            at.y += tall * 0.55;
        }
        node.updateWorldMatrix(true, false);
        c.spot = { key, node, local: node.worldToLocal(at.clone()) };
        return c.spot;
    }

    bodyBox(g) {
        const box = new Box3();
        g.traverse(o => {
            if (o.isMesh && o.visible) {
                box.expandByObject(o);
            }
        });
        return box;
    }

    //  The first of |group|'s surface from |from| toward |to|, within |far|
    surface(group, from, to, far) {
        const way = to.clone().sub(from);
        if (way.lengthSq() < 1e-8) {
            return null;
        }
        this.ray.set(from, way.normalize());
        this.ray.far = far;
        this.ray.camera = this.v.camera;
        const parts = [];
        group.traverse(o => {
            if (o.isMesh && o.visible && !o.isSprite) {
                parts.push(o);
            }
        });
        const deck = group.getObjectByName('deck');
        const hit = this.ray.intersectObjects(parts, false).find(h => !deck || !isAncestor(deck, h.object));
        return hit ? hit.point : null;
    }

    //  Where it goes into a thing: on the side they stand at, low on it;
    //  found again as its look comes, or as they go round it
    socketAt(c, to, base, feet, seconds) {
        const moved = !c.socketFor || Math.hypot(c.socketFor.x - feet.x, c.socketFor.z - feet.z) > 0.3 || c.socketKey !== to.key || !c.socketBase.equals(base);
        if (c.socket && (!moved || seconds - c.socketSince < 0.3)) {
            return c.socket;
        }
        c.socketSince = seconds;
        c.socketFor = feet.clone();
        c.socketKey = to.key;
        c.socketBase = base.clone();
        const box = to.group ? meshBox(to.group) : null;
        const middle = box && !box.isEmpty() ? box.getCenter(new Vector3()) : base.clone();
        const low = box && !box.isEmpty() ? box.min.y : base.y;
        const high = box && !box.isEmpty() ? box.max.y - low : 2.4;
        const y = low + Math.min(SocketMost, high * SocketShare);
        const from = new Vector3(feet.x, y, feet.z);
        const toward = new Vector3(middle.x, y, middle.z);
        const out = from.clone().sub(toward).setY(0);
        if (out.lengthSq() < 1e-4) {
            return (c.socket = null);
        }
        out.normalize();
        const at = (to.group && this.surface(to.group, from, toward, 20)) || (box && !box.isEmpty() ? box.clampPoint(from, new Vector3()) : toward.addScaledVector(out, 0.1));
        c.socket = { at, out };
        return c.socket;
    }

    //  The line along the floor from each terminal being played at to the
    //  screen it's cast to
    floorLines(state, seconds) {
        const seen = new Set();
        for (const [id, m] of this.v.movers) {
            const t = m.item;
            if (!t || !t.arcade || !t.arcade.busy || !t.arcade.casts || !t.cable) {
                continue;
            }
            const screen = this.v.movers.get(t.arcade.casts);
            if (!screen) {
                continue;
            }
            const a = m.group.position;
            const b = screen.group.position;
            const way = new Vector3(b.x - a.x, 0, b.z - a.z);
            const long = way.length() - 0.9;
            if (long < 0.3) {
                continue;
            }
            seen.add(id);
            const colour = 'on' === t.cable ? Glow : t.cable;
            const key = [colour, long.toFixed(2)].join();
            let l = this.lines.get(id);
            if (l && l.key !== key) {
                this.drop(this.lines, id);
                l = null;
            }
            if (!l) {
                l = this.makeLine(colour, long);
                l.key = key;
                this.lines.set(id, l);
            }
            way.normalize();
            l.group.position.set(a.x + way.x * 0.45, a.y + 0.018, a.z + way.z * 0.45);
            l.group.rotation.y = Math.atan2(way.x, way.z);
            l.beads.forEach((bead, i) => {
                const k = this.v.still ? (i + 0.5) / l.beads.length : ((seconds * PulseSpeed * 1.6) / long + i / l.beads.length) % 1;
                bead.position.z = 0.2 + k * (long - 0.4);
            });
        }
        for (const id of [...this.lines.keys()]) {
            if (!seen.has(id)) {
                this.drop(this.lines, id);
            }
        }
    }

    makeLine(colour, long) {
        const group = new Group();
        const flat = (wide, length, material, y) => {
            const o = new Mesh(new PlaneGeometry(wide, length), material);
            o.rotation.x = -Math.PI / 2;
            o.position.y = y;
            o.raycast = () => {};
            group.add(o);
            return o;
        };
        flat(LineWide, long, glowing(colour, 1), 0).position.z = long / 2;
        const bright = glowing(new Color(colour).lerp(new Color('#ffffff'), 0.55), 1.8);
        const beads = Array.from({ length: Pulses }, () => flat(LineWide * 1.15, 0.34, bright, 0.004));
        this.group.add(group);
        return { group, beads };
    }
}
