//  What people, things and slots wear in the 3D view: models fetched, warmed on
//  the graphics card before they are shown, put on, sharpened as one comes near
//  and let go of.

import { AnimationMixer, Box3, LoopOnce, Vector3, WebGLRenderTarget } from '../vendor/three/build/three.module.js';
import { clone as cloneModel } from '../vendor/three/examples/jsm/utils/SkeletonUtils.js';
import { firstDetail, heldBytes, KeepSpare, lightFirst, seenSize, tooSlow, toLetGo, WorthSeeing } from './detail_guess.js';
import { holdPose, Limp } from './figure_pose.js';
import { colourParts } from './look_colours.js';
import { applyOptions, readOptions } from './look_options.js';
import { anotherOf, avatarClips, fetchGlb, fitArms, freeModel, plainGlass, plainMetal, restingPose, sharedArmFit } from './model_load.js';
import { applyMaterials } from './model_materials.js';
import { applyParts, markNodes } from './model_parts.js';
import { WakeNear, Waker } from './model_wake.js';
import { DetailNames, fit, flipFrame, isLook, LookHeights, lookUrl, triangles } from './space_common.js';
import { fitFrame, openingOf } from './space_gates.js';

//  A model's flipbook screens (hub plan H45): a material whose glTF extras
//  say hubFlipbook { columns, rows, frames, fps } has its picture (and its
//  glow) as a grid of frames, shown one at a time, in order, round and
//  round. Each such material taken once (copies of a model share it), its
//  pictures set to show one cell; returned for flipFrame to step
const MaxFlipbookCells = 1024;

//  how long a look that couldn't be read is left before it's tried again
const ReadAgainMs = 15_000;

function flipbooksOf(model) {
    const out = [];
    model.traverse(o => {
        if (!o.isMesh) {
            return;
        }
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
            const f = m && m.userData && m.userData.hubFlipbook;
            if (!f || m.userData.hubFlipping) {
                continue;
            }
            const columns = Math.floor(Number(f.columns));
            const rows = Math.floor(Number(f.rows));
            const frames = Math.floor(Number(f.frames));
            const fps = Number(f.fps);
            const maps = [...new Set([m.map, m.emissiveMap].filter(Boolean))];
            if (!maps.length || !(columns >= 1 && rows >= 1 && columns * rows <= MaxFlipbookCells && frames >= 1 && frames <= columns * rows && fps > 0 && fps <= 60)) {
                continue;
            }
            m.userData.hubFlipping = true;
            for (const map of maps) {
                map.repeat.set(1 / columns, 1 / rows);
            }
            const book = { maps, columns, rows, frames, fps, shown: -1 };
            flipFrame(book, 0);
            out.push(book);
        }
    });
    return out;
}

//  A model as made, in metres (an object's own: world.object#model), stood
//  on the floor in the middle; fitted to |box| instead where its height
//  can't be metres
function fitAsMade(model, box) {
    const size = new Box3().setFromObject(model).getSize(new Vector3());
    if (size.y < 0.05 || size.y > 5) {
        return fit(model, box);
    }
    const fitted = new Box3().setFromObject(model);
    const middle = fitted.getCenter(new Vector3());
    model.position.x -= middle.x;
    model.position.z -= middle.z;
    model.position.y -= fitted.min.y;
}

//  |model|, already stood on the floor in the middle, made |metres| tall
//  (its whole height, as one sees it), still on the floor in the middle
function heightTo(model, metres) {
    const tall = new Box3().setFromObject(model).getSize(new Vector3()).y;
    if (!(tall > 0) || !(metres > 0)) {
        return;
    }
    model.scale.multiplyScalar(metres / tall);
    const fitted = new Box3().setFromObject(model);
    const middle = fitted.getCenter(new Vector3());
    model.position.x -= middle.x;
    model.position.z -= middle.z;
    model.position.y -= fitted.min.y;
}

//  a plain figure worn by someone, where they set no height of their own:
//  as tall as this, whatever its width (two thirds of a tall avatar: a door
//  is 2.3 m)
const FigureMetres = 1.35;

//  and a mob's or object's model, as its library variant or record says
//  (H46): a small pet to a giant, in centimetres
const ModelHeights = [10, 1000];

//  A VRM avatar (H43) at its own size: made in metres, as tall as its
//  maker meant (its arms and anything it carries left out of it), unless
//  that's not a person's height, when it's made one; stood on the floor
function fitAvatar(vrm, model) {
    const head = vrm.humanoid && vrm.humanoid.getRawBoneNode('head');
    const box = new Box3().setFromObject(model);
    model.updateWorldMatrix(true, true);
    const top = head ? head.getWorldPosition(new Vector3()).y + 0.15 : box.max.y;
    const tall = top - box.min.y;
    if (tall < AvatarMetres[0] || tall > AvatarMetres[1]) {
        model.scale.multiplyScalar(1.7 / (tall || 1));
    }
    const fitted = new Box3().setFromObject(model);
    model.position.y -= fitted.min.y;
}

