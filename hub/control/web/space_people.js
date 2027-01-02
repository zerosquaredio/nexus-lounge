//  Those in the room in the 3D view: people, mobs and things moved, seated, held
//  and spoken over (their faces, bubbles and mouths).

import {
    Box3, BoxGeometry, CircleGeometry, ConeGeometry, CylinderGeometry, DoubleSide, Group,
    EdgesGeometry, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, OctahedronGeometry, RingGeometry, SphereGeometry, Sprite,
    Vector3,
} from '../vendor/three/build/three.module.js';
import { changedMaterial, coatOn } from './model_materials.js';
import { applyMouth, mouthMeshes } from './mouth_shapes.js';
import { piecesOf } from './partition.js';
import { DoorNear, isAncestor, LookHeights, lookUrl, onTop, rad, SlotBoxes } from './space_common.js';
import { Globe } from './space_globe.js';
import { bubbleTexture, FaceEmoji, FaceNames, faceTexture, label, LabelLayer, labelMaterial } from './space_labels.js';
import { gateFrame } from './wire_plan.js';

//  Building (build_building.md §9): the builder's camera, round the room,
//  at this angle above it to start with, and as low and high as it goes
//  (radians); the grid things snap to, and their turning steps
//  a model's material of this name is drawn in the colour of the thing itself,
//  as set or painted (the paint in a paint gun's cup)
const OwnColour = 'own colour';
//  how far in front a grabber holds a thing out (building.ts GrabAhead)
const GrabAhead3d = 2;
//  how soon one carried elsewhere is drawn where it was said to be (ms)
const CarryEaseMs = 70;

//  how far a look with no joints (so no sitting pose) sinks into a seat,
//  as a share of its height: about its legs, hidden in the seat
const PerchSink = 0.4;

export class People {
    //  |v|: the view it is a part of (space_3d.js)
    constructor(v) {
        this.v = v;
    }

    //  Each frame: the mouths of those speaking (build_voice.md step 6), as
    //  voice works them out (the page's mouths(): by DID, five weights): on
    //  a VRM look its mouth expressions, else a model's VRChat mouth keys
    //  (found once a model); closed again when they stop
    moveMouths() {
        const mouths = (this.v.map.mouths && this.v.map.mouths()) || null;
        for (const [id, m] of this.v.movers) {
            if (!id.startsWith('person:did:')) {
                continue;
            }
            const w = mouths && mouths.get(id.slice(7));
            if (!w && !m.mouthOpen) {
                continue;
            }
            const vrm = m.group.userData.vrm || null;
            const parts = vrm ? '' : m.group.children.map(o => o.uuid).join();
            if (!vrm && m.mouthRoot !== parts) {
                m.mouthRoot = parts;
                m.mouthMeshes = mouthMeshes(m.group);
            }
            applyMouth(vrm, m.mouthMeshes, w || null);
            m.mouthOpen = !!w;
        }
    }

    //  Each frame: faces and emoji shown (build_avatars.md, faces and the
    //  wheel: the page's expressions(), by person id, { face | emoji, at,
    //  until } in ms), faded in and out; a face on a VRM look that has it,
    //  else as an emoji bubble over the name, as an emoji is. And every VRM
    //  blinks now and then, by itself
    showFaces(now) {
        const shown = (this.v.map.expressions && this.v.map.expressions()) || null;
        const t = Date.now();
        for (const [id, m] of this.v.movers) {
            if (!id.startsWith('person:')) {
                continue;
            }
            const vrm = m.group.userData.vrm || null;
            const em = vrm && vrm.expressionManager;
            //  a blink every 2 to 6 seconds, 150 ms long
            if (em && em.getExpression('blink')) {
                if (!m.blinkAt || now > m.blinkAt + 150) {
                    m.blinkAt = (m.blinkAt && now <= m.blinkAt + 1000 ? m.blinkAt : now) + 2000 + Math.random() * 4000;
                }
                const into = (now - m.blinkAt) / 150;
                em.setValue('blink', into >= 0 && into <= 1 ? 1 - Math.abs(2 * into - 1) : 0);
            }
            const e = shown && shown.get(id);
            const k = e && t < e.until ? Math.min(1, (t - e.at) / 250, (e.until - t) / 600) : 0;
            let emoji = null;
            if (e && k > 0 && e.face) {
                if (em && em.getExpression(e.face)) {
                    for (const f of FaceNames) {
                        em.setValue(f, f === e.face ? k : 0);
                    }
                    m.faceShown = true;
                } else {
                    emoji = FaceEmoji[e.face] || null;
                }
            } else if (e && k > 0 && e.emoji) {
                emoji = e.emoji;
            }
            if (m.faceShown && !(e && k > 0 && e.face) && em) {
                for (const f of FaceNames) {
                    em.setValue(f, 0);
                }
                m.faceShown = false;
            }
            this.bubble(m, emoji, k);
        }
    }

