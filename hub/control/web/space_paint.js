//  Painting in the 3D view: which of a model's materials is pointed at (the
//  paint gun's, and the building bar's), and the eyedropper: the colour a
//  surface is at a point, by itself, without the room's light on it, and its
//  finish there (metal, rough, clear, bright); or the library's texture on it,
//  or which of a model's it is, for the hub to take out of its file.

import {
    Color, DoubleSide, MeshBasicMaterial, NoBlending, OrthographicCamera, Vector3, WebGLRenderTarget,
} from '../vendor/three/build/three.module.js';
import { coloured } from './look_colours.js';
import { GlassClear } from './model_load.js';

//  how much of a surface the eyedropper takes in (metres, half across), and
//  how near before and behind it
const Across = 0.002;
const Near = 0.02;
//  how long to wait for a model's own file, its light copy worn till then (ms)
const WaitMs = 8000;
//  as rough as what has no roughness of its own (plain light) is taken to be
const PlainRough = 0.8;
const MostBright = 5;

//  Drawn as itself: seen, and no label
const drawn = hit => {
    if (!hit.object.isMesh) {
        return false;
    }
    const m = materialOf(hit);
    for (let o = hit.object; o; o = o.parent) {
        if (!o.visible) {
            return false;
        }
    }
    return !!m && m.visible && m.colorWrite && !(m.transparent && m.opacity < 0.05);
};

//  The material of what |hit| is on
export function materialOf(hit) {
    const m = hit.object.material;
    return Array.isArray(m) ? m[(hit.face && hit.face.materialIndex) || 0] : m;
}

export class Painting {
    constructor(view) {
        this.v = view;
    }

    //  |does| told which of its model's materials the pointer at |e| is on, on
    //  the thing |id|: none, for a plain shape. A light copy's materials are
    //  merged: its own file is put on first
    on(e, id, does) {
        const m = this.v.movers.get(id);
        if (!m) {
            does();
            return;
        }
        this.v.builder.rayAt(e);
        const ray = this.v.raycaster.ray.clone();
        const tell = () => {
            const group = this.v.movers.get(id)?.group;
            const model = group && this.v.builder.parts.model(group);
            if (!model) {
                does();
                return;
            }
            //  (one just put on isn't placed till it's next drawn)
            model.updateWorldMatrix(true, true);
            this.v.raycaster.ray.copy(ray);
            const hit = this.v.raycaster.intersectObject(model, true).find(drawn);
            const at = hit && materialOf(hit).userData.hubMaterial;
            does(Number.isInteger(at) ? at : undefined);
        };
        const coming = m.item.model && !this.v.builder.parts.model(m.group) ? this.v.wearing.whole(m.group) : null;
        if (!coming) {
            tell();
            return;
        }
        Promise.race([coming, new Promise(done => setTimeout(done, WaitMs))]).then(() => {
            if (!this.v.stopped) {
                tell();
            }
        });
    }

    //  The first of |hits| that shows: its {colour, finish, texture, from} there;
    //  or null
    taken(hits) {
        const hit = hits.find(h => drawn(h) && !this.own(h.object));
        return hit ? this.takenAt(hit) : null;
    }

    //  one's own figure, looked past
    own(o) {
        const me = this.v.map.you();
        for (; o; o = o.parent) {
            if (o.userData.id === me) {
                return true;
            }
        }
        return false;
    }

    takenAt(hit) {
        const m = materialOf(hit);
        const of = (map, colour, painted) => {
            const plain = new MeshBasicMaterial({ map: map || null, color: colour || 0xffffff, vertexColors: !!m.vertexColors, side: DoubleSide, toneMapped: false, fog: false });
            const probe = painted ? coloured(plain, painted) : plain;
            const got = this.sample(hit, probe).slice(0, 3);
            probe.dispose();
            plain.dispose();
            return got;
        };
        //  a library picture's by its name (painted on, or a room's floor or walls)
        const { laid } = m.userData;
        const own = of(m.map, laid && laid.colour ? new Color(laid.colour) : m.color, m.userData.painted);
        //  what glows by itself (a neon tube, dark when out): its glow
        const lit = m.emissive && m.emissiveIntensity > 0 && m.emissive.getHex() ? of(m.emissiveMap, m.emissive, null) : null;
        const best = lit && Math.max(...lit) > Math.max(...own) ? lit : own;
        return {
            colour: `#${best.map(n => n.toString(16).padStart(2, '0')).join('')}`,
            ...(laid ? { texture: laid } : this.fromOf(hit, m)),
            finish: this.finishAt(hit, m, lit ? (m.emissiveIntensity * Math.max(...lit)) / Math.max(1, ...best) : 0),
        };
    }