//  the heights an avatar is drawn at as made
const AvatarMetres = [0.3, 2.5];

//  Someone's look turned about the ground between its feet (the owner's,
//  2026-12-21), not its model's origin or its box's middle, which a tail
//  or a shield pulls aside, so it turns on the spot: its avatar's feet,
//  else its hips (a figure's by name); as it was where it names neither
function centreOnFeet(model, vrm) {
    model.updateWorldMatrix(true, true);
    const bone = n => (vrm && vrm.humanoid && vrm.humanoid.getRawBoneNode(n)) || null;
    let marks = ['leftFoot', 'rightFoot'].map(bone).filter(Boolean);
    if (!marks.length) {
        const hips = bone('hips') || model.getObjectByProperty('name', 'hips');
        let found = hips;
        if (!found) {
            model.traverse(o => {
                if (!found && !o.isMesh && /(^|[:_.\s-])(hips|pelvis)$/i.test(String(o.name || ''))) {
                    found = o;
                }
            });
        }
        marks = found ? [found] : [];
    }
    if (!marks.length) {
        return;
    }
    const at = new Vector3();
    for (const m of marks) {
        at.add(m.getWorldPosition(new Vector3()));
    }
    at.divideScalar(marks.length);
    //  into the frame the model's position is in
    if (model.parent) {
        model.parent.worldToLocal(at);
    }
    model.position.x -= at.x;
    model.position.z -= at.z;
}

//  What someone in the look before was doing (|was|, its moves), gone on
//  with in the one that takes its place: the same motion from the same
//  moment, still sat, a wave not begun again
export function carryOn(moves, was) {
    for (const k of ['seated', 'until', 'inAir', 'landing', 'waving', 'waved', 'lastY', 'lastAt']) {
        if (undefined !== was[k]) {
            moves[k] = was[k];
        }
    }
    const doing = Object.keys(was).find(k => 'now' !== k && was[k] === was.now);
    const next = doing && moves[doing];
    if (!next) {
        return;
    }
    if (next !== moves.now) {
        moves.now.stop();
        next.reset().play();
        moves.now = next;
    }
    next.time = Math.min(was.now.time, next.getClip().duration);
}

//  someone's look, half its height about, for how large they look from here
const PersonRadius = 0.85;

export class Wearing {
    //  |v|: the view it is a part of (space_3d.js)
    constructor(v) {
        this.v = v;
        //  each model on now, and how wear() was asked for it
        this.wornAs = new WeakMap();
    }

    //  ── Looks ─────────────────────────────────────────────────────────

    //  A look's model, read once however many wear it
    loadModel(url, first = true) {
        let p = this.v.models.get(url);
        if (!p) {
            let open = true;
            const came = (bytes = 0, at = null) => {
                if (open) {
                    open = false;
                    //  one from the browser's own cache says nothing of the
                    //  connection
                    const t = at && performance.getEntriesByName(at, 'resource').at(-1);
                    this.v.meter.end(performance.now(), t && 0 === t.transferSize && t.encodedBodySize > 0 ? 0 : bytes);
                }
            };
            this.v.meter.begin(performance.now());
            this.v.firsts += first ? 1 : 0;
            p = fetchGlb(url, undefined, undefined, came).then(
                r => {
                    this.v.ready.add(url);
                    //  its pictures kept sharp when seen at a slant (a floor
                    //  into the distance), once for every copy that shares them
                    const most = Math.min(this.v.ultra ? 16 : 8, this.v.renderer.capabilities.getMaxAnisotropy());
                    r.gltf.scene?.traverse(o => {
                        for (const m of [].concat(o.material || [])) {
                            for (const v of Object.values(m)) {
                                if (v && v.isTexture && v.anisotropy < most) {
                                    v.anisotropy = most;
                                    v.needsUpdate = true;
                                }
                            }
                        }
                    });
                    markNodes(r.gltf);
                    if (r.gltf.scene) {
                        plainGlass(r.gltf.scene, !this.v.draws().glass);
                        plainMetal(r.gltf.scene, !this.v.draws().lit);
                    }
                    //  (an avatar's own copies are warmed as they're read)
                    return (r.gltf.userData && r.gltf.userData.vrm ? Promise.resolve() : this.warm(r.gltf.scene)).then(() => r.gltf);
                },
                e => {
                    console.warn(`3D view: the look ${url} couldn't be shown: ${e.message}`);
                    //  the line may have dropped: read again when next wanted
                    setTimeout(() => this.v.models.get(url) === p && this.v.models.delete(url), ReadAgainMs);
                    return null;
                }
            ).finally(() => {
                came();
                this.v.firsts -= first ? 1 : 0;
                this.v.cameAt = performance.now();
            });
            this.v.models.set(url, p);
        }
        return p;
    }