    //  An emoji in a bubble over |m|'s name, at |k| of full (none: gone)
    bubble(m, emoji, k) {
        let b = m.group.getObjectByName('bubble');
        if (!emoji) {
            if (b) {
                b.visible = false;
            }
            return;
        }
        if (!b || b.userData.emoji !== emoji) {
            if (b) {
                m.group.remove(b);
                b.material.dispose();
            }
            b = new Sprite(labelMaterial({ map: bubbleTexture(emoji), depthWrite: false, depthTest: false, toneMapped: false, fog: false, transparent: true }));
            b.name = 'bubble';
            b.userData.emoji = emoji;
            b.renderOrder = 11;
            b.layers.set(LabelLayer);
            b.raycast = () => {};
            const tag = m.group.getObjectByName('nametag');
            b.position.y = (tag ? tag.position.y : 1.95) + 0.42;
            b.scale.set(0.5, 0.5, 1);
            m.group.add(b);
        }
        b.visible = true;
        b.material.opacity = Math.max(0, Math.min(1, k));
    }

    //  Each frame: a soft ring at the feet of whoever is speaking (voice,
    //  as the map rings them), breathing with their voice's turn; still for
    //  those who'd rather nothing moved
    showSpeakers(seconds) {
        const speaking = (this.v.map.speaking && this.v.map.speaking()) || {};
        for (const [id, m] of this.v.movers) {
            if (!id.startsWith('person:')) {
                continue;
            }
            let ring = m.group.getObjectByName('speaking');
            if (!speaking[id]) {
                if (ring) {
                    ring.visible = false;
                }
                continue;
            }
            if (!ring) {
                ring = new Mesh(
                    new RingGeometry(0.42, 0.5, 40, 1),
                    new MeshBasicMaterial({ color: this.v.colours.accent, side: DoubleSide, transparent: true, opacity: 0.7, depthWrite: false })
                );
                ring.name = 'speaking';
                ring.rotation.x = -Math.PI / 2;
                ring.position.y = 0.03;
                ring.raycast = () => {};
                m.group.add(ring);
            }
            ring.visible = true;
            const k = this.v.still ? 1 : 1 + 0.08 * Math.sin(seconds * 6);
            ring.scale.set(k, k, k);
        }
    }

    //  Whether anyone, or a creature, is at gate |name| of place |id|:
    //  going through it, or (|near|) within DoorNear of it
    someoneAt(id, name, near) {
        const state = this.v.map.state();
        const zone = state.entities.get(id);
        const g = zone && zone.layout && (zone.gates || []).find(x => x.name === name);
        if (!g) {
            return false;
        }
        const f = gateFrame(zone, g);
        const here = item => {
            if (!item.at) {
                return false;
            }
            if (item.near === 'gate:' + name) {
                return true;
            }
            const p = near ? this.v.map.posAt(item, zone) : null;
            return !!p && Math.hypot(p.x - f.x, p.z - f.z) < DoorNear;
        };
        return [...state.presence.values()].some(p => 'world' === p.source && p.place === id && here(p)) || this.v.map.mobsAt(id).some(here);
    }