    //  Which model |hit| is on, and where, in its file's own frame ({of, at, way,
    //  m, size}: at and way, the point and how it faces; m, its material |m|'s
    //  place, where it's the file itself that's drawn; size, metres to one of its
    //  units): whatever copy of it is drawn here, the hub reads the whole one
    fromOf(hit, m) {
        let model = hit.object;
        while (model && !model.userData.wornLook) {
            model = model.parent;
        }
        const look = model && model.userData.wornLook;
        if (!look || !/^[0-9a-f]{64}$/.test(look.sha256 || '')) {
            return {};
        }
        model.updateWorldMatrix(true, false);
        const size = model.getWorldScale(new Vector3());
        const back = model.matrixWorld.clone().invert();
        const at = hit.point.clone().applyMatrix4(back);
        //  (a skinned one's face is as it was made, not as it's bent)
        const way = hit.face && !hit.object.isSkinnedMesh ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).transformDirection(back) : null;
        const own = model.userData.wornUrl === look.url || look.parts || look.materials || look.paint;
        const known = own && Number.isInteger(m.userData.hubMaterial);
        return { from: { of: look.sha256, at: at.toArray(), ...(way ? { way: way.toArray() } : {}), ...(known ? { m: m.userData.hubMaterial } : {}), size: Math.cbrt(Math.abs(size.x * size.y * size.z)) } };
    }

    //  How |m| takes the light at |hit|, as its file has it (glass and metal are
    //  drawn more simply at lower detail: model_load.js), glowing |bright|
    finishAt(hit, m, bright) {
        //  a picture's red, green, blue and see-through there, 0 to 1, as they are
        const told = map => {
            const probe = new MeshBasicMaterial({ map, side: DoubleSide, toneMapped: false, fog: false, transparent: true, blending: NoBlending });
            const got = this.sample(hit, probe, true).map(n => n / 255);
            probe.dispose();
            return got;
        };
        const f = { metal: 0, rough: PlainRough, clear: 0, bright };
        if ('roughness' in m) {
            f.metal = (m.userData.metal ?? m.metalness) * (m.metalnessMap ? told(m.metalnessMap)[2] : 1);
            f.rough = m.roughness * (m.roughnessMap ? told(m.roughnessMap)[1] : 1);
        }
        Object.assign(f, m.userData.finish);
        const glass = m.userData.glass ? m.userData.glass.transmission : m.transmission;
        if (glass > 0) {
            f.clear = GlassClear * glass;
        } else if (m.transparent) {
            f.clear = 1 - m.opacity * (m.map ? told(m.map)[3] : 1);
        }
        for (const [k, most] of [['metal', 1], ['rough', 1], ['clear', 1], ['bright', MostBright]]) {
            f[k] = Math.round(Math.max(0, Math.min(most, f[k])) * 100) / 100;
        }
        return f;
    }

    //  The mesh of |hit| alone, drawn as |probe| on a single dot from just off
    //  the surface: its red, green, blue and how solid there, as a page's
    //  colours are written, or |raw|, as the probe gives them
    sample(hit, probe, raw = false) {
        const { renderer } = this.v;
        const mesh = hit.object;
        const shades = probe.onBeforeCompile;
        const keyed = probe.customProgramCacheKey;
        //  a target's colours are kept linear: written as a page's are instead
        probe.onBeforeCompile = function (shader, r) {
            shades.call(this, shader, r);
            shader.fragmentShader = shader.fragmentShader.replace('#include <colorspace_fragment>', raw ? '' : 'gl_FragColor = sRGBTransferOETF(gl_FragColor);');
        };
        probe.customProgramCacheKey = function () {
            return `${keyed.call(this)}|hub-probe${raw ? '-raw' : ''}`;
        };
        const dot = (this.dot ||= new WebGLRenderTarget(1, 1));
        const eye = (this.eye ||= new OrthographicCamera(-Across, Across, Across, -Across, 0, 2 * Near));
        const way = hit.face
            ? hit.face.normal.clone().transformDirection(mesh.matrixWorld)
            : this.v.raycaster.ray.direction.clone().negate();
        //  (a skinned one's face is as it was made, not as it's bent: from the
        //  pointer's side)
        if (mesh.isSkinnedMesh || way.dot(this.v.raycaster.ray.direction) > 0) {
            way.copy(this.v.raycaster.ray.direction).negate();
        }
        eye.position.copy(hit.point).addScaledVector(way, Near);
        eye.up.copy(Math.abs(way.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0));
        eye.lookAt(hit.point);
        eye.updateMatrixWorld(true);
        eye.layers.mask = mesh.layers.mask;
        const [was, target, culled] = [mesh.material, renderer.getRenderTarget(), mesh.frustumCulled];
        const clear = renderer.getClearColor(new Color());
        const alpha = renderer.getClearAlpha();
        const out = new Uint8Array(4);
        this.v.vr.aside(() => {
            try {
                mesh.material = Array.isArray(was) ? was.map(() => probe) : probe;
                mesh.frustumCulled = false;
                renderer.setRenderTarget(dot);
                renderer.setClearColor(0x000000, 0);
                renderer.clear();
                renderer.render(mesh, eye);
                renderer.readRenderTargetPixels(dot, 0, 0, 1, 1, out);
            } finally {
                mesh.material = was;
                mesh.frustumCulled = culled;
                renderer.setRenderTarget(target);
                renderer.setClearColor(clear, alpha);
            }
        });
        return [...out];
    }

    stop() {
        this.dot?.dispose();
    }
}
