//  The decks people carry at the hip in the 3D view, and what they glow with.

import {
    Box3, BoxGeometry, Color, Group, Mesh, MeshBasicMaterial, Vector3,
} from '../vendor/three/build/three.module.js';
import { isAncestor, ScreenSeen } from './space_common.js';
import { DeckScreen, isScreenPart, screenParts, showOn } from './space_screens.js';
import { nodeColour } from './space_wires.js';

//  a deck's size, a little ball, in metres
const DeckSize = 0.18;

//  a deck's colour, drawn as a block, for someone whose node offers nothing
//  here: the people's colour
const PersonDeckColour = 0xd600ff;

//  a deck worn at the hip: as wide, tall and deep as it may be drawn
const HipDeckSize = [0.14, 0.22, 0.04];

//  straight down, which a hip deck hangs along until laid on a thigh
const Down = new Vector3(0, -1, 0);

//  a figure's right upper leg, by the names figures give it
const RightLegName = /^(?:.*[:_.\s-])?(?:upper_?leg[._\s-]?r|upleg[._\s-]?r|thigh[._\s-]?r|leg[._\s-]?right|right_?up(?:per)?_?leg|right_?thigh)$/i;

//  what a block deck brightens toward as it works
const White = new Color(0xffffff);

//  How bright a deck's lights are at a moment (resource_node.md §1.2), 1 as
//  its model made them: they blink while its wires carry something, faster
//  the busier (|busy| 0 to 4), and flash with each step a program takes on
//  its node (|compute| 0 to 4, at |rate| steps a minute), as its wire
//  pulses; steady at rest, and for those who'd rather nothing moved, a
//  little brighter as they work. |seed| keeps one deck's blinking its own
export function deckGlow(seconds, { busy = 0, compute = 0, rate = 0 } = {}, seed = 0, still = false) {
    let f = 1;
    if (busy > 0) {
        if (still) {
            f *= 1 + busy * 0.15;
        } else {
            const step = Math.floor(seconds * (1.5 + busy * 1.5));
            const r = Math.sin(step * 12.9898 + seed * 78.233) * 43758.5453;
            f *= r - Math.floor(r) > 0.35 ? 1.7 : 0.3;
        }
    }
    if (compute > 0) {
        const period = rate > 0 ? Math.max(0.5, 60 / rate) : 10;
        const k = still ? 0.6 : Math.exp(-((seconds % period) / period) * 5);
        f *= 1 + k * compute * 0.4;
    }
    return f;
}

export class HipDecks {
    //  |v|: the view it is a part of (space_3d.js)
    constructor(v) {
        this.v = v;
    }