    //  Someone: their picture on a glowing post, their name above, as a
    //  group standing at its origin
    personSprite(person) {
        const c = this.v.colours;
        const mine = person.id === this.v.map.you();
        const colour = mine ? c.accent : c.fg;
        const group = new Group();
        const post = new Mesh(new CylinderGeometry(0.05, 0.05, 1.15, 8), new MeshBasicMaterial({ color: colour }));
        post.position.y = 0.58;
        group.add(post);
        const url = person.picture && /^\/pictures\/[0-9a-f]{64}$/.test(person.picture.url) ? person.picture.url : null;
        const face = new Sprite(labelMaterial({ map: faceTexture(url, colour), transparent: true }));
        face.scale.set(0.6, 0.6, 1);
        face.position.y = 1.45;
        group.add(face);
        //  which way they face: a small arrow on the floor at their foot,
        //  pointing ahead (a figure faces +z), turned with them
        const ahead = new Mesh(new ConeGeometry(0.1, 0.28, 3), new MeshBasicMaterial({ color: colour }));
        ahead.rotation.x = Math.PI / 2;
        ahead.position.set(0, 0.03, 0.22);
        group.add(ahead);
        const tag = label(person.label, colour, 0.22, 'person');
        tag.name = 'nametag';
        //  one's own name, shown only with all labels on
        tag.userData.mine = mine;
        //  above their head, as tall as they set their look
        const setCm = person.model && Number(person.model.heightCm);
        tag.position.y = setCm >= LookHeights[0] && setCm <= LookHeights[1] ? Math.max(1.95, setCm / 100 + 0.3) : 1.95;
        group.add(tag);
        group.userData = { kind: 'person', id: person.id };
        //  their look, in place of the post, the picture and the arrow; the
        //  name stays
        this.v.wearing.wear(group, person.model, SlotBoxes.person, [post, face, ahead], group.userData);
        return group;
    }

    //  People walking in the place, mobs and things: made or taken away
    //  here; moved each frame (tick)
    syncMovers() {
        const zone = this.v.map.zone();
        if (!zone || !zone.layout) {
            return;
        }
        this.settleMovers(this.wantedIn(zone), this.v.movers, this.v.scene);
        //  and those in the places seen through see-through gates
        for (const p of this.v.portals) {
            if (p.far && p.far.id !== zone.id) {
                this.settleMovers(this.wantedIn(p.far), p.movers, p.scene);
            }
        }
    }