    //  |model|'s pictures and shaders given to the graphics card before it is
    //  shown, a little each frame. Left to itself three.js does that the
    //  moment a thing first comes into view, all at once, so turning round
    //  stopped at each new thing (2026-12-24)
    //  (|scene|: the one it's in or is for: the view's, or a far place's)
    warm(model, scene = this.v.scene) {
        const next = (this.v.warming || Promise.resolve())
            .then(() => this.warmNow(model, scene))
            .catch(e => {
                console.warn(`3D view: not made ready ahead: ${e.message}`);
                return [];
            });
        this.v.warming = next;
        //  the browser makes several things' shaders at once: only this one
        //  waits for its own, not the next in line
        return next.then(ready => Promise.race([Promise.all(ready), new Promise(go => setTimeout(go, 1500))]));
    }

    //  Twice a second: whatever has come into the view's scene, or into one
    //  seen through a gate, by some other way than a model's reading
    warmScenes(now) {
        if (now - (this.v.warmedAt || 0) < 500 || this.v.warmingScenes || this.v.bench) {
            return;
        }
        this.v.warmedAt = now;
        this.v.warmingScenes = true;
        const far = (this.v.portals || []).filter(p => p.far && p.scene && 'low' !== this.v.detail);
        for (const p of far) {
            p.scene.environment = this.v.scene.environment;
        }
        Promise.all([this.v.scene, ...far.map(p => p.scene)].map(s => this.warm(s, s))).finally(() => {
            this.v.warmingScenes = false;
        });
    }

    async warmNow(model, scene) {
        //  pictures once each; a material once for each scene it's drawn in
        //  and each set of lights there, as each has a shader of its own
        const done = (this.v.warmed ||= new WeakMap());
        const lit = (this.v.warmedIn ||= new WeakMap());
        if (model === scene || !lit.has(scene)) {
            const lights = {};
            scene.traverseVisible(o => {
                if (o.isLight) {
                    const kind = o.type + (o.castShadow ? '+' : '');
                    lights[kind] = (lights[kind] || 0) + 1;
                }
            });
            const as = JSON.stringify([lights, !!this.v.fx, !!scene.environment, !!scene.fog]);
            if (lit.get(scene)?.as !== as) {
                lit.set(scene, { as, done: new WeakMap() });
            }
        }
        const made = lit.get(scene).done;
        const pictures = new Set();
        const meshes = [];
        const see = v => {
            if (v && v.isTexture && !v.isRenderTargetTexture && v.image && v.version && done.get(v) !== v.version) {
                pictures.add(v);
            }
        };
        const materials = new Set();
        model.traverse(o => {
            for (const m of o.material ? [o.material].flat() : []) {
                if (materials.has(m)) {
                    continue;
                }
                materials.add(m);
                Object.values(m).forEach(see);
                Object.values(m.uniforms || {}).forEach(u => see(u && u.value));
                if (made.get(m) !== m.version) {
                    made.set(m, m.version);
                    meshes.push(o);
                }
            }
        });
        if (model === scene) {
            see(scene.background);
        }
        //  (a tab not looked at has no frames)
        const frame = () => new Promise(go => {
            const t = setTimeout(go, 100);
            requestAnimationFrame(() => {
                clearTimeout(t);
                go();
            });
        });
        let began = performance.now();
        let pixels = 0;
        for (const t of pictures) {
            const image = t.image;
            const size = (image.width || 0) * (image.height || 0);
            //  more at once while the first light models come: there's
            //  little to see yet
            const loading = this.v.firsts > 0;
            if (pixels && (pixels + size > (loading ? 8 : 2) * 1024 * 1024 || performance.now() - began > (loading ? 12 : 4))) {
                await frame();
                began = performance.now();
                pixels = 0;
            }
            if (image.decode && size > 512 * 512) {
                //  unpacked off to the side, not as it's handed over
                await image.decode().catch(() => {
                    //  handed over as it is, then
                });
            }
            if (this.v.stopped) {
                return [];
            }
            this.v.renderer.initTexture(t);
            done.set(t, t.version);
            pixels += size;
        }
        //  the shaders: a few things a frame, made by the browser meanwhile
        const ready = [];
        for (let i = 0; i < meshes.length; i += 12) {
            await frame();
            if (this.v.stopped) {
                return [];
            }
            const some = meshes.slice(i, i + 12);
            //  what compile asks of a model, for these alone
            const few = { traverse: fn => some.forEach(fn), traverseVisible: fn => some.forEach(fn) };
            const was = this.v.renderer.getRenderTarget();
            //  drawn into a picture, as far places and High's effects are,
            //  a shader is another one than drawn on the page
            if (scene !== this.v.scene || this.v.fx) {
                this.v.renderer.setRenderTarget((this.v.warmTarget ||= new WebGLRenderTarget(1, 1)));
            }
            try {
                ready.push(this.v.renderer.compileAsync(few, this.v.camera, scene));
            } finally {
                this.v.renderer.setRenderTarget(was);
            }
        }
        //  (in a list, so that waiting for this doesn't wait for them)
        return ready;
    }