    //  People's decks (resource_node.md §1.2): everyone carries one, the
    //  device that works the electronics around them. A person whose node
    //  offers something here "with me" (a station, a screen, as the room
    //  says) carries it in theirs: their node's wires end at it. Nobody
    //  else's node is shown. An avatar standing as a thing carries what its
    //  owner gave it (building_figures.ts), once its look has come
    syncDecks(zone) {
        const offers = [...(zone.stations || []), ...(zone.screens || [])].filter(s => s.with);
        for (const [id, m] of this.v.movers) {
            const figure = (m.item && m.item.figure) || null;
            if (figure ? !m.group.userData.dressed : !id.startsWith('person:')) {
                continue;
            }
            //  everyone carries one: the device that works the electronics
            //  around them; with what their node offers here, their node
            const mine = offers.find(s => s.with === id);
            let deck = m.group.getObjectByName('deck');
            //  the one they chose (null: none, so none drawn), or the room's
            const chose = figure ? ('room' === figure.deck ? undefined : figure.deck || null) : this.v.map.state()?.entities?.get(id)?.deck;
            if (null === chose) {
                if (deck) {
                    m.group.remove(deck);
                    this.v.dispose(deck);
                }
                continue;
            }
            //  its look: worn at the right hip where they have hips (an
            //  avatar's hips bone, a figure's own) and the deck is one for
            //  the hip (the library's first "hip worn", if they chose none);
            //  else hovering, the library's first "hovering"; else a small
            //  block in their node's colour
            const hips = this.hipBones(m);
            const hipLook = chose
                ? chose.hip && hips.length ? chose : null
                : hips.length && zone.looks && zone.looks.hipDeck ? zone.looks.hipDeck : null;
            const look = hipLook || chose || (zone.looks && zone.looks.deck);
            const lookKey = (look ? look.url : 'block') + (hipLook ? '@hip' : '');
            if (deck && deck.userData.lookKey !== lookKey) {
                m.group.remove(deck);
                this.v.dispose(deck);
                deck = null;
            }
            if (!deck) {
                deck = new Group();
                deck.name = 'deck';
                deck.userData = { kind: figure ? 'built' : 'deck', id, lookKey };
                if (hipLook) {
                    //  stood on end, its screen facing out from their side
                    const worn = new Group();
                    worn.rotation.y = -Math.PI / 2;
                    worn.position.y = -HipDeckSize[1] / 2;
                    deck.add(worn);
                    deck.userData.hip = true;
                    this.v.wearing.wear(worn, look, HipDeckSize, [], deck.userData);
                } else if (look) {
                    this.v.wearing.wear(deck, look, [DeckSize, DeckSize, DeckSize], [], deck.userData);
                } else {
                    const block = new Mesh(new BoxGeometry(0.16, 0.035, 0.22), new MeshBasicMaterial({ color: mine ? nodeColour(mine.node, mine.of) : PersonDeckColour }));
                    block.rotation.set(0, 0, Math.PI / 2);
                    deck.add(block);
                }
                m.group.add(deck);
            }
            //  their size is taken when what they're drawn as changes, and
            //  now and then as they sit or crouch: measuring everyone each
            //  time anyone moves cost more than all else done here
            let drawnAs = 0;
            m.group.traverse(o => {
                drawnAs += o.isMesh ? o.id : 0;
            });
            const now = performance.now();
            if (deck.userData.drawnAs === drawnAs && now < deck.userData.measureAt) {
                continue;
            }
            deck.userData.drawnAs = drawnAs;
            deck.userData.measureAt = now + 1000 + Math.random() * 500;
            if (deck.userData.hip) {
                //  placed each frame, with their hips (bobDecks), just
                //  outside them: half as wide as they're drawn, in their
                //  own frame (a figure's; an avatar's goes by its legs)
                delete deck.userData.hover;
                m.group.updateWorldMatrix(true, true);
                const inv = m.group.matrixWorld.clone().invert();
                const wide = new Box3();
                m.group.traverse(o => {
                    if (o.isMesh && o.geometry && !isAncestor(deck, o) && o !== deck) {
                        if (!o.geometry.boundingBox) {
                            o.geometry.computeBoundingBox();
                        }
                        wide.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld).applyMatrix4(inv));
                    }
                });
                deck.userData.side = wide.isEmpty() ? 0.2 : Math.max(Math.abs(wide.min.x), Math.abs(wide.max.x));
                continue;
            }
            //  hovering by their right shoulder (the bob in tick), the height
            //  of what they're drawn as, without the deck itself
            const box = new Box3();
            m.group.traverse(o => {
                if (o.isMesh && !isAncestor(deck, o) && o !== deck) {
                    box.expandByObject(o);
                }
            });
            const h = box.isEmpty() ? 1.6 : Math.max(0.6, box.max.y - m.group.position.y);
            deck.userData.hover = h * 0.86;
            deck.position.set(-0.36, deck.userData.hover, 0.05);
        }
    }

    //  Each frame: decks bob gently as they hover; one worn at the hip goes
    //  with the hips, by the right one, as they walk
    bobDecks(seconds) {
        const v = new Vector3();
        const activity = this.deckActivity();
        for (const [id, m] of this.v.movers) {
            const deck = m.group.getObjectByName('deck');
            if (deck) {
                this.screenDeck(deck, m, seconds, activity.get(id));
                this.glowDeck(deck, seconds, activity.get(id), m.group.id);
            }
            if (deck && deck.userData.hip) {
                const hips = this.hipBones(m);
                if (!hips.length) {
                    continue;
                }
                const at = new Vector3();
                for (const h of hips) {
                    at.add(m.group.worldToLocal(h.getWorldPosition(v)));
                }
                at.divideScalar(hips.length);
                //  laid on the right thigh (the owner's, 2026-12-21): from the
                //  hip joint toward the knee, tilted with it, out by the
                //  thigh's thickness (a share of its length), so it sits flush
                //  on a small figure, a person or a bird alike
                const leg = this.rightLeg(m);
                const knee = leg && this.kneeOf(m, leg);
                if (knee) {
                    const top = m.group.worldToLocal(leg.getWorldPosition(new Vector3()));
                    const along = m.group.worldToLocal(knee.getWorldPosition(new Vector3())).sub(top);
                    const len = along.length();
                    if (len > 0.03) {
                        const side = Math.sign(top.x - at.x) || -1;
                        //  how far out the leg's own surface is, measured once
                        //  for this look (its parts at the thigh's height)
                        if (undefined === deck.userData.thigh) {
                            deck.userData.thigh = this.thighReach(m, deck, top, top.clone().add(along), side);
                        }
                        along.divideScalar(len);
                        //  no longer than the thigh, a small figure's a small deck
                        const s = Math.min(1, Math.max(0.4, (len * 1.3) / HipDeckSize[1]));
                        deck.scale.setScalar(s);
                        const out = Math.min(0.25, Math.max(0.03, deck.userData.thigh ?? len * 0.2)) + (HipDeckSize[2] * s) / 2 + 0.005;
                        //  its top a little below the joint, its middle half its
                        //  length on down the thigh
                        deck.position.copy(top).addScaledVector(along, len * 0.05 + (HipDeckSize[1] * s) / 2);
                        deck.position.x += side * out;
                        deck.position.y = Math.max(deck.position.y, (HipDeckSize[1] * s) / 2 + 0.02);
                        deck.quaternion.setFromUnitVectors(Down, along);
                        continue;
                    }
                }
                deck.quaternion.identity();
                deck.scale.setScalar(1);
                //  else out past the right hip: as wide as the legs are set apart
                const out = leg
                    ? Math.min(0.32, Math.max(0.12, Math.abs(m.group.worldToLocal(leg.getWorldPosition(v)).x - at.x) * 2 + 0.04))
                    : Math.min(0.6, (deck.userData.side || 0.2) * 0.85 + 0.03);
                //  hung from the hips, never into the floor
                deck.position.set(at.x - out, Math.max(at.y, HipDeckSize[1] / 2 + 0.02), at.z);
            } else if (deck && undefined !== deck.userData.hover) {
                deck.position.y = deck.userData.hover + (this.v.still ? 0 : Math.sin(seconds * 1.6 + m.group.id) * 0.03);
            }
        }
    }

    //  Someone's hips: their avatar's hips bone, or their figure's own
    //  (hipsOf); none for a look without joints
    hipBones(m) {
        const vrm = m.group.userData.vrm;
        const bone = vrm && this.v.vrms.has(vrm) && vrm.humanoid && vrm.humanoid.getRawBoneNode('hips');
        return bone ? [bone] : this.v.people.hipsOf(m.group);
    }

    //  How far out from the hip joint (|top|, to |knee|, in |m|'s frame)
    //  the look's surface reaches on |side| (-1 or 1) at the thigh's height
    //  and near it front to back: its parts' points as posed at rest, not
    //  the deck's; null where none are there
    thighReach(m, deck, top, knee, side) {
        const lo = Math.min(top.y, knee.y);
        const hi = Math.max(top.y, knee.y);
        const near = Math.max(0.08, (hi - lo) * 0.8);
        //  no farther than a thigh may be thick (not a hand hung beside it)
        const most = Math.max(0.12, (hi - lo) * 0.8);
        const inv = m.group.matrixWorld.clone().invert();
        const p = new Vector3();
        let far = null;
        m.group.updateWorldMatrix(true, true);
        m.group.traverse(o => {
            const pos = o.isMesh && o.geometry && o.geometry.attributes.position;
            if (!pos || isAncestor(deck, o)) {
                return;
            }
            const to = o.matrixWorld.clone().premultiply(inv);
            //  every point on a small part, a sample of a large one
            const step = Math.max(1, Math.floor(pos.count / 20000));
            for (let i = 0; i < pos.count; i += step) {
                p.fromBufferAttribute(pos, i).applyMatrix4(to);
                if (p.y < lo || p.y > hi || Math.abs(p.z - top.z) > near) {
                    continue;
                }
                const d = (p.x - top.x) * side;
                if (d > 0 && d <= most && (null === far || d > far)) {
                    far = d;
                }
            }
        });
        return far;
    }

    //  The knee below |leg|: their avatar's, or a figure's by its name (or
    //  the leg's first joint), none for a leg in one part
    kneeOf(m, leg) {
        const vrm = m.group.userData.vrm;
        if (vrm && this.v.vrms.has(vrm) && vrm.humanoid) {
            return vrm.humanoid.getRawBoneNode('rightLowerLeg') || null;
        }
        let knee = null;
        let first = null;
        leg.traverse(o => {
            if (o === leg || o.isMesh) {
                return;
            }
            if (!knee && /lower_?leg|shin|calf|knee|leg_?low/i.test(String(o.name || ''))) {
                knee = o;
            }
            if (!first && o.isBone && o.parent === leg) {
                first = o;
            }
        });
        return knee || first;
    }

    //  Their right upper leg: their avatar's, or a figure's by its name
    //  (upperleg.r, leg-right, RightUpLeg, thigh_R...), kept with its hips
    rightLeg(m) {
        const vrm = m.group.userData.vrm;
        if (vrm && this.v.vrms.has(vrm) && vrm.humanoid) {
            return vrm.humanoid.getRawBoneNode('rightUpperLeg') || null;
        }
        const key = m.group.children.map(o => o.uuid).join();
        const kept = m.group.userData.rightLeg;
        if (kept && kept.key === key) {
            return kept.node;
        }
        //  a joint first; else another node, else a part named so (a figure
        //  made of parts)
        let bone = null;
        let node = null;
        let part = null;
        m.group.traverse(o => {
            if (RightLegName.test(String(o.name || ''))) {
                if (o.isBone) {
                    bone ??= o;
                } else if (!o.isMesh) {
                    node ??= o;
                } else {
                    part ??= o;
                }
            }
        });
        node = bone ?? node ?? part;
        m.group.userData.rightLeg = { key, node };
        return node;
    }

    //  What each person's deck carries now, from the wires that end at it:
    //  the busiest, and the hardest a program works for them
    deckActivity() {
        const out = new Map();
        for (const l of this.v.map.state()?.links?.values() || []) {
            if (!l.to || !l.to.startsWith('person:')) {
                continue;
            }
            const a = out.get(l.to) || { busy: 0, compute: 0, rate: 0 };
            a.busy = Math.max(a.busy, l.busy || 0);
            if ((l.compute || 0) > a.compute) {
                a.compute = l.compute;
                a.rate = l.rate || 0;
            }
            out.set(l.to, a);
        }
        return out;
    }

    //  A deck's live screen (space_screens.js DeckScreen), where its model
    //  has a part named as one: found once the model has come, drawn while
    //  near enough to see, never at Debug, where models aren't drawn
    screenDeck(deck, m, seconds, activity) {
        //  (lines alone, whose material every model shares)
        if ('debug' === this.v.detail) {
            return;
        }
        let screen = deck.userData.screen;
        if (!screen) {
            if (seconds - (deck.userData.screenAt || 0) < 1) {
                return;
            }
            deck.userData.screenAt = seconds;
            const parts = screenParts(deck);
            if (!parts.length) {
                return;
            }
            screen = deck.userData.screen = new DeckScreen(240, 440, this.v.still);
            showOn(parts, screen);
            for (const p of parts) {
                p.userData.ownMaterial = true;
                p.userData.liveScreen = screen;
            }
        }
        if (m.group.position.distanceTo(this.v.camera.position) > ScreenSeen) {
            return;
        }
        screen.step(seconds * 1000, this.deckFacts(deck.userData.id, activity));
    }

    //  What a deck's screen shows of its owner: who, where, how busy their
    //  wires are and how many end at them, how hard a program works for
    //  them, and the station they carry here
    deckFacts(id, activity) {
        const state = this.v.map.state();
        const zone = this.v.map.zone();
        let wires = 0;
        for (const l of state?.links?.values() || []) {
            if (l.to === id) {
                wires++;
            }
        }
        const station = (zone?.stations || []).find(s => s.with === id);
        return {
            name: state?.entities?.get(id)?.label || state?.entities?.get(id)?.title || '',
            place: zone?.title || zone?.name || '',
            busy: activity?.busy || 0,
            compute: activity?.compute || 0,
            rate: activity?.rate || 0,
            wires,
            station: station ? station.name : null,
        };
    }

    //  A deck's lights, as busy as its wires (deckGlow): what glows on its
    //  model (its materials' own light), each its own copy, as the model's
    //  are shared; a block, its colour. Found once its model has come
    glowDeck(deck, seconds, activity, seed) {
        if ('debug' === this.v.detail) {
            return;
        }
        let lights = deck.userData.lights;
        if (!lights || (!lights.length && seconds - (deck.userData.lightsAt || 0) > 1)) {
            deck.userData.lightsAt = seconds;
            lights = deck.userData.lights = [];
            deck.traverse(o => {
                //  (its screen is drawn, not lit: screenDeck)
                if (!o.isMesh || !o.material || Array.isArray(o.material) || isScreenPart(o)) {
                    return;
                }
                const mat = o.material;
                if (mat.isMeshBasicMaterial) {
                    lights.push({ mat, colour: mat.color.clone() });
                } else if (mat.emissive && (mat.emissiveMap || Math.max(mat.emissive.r, mat.emissive.g, mat.emissive.b) > 0.1)) {
                    const own = mat.clone();
                    o.material = own;
                    o.userData.ownMaterial = true;
                    lights.push({ mat: own, base: own.emissiveIntensity });
                }
            });
        }
        if (!lights.length) {
            return;
        }
        const f = deckGlow(seconds, activity, seed, this.v.still);
        if (f === deck.userData.glow) {
            return;
        }
        deck.userData.glow = f;
        for (const l of lights) {
            if (l.colour) {
                l.mat.color.copy(l.colour).multiplyScalar(Math.min(f, 1)).lerp(White, Math.max(0, Math.min(0.85, (f - 1) * 0.4)));
            } else {
                l.mat.emissiveIntensity = l.base * f;
            }
        }
    }
}