    //  Who and what is in |zone|, each with how to make it
    wantedIn(zone) {
        const c = this.v.colours;
        const state = this.v.map.state();
        const want = new Map();
        state.presence.forEach(p => {
            if ('world' !== p.source || p.place !== zone.id || !p.at) {
                return;
            }
            const person = state.entities.get(p.person);
            if (!person) {
                return;
            }
            const mine = p.person === this.v.map.you();
            //  first person: oneself isn't drawn
            if (mine && this.v.ownEyes()) {
                return;
            }
            want.set(p.person, {
                item: p,
                key: JSON.stringify(['person', person.label, person.picture && person.picture.url, lookUrl(person.model), person.model && person.model.heightCm, person.model && person.model.options, person.model && person.model.colours, mine]),
                make: () => this.personSprite(person),
            });
        });
        for (const o of this.v.map.mobsAt(zone.id)) {
            if (!o.at) {
                continue;
            }
            want.set(o.id, {
                item: o,
                key: JSON.stringify(['mob', o.title, lookUrl(o.model), o.model && o.model.heightCm, o.note || '']),
                make: () => {
                    const group = new Group();
                    const cube = new Mesh(new BoxGeometry(0.6, 0.6, 0.6), this.v.stuff({ color: c.warn }));
                    cube.position.y = 0.3;
                    group.add(cube);
                    //  one not run here (decision 9): said so, and still
                    const tag = label(o.title + (o.note ? ' (' + ('waiting' === o.runs ? 'waiting' : 'static') + ')' : ''), o.note ? c.dim : c.fg, 0.24);
                    tag.position.y = 0.95;
                    group.add(tag);
                    group.userData = { kind: 'object', id: o.id, tag };
                    this.v.wearing.wear(group, o.model, SlotBoxes.mob, [cube], group.userData, !!o.note);
                    return group;
                },
            });
        }
        //  things builders made (building.ts): a simple shape for each kind,
        //  until looks come (build_building.md step 6), with its title
        state.entities.forEach(t => {
            if ('built' !== t.type || t.zone !== zone.id) {
                return;
            }
            want.set(t.id, {
                item: t,
                key: JSON.stringify(['built', t.kind, t.title, !!t.draft, !!(t.empty && this.v.build.on), !!(t.rough && this.v.build.on), t.size, t.front, t.tilt, t.openings, this.v.build.on ? [t.seats, t.holds] : 0, t.colour, t.play, t.tool, 'debug' === this.v.detail ? [t.since, t.heldBy] : 0, t.model && t.model.url, t.figure ? [t.figure.pose, t.model && t.model.heightCm, t.model && t.model.options, t.figure.colours] : 0, t.parts || 0, t.materials || 0, t.shape, t.wakes, t.game, t.globe ? [t.globe, 'low' === this.v.detail || 'debug' === this.v.detail, t.orbits ? t.orbits.at : 0, (t.play && t.play.heights) || t.heights || 'true', t.satellites || 0, t.epic ? t.epic.at : 0] : 0]),
                make: () => {
                    const group = new Group();
                    //  its colour, as play changed it (10d)
                    const tint = (t.play && t.play.colour) || t.colour || c.line;
                    //  lit (10e): glowing in its colour; a light lit unless put out
                    const lit = t.play && 'boolean' === typeof t.play.glow ? t.play.glow : 'light' === t.kind;
                    const glows = lit && 'light' !== t.kind;
                    //  in a draft (step 3b): see-through, as it isn't real yet
                    const bare = this.v.stuff(t.draft ? { color: tint, transparent: true, opacity: 0.45 } : { color: tint, ...(glows ? { emissive: tint, emissiveIntensity: 0.8 } : {}) });
                    //  and its finish, painted on in play (a model's: wear, below)
                    const coat = !t.model && t.play && t.play.paint && t.play.paint.on.all;
                    const stuff = coat ? changedMaterial(bare, coatOn(bare, { ...coat, how: undefined })) : bare;
                    if (coat) {
                        this.v.laying.lay(stuff, coat, group);
                    }
                    const parts = [];
                    //  a partition (a wall within the place): its pieces at their
                    //  own size, whole but for its doorways and windows, along
                    //  its right (-x here)
                    const partition = 'partition' === t.kind;
                    if (t.globe) {
                        //  a globe (H50): drawn below, in place of a shape or look
                    } else if (t.empty && !this.v.build.on) {
                        //  (only there for what's under it to be picked up by)
                    } else if (t.empty) {
                        //  only what others are put together under: a mark, seen
                        //  through whatever stands round it, while one builds
                        const d0 = this.v.builder.kindSize(t.kind);
                        const gem = new Mesh(new OctahedronGeometry(0.5), onTop(c.build, 0.3));
                        gem.add(new LineSegments(new EdgesGeometry(gem.geometry), new LineBasicMaterial({ color: c.build, transparent: true, depthTest: false })));
                        gem.scale.set(d0.x, d0.y, d0.z);
                        gem.position.y = d0.y / 2;
                        parts.push(gem);
                    } else if (partition) {
                        const own = t.size || this.v.builder.kindSize('partition');
                        for (const p of piecesOf({ size: own, openings: t.openings })) {
                            const piece = new Mesh(new BoxGeometry(p.to - p.from, p.high - p.low, own.z), stuff);
                            piece.position.set(-(p.from + p.to) / 2, (p.low + p.high) / 2, 0);
                            parts.push(piece);
                        }
                    } else if ('seat' === t.kind) {
                        const seat = new Mesh(new BoxGeometry(0.5, 0.45, 0.5), stuff);
                        seat.position.y = 0.225;
                        //  its back away from where it faces: a figure's front is
                        //  +z here (face() turns it), so its back is at -z
                        const back = new Mesh(new BoxGeometry(0.5, 0.5, 0.08), stuff);
                        back.position.set(0, 0.7, -0.21);
                        parts.push(seat, back);
                    } else if ('sign' === t.kind) {
                        const panel = new Mesh(new BoxGeometry(0.8, 0.5, 0.04), stuff);
                        panel.position.set(0, 0, 0.02);
                        parts.push(panel);
                    } else if ('tool' === t.kind) {
                        //  a tool (10d): a body and a barrel, pointing ahead
                        const body = new Mesh(new BoxGeometry(0.12, 0.14, 0.22), stuff);
                        body.position.set(0, 0.07, -0.09);
                        const barrel = new Mesh(new CylinderGeometry(0.03, 0.04, 0.2, 10), this.v.stuff({ color: 'paint' === t.tool ? c.warn : 'grab' === t.tool ? c.build : c.dim }));
                        barrel.rotation.x = Math.PI / 2;
                        barrel.position.set(0, 0.1, 0.1);
                        parts.push(body, barrel);
                    } else if ('light' === t.kind) {
                        const post = new Mesh(new CylinderGeometry(0.03, 0.05, 1.4, 10), stuff);
                        post.position.y = 0.7;
                        const bulb = new Mesh(new SphereGeometry(0.12, 14, 10), new MeshBasicMaterial({ color: lit ? c.warn : c.dim }));
                        bulb.position.y = 1.45;
                        parts.push(post, bulb);
                    } else if (t.shape && 'cone' !== t.shape) {
                        //  a built-in shape (looks step c), at the kind's box,
                        //  fitted to its own size below
                        const d0 = this.v.builder.kindSize(t.kind);
                        const geo =
                            'ball' === t.shape
                                ? new SphereGeometry(0.5, 20, 14)
                                : 'box' === t.shape
                                  ? new BoxGeometry(1, 1, 1)
                                  : 'rod' === t.shape
                                    ? new CylinderGeometry(0.5, 0.5, 1, 16).rotateZ(Math.PI / 2)
                                    : 'dart' === t.shape
                                      ? new ConeGeometry(0.5, 1, 3).rotateX(Math.PI / 2)
                                      : new CylinderGeometry(0.5, 0.5, 1, 20);
                        const solid = new Mesh(geo, stuff);
                        solid.scale.set(d0.x, d0.y, d0.z);
                        solid.position.y = d0.y / 2;
                        parts.push(solid);
                    } else {
                        const block = new Mesh(new CylinderGeometry(0.05, 0.3, 0.8, 12), stuff);
                        block.position.y = 0.4;
                        parts.push(block);
                    }
                    //  its facts and lean (5b): the shape fitted to its size box,
                    //  turned to its look's front, the lot leaning about its foot
                    const def = this.v.builder.kindSize(t.kind);
                    //  as big as play made it (10d)
                    const grown = (t.play && t.play.scale) || 1;
                    const own = t.size || def;
                    const box = { x: own.x * grown, y: own.y * grown, z: own.z * grown };
                    const lean = new Group();
                    lean.userData.lean = true;
                    if (t.tilt) {
                        lean.rotation.x = rad(t.tilt.forward);
                        lean.rotation.z = rad(t.tilt.side);
                    }
                    //  the look turned to its front, then fitted to the box in the
                    //  thing's own frame (its turned footprint measured)
                    const turn = rad(t.front || 0);
                    const cw = Math.abs(Math.cos(turn));
                    const sw = Math.abs(Math.sin(turn));
                    const fit = new Group();
                    if (!partition) {
                        fit.scale.set(box.x / (cw * def.x + sw * def.z), box.y / def.y, box.z / (sw * def.x + cw * def.z));
                    }
                    const body = new Group();
                    body.rotation.y = -turn;
                    for (const p of parts) {
                        body.add(p);
                    }
                    fit.add(body);
                    lean.add(fit);
                    group.add(lean);
                    //  its own look or the hub's for its kind (build_looks_content.md
                    //  decision 3, §8), in place of the shape: kept in its
                    //  proportions, as big as fits its own size box (turned to its
                    //  front, leaning), not stretched to it as the shapes are
                    const worn = new Group();
                    worn.rotation.y = -turn;
                    lean.add(worn);
                    if (t.figure) {
                        //  what its deck and its joints are kept on
                        worn.userData.figure = group;
                    }
                    if (t.globe) {
                        //  a globe (H50): as wide as its size box's least side,
                        //  in its middle, turned as the Earth is now
                        //  its satellites' heights as switched in play, else as set
                        const raised = 'raised' === ((t.play && t.play.heights) || t.heights);
                        const globe = new Globe(t.globe, Math.min(box.x, box.y, box.z), this.v.detail, t.orbits ? t.orbits.at : null, raised, Array.isArray(t.satellites) ? t.satellites : null, t.epic ? t.epic.at : null);
                        globe.group.position.y = box.y / 2;
                        globe.group.userData = { kind: 'built', id: t.id };
                        group.add(globe.group);
                        this.v.globes.add(globe);
                    } else if (partition) {
                        //  drawn as its pieces, not worn
                        parts.forEach(p => (p.userData = { kind: 'built', id: t.id }));
                    } else {
                        this.v.wearing.wear(worn, !t.model ? t.model : t.figure ? { ...t.model, pose: t.figure.pose, colours: t.figure.colours } : { ...t.model, parts: t.parts, materials: t.materials, paint: t.play && t.play.paint && t.play.paint.on, colours: (t.play && t.play.colour) || t.colour ? { [OwnColour]: tint } : undefined }, [cw * box.x + sw * box.z, box.y, sw * box.x + cw * box.z], parts, { kind: 'built', id: t.id, ...(t.wakes ? { wakes: t.wakes } : {}) });
                    }
                    //  a game it holds (H49): the set on its top
                    if (t.game) {
                        this.v.chessPlay.chessOnThing(lean, t, box);
                    }
                    //  where one sits and holds it, in build mode: dragged
                    //  (their right is -x here)
                    if (this.v.build.on) {
                        const big = this.v.map.coarse ? 1.5 : 1;
                        (t.seats || []).forEach((a, index) => {
                            const mark = new Mesh(new BoxGeometry(0.3 * big, 0.05, 0.3 * big), onTop(c.build, 0.85));
                            mark.position.set(-a.at.x, a.at.y, a.at.z);
                            mark.rotation.y = -rad(a.facing || 0);
                            mark.userData = { kind: 'anchor', which: 'seats', index, id: t.id };
                            lean.add(mark);
                        });
                        (t.holds || []).forEach((a, index) => {
                            const mark = new Mesh(new SphereGeometry(0.07 * big, 12, 8), onTop(c.warn));
                            mark.position.set(-a.at.x, a.at.y, a.at.z);
                            mark.userData = { kind: 'anchor', which: 'holds', index, id: t.id };
                            lean.add(mark);
                        });
                    }
                    //  placed by rule (decision 12e): marked in build mode until
                    //  someone places it by hand
                    const rough = !!(t.rough && this.v.build.on);
                    if (rough) {
                        const mark = new Mesh(new RingGeometry(0.5, 0.56, 24, 1), new MeshBasicMaterial({ color: c.warn, transparent: true, opacity: 0.8, side: DoubleSide, depthWrite: false }));
                        mark.rotation.x = -Math.PI / 2;
                        mark.position.y = 0.03;
                        group.add(mark);
                    }
                    //  debug: its id and kind, its path (no box round it: the wires
                    //  between things show better so, the owner's)
                    if ('debug' === this.v.detail) {
                        if (t.flight && t.flight.length) {
                            this.v.flightPath(t, group);
                        }
                    }
                    const tag = label(('debug' === this.v.detail ? `${t.id.replace(/^built:/, '')} ${t.kind}${t.tool ? ':' + t.tool : ''} · ` : '') + t.title + (t.draft ? ' (draft)' : '') + (rough ? ' (placed roughly)' : ''), rough ? c.warn : c.dim, 0.22);
                    tag.position.y = 'sign' === t.kind ? box.y / 2 + 0.2 : box.y + 0.3;
                    //  shown only when it's wanted (thingTags): hovered, in
                    //  build mode, or near one at Debug
                    tag.userData.own = false;
                    tag.visible = false;
                    this.v.thingTags.set(t.id, tag);
                    group.add(tag);
                    Object.assign(group.userData, { kind: 'built', id: t.id });
                    return group;
                },
            });
        });
        state.entities.forEach(t => {
            if ('thing' !== t.type || t.zone !== zone.id) {
                return;
            }
            want.set(t.id, {
                item: t,
                key: 'thing',
                make: () => {
                    const group = new Group();
                    const ball = new Mesh(new SphereGeometry(0.15, 16, 12), this.v.stuff({ color: c.warn }));
                    ball.position.y = 0.15;
                    group.add(ball);
                    return group;
                },
            });
        });
        return want;
    }