    //  |look|'s model put in |group| once read, fitted into |size| (or at
    //  its own size, without), clicked as |clickAs|; the built-in parts
    //  |hide| hidden then. Until it comes, or if it can't, they stay. Its
    //  idle animation plays unless the viewer asked for less motion, or it
    //  is |frozen| (an object not run here: decision 9)
    //  (|shell|: a room's own model, which takes shadows but casts none, so
    //  the light from above still reaches inside)
    //  (|lampsInto|: a room whose lamps this model's glowing parts may be)
    wear(group, look, size, hide = [], clickAs = null, frozen = false, shell = false, lampsInto = null) {
        const deck = !!(clickAs && 'deck' === clickAs.kind);
        let want = this.v.version(look);
        //  a deck isn't changed once on: the light one alone, while staying
        //  with those
        if (deck && this.staysLight() && isLook(look) && isLook(look.low)) {
            want = look.low;
        }
        const url = lookUrl(want);
        if (!url) {
            return;
        }
        const worn = { group, look, size, hide, clickAs, frozen, shell, lampsInto };
        const light = !deck && !this.v.bench && !this.v.ready.has(url) && isLook(look.low) && lightFirst(look, want) ? look.low.url : null;
        this.putOn(light || url, worn).then(model => {
            if (light && model) {
                this.v.better.add({ worn, model, url, light, bytes: want.bytes || 0, radius: 0 });
            } else if (light && !this.v.stopped && !group.userData.gone) {
                //  the light one couldn't be read
                this.putOn(url, worn);
            }
        });
    }

    //  The model at |url| put on as wear() was asked (|worn|), in place of
    //  |old| where it wears that; the model, or null if it wasn't put on
    async putOn(url, worn, old = null) {
        const { wanted } = this.v;
        wanted.set(url, (wanted.get(url) || 0) + 1);
        try {
            return await this.putOnNow(url, worn, old);
        } finally {
            wanted.set(url, wanted.get(url) - 1);
            if (!wanted.get(url)) {
                wanted.delete(url);
            }
        }
    }

