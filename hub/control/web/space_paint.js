//  Painting in the 3D view: which of a model's materials is pointed at (the
//  paint gun's, and the building bar's), and the eyedropper: the colour a
//  surface is at a point, by itself, without the room's light on it.

import {
    Color, DoubleSide, MeshBasicMaterial, OrthographicCamera, Vector3, WebGLRenderTarget,
} from '../vendor/three/build/three.module.js';
import { coloured } from './look_colours.js';

//  how much of a surface the eyedropper takes in (metres, half across), and
//  how near before and behind it
const Across = 0.002;
const Near = 0.02;
//  how long to wait for a model's own file, its light copy worn till then (ms)
const WaitMs = 8000;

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

    //  The colour of the first of |hits| that shows, as #rrggbb; or null
    colourOf(hits) {
        const hit = hits.find(h => drawn(h) && !this.own(h.object));
        return hit ? this.colourAt(hit) : null;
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

    colourAt(hit) {
        const m = materialOf(hit);
        const of = (map, colour, painted) => {
            const plain = new MeshBasicMaterial({ map: map || null, color: colour || 0xffffff, vertexColors: !!m.vertexColors, side: DoubleSide, toneMapped: false, fog: false });
            const probe = painted ? coloured(plain, painted) : plain;
            const got = this.sample(hit, probe);
            probe.dispose();
            plain.dispose();
            return got;
        };
        const own = of(m.map, m.color, m.userData.painted);
        //  what glows by itself (a neon tube, dark when out): its glow
        const lit = m.emissive && m.emissiveIntensity > 0 && m.emissive.getHex() ? of(m.emissiveMap, m.emissive, null) : null;
        const best = lit && Math.max(...lit) > Math.max(...own) ? lit : own;
        return `#${best.map(n => n.toString(16).padStart(2, '0')).join('')}`;
    }

    //  The mesh of |hit| alone, drawn as |probe| on a single dot from just off
    //  the surface: its red, green and blue there
    sample(hit, probe) {
        const { renderer } = this.v;
        const mesh = hit.object;
        const shades = probe.onBeforeCompile;
        const keyed = probe.customProgramCacheKey;
        //  a target's colours are kept linear: written as a page's are instead
        probe.onBeforeCompile = function (shader, r) {
            shades.call(this, shader, r);
            shader.fragmentShader = shader.fragmentShader.replace('#include <colorspace_fragment>', 'gl_FragColor = sRGBTransferOETF(gl_FragColor);');
        };
        probe.customProgramCacheKey = function () {
            return `${keyed.call(this)}|hub-probe`;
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
        return [...out.slice(0, 3)];
    }

    stop() {
        this.dot?.dispose();
    }
}