    //  |movers| (a scene's people and things, by id) made to be |want|,
    //  each made, changed or let go, in |into|
    settleMovers(want, movers, into) {
        //  every shadow is the same disc
        const disc = (this.v.shadowDisc ||= {
            shape: new CircleGeometry(0.3, 20),
            look: new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }),
        });
        for (const [id, m] of movers) {
            const w = want.get(id);
            if (!w || w.key !== m.key) {
                this.dropMover(id, movers, into);
            }
        }
        for (const [id, w] of want) {
            const had = movers.get(id);
            if (had) {
                had.item = w.item;
                continue;
            }
            const group = w.make();
            //  casting the sun's shadows, at Standard and Full
            if (this.v.shadows()) {
                group.traverse(o => {
                    if (o.isMesh && o.material && false !== o.material.depthTest && !o.material.transparent) {
                        o.castShadow = true;
                    }
                });
            }
            //  a shadow, for things off the floor
            const shadow = new Mesh(disc.shape, disc.look);
            shadow.rotation.x = -Math.PI / 2;
            shadow.position.y = 0.02;
            into.add(shadow);
            into.add(group);
            movers.set(id, { key: w.key, item: w.item, group, shadow });
        }
    }

    //  One of |movers| let go of, with its shadow, out of |from|. One that
    //  can't be cleared away doesn't keep the rest from changing
    dropMover(id, movers, from) {
        const m = movers.get(id);
        movers.delete(id);
        from.remove(m.group, m.shadow);
        try {
            this.v.dispose(m.group);
        } catch (e) {
            console.warn(`3D view: ${id} wasn't all cleared away: ${e.message}`);
        }
    }

    dropMovers(movers, from) {
        for (const id of [...movers.keys()]) {
            this.dropMover(id, movers, from);
        }
    }

    //  Which of thing |t|'s seats is nearest |point| (in the world), as
    //  drawn; undefined if it isn't drawn
    seatAimed(id, t, point) {
        const lean = this.leanOf(id);
        if (!lean) {
            return undefined;
        }
        lean.updateWorldMatrix(true, false);
        let best;
        let far = Infinity;
        (t.seats || []).forEach((a, i) => {
            const d = lean.localToWorld(new Vector3(-a.at.x, a.at.y, a.at.z)).distanceTo(point);
            if (d < far) {
                far = d;
                best = i;
            }
        });
        return best;
    }

    //  Where someone sitting is drawn (H43 step c): their hips at the seat
    //  (|p|, at its height), as their look last stood: an avatar's hips
    //  bone, or a figure's own hips (hipsOf); a look with none (no joints,
    //  so no sitting pose), sunk into the seat by about its legs
    seatedAt(m, p) {
        const vrm = m.group.userData.vrm;
        const bone = vrm && this.v.vrms.has(vrm) && vrm.humanoid && vrm.humanoid.getRawBoneNode('hips');
        const hips = bone ? [bone] : this.hipsOf(m.group);
        if (!hips.length) {
            return { ...p, y: Math.max(0, (p.y || 0) - PerchSink * m.group.userData.hips.height) };
        }
        const at = new Vector3();
        const v = new Vector3();
        for (const h of hips) {
            at.add(h.getWorldPosition(v));
        }
        at.divideScalar(hips.length);
        const g = m.group.position;
        return { ...p, x: p.x - (at.x - g.x), y: (p.y || 0) - (at.y - g.y), z: p.z - (at.z - g.z) };
    }

    //  A figure's hips, without an avatar's: a node named hips or pelvis
    //  (KayKit's, Mixamo's), else where its legs join it (Kenney's
    //  leg-left and leg-right, an upper leg's pivot); none for a look
    //  without joints. Found again only when its look changes (with the
    //  look's height, for one without)
    hipsOf(group) {
        const key = group.children.map(o => o.uuid).join();
        const kept = group.userData.hips;
        if (kept && kept.key === key) {
            return kept.nodes;
        }
        const look = group;
        let hips = null;
        const legs = [];
        look.traverse(o => {
            if (o.isMesh || o.isSkinnedMesh) {
                return;
            }
            const n = String(o.name || '');
            if (!hips && /(^|[:_.\s-])(hips|pelvis)$/i.test(n)) {
                hips = o;
            } else if (/leg/i.test(n) && !/lower|shin|calf|foot|knee/i.test(n)) {
                legs.push(o);
            }
        });
        //  the pair of legs nearest the figure's top: upper legs, not their
        //  children
        const top = legs.filter(l => !legs.some(o => o !== l && isAncestor(o, l)));
        const found = hips ? [hips] : top.length >= 2 ? top.slice(0, 2) : [];
        //  its own shape's height (not its name above it)
        const box = new Box3();
        group.traverse(o => {
            if (o.isMesh && !o.isSprite && o.visible) {
                box.union(new Box3().setFromObject(o));
            }
        });
        const height = box.isEmpty() ? 0 : box.max.y - box.min.y;
        group.userData.hips = { key, nodes: found, height: Math.min(height, 3) };
        return found;
    }

    //  a thing's own lean frame, as drawn: where its seats and holds are
    leanOf(id) {
        const m = this.v.movers.get(id);
        return m ? m.group.children.find(o => o.userData.lean) || null : null;
    }

    //  Where a thing someone holds is (step 10a): in its holder's right
    //  hand, as they walk (a figure faces +z, its right is -x when
    //  unturned), turned as they turn (|turn|, its group's own): the hub puts
    //  it down facing as they do too; null if they aren't drawn here
    inHand(item, zone, held = null) {
        const by = this.v.movers.get(item.heldBy);
        const out = item.grabbed && held ? this.v.map.heldOut(item.id) : null;
        if (out) {
            //  carried by its holder's pointer: smoothly to where that is
            const now = performance.now();
            const was = held.out || held.group.position;
            const k = 1 - Math.exp((held.outAt || now - 16) / CarryEaseMs - now / CarryEaseMs);
            held.out = { x: was.x + (out.x - was.x) * k, y: was.y + ((out.y || 0) - was.y) * k, z: was.z + (out.z - was.z) * k, facing: out.facing };
            held.outAt = now;
            return held.out;
        }
        if (held) {
            held.out = held.outAt = null;
        }
        if (by && item.grabbed) {
            //  held out by a grabber (10d): in front, at chest height
            const g = by.group, yaw = g.rotation.y;
            return { x: g.position.x + Math.sin(yaw) * GrabAhead3d, y: g.position.y + 1.2, z: g.position.z + Math.cos(yaw) * GrabAhead3d };
        }
        //  in an avatar's own right hand (H43 step c): where its hand is as
        //  last drawn, the thing placed so the first of its hand holds, or
        //  else its middle, meets it
        const palm = by && this.palmOf(by.group);
        const turn = by && by.group.rotation.y;
        if (palm) {
            //  (turned first: where its grip is goes by it)
            if (held) {
                held.group.rotation.y = turn;
            }
            const grip = this.gripOf(item, held);
            return { x: palm.x - grip.x, y: palm.y - grip.y, z: palm.z - grip.z, turn };
        }
        if (by) {
            const g = by.group, yaw = g.rotation.y;
            return {
                x: g.position.x + Math.sin(yaw) * 0.25 - Math.cos(yaw) * 0.35,
                y: g.position.y + 0.6,
                z: g.position.z + Math.cos(yaw) * 0.25 + Math.sin(yaw) * 0.35,
                turn,
            };
        }
        let found = null;
        this.v.map.state().presence.forEach(x => {
            if (x.person === item.heldBy && 'world' === x.source && x.place === zone.id && x.at) {
                found = x;
            }
        });
        if (!found) {
            return null;
        }
        const p = this.v.map.posAt(found, zone);
        return { x: p.x, y: (p.y || 0) + 0.6, z: p.z };
    }

    //  Where an avatar's right palm is, as last drawn: between the wrist
    //  and the middle finger's first joint (the wrist alone, without one);
    //  null for a look that isn't an avatar (VRM)
    palmOf(group) {
        const vrm = group.userData.vrm;
        if (!vrm || !this.v.vrms.has(vrm) || !vrm.humanoid) {
            return null;
        }
        const wrist = vrm.humanoid.getRawBoneNode('rightHand');
        if (!wrist) {
            return null;
        }
        const at = wrist.getWorldPosition(new Vector3());
        const finger = vrm.humanoid.getRawBoneNode('rightMiddleProximal');
        return finger ? at.lerp(finger.getWorldPosition(new Vector3()), 0.6) : at;
    }

    //  How far a held thing's grip is from where it stands (its group's
    //  place), in the world as it's turned and leant: its first hand hold
    //  (in its lean frame, drawn at -x), or the middle of its size
    gripOf(item, held) {
        const lean = held && held.group.children.find(o => o.userData.lean);
        const hold = (item.holds || [])[0];
        const size = item.size || this.v.builder.kindSize(item.kind);
        const local = hold ? new Vector3(-hold.at.x, hold.at.y, hold.at.z) : new Vector3(0, (size.y || 0) / 2, 0);
        if (!lean) {
            return local;
        }
        held.group.updateWorldMatrix(true, true);
        return lean.localToWorld(local).sub(held.group.getWorldPosition(new Vector3()));
    }
}