    async putOnNow(url, worn, old) {
        const { group, look, size, hide, clickAs, frozen, shell, lampsInto } = worn;
        const read = await this.loadModel(url, !old);
        if (!read || !read.scene || this.v.stopped || group.userData.gone) {
            return null;
        }
        //  a VRM avatar (H43): one of its own for each who wears it, as
        //  its spring bones and expressions are the copy's own, its
        //  pictures and shapes the read one's (anotherOf)
        let gltf = read;
        let vrm = null;
        if (read.userData && read.userData.vrm) {
            try {
                gltf = await anotherOf(read);
            } catch {
                return null;
            }
            vrm = gltf.userData.vrm;
            plainGlass(gltf.scene, !this.v.draws().glass);
            plainMetal(gltf.scene, !this.v.draws().lit);
            await this.warm(gltf.scene);
            if (this.v.stopped || group.userData.gone) {
                freeModel(gltf.scene, true);
                return null;
            }
        }
        //  (read at another Detail, perhaps)
        plainGlass(gltf.scene, !this.v.draws().glass);
        plainMetal(gltf.scene, !this.v.draws().lit);
        //  what its maker set on the model (glTF extras): a door's
        //  "opens", "near" or "use"
        const extras = (gltf.scene && gltf.scene.userData) || {};
        const model = vrm ? gltf.scene : cloneModel(gltf.scene);
        //  in place of its light version, or its full one: that taken off
        //  first (what it was doing goes on: carryOn)
        const was = old && group.userData.moves;
        if (old) {
            this.takeOff(group, old);
        }
        //  its geometry and materials are the read model's, shared:
        //  given back when the view stops, not when this is taken away
        if (!vrm) {
            model.traverse(o => {
                o.userData.shared = true;
            });
        }
        //  an avatar with no clips of its own lowers its arms first, so
        //  its size is its standing one
        if (vrm && !(gltf.animations || []).length) {
            restingPose(vrm);
        }
        let frame = null;
        if (vrm) {
            fitAvatar(vrm, model);
        } else if (look && look.gate) {
            frame = fitFrame(model, look.gate, extras);
        } else if (size && look && look.asMade) {
            fitAsMade(model, size);
        } else if (size) {
            fit(model, size);
        }
        //  someone's look: as tall as they set it, else a plain figure
        //  at a figure's height (build_looks_content.md: scale)
        //  (or an avatar standing as a thing, posed: figure_pose.js)
        const someone = 'person' === group.userData.kind || !!(look && look.pose);
        const cm = look && Number(look.heightCm);
        if (someone && cm >= LookHeights[0] && cm <= LookHeights[1]) {
            heightTo(model, cm / 100);
        } else if (someone && !vrm) {
            heightTo(model, FigureMetres);
        }
        if (someone) {
            centreOnFeet(model, vrm);
        } else if ('object' === group.userData.kind && cm >= ModelHeights[0] && cm <= ModelHeights[1]) {
            //  a mob or an object as tall as it's said to be, whatever
            //  its file (things keep the size their builders gave them)
            heightTo(model, cm / 100);
            if (group.userData.tag) {
                group.userData.tag.position.y = Math.max(group.userData.tag.position.y, cm / 100 + 0.25);
            }
        }
        //  a look's options (H43, space 1.28) as its maker set them, or
        //  for someone's look, as they chose: on this copy alone (a
        //  copied mesh has its own shape weights and shows or hides by
        //  itself; only its geometry is shared)
        applyOptions(model, readOptions(gltf.userData), someone && look ? look.options : null);
        colourParts(model, look && look.colours);
        //  a thing's, its parts as changed where it stands, once it's fitted:
        //  the rest stays as large as it was
        if (look && look.parts) {
            applyParts(model, look.parts);
        }
        if (look && (look.parts || look.materials || look.paint) && applyMaterials(model, look.materials, look.parts, look.paint, (m, coat, root) => this.v.laying.lay(m, coat, root))) {
            plainGlass(model, !this.v.draws().glass);
            plainMetal(model, !this.v.draws().lit);
        }
        if (clickAs) {
            model.userData = { ...clickAs, shared: !vrm };
        }
        //  for the room's total (roomCheck): whose look, how heavy
        model.userData.wornLook = look;
        model.userData.wornUrl = url;
        model.userData.wornTriangles = triangles(model);
        //  (and how it was asked for: lighten)
        this.wornAs.set(model, worn);
        group.add(model);
        //  what of it can be stood on (space_ground.js)
        if (clickAs && ('built' === clickAs.kind || 'gate' === clickAs.kind) && this.v.grounds) {
            this.v.grounds.put(group, model, clickAs);
        }
        if (vrm) {
            model.userData.vrm = vrm;
            //  and on what wears it, for its hand (inHand)
            group.userData.vrm = vrm;
            if (group.userData.figure) {
                group.userData.figure.userData.vrm = vrm;
            }
            this.v.vrms.add(vrm);
            //  its springs start from where it now stands
            if (vrm.springBoneManager) {
                model.updateWorldMatrix(true, true);
                vrm.springBoneManager.reset();
            }
        }
        for (const h of hide) {
            h.visible = false;
        }
        if (frame) {
            this.v.gateways.framed(group, model, look.gate, frame, openingOf(extras));
        }
        //  someone's look come: their deck again, at the hip now it has
        //  hips (it hovered while the look was on its way)
        const figure = group.userData.figure;
        if (figure) {
            //  (its joints are looked for anew, now they're there)
            figure.userData.dressed = true;
            delete figure.userData.hips;
            delete figure.userData.rightLeg;
        }
        if (('person' === group.userData.kind || figure) && !this.v.stopped) {
            const z = this.v.map.zone();
            if (z && z.layout) {
                this.v.hipDecks.syncDecks(z);
            }
        }
        const wired = 'debug' === this.v.detail;
        if (wired) {
            this.asLines(model, shell ? 'room' : group.userData.kind);
        }
        for (const book of wired ? [] : flipbooksOf(model)) {
            this.v.flipbooks.add(book);
        }
        if (!wired && clickAs && 'built' === clickAs.kind) {
            this.v.light.lampsOn(model);
        }
        if (lampsInto) {
            //  a place's own model that says it's out of doors (its ground
            //  and sky, not a room): lit by the sun and the sky
            if (shell && true === extras.outdoors) {
                this.v.roomMaker.lightAs(false, true);
            }
            if (!wired) {
                this.v.roomMaker.lampsIn(model, lampsInto);
            }
        }
        //  casting the sun's shadows, at Standard and Full; a room's
        //  shell taking them instead (its ceiling would shade all inside)
        if (this.v.shadows()) {
            model.traverse(o => {
                if (o.isMesh) {
                    o.castShadow = !shell;
                    o.receiveShadow = shell || this.v.draws().all;
                }
            });
        }
        //  a room of real materials, and what stands in it
        if (shell && lampsInto) {
            this.v.light.room(model, lampsInto);
        } else if ('person' !== group.userData.kind) {
            this.v.light.took(model);
        }
        let clips = gltf.animations || [];
        //  an avatar: its own clips made to play through its normalized
        //  bones, and the hub's shared ones (H43 step e) for each it
        //  hasn't, made for its bones (2026-12-18: an avatar with a walk
        //  of its own sits as the hub's do)
        const pose = (look && look.pose) || null;
        if (vrm && 'floppy' !== pose && (pose || !this.v.still) && !frozen) {
            const own = clips.length;
            const kept = (read.userData.hubKept ||= {});
            const made = await avatarClips(vrm, clips, undefined, kept);
            clips = made.clips;
            //  its arms fitted to its shape (each frame, in tick), on the
            //  hub's clips: turned out from the clips' as far as it
            //  needs, its hands on its thighs as it sits
            //  (fitted to its shape once, for all who wear it)
            if (undefined === kept.arms) {
                kept.arms = sharedArmFit(vrm, made.shared, clips);
            }
            vrm.hubArms = kept.arms;
            if (!own) {
                restingPose(vrm);
            }
            if (this.v.stopped || group.userData.gone) {
                return model;
            }
        }
        //  an avatar standing as a thing: limp, or still in its pose. (One
        //  that's no avatar has no joints the hub knows, so stands)
        if (pose) {
            if (vrm && 'floppy' === pose) {
                vrm.humanoid.resetNormalizedPose();
                vrm.hubLimp = new Limp(vrm, model, this.v.still);
                if (vrm.expressionManager && vrm.expressionManager.getExpression('blink')) {
                    vrm.expressionManager.setValue('blink', 1);
                }
            } else {
                const mixer = holdPose(model, clips, pose, vrm);
                if (vrm && vrm.hubArms) {
                    //  once: nothing turns its arms back each frame
                    fitArms(vrm, vrm.hubArms, mixer, clips);
                    vrm.hubArms = null;
                }
            }
            if (vrm) {
                vrm.update(0);
                if (vrm.springBoneManager) {
                    model.updateWorldMatrix(true, true);
                    vrm.springBoneManager.reset();
                }
            }
            return model;
        }
        //  a door's or gate's look that opens: shut until someone comes
        //  (doorsAt), its "open" played then, its "close" after
        const openClip = clips.find(c => 'open' === c.name);
        const closeClip = clips.find(c => 'close' === c.name);
        if (openClip && closeClip && ('door' === group.userData.kind || 'gate' === group.userData.kind) && !frozen) {
            const mixer = new AnimationMixer(model);
            const once = c => {
                const a = mixer.clipAction(c);
                a.setLoop(LoopOnce, 1);
                a.clampWhenFinished = true;
                return a;
            };
            const opening = { mixer, open: once(openClip), close: once(closeClip), isOpen: false, opens: 'use' === extras.opens ? 'use' : 'near', name: group.userData.name };
            //  shut: the close at its end
            opening.close.play();
            opening.close.time = closeClip.duration;
            mixer.update(0);
            model.userData.mixer = mixer;
            group.userData.opening = opening;
            this.v.mixers.add(mixer);
            this.v.doors.add(group);
            return model;
        }
        //  a thing that wakes as someone comes (model_wake.js), near
        //  enough as they step onto it or come within WakeNear of it;
        //  or, a built thing whose builder said so, while anyone is in
        //  the room
        const waker = !vrm && !this.v.still && !frozen ? Waker.of(model, clips) : null;
        if (waker) {
            const size = new Box3().setFromObject(model).getSize(new Vector3());
            waker.reach = Math.max(size.x, size.z) / 2 + WakeNear;
            waker.opens = clickAs && 'room' === clickAs.wakes ? 'room' : 'near';
            group.userData.opening = waker;
            model.userData.mixer = waker.mixer;
            this.v.mixers.add(waker.mixer);
            this.v.doors.add(group);
            return model;
        }
        if (clips.length && !this.v.still && !frozen) {
            const mixer = new AnimationMixer(model);
            const idle = clips.find(c => 'idle' === c.name) || clips[0];
            const playing = mixer.clipAction(idle);
            playing.play();
            model.userData.mixer = mixer;
            if (vrm) {
                vrm.hubMixer = mixer;
                vrm.hubClips = clips;
            }
            //  its walk and run, where it has them: played as it moves (tick)
            const walk = clips.find(c => 'walk' === c.name);
            const run = clips.find(c => 'run' === c.name);
            //  and sitting down, sat, and standing up (H43 step c), where
            //  it has them: the first and last once each
            const once = name => {
                const c = clips.find(x => name === x.name);
                if (!c) {
                    return null;
                }
                const a = mixer.clipAction(c);
                a.setLoop(LoopOnce, 1);
                a.clampWhenFinished = true;
                return a;
            };
            const sit = clips.find(c => 'sit' === c.name);
            //  and the rest where it has them (2026-12-21): a jump (off,
            //  in the air, landing), talking while one speaks (standing
            //  or sitting), a wave and a dance (👋 and 🎉 on the wheel)
            const loop = name => {
                const c = clips.find(x => name === x.name);
                return c ? mixer.clipAction(c) : null;
            };
            if (walk) {
                group.userData.moves = {
                    mixer,
                    idle: playing,
                    walk: mixer.clipAction(walk),
                    run: run ? mixer.clipAction(run) : null,
                    sit: sit ? mixer.clipAction(sit) : null,
                    sitDown: sit ? once('sit_down') : null,
                    standUp: sit ? once('stand_up') : null,
                    jumpStart: once('jump_start'),
                    jump: loop('jump'),
                    jumpLand: once('jump_land'),
                    talk: loop('talk'),
                    sitTalk: loop('sit_talk'),
                    wave: once('wave'),
                    dance: loop('dance'),
                    now: playing,
                    seated: false,
                    until: 0,
                };
                if (was) {
                    carryOn(group.userData.moves, was);
                }
            }
            this.v.mixers.add(mixer);
        }
        return model;
    }

