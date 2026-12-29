//  What is seen through a gate or a portal in the 3D view: the room behind it
//  drawn in its opening, whose frame and fill are space_gates.js's.

import {
    Box3, Color, DirectionalLight, DoubleSide, Frustum, HemisphereLight, Matrix4, Mesh, PerspectiveCamera, Plane,
    Scene, ShaderMaterial, Vector2, Vector3, Vector4, WebGLRenderTarget,
} from '../vendor/three/build/three.module.js';
import { lowOf, outlineOf } from './room_shape.js';
import { openingShape, PaneAt } from './space_gates.js';
import { StarSky } from './space_globe.js';

//  what of a gate's frame is behind its wall, drawn again through the
//  gate's opening by a camera that sees this layer alone (drawPortals); and
//  what's behind that
const BehindLayer = 3;

const BehindWall = new Color(0x04040a);

//  A see-through gate's pane (the owner's, 2026-12-22): the far place, as
//  drawn into a picture the size of the view by a camera carried through
//  the gate, shown where the opening is on the screen; until then, or
//  where the far place is shut to one, frosted in |frost|
const PortalVertex = `
void main() {
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const PortalFragment = `
uniform sampler2D map;
uniform vec2 size;
uniform vec3 frost;
uniform float shown;
uniform float frostAlpha;
void main() {
    if (shown > 0.5) {
        gl_FragColor = vec4(texture2D(map, gl_FragCoord.xy / size).rgb, 1.0);
        #include <tonemapping_fragment>
    } else {
        gl_FragColor = vec4(frost, frostAlpha);
    }
    #include <colorspace_fragment>
}`;

//  The matrix carrying a point in |zone| through its gate |g| into |far|,
//  out of the gate |fg| it's joined to, as the hub carries one through
//  (world.ts throughGate): along the wall turned back, out of it turned in
function gateMatrix(zone, g, far, fg) {
    const a = outlineOf(zone.layout.size).spot(g.wall, g.at);
    const b = outlineOf(far.layout.size).spot(fg.wall, fg.at);
    const l00 = -(b.t.x * a.t.x + b.n.x * a.n.x);
    const l01 = -(b.t.x * a.t.z + b.n.x * a.n.z);
    const l10 = -(b.t.z * a.t.x + b.n.z * a.n.x);
    const l11 = -(b.t.z * a.t.z + b.n.z * a.n.z);
    return new Matrix4().set(l00, 0, l01, b.x - (l00 * a.x + l01 * a.z), 0, 1, 0, 0, l10, 0, l11, b.z - (l10 * a.x + l11 * a.z), 0, 0, 0, 1);
}

//  how far into the far place its gate's cut is, so its own wall there isn't
//  seen, even one a little in from its edge
const CutIn = 0.03;

//  The far place's gate |fg|, as the plane all seen through it is beyond
export function gateCut(far, fg) {
    const b = outlineOf(far.layout.size).spot(fg.wall, fg.at);
    const into = new Vector3(-b.n.x, 0, -b.n.z);
    return new Plane().setFromNormalAndCoplanarPoint(into, new Vector3(b.x, 0, b.z).addScaledVector(into, CutIn));
}

//  |camera| made to draw only what's beyond |plane| (in the world): its near
//  plane laid along it (Lengyel's oblique near plane, as three.js's
//  Reflector does), so what stands behind a far gate, the back of a wall or
//  a house outside it, isn't in the way (the owner's, 2026-12-27: grey, till
//  one came close). A camera already past the plane is left as it is
export function cutTo(camera, plane) {
    const near = plane.clone().applyMatrix4(camera.matrixWorldInverse);
    if (near.constant > -0.05) {
        return false;
    }
    const e = camera.projectionMatrix.elements;
    const c = new Vector4(near.normal.x, near.normal.y, near.normal.z, near.constant);
    const q = new Vector4((Math.sign(c.x) + e[8]) / e[0], (Math.sign(c.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    c.multiplyScalar(2 / c.dot(q));
    e[2] = c.x;
    e[6] = c.y;
    e[10] = c.z + 1;
    e[14] = c.w;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    return true;
}

function portalMaterial(frost) {
    return new ShaderMaterial({
        uniforms: { map: { value: null }, size: { value: new Vector2(1, 1) }, frost: { value: frost }, shown: { value: 0 }, frostAlpha: { value: 0.55 } },
        vertexShader: PortalVertex,
        fragmentShader: PortalFragment,
        transparent: true,
        side: DoubleSide,
    });
}

//  how near a gate one's view comes, in metres, before what's beyond it is
//  built: a far place can be tens of megabytes, and most who arrive never
//  look through
const NearGate = 14;

export class Gateways {
    //  |v|: the view it is a part of (space_3d.js)
    constructor(v) {
        this.v = v;
        //  the gates looked through since coming to this place, by name
        this.looked = new Set();
        this.lookedIn = null;
    }

    //  ── See-through gates (the owner's, 2026-12-22) ──────────────────
    //  Each gate seen through shows the place it's joined to: that place's
    //  room, people and things built into a scene of its own, in its own
    //  coordinates, and drawn each frame (while the opening is in view) by
    //  a camera carried through the gate pair, into a picture its pane
    //  shows. One level deep: the far place's own openings show nothing.
    //  A place shut to one shows a frosted pane; at Low, a haze

    //  The far places wanted for |zone|'s see-through gates, built again
    //  when they or the far places change
    syncPortals(zone) {
        const state = this.v.map.state();
        const gates = (zone.gates || []).filter(g => g.see);
        const key = JSON.stringify([
            zone.id,
            this.v.detail,
            gates.map(g => {
                const f = state.entities.get(g.to);
                return [g.name, g.wall, g.at, g.to, g.toGate, f && f.layout ? [f.layout, f.gates, f.exits, f.portals, f.physics, f.looks, f.furniture, f.sky, f.grid, f.tint] : null];
            }),
        ]);
        if (key === this.v.portalKey) {
            return;
        }
        this.v.portalKey = key;
        this.dropPortals();
        if (this.lookedIn !== zone.id) {
            this.lookedIn = zone.id;
            this.looked.clear();
        }
        this.v.portals = gates.map(g => this.beyond(zone, g));
    }

    //  What's seen through |zone|'s gate |g|: the far place, built; or, where
    //  one hasn't come near it yet, word that it |waits| (come)
    beyond(zone, g) {
        const far = this.v.map.state().entities.get(g.to);
        const farGate = far && far.layout ? (far.gates || []).find(x => x.name === g.toGate) : null;
        if (!farGate) {
            return { gate: g, far: null, movers: new Map() };
        }
        if ('low' === this.v.detail || !this.looked.has(g.name)) {
            return { gate: g, far: null, movers: new Map(), waits: zone };
        }
        const scene = new Scene();
        scene.add(new HemisphereLight(0xffffff, 0x404060, 2.2));
        const sun = new DirectionalLight(0xffffff, 1.4);
        sun.position.set(6, 12, 4);
        scene.add(sun);
        const room = this.v.roomMaker.buildRoom(far, g.toGate);
        scene.add(room);
        //  its own sky: the real stars, or its builders' colour (else
        //  the view's own background, as here)
        const stars = 'stars' === far.sky ? new StarSky(300) : null;
        if (stars) {
            scene.add(stars.group);
        }
        const sky = stars ? new Color(0x000004) : far.sky ? new Color(far.sky) : null;
        const camera = new PerspectiveCamera();
        camera.matrixAutoUpdate = false;
        camera.matrixWorldAutoUpdate = false;
        return { gate: g, far, scene, room, camera, stars, sky, movers: new Map(), map: gateMatrix(zone, g, far, farGate), cut: gateCut(far, farGate), target: null };
    }

    //  |p|'s gate come near, and in view: what's beyond it built now
    come(p) {
        this.looked.add(p.gate.name);
        this.v.portals[this.v.portals.indexOf(p)] = this.beyond(p.waits, p.gate);
        this.v.people.syncMovers();
    }

    dropPortals() {
        for (const p of this.v.portals || []) {
            p.target?.dispose();
            p.stars?.dispose();
            if (p.room) {
                this.v.dispose(p.room);
            }
            this.v.people.dropMovers(p.movers, p.scene);
        }
        this.v.portals = [];
    }

    //  Each frame: the far places' people and things where they are now
    portalMovers(dt) {
        for (const p of this.v.portals) {
            if (!p.far) {
                continue;
            }
            for (const [, m] of p.movers) {
                let at = this.v.map.posAt(m.item, p.far);
                this.v.face(m, at, dt, false);
                if (m.item.seat) {
                    at = this.v.people.seatedAt(m, at);
                }
                m.group.position.set(at.x, at.y || 0, at.z);
                this.v.moveLook(m, at);
                m.shadow.visible = (at.y || 0) > 0.05 && lowOf(p.far.layout.size, this.v.map.physicsOf(p.far).mode) >= 0;
                m.shadow.position.set(at.x, 0.02, at.z);
            }
        }
    }

    //  A gate's frame on it (wear): its opening cut to the model's, its
    //  name over it, and where it reaches behind the wall, a hole there
    framed(group, model, g, frame, opening) {
        const { tag, fill, far } = group.userData;
        if (tag) {
            tag.position.y = Math.max(g.height, frame.top) + 0.3;
        }
        const round = undefined === g.round ? !!(opening && opening.round) : g.round;
        const cut = mesh => {
            mesh.geometry.dispose();
            mesh.geometry = openingShape(frame.hole, round);
            mesh.position.y = frame.hole.y;
        };
        cut(fill.mesh);
        //  what stands out of the wall, for the camera to keep out of
        //  (space_3d.js clearFor)
        if (!far) {
            group.updateWorldMatrix(true, true);
            const box = new Box3().setFromObject(model).applyMatrix4(group.matrixWorld.clone().invert());
            this.v.gateFrames.set(g.name, {
                at: { x: group.position.x, z: group.position.z },
                facing: (Math.atan2(Math.sin(group.rotation.y), -Math.cos(group.rotation.y)) * 180) / Math.PI,
                size: { x: box.max.x - box.min.x, y: box.max.y, z: 2 * Math.max(0, box.max.z) },
                solid: true,
            });
        }
        let pane = far ? null : this.v.portalPanes.get(g.name);
        if (pane) {
            cut(pane);
        }
        //  (one that stands whole, out of doors, has no wall to be behind)
        if (far || frame.behind < 0.02 || (opening && opening.whole)) {
            return;
        }
        fill.overHole();
        if (!pane) {
            pane = this.gatePane(group, g, round);
            cut(pane);
        }
        //  in the room, only what stands out of the wall; the rest through
        //  the opening alone
        const out = new Vector3(Math.sin(group.rotation.y), 0, Math.cos(group.rotation.y));
        const plane = new Plane().setFromNormalAndCoplanarPoint(out, group.position);
        const made = new Map();
        model.traverse(o => {
            o.layers.enable(BehindLayer);
            if (o.isMesh) {
                const own = m => {
                    if (!made.has(m)) {
                        const c = m.clone();
                        c.clippingPlanes = [plane];
                        made.set(m, c);
                    }
                    return made.get(m);
                };
                o.material = Array.isArray(o.material) ? o.material.map(own) : own(o.material);
                o.userData.ownMaterial = !Array.isArray(o.material);
            }
        });
        this.v.scene.traverse(o => {
            if (o.isLight) {
                o.layers.enable(BehindLayer);
            }
        });
        this.v.pockets.get(g.name)?.target?.dispose();
        this.v.pockets.set(g.name, { model, plane, target: null });
    }

    //  The pane a gate's opening shows a picture in: the far place, or what
    //  of its frame is behind the wall
    gatePane(group, g, round) {
        const pane = new Mesh(openingShape(g, round), portalMaterial(new Color(this.v.colours.bg)));
        pane.position.set(0, g.height / 2, PaneAt);
        pane.userData = { kind: 'gate', name: g.name };
        group.add(pane);
        this.v.portalPanes.set(g.name, pane);
        return pane;
    }

    dropPockets() {
        for (const p of this.v.pockets.values()) {
            p.target?.dispose();
        }
        this.v.pockets.clear();
    }

    //  What of |pocket|'s frame is behind its wall, into the target set:
    //  over the far place drawn there (|over|), else over the dark
    drawBehind(pocket, over) {
        const c = (this.v.behindCamera ||= new PerspectiveCamera());
        c.matrixAutoUpdate = false;
        c.matrixWorldAutoUpdate = false;
        c.layers.set(BehindLayer);
        c.projectionMatrix.copy(this.v.camera.projectionMatrix);
        c.projectionMatrixInverse.copy(this.v.camera.projectionMatrixInverse);
        c.matrixWorld.copy(this.v.camera.matrixWorld);
        c.matrixWorldInverse.copy(this.v.camera.matrixWorldInverse);
        const { background } = this.v.scene;
        const { autoClear } = this.v.renderer;
        const shadows = this.v.renderer.shadowMap.autoUpdate;
        const others = [...this.v.pockets.values()].filter(x => x !== pocket && x.model.visible);
        const wall = pocket.plane.constant;
        this.v.scene.background = over ? null : BehindWall;
        this.v.renderer.autoClear = !over;
        this.v.renderer.shadowMap.autoUpdate = false;
        others.forEach(x => (x.model.visible = false));
        //  the wall out of the way (the plane past everything)
        pocket.plane.constant = 1e6;
        try {
            //  in front of all of the far place, not among its things
            if (over) {
                this.v.renderer.clearDepth();
            }
            this.v.renderer.render(this.v.scene, c);
        } finally {
            pocket.plane.constant = wall;
            others.forEach(x => (x.model.visible = true));
            this.v.renderer.shadowMap.autoUpdate = shadows;
            this.v.renderer.autoClear = autoClear;
            this.v.scene.background = background;
        }
    }

    //  Each frame, before the view itself: each opening in view drawn
    drawPortals() {
        if (!this.v.portalPanes || !this.v.portalPanes.size) {
            return;
        }
        const size = this.v.renderer.getDrawingBufferSize(new Vector2());
        const scale = this.v.draws().gates;
        const samples = this.v.draws().smooth;
        //  (in a headset too: the picture's for one eye)
        const plain = 'low' === this.v.detail || this.v.vr.on;
        this.v.camera.updateMatrixWorld();
        const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(this.v.camera.projectionMatrix, this.v.camera.matrixWorldInverse));
        for (const [name, pane] of this.v.portalPanes) {
            let p = this.v.portals.find(x => x.gate.name === name) || null;
            if (p && p.waits && !plain && frustum.intersectsObject(pane) && pane.getWorldPosition(new Vector3()).distanceTo(new Vector3().setFromMatrixPosition(this.v.camera.matrixWorld)) < NearGate) {
                this.come(p);
                p = this.v.portals.find(x => x.gate.name === name);
            }
            const pocket = (!p || p.far) && this.v.pockets.get(name);
            if (!p && !pocket) {
                continue;
            }
            const u = pane.material.uniforms;
            //  shut to one: frosted; at Low: a haze, the far place not
            //  drawn (a hole in the wall, dark)
            if ((p && !p.far) || plain) {
                u.shown.value = 0;
                u.frost.value = p ? new Color(p.waits ? this.v.colours.accent : this.v.colours.dim) : BehindWall;
                u.frostAlpha.value = !p ? 0.9 : p.waits ? 0.25 : 0.6;
                continue;
            }
            if (!frustum.intersectsObject(pane)) {
                continue;
            }
            const w = Math.max(1, Math.floor(size.x * scale));
            const h = Math.max(1, Math.floor(size.y * scale));
            const own = p || pocket;
            if (!own.target || own.target.width !== w || own.target.height !== h || own.target.samples !== samples) {
                own.target?.dispose();
                own.target = new WebGLRenderTarget(w, h, { samples });
            }
            u.map.value = own.target.texture;
            u.size.value.set(size.x, size.y);
            u.shown.value = 1;
            const was = this.v.renderer.getRenderTarget();
            this.v.renderer.setRenderTarget(own.target);
            if (!p) {
                this.drawBehind(pocket, false);
                this.v.renderer.setRenderTarget(was);
                continue;
            }
            p.camera.projectionMatrix.copy(this.v.camera.projectionMatrix);
            p.camera.projectionMatrixInverse.copy(this.v.camera.projectionMatrixInverse);
            p.camera.matrixWorld.multiplyMatrices(p.map, this.v.camera.matrixWorld);
            p.camera.matrixWorldInverse.copy(p.camera.matrixWorld).invert();
            cutTo(p.camera, p.cut);
            p.scene.background = p.sky ?? this.v.scene.background;
            p.scene.environment = this.v.scene.environment;
            p.stars?.follow(p.camera);
            this.v.renderer.render(p.scene, p.camera);
            if (pocket) {
                this.drawBehind(pocket, true);
            }
            this.v.renderer.setRenderTarget(was);
        }
    }
}
