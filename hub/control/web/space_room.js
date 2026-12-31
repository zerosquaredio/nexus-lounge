//  The room itself in the 3D view: its floor, walls, doors, boards and lamps, and
//  the sky and light it stands in.

import {
    BackSide, Box3, BoxGeometry, BufferGeometry, Color, CylinderGeometry, DoubleSide,
    EquirectangularReflectionMapping, Float32BufferAttribute, FrontSide, Group, LineBasicMaterial, LineLoop,
    Mesh, MeshBasicMaterial, PlaneGeometry, PMREMGenerator, PointLight, RepeatWrapping, ShadowMaterial, Shape,
    ShapeGeometry, SphereGeometry, SRGBColorSpace, Vector2, Vector3,
} from '../vendor/three/build/three.module.js';
import { HDRLoader } from '../vendor/three/examples/jsm/loaders/HDRLoader.js';
import { Waker } from './model_wake.js';
import { isSphere, lowOf, outlineOf, turnOf as wallTurn } from './room_shape.js';
import {
    DoorNear, IndoorReflections, IndoorSun, isLook, lines, lookUrl, OutdoorSun, PlainLight, SlotBoxes,
    WallHeight,
} from './space_common.js';
import { GateFill } from './space_gates.js';
import { label, screenTexture } from './space_labels.js';
import { ZoneSky } from './space_light.js';
import { gateFrame } from './wire_plan.js';

//  the light out of doors, and in a room with its own shell, dimmer, its
//  own lamps and glow lighting it more (build_looks_content.md §15, §16):
//  the sun, the sky's light and the reflections' strength
//  the sky picture that lights outdoor places (served by the hub: model_files.ts)
const SkyUrl = '/web/sky/sky.hdr';

const OutdoorSky = 0.9;

const IndoorSky = 0.3;

const PlainDaylight = 4.6;

//  a room's lamps (lampsIn): the parts of its models that glow and are no
//  bigger than this a side, as lights, the biggest few
const LampMost = 3;

const MaxLamps = 6;

const LampPower = 7;

//  Grid lines: |segments| a flat list of [x1, y1, z1, x2, y2, z2]
//  A place's floor (room_shape.js): a plane for a rectangle, else its
//  outline filled; its pictures' coordinates 0 to 1 across its size either
//  way, as a plane's are. Laid flat as a plane is, by turning it x -90°
function floorGeometry(o) {
    if ('rectangle' === o.shape) {
        return new PlaneGeometry(o.x, o.z);
    }
    const g = new ShapeGeometry(new Shape(o.points.map(p => new Vector2(p.x, -p.z))));
    const pos = g.attributes.position;
    const uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
        uv.setXY(i, (pos.getX(i) + o.hx) / o.x, (pos.getY(i) + o.hz) / o.z);
    }
    return g;
}