    //  Debug: |model| as lines (space_lines.js), on the place's own colour
    asLines(model, kind) {
        const c = this.v.colours;
        const back = this.v.scene.background;
        this.v.lines.draw(model, back && back.isColor ? `#${back.getHexString()}` : c.bg, 'person' === kind ? c.accent : c.fg, kind);
    }

    //  |group|'s model |old| taken off, and what moved, lit or opened as it
    takeOff(group, old) {
        group.remove(old);
        //  an avatar's materials and bones are its own
        if (old.userData.vrm) {
            if (group.userData.vrm === old.userData.vrm) {
                delete group.userData.vrm;
            }
            this.v.dispose(old);
        }
        const opening = group.userData.opening;
        if (opening) {
            this.v.mixers.delete(opening.mixer);
            this.v.doors.delete(group);
            delete group.userData.opening;
        }
        if (old.userData.mixer) {
            this.v.mixers.delete(old.userData.mixer);
        }
        delete group.userData.moves;
        old.traverse(o => {
            if (o.userData.ownMaterial) {
                [o.material].flat().forEach(m => m.dispose());
            }
        });
        this.v.lampsWanted = (this.v.lampsWanted || []).filter(w => w.model !== old);
    }

    //  Whether |model| is a place's own, all round one
    isShell(model) {
        return !!this.wornAs.get(model)?.shell;
    }

    //  Each model here whose look the room's total lowered, given its low
    //  version in its place, all else left as it is (a door is left while
    //  it stands open)
    lighten() {
        const { lowered, lowering } = this.v;
        const heavy = [];
        this.v.scene.traverse(o => {
            const look = o.userData.wornLook;
            if (look && look.low && lowered.has(look.sha256) && o.userData.wornUrl !== lookUrl(look.low) && !lowering.has(o) && this.wornAs.has(o)) {
                heavy.push(o);
            }
        });
        for (const model of heavy) {
            const worn = this.wornAs.get(model);
            const { group, look } = worn;
            if (group.userData.gone || (group.userData.opening && group.userData.opening.isOpen)) {
                continue;
            }
            lowering.add(model);
            this.putOn(lookUrl(look.low), worn, model)
                .catch(e => console.warn(`3D view: ${lookUrl(look.low)}: ${e.message}`))
                .finally(() => lowering.delete(model));
        }
    }

    //  What |group| wears as a light copy, as its file has it instead, once
    //  (its parts are to be worked on, and a light copy's are merged). A
    //  promise of it, or nothing where it isn't to be
    whole(group) {
        let model = null;
        group.traverse(o => {
            model = model || (o.userData.wornLook && this.wornAs.has(o) ? o : null);
        });
        //  (not one whose other version is on its way: sharpen, lighten; one
        //  only waiting to be, perhaps for good on a slow line, is done here)
        const waiting = [...this.v.better].find(b => b.model === model);
        if (!model || group.userData.whole || this.v.lowering.has(model) || waiting?.coming) {
            return;
        }
        this.v.better.delete(waiting);
        group.userData.whole = true;
        const url = lookUrl(model.userData.wornLook);
        return this.putOn(url, this.wornAs.get(model), model).catch(e => console.warn(`3D view: ${url}: ${e.message}`));
    }

    //  Whether to stay with the light models: not where the person chose
    //  the Detail
    staysLight() {
        return !!this.v.lightBy && !this.v.detailChosen && !this.v.bench;
    }

    //  Where to start, from what the browser says and what was found on this
    //  device before, if the person hasn't chosen (detail_guess.js)
    firstGuess() {
        if (this.v.detailChosen) {
            return;
        }
        const line = navigator.connection || {};
        const first = firstDetail({
            maxTexture: this.v.renderer.capabilities.maxTextureSize,
            saveData: line.saveData,
            effectiveType: line.effectiveType,
            deviceMemory: navigator.deviceMemory,
            found: this.v.map.detailFound ? this.v.map.detailFound() : null,
        });
        this.v.detail = first.detail;
        this.v.lightBy = first.light ? 'asked' : null;
        this.v.detailButton.textContent = 'Detail: ' + DetailNames[this.v.detail];
    }