//  A shape's walls as one strip, |high|, facing in: its pictures run once
//  round the whole outline (|across| = its length), 0 to 1 up
function wallStrip(o, high) {
    const pos = [];
    const uv = [];
    const total = o.edges.reduce((s, e) => s + e.len, 0);
    let s = 0;
    for (const e of o.edges) {
        const u0 = s / total;
        const u1 = (s + e.len) / total;
        //  a0 b0 b1, a0 b1 a1: wound to face into the room
        pos.push(e.a.x, 0, e.a.z, e.b.x, 0, e.b.z, e.b.x, high, e.b.z, e.a.x, 0, e.a.z, e.b.x, high, e.b.z, e.a.x, high, e.a.z);
        uv.push(u0, 0, u1, 0, u1, 1, u0, 0, u1, 1, u0, 1);
        s += e.len;
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    return { geometry: g, across: total };
}

//  Lines across a shape's floor at |y|, every |step| metres both ways,
//  clipped to its walls
function gridIn(o, y, step) {
    const out = [];
    for (let x = -o.hx; x <= o.hx + 1e-6; x += step) {
        const c = o.chord({ x, z: -o.hz - 1 }, { x, z: o.hz + 1 });
        if (c) {
            out.push(c[0].x, y, c[0].z, c[1].x, y, c[1].z);
        }
    }
    for (let z = -o.hz; z <= o.hz + 1e-6; z += step) {
        const c = o.chord({ x: -o.hx - 1, z }, { x: o.hx + 1, z });
        if (c) {
            out.push(c[0].x, y, c[0].z, c[1].x, y, c[1].z);
        }
    }
    return out;
}

export class RoomMaker {
    //  |v|: the view it is a part of (space_3d.js)
    constructor(v) {
        this.v = v;
    }

    //  In a sphere, |v| (a Vector3) kept |margin| inside its ball
    inBall(v, margin) {
        if (!this.v.ball) {
            return;
        }
        const room = Math.max(0, this.v.ball - margin);
        const d = v.length();
        if (d > room) {
            v.multiplyScalar(room / d);
        }
    }

    //  |look|'s picture tiled over |mesh|, |across| by |up| tiles (a metre
    //  a tile); |named|, what the library calls it ({name, n}), for the
    //  eyedropper
    tile(mesh, look, across, up, side = DoubleSide, named = null) {
        const url = 'debug' === this.v.detail ? null : lookUrl(look);
        if (!url) {
            return;
        }
        //  lit as the room is (Standard and Full: shaded, its shadows on
        //  it), plain in the 3D Light view as before
        const material = 'low' === this.v.detail ? new MeshBasicMaterial({ side }) : this.v.stuff({ side, roughness: 0.9 });
        if (named && named.name) {
            material.userData.laid = { name: named.name, n: named.n, scale: 1 };
        }
        //  a library picture says how many metres one copy covers
        const metres = (look && look.metres) || 1;
        this.v.textures.load(url, t => {
            if (mesh.userData.gone) {
                t.dispose();
                return;
            }
            t.colorSpace = SRGBColorSpace;
            t.wrapS = RepeatWrapping;
            t.wrapT = RepeatWrapping;
            t.anisotropy = Math.min(this.v.ultra ? 16 : 8, this.v.renderer.capabilities.getMaxAnisotropy());
            t.repeat.set(across / metres, up / metres);
            material.map = t;
            material.needsUpdate = true;
            mesh.material.dispose();
            mesh.material = material;
        });
    }

    //  |far|: a place seen through a see-through gate, built for its own
    //  scene (|far| the name of its gate one looks out of): none of the view's own settings (the ceiling, the light, the
    //  lamps) taken from it
    buildRoom(zone, far = false) {
        const c = this.v.colours;
        if (!far) {
            this.v.light.drop();
            this.v.portalPanes = new Map();
            this.v.gateFrames = new Map();
            this.v.gateways.dropPockets();
        }
        const looks = zone.looks || {};
        //  the built-in floor and walls: hidden under a room's own model
        const shell = [];
        const room = new Group();
        const { x: sx, z: sz } = zone.layout.size;
        const hx = sx / 2;
        const hz = sz / 2;
        //  its shape (room_shape.js): a rectangle drawn as ever, an octagon
        //  or a round place by its outline
        const outline = outlineOf(zone.layout.size);
        const square = 'rectangle' === outline.shape;
        const ph = this.v.map.physicsOf(zone);
        //  a sphere (room_shape.js): a ball round its middle on the floor's
        //  level; weightless, no floor (one sees the sky below too), under
        //  gravity a glass one
        const sphere = isSphere(outline.shape);
        const r = hx;
        const low = lowOf(zone.layout.size, ph.mode);
        const glass = sphere && low >= 0;
        const tall = sphere ? r : Math.max(WallHeight, ph.height || 10);
        if (!far) {
            this.v.ball = sphere ? r : 0;
            this.v.low = low;
            this.v.ceiling = tall;
        }
        const wall = Math.min(WallHeight, tall);
        //  its builders' grid off (/grid off): none of its lines drawn
        const lined = false !== zone.grid;
        //  its builders' tint off (/tint off): the walls' panes clear, and a
        //  sphere's glass floor
        const tinted = false !== zone.tint;

        //  the floor: dark, with the grid on it, a metre a square; still
        //  there to click on where nothing is drawn
        const floorMaterial = sphere
            ? new MeshBasicMaterial({ color: c.accent, transparent: true, opacity: glass && tinted ? 0.08 : 0, side: DoubleSide, depthWrite: false })
            : new MeshBasicMaterial({ color: new Color(c.bg).multiplyScalar(0.6) });
        const floor = new Mesh(floorGeometry(outline), floorMaterial);
        floor.rotation.x = -Math.PI / 2;
        floor.userData.kind = 'floor';
        room.add(floor);
        shell.push(floor);
        this.tile(floor, looks.floor, sx, sz, DoubleSide, zone.floor);
        const grid = square ? [] : gridIn(outline, 0.01, 1);
        for (let x = -hx; square && x <= hx + 1e-6; x += 1) {
            grid.push(x, 0.01, -hz, x, 0.01, hz);
        }
        for (let z = -hz; square && z <= hz + 1e-6; z += 1) {
            grid.push(-hx, 0.01, z, hx, 0.01, z);
        }
        const gridLines = lines(grid, c.accent, glass ? 0.2 : 0.35);
        //  a floor of its own has no grid drawn over it, nor a sphere with none
        gridLines.visible = lined && !isLook(looks.floor) && (!sphere || glass);
        room.add(gridLines);
        shell.push(gridLines);

        //  shadows on the floor, at Standard and Full: a catcher just above
        //  it, so a floor of any look shows them (a sphere's glass one too: what
        //  stands on it would seem to float)
        if (this.v.shadows() && (!sphere || glass) && !far) {
            const catcher = new Mesh(floorGeometry(outline), new ShadowMaterial({ opacity: this.v.draws().effects ? 0.35 : 0.25, depthWrite: false }));
            //  over a see-through floor (a wet road), never in its way
            catcher.renderOrder = 1;
            catcher.rotation.x = -Math.PI / 2;
            catcher.position.y = 0.004;
            catcher.receiveShadow = true;
            catcher.raycast = () => {};
            room.add(catcher);
            room.userData.catcher = catcher;
        }
        if (!far) {
            this.placeSun(sx, sz, tall);
        }
        //  the walls: low panes one can see through, with the grid's lines
        const pane = new MeshBasicMaterial({ color: c.accent, transparent: true, opacity: tinted ? 0.06 : 0, side: DoubleSide, depthWrite: false });
        const walls = square
            ? [
                  [sx, 0, -hz, 0],
                  [sx, 0, hz, Math.PI],
                  [sz, hx, 0, -Math.PI / 2],
                  [sz, -hx, 0, Math.PI / 2],
              ]
            : [];
        const edges = [];
        if (sphere) {
            //  a see-through ball, seen from inside, with lines of latitude
            //  every 15 degrees and of longitude every 30
            const m = new Mesh(new SphereGeometry(r, 64, 32), isLook(looks.wall) ? pane.clone() : pane);
            room.add(m);
            shell.push(m);
            this.tile(m, looks.wall, 2 * Math.PI * r, Math.PI * r, BackSide, zone.walls);
            const ring = (y, rr) => {
                for (let i = 0; i < 96; i++) {
                    const a = (i / 96) * Math.PI * 2;
                    const b = ((i + 1) / 96) * Math.PI * 2;
                    edges.push(rr * Math.cos(a), y, rr * Math.sin(a), rr * Math.cos(b), y, rr * Math.sin(b));
                }
            };
            for (let lat = -75; lat <= 75; lat += 15) {
                const f = (lat * Math.PI) / 180;
                ring(r * Math.sin(f), r * Math.cos(f));
            }
            for (let lon = 0; lon < 360; lon += 30) {
                const f = (lon * Math.PI) / 180;
                for (let i = 0; i < 48; i++) {
                    const a = -Math.PI / 2 + (i / 48) * Math.PI;
                    const b = -Math.PI / 2 + ((i + 1) / 48) * Math.PI;
                    edges.push(r * Math.cos(a) * Math.cos(f), r * Math.sin(a), r * Math.cos(a) * Math.sin(f), r * Math.cos(b) * Math.cos(f), r * Math.sin(b), r * Math.cos(b) * Math.sin(f));
                }
            }
        } else if (!square) {
            //  one strip round the outline, its picture running round it
            const strip = wallStrip(outline, wall);
            const m = new Mesh(strip.geometry, isLook(looks.wall) ? pane.clone() : pane);
            room.add(m);
            shell.push(m);
            this.tile(m, looks.wall, strip.across, wall, FrontSide, zone.walls);
            //  its top, the joins between walls, and a line up every 2 m
            const pts = outline.points;
            pts.forEach((p, i) => {
                const q = pts[(i + 1) % pts.length];
                edges.push(p.x, wall, p.z, q.x, wall, q.z);
            });
            for (const j of outline.joins()) {
                edges.push(j.x, 0, j.z, j.x, wall, j.z);
            }
            let s = 0;
            for (const e of outline.edges) {
                for (let k = Math.ceil(s / 2) * 2 - s; k < e.len - 1e-6; k += 2) {
                    const f = k / e.len;
                    const x = e.a.x + (e.b.x - e.a.x) * f;
                    const z = e.a.z + (e.b.z - e.a.z) * f;
                    edges.push(x, 0, z, x, wall, z);
                }
                s += e.len;
            }
        }
        for (const [w, x, z, turn] of walls) {
            const m = new Mesh(new PlaneGeometry(w, wall), isLook(looks.wall) ? pane.clone() : pane);
            m.position.set(x, wall / 2, z);
            m.rotation.y = turn;
            room.add(m);
            shell.push(m);
            //  a wall of its own is seen from inside only: from outside (the
            //  camera behind someone by a wall, or building from above) one
            //  sees through it into the room
            this.tile(m, looks.wall, w, wall, FrontSide, zone.walls);
        }
        for (const y of square ? [wall] : []) {
            edges.push(-hx, y, -hz, hx, y, -hz, hx, y, -hz, hx, y, hz, hx, y, hz, -hx, y, hz, -hx, y, hz, -hx, y, -hz);
        }
        for (let x = -hx; square && x <= hx + 1e-6; x += 2) {
            edges.push(x, 0, -hz, x, wall, -hz, x, 0, hz, x, wall, hz);
        }
        for (let z = -hz; square && z <= hz + 1e-6; z += 2) {
            edges.push(-hx, 0, z, -hx, wall, z, hx, 0, z, hx, wall, z);
        }
        const edgeLines = lines(edges, c.accent, 0.5);
        edgeLines.visible = lined;
        room.add(edgeLines);
        shell.push(edgeLines);
        //  a room's own shell, at its own size, in place of all of that
        //  (the floor, hidden, is still where one clicks to walk)
        //  (a room with its own shell is indoors: the sun from above lit less)
        if (!far) {
            this.lightAs(!!looks.room);
            //  its lamps, found again as its models come
            this.v.lampsWanted = [];
            this.v.lampLights = [];
        }
        this.v.wearing.wear(room, looks.room, null, shell, null, false, true, far ? null : room);

        //  where one may fly, the top of the place, faintly (a sphere's is
        //  its ball)
        if (('weightless' === ph.mode || ph.fly) && !sphere && lined) {
            const top = gridIn(outline, tall, 2);
            room.add(lines(top, c.dim, 0.18));
            const corners = [];
            for (const j of outline.joins()) {
                corners.push(j.x, wall, j.z, j.x, tall, j.z);
            }
            room.add(lines(corners, c.dim, 0.25));
        }

        const spots = zone.layout.spots || {};
        const state = this.v.map.state();
        const nameOfId = id => {
            const e = state.entities.get(id);
            return e ? this.v.map.nameOf(e) : '';
        };

        //  doors: a lit frame on the nearest wall, at the door's spot
        for (const exit of zone.exits || []) {
            const s = spots[`exit:${exit.name}`];
            if (!s) {
                continue;
            }
            const onX = Math.abs(s.x) / hx > Math.abs(s.z) / hz;
            const door = new Group();
            if (square) {
                const x = onX ? Math.sign(s.x) * hx : s.x;
                const z = onX ? s.z : Math.sign(s.z) * hz;
                door.position.set(x, 0, z);
                door.rotation.y = onX ? (s.x > 0 ? -Math.PI / 2 : Math.PI / 2) : s.z > 0 ? Math.PI : 0;
            } else {
                //  on the nearest wall, facing in from it
                const near = outline.nearest(s);
                const w = outline.spot(near.wall, near.at);
                door.position.set(w.x, 0, w.z);
                door.rotation.y = wallTurn(w.n);
            }
            const frame = lines([-0.7, 0, 0, -0.7, 2.3, 0, -0.7, 2.3, 0, 0.7, 2.3, 0, 0.7, 2.3, 0, 0.7, 0, 0], c.accent, 1);
            door.add(frame);
            const fill = new Mesh(new PlaneGeometry(1.4, 2.3), new MeshBasicMaterial({ color: c.accent, transparent: true, opacity: 0.18, side: DoubleSide, depthWrite: false }));
            fill.position.y = 1.15;
            door.add(fill);
            const to = nameOfId(exit.to);
            const tag = label(`${exit.name}${to ? ` to ${to}` : ''}`, c.fg, 0.3, 'place');
            tag.position.set(0, 2.65, 0.05);
            door.add(tag);
            door.userData = { kind: 'door', name: exit.name };
            room.add(door);
            //  a board's own door where it leads into its rooms, else the place's
            this.v.wearing.wear(door, exit.model || looks.door, SlotBoxes.door, [frame, fill], door.userData);
        }

        //  a board's room's furniture: each piece in its own model, where
        //  it stands, as made (nothing in its place till it comes)
        for (const f of zone.furniture || []) {
            const piece = new Group();
            piece.position.set(f.at.x, f.up || 0, f.at.z);
            piece.rotation.y = ((f.turn || 0) * Math.PI) / 180;
            piece.userData = { kind: 'furniture', name: f.name, seats: (f.seats || []).length };
            room.add(piece);
            this.v.wearing.wear(piece, f.model, SlotBoxes.object, [], piece.userData, false, false, far ? null : room);
        }

        //  gates: a glowing ring, as wide and as high as the opening
        for (const g of zone.gates || []) {
            const f = gateFrame(zone, g);
            const gate = new Group();
            gate.position.set(f.x, 0, f.z);
            gate.rotation.y = f.turn;
            const ring = [];
            const n = 48;
            for (let i = 0; i < n; i++) {
                const a = (i / n) * Math.PI * 2;
                ring.push((Math.cos(a) * g.width) / 2, g.height / 2 + (Math.sin(a) * g.height) / 2, 0.02);
            }
            const geometry = new BufferGeometry();
            geometry.setAttribute('position', new Float32BufferAttribute(ring, 3));
            const loop = new LineLoop(geometry, new LineBasicMaterial({ color: c.accent }));
            //  its own frame and what fills it (space_gates.js); none on
            //  the one looked out of, so one sees straight in
            const looking = far === g.name;
            if (!looking) {
                gate.add(loop);
            }
            const framed = !looking && !!lookUrl(g.model);
            const round = undefined === g.round ? !framed && !g.see : g.round;
            const picture = !looking && 'debug' !== this.v.detail && g.fill && lookUrl(g.fill.image);
            const fill = new GateFill(looking ? { ...g, see: true, fill: { opacity: 0 } } : g, {
                usual: c.accent,
                round,
                url: picture || null,
                load: (url, then) =>
                    this.v.textures.load(url, t => {
                        t.colorSpace = SRGBColorSpace;
                        t.wrapS = RepeatWrapping;
                        t.wrapT = RepeatWrapping;
                        then(t);
                    }),
            });
            if (!looking) {
                this.v.fills.add(fill);
            }
            if (g.see && !far) {
                //  seen through (the owner's, 2026-12-22): the opening shows
                //  the far place, drawn by drawPortals into its pane
                this.v.gateways.gatePane(gate, g, round);
            }
            gate.add(fill.mesh);
            const to = g.to !== zone.id ? nameOfId(g.to) : '';
            const tag = label(`${g.title}${to ? ` to ${to}` : ''}`, c.fg, 0.3, 'place');
            tag.position.set(0, g.height + 0.55, 0.05);
            gate.add(tag);
            gate.userData = { kind: 'gate', name: g.name };
            room.add(gate);
            const click = { ...gate.userData };
            //  whoever comes near on either side opens it (doorsAt)
            Object.assign(gate.userData, {
                tag,
                fill,
                far: !!far,
                sides: [
                    [zone.id, g.name],
                    [g.to, g.toGate],
                ],
            });
            if (framed) {
                this.v.wearing.wear(gate, { ...g.model, gate: g }, null, [loop], click);
            } else if (!looking) {
                this.v.wearing.wear(gate, looks.gate, [g.width, g.height, 0.4], g.fill ? [loop] : [loop, fill.mesh], click);
            }
        }

        //  portals: a pillar of light, its title above
        for (const p of zone.portals || []) {
            const s = spots[`portal:${p.name}`];
            if (!s) {
                continue;
            }
            const portal = new Group();
            portal.position.set(s.x, 0, s.z);
            const pillar = new Mesh(
                new CylinderGeometry(0.6, 0.6, 3, 24, 1, true),
                new MeshBasicMaterial({ color: p.terminal ? c.accent : c.dim, transparent: true, opacity: 0.25, side: DoubleSide, depthWrite: false })
            );
            pillar.position.y = 1.5;
            portal.add(pillar);
            const tag = label(p.title, c.fg, 0.32, 'place');
            tag.position.y = 3.4;
            portal.add(tag);
            portal.userData = { kind: 'portal', name: p.name };
            room.add(portal);
            this.v.wearing.wear(portal, p.model || looks.portal, SlotBoxes.portal, [pillar], portal.userData);
        }
        return room;
    }

    //  Boards: a box where the map draws one, its emblem on the front, its
    //  name above, its people in a row before it, its objects' screens
    //  beside it. Built again only when what it shows changes
    syncBoards(zone) {
        const c = this.v.colours;
        const spots = zone.layout.spots || {};
        const state = this.v.map.state();
        const seen = new Set();
        state.entities.forEach(leaf => {
            if ('leaf' !== leaf.type || (leaf.zone && leaf.zone !== zone.id)) {
                return;
            }
            const s = spots[leaf.id];
            if (!s) {
                return;
            }
            seen.add(leaf.id);
            const people = this.v.map.peopleAt(leaf.id).filter(p => !this.v.map.walkingHere(p.id));
            const objects = this.v.map.objectsOf(leaf.id).slice(0, 3);
            const emblem = this.v.map.emblemOf(leaf);
            const key = JSON.stringify([
                s,
                this.v.map.nameOf(leaf),
                leaf.online,
                emblem && emblem.url,
                lookUrl(leaf.model),
                people.map(p => [p.id, p.picture && p.picture.url, p.label, lookUrl(p.model)]),
                //  (a chessboard's set and words follow its moves themselves)
                objects.map(o => [this.v.chessPlay.isChess(o) ? o.title : this.v.map.describe(o), lookUrl(o.model), this.v.chessPlay.heldHere(o)]),
            ]);
            const had = this.v.boards.get(leaf.id);
            if (had && had.key === key) {
                return;
            }
            if (had) {
                this.v.scene.remove(had.group);
                this.v.dispose(had.group);
            }
            const group = new Group();
            group.position.set(s.x, 0, s.z);
            //  facing the middle of the place
            group.rotation.y = Math.atan2(-s.x, -s.z);
            const box = new Mesh(
                new BoxGeometry(2.4, 1.4, 0.4),
                this.v.stuff({ color: new Color(leaf.online ? c.accent : c.dim).multiplyScalar(0.35) })
            );
            box.position.y = 0.9;
            box.userData = { kind: 'board', leaf };
            group.add(box);
            //  its edge, lit
            const edge = lines(
                    [-1.2, 0.2, 0.21, 1.2, 0.2, 0.21, 1.2, 0.2, 0.21, 1.2, 1.6, 0.21, 1.2, 1.6, 0.21, -1.2, 1.6, 0.21, -1.2, 1.6, 0.21, -1.2, 0.2, 0.21],
                    leaf.online ? c.accent : c.dim,
                    1
                );
            group.add(edge);
            //  the board's own stand, else the hub's
            this.v.wearing.wear(group, leaf.model, SlotBoxes.board, [box, edge], { kind: 'board', leaf });
            if (emblem) {
                const w = Math.min(2, (1.0 * emblem.width) / emblem.height);
                const face = new Mesh(new PlaneGeometry(w, 1.0), new MeshBasicMaterial({ transparent: true }));
                this.v.textures.load(emblem.url, t => {
                    //  the board may be gone by now
                    if (face.userData.gone) {
                        t.dispose();
                        return;
                    }
                    t.colorSpace = SRGBColorSpace;
                    face.material.map = t;
                    face.material.needsUpdate = true;
                });
                face.position.set(0, 0.9, 0.21);
                face.userData = { kind: 'board', leaf };
                group.add(face);
            }
            const tag = label(this.v.map.nameOf(leaf) + (leaf.online ? '' : ' (offline)'), c.fg, 0.35, 'place');
            tag.position.set(0, 2.5, 0);
            group.add(tag);
            //  its people, in a row in front of it
            people.slice(0, 12).forEach((p, i) => {
                const n = Math.min(people.length, 12);
                const sprite = this.v.people.personSprite(p);
                sprite.position.set((i - (n - 1) / 2) * 0.7, 0, 1.1);
                group.add(sprite);
            });
            //  its objects, a screen each on a post beside it (a chessboard
            //  its set on a table before it, H49)
            objects.forEach((o, i) => {
                const post = new Group();
                post.position.set(1.7 + i * 1.0, 0, 0.2);
                const stick = new Mesh(new CylinderGeometry(0.03, 0.03, 1.2, 8), new MeshBasicMaterial({ color: c.dim }));
                stick.position.y = 0.6;
                post.add(stick);
                const screen = new Mesh(
                    new PlaneGeometry(0.9, 0.5),
                    new MeshBasicMaterial({ map: screenTexture([o.title || '', this.v.map.describe(o)], c), side: DoubleSide })
                );
                screen.position.y = 1.45;
                screen.userData = { kind: 'object', id: o.id };
                post.add(screen);
                if (this.v.chessPlay.isChess(o) && this.v.chessPlay.heldHere(o)) {
                    //  a table here holds it (2026-12-21): the set is drawn
                    //  there alone, the post a sign
                } else if (this.v.chessPlay.isChess(o)) {
                    //  (no sign: whose move in a label, the rest in its
                    //  window, F; the sign again if its look isn't a set)
                    stick.visible = false;
                    screen.visible = false;
                    this.v.chessPlay.chessTable(post, o, [stick, screen]);
                } else {
                    this.v.wearing.wear(post, o.model, SlotBoxes.object, [stick], { kind: 'object', id: o.id }, !!o.note);
                }
                group.add(post);
            });
            this.v.scene.add(group);
            this.v.boards.set(leaf.id, { key, group });
        });
        for (const [id, b] of this.v.boards) {
            if (!seen.has(id)) {
                this.v.scene.remove(b.group);
                this.v.dispose(b.group);
                this.v.boards.delete(id);
            }
        }
    }

    //  Doors and gates that open (wear): open while someone is going
    //  through (their spot "exit:NAME", walking up to it or come through
    //  it) or, for a door that opens "near" (the default), stands within
    //  DoorNear metres; shut again once no one is. Everyone's view works it
    //  out from the same people, so all see it alike. Things that wake
    //  (model_wake.js) are among them, near by their own reach, or awake
    //  while anyone is in the room
    doorsAt(zone) {
        if (!this.v.doors.size) {
            return;
        }
        const at = new Vector3();
        const there = new Vector3();
        for (const g of this.v.doors) {
            if (g.userData.gone || !g.parent) {
                this.v.doors.delete(g);
                continue;
            }
            const d = g.userData.opening;
            let wanted = false;
            if (zone && g.userData.sides && !(d instanceof Waker)) {
                wanted = g.userData.sides.some(([id, name]) => this.v.people.someoneAt(id, name, 'near' === d.opens));
            } else if (zone) {
                g.getWorldPosition(at);
                //  oneself first: in first person one isn't drawn, so isn't
                //  among the movers
                const me = this.v.me;
                if (me && ('room' === d.opens || ('near' === d.opens && Math.hypot(me.x - at.x, me.z - at.z) < (d.reach || DoorNear)))) {
                    wanted = true;
                }
                for (const [, m] of wanted ? [] : this.v.movers) {
                    //  people and creatures, not things: a thing standing
                    //  by it (or a thing that wakes, by itself) would keep
                    //  it open
                    if (!m.item.person && !m.item.mob) {
                        continue;
                    }
                    //  awake while anyone is in the room: people, you
                    //  among them, not creatures wandering it
                    if ('room' === d.opens) {
                        if (m.item.person) {
                            wanted = true;
                            break;
                        }
                        continue;
                    }
                    if (m.item.near === 'exit:' + d.name) {
                        wanted = true;
                        break;
                    }
                    if ('near' === d.opens) {
                        m.group.getWorldPosition(there);
                        if (Math.hypot(there.x - at.x, there.z - at.z) < (d.reach || DoorNear)) {
                            wanted = true;
                            break;
                        }
                    }
                }
            }
            if (wanted !== d.isOpen) {
                if (d instanceof Waker) {
                    d.set(wanted);
                } else {
                    this.swing(d, wanted);
                }
            }
        }
    }

    //  |d| opening or shutting from where it is: part way through one, the
    //  other starts as far along (the close the open played back); at
    //  once where motion is reduced
    swing(d, open) {
        d.isOpen = open;
        const [on, off] = open ? [d.open, d.close] : [d.close, d.open];
        const offLength = off.getClip().duration;
        const done = off.isRunning() ? off.time / offLength : 1;
        off.stop();
        on.reset();
        on.play();
        on.time = this.v.still ? on.getClip().duration : (1 - done) * on.getClip().duration;
        if (this.v.still) {
            d.mixer.update(0);
        }
    }

    //  A room's lamps (Standard and Full): each part of |model| that glows
    //  (an emissive material) and is lamp-sized, not a whole wall, as a
    //  light where it is, coloured as its glow's lit pixels are; the room's
    //  MaxLamps biggest kept, placed again as each model comes
    lampsIn(model, room) {
        //  (nor where the room's own model marks its lamps: space_light.js)
        if (!this.v.shadows() || room.userData.gone || this.v.light.on) {
            return;
        }
        model.updateWorldMatrix(true, true);
        const box = new Box3();
        const size = new Vector3();
        model.traverse(o => {
            const m = o.isMesh && (Array.isArray(o.material) ? o.material[0] : o.material);
            if (!m || !m.emissive || m.emissive.r + m.emissive.g + m.emissive.b < 0.01) {
                return;
            }
            box.setFromObject(o);
            box.getSize(size);
            if (Math.max(size.x, size.y, size.z) > LampMost) {
                return;
            }
            const at = room.worldToLocal(box.getCenter(new Vector3()));
            this.v.lampsWanted.push({ model, at, colour: this.glowColour(m), size: size.length() });
        });
        for (const l of this.v.lampLights) {
            l.parent?.remove(l);
            l.dispose();
        }
        this.v.lampLights = [...this.v.lampsWanted]
            .sort((a, b) => b.size - a.size)
            .slice(0, MaxLamps)
            .map((w, i) => {
                const light = new PointLight(w.colour, LampPower, 0, 2);
                //  the biggest casting shadows, at Ultra; not of the lamp
                if (i < this.v.draws().lampShadows) {
                    light.castShadow = true;
                    light.shadow.mapSize.set(1024, 1024);
                    light.shadow.camera.near = Math.max(0.1, w.size * 0.6);
                    light.shadow.camera.far = 15;
                    light.shadow.normalBias = 0.03;
                    light.shadow.radius = 3;
                }
                //  a little below the lamp, so it lights the room, not itself
                light.position.set(w.at.x, w.at.y - 0.15, w.at.z);
                room.add(light);
                return light;
            });
    }

    //  The colour |m| glows: its glow picture's lit pixels on average (read
    //  once a picture), else its emissive colour; white if the picture
    //  can't be read (a compressed copy's)
    glowColour(m) {
        if (!m.emissiveMap) {
            return m.emissive.clone();
        }
        //  said beside it in the hub's own copy (cutdown.ts)
        const said = m.userData && m.userData.hubGlow;
        if (Array.isArray(said) && 3 === said.length && said.every(v => v >= 0 && v <= 1)) {
            return new Color(...said);
        }
        this.v.glowColours ??= new WeakMap();
        let c = this.v.glowColours.get(m.emissiveMap);
        if (!c) {
            c = new Color(1, 1, 1);
            try {
                const canvas = document.createElement('canvas');
                canvas.width = 32;
                canvas.height = 32;
                const g = canvas.getContext('2d');
                g.drawImage(m.emissiveMap.image, 0, 0, 32, 32);
                const d = g.getImageData(0, 0, 32, 32).data;
                let r = 0;
                let gr = 0;
                let b = 0;
                let n = 0;
                for (let i = 0; i < d.length; i += 4) {
                    if (Math.max(d[i], d[i + 1], d[i + 2]) > 60) {
                        r += d[i];
                        gr += d[i + 1];
                        b += d[i + 2];
                        n++;
                    }
                }
                if (n) {
                    c = new Color(r / n / 255, gr / n / 255, b / n / 255);
                }
            } catch {
                //  white
            }
            this.v.glowColours.set(m.emissiveMap, c);
        }
        return c;
    }

    //  How strongly what's all round is reflected
    reflections() {
        return this.v.indoors && !this.v.light.around() ? IndoorReflections : 1;
    }

    //  How strong the light from above is, at this detail and in this place
    skyLight() {
        if (this.v.light.on) {
            return ZoneSky;
        }
        if (this.v.shadows()) {
            return this.v.indoors ? IndoorSky : OutdoorSky;
        }
        return this.v.daylight ? PlainDaylight : PlainLight;
    }

    //  Lit as |indoors| or out of doors: the sun, the sky and what's
    //  reflected; |daylight|, a place whose own model is the open air
    lightAs(indoors, daylight = false) {
        this.v.indoors = indoors;
        this.v.daylight = daylight;
        if (this.v.sun) {
            this.v.sun.intensity = indoors ? IndoorSun : OutdoorSun;
        }
        if (this.v.hemi) {
            this.v.hemi.intensity = this.skyLight();
        }
        this.v.scene.environmentIntensity = this.reflections();
        if (this.v.shadows()) {
            this.v.scene.environment = this.environmentHere();
        }
    }

    //  The light reflected and taken from all round (Standard and Full): in a
    //  room with its own shell, the studio light made in code; out of doors,
    //  the sky picture once read (read the first time it's wanted), the
    //  studio light till then
    environmentHere() {
        const own = this.v.light.around();
        if (own) {
            return own;
        }
        if (this.v.indoors) {
            return this.v.environment;
        }
        if (!this.v.sky && !this.v.skyAsked) {
            this.v.skyAsked = true;
            new HDRLoader().load(
                SkyUrl,
                picture => {
                    if (this.v.stopped) {
                        picture.dispose();
                        return;
                    }
                    picture.mapping = EquirectangularReflectionMapping;
                    const pmrem = new PMREMGenerator(this.v.renderer);
                    this.v.sky = pmrem.fromEquirectangular(picture).texture;
                    pmrem.dispose();
                    picture.dispose();
                    if (this.v.shadows() && !this.v.indoors) {
                        this.v.scene.environment = this.v.sky;
                    }
                },
                undefined,
                e => console.warn(`3D view: the sky couldn't be read: ${e?.message ?? e}`)
            );
        }
        return this.v.sky || this.v.environment;
    }

    //  The sun over a room |sx| by |sz| and |tall|: high, a little to the
    //  south-west, its shadows covering the room
    placeSun(sx, sz, tall) {
        if (!this.v.sun) {
            return;
        }
        const reach = Math.max(sx, sz) / 2 + 1;
        this.v.sun.position.set(-reach * 0.5, Math.max(tall, 6) * 2, reach * 0.7);
        this.v.sun.target.position.set(0, 0, 0);
        const cam = this.v.sun.shadow.camera;
        cam.left = -reach;
        cam.right = reach;
        cam.top = reach;
        cam.bottom = -reach;
        cam.near = 0.5;
        cam.far = Math.max(tall, 6) * 4 + reach * 2;
        cam.updateProjectionMatrix();
    }
}