    //  Twice a second, once the light models are all here: the better ones
    //  fetched for what looks large enough from here, the largest first, two
    //  at a time; or not, where they'd take too long to come (tooSlow)
    sharpen(now) {
        if (now - this.v.sharpenAt < 500 || this.v.bench || this.v.firsts > 0) {
            return;
        }
        this.v.sharpenAt = now;
        this.letGoSpare();
        this.letGoIdle(now);
        const worth = WorthSeeing[this.v.detail];
        const at = new Vector3();
        const due = [];
        for (const b of this.v.better) {
            const { group, look, shell } = b.worn;
            if (group.userData.gone) {
                this.v.better.delete(b);
                this.v.spare.add(b.light);
                continue;
            }
            let root = group;
            while (root.parent) {
                root = root.parent;
            }
            //  (one seen through a gate stays light, and so does one the
            //  room's total lowered; a door is left while it stands open)
            if (!worth || b.coming || root !== this.v.scene || this.v.lowered.has(look.sha256) || group.userData.opening?.isOpen) {
                continue;
            }
            b.radius ||= 'person' === group.userData.kind ? PersonRadius : new Box3().setFromObject(b.model).getSize(new Vector3()).length() / 2;
            const seen = shell ? Infinity : seenSize(b.radius, group.getWorldPosition(at).distanceTo(this.v.camera.position));
            if (seen >= worth) {
                due.push({ b, seen });
            }
        }
        if (!due.length) {
            return;
        }
        if (!this.v.detailChosen && 'asked' !== this.v.lightBy) {
            const toCome = new Map(due.filter(d => !this.v.ready.has(d.b.url)).map(d => [d.b.url, d.b.bytes]));
            const slow = tooSlow(this.v.meter.rate(), [...toCome.values()].reduce((n, v) => n + v, 0), 'slow' === this.v.lightBy);
            if (slow && !this.v.saidSlow) {
                this.v.saidSlow = true;
                this.v.say('Files are coming slowly here, so things stay in their lighter versions. Pick a Detail to have the full ones anyway.');
            }
            this.v.lightBy = slow ? 'slow' : null;
        }
        due.sort((x, y) => y.seen - x.seen);
        for (const { b } of due) {
            if (this.v.bettering >= 2) {
                break;
            }
            if (this.staysLight() && !this.v.ready.has(b.url)) {
                continue;
            }
            b.coming = true;
            this.v.bettering++;
            this.putOn(b.url, b.worn, b.model).catch(e => console.warn(`3D view: ${b.url}: ${e.message}`)).finally(() => {
                this.v.bettering--;
                this.v.better.delete(b);
                this.v.spare.add(b.light);
            });
        }
    }

    //  Light models nothing wears any more, given back
    letGoSpare() {
        if (!this.v.spare.size) {
            return;
        }
        const shown = this.shownNow();
        for (const url of this.v.spare) {
            if (!shown.has(url)) {
                this.forget(url);
            }
        }
        this.v.spare.clear();
    }

    //  The addresses of the models worn here, or in a place seen through a
    //  gate, or about to be
    shownNow() {
        const shown = new Set(this.v.wanted.keys());
        for (const scene of [this.v.scene, ...this.v.portals.map(p => p.scene)]) {
            scene?.traverse(o => o.userData.wornUrl && shown.add(o.userData.wornUrl));
        }
        return shown;
    }

    //  The model at |url| given back; read again if it's wanted again
    forget(url) {
        const p = this.v.models.get(url);
        this.v.models.delete(url);
        this.v.ready.delete(url);
        this.v.idle.delete(url);
        p?.then(gltf => gltf && gltf.scene && this.freeLook(gltf.scene));
    }

    //  Every few seconds: models of places left, given back once they're
    //  more than the Detail keeps, those unused longest first
    letGoIdle(now) {
        if (now - this.v.idleAt < 3000) {
            return;
        }
        this.v.idleAt = now;
        const { idle, models, ready } = this.v;
        const shown = this.shownNow();
        for (const url of ready) {
            if (shown.has(url)) {
                idle.delete(url);
            } else if (!idle.has(url)) {
                const i = { since: now, bytes: 0 };
                idle.set(url, i);
                models.get(url)?.then(gltf => (i.bytes = gltf && gltf.scene ? heldBytes(gltf.scene) : 0));
            }
        }
        for (const url of toLetGo(idle, KeepSpare[this.v.detail] ?? KeepSpare.medium, now)) {
            this.forget(url);
        }
    }

    //  A model read, handed back, and its flipbooks no longer turned
    freeLook(model) {
        this.dropFlipbooks(model);
        freeModel(model);
    }

    dropFlipbooks(model) {
        const maps = new Set();
        model.traverse(o => [o.material].flat().forEach(m => m && maps.add(m.map).add(m.emissiveMap)));
        for (const book of this.v.flipbooks) {
            if (book.maps.some(map => maps.has(map))) {
                this.v.flipbooks.delete(book);
            }
        }
    }
}
