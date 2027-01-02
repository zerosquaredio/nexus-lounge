//  A picture painted on a thing (build_textures.md), the library's or one of a
//  model's own: laid on it from its front, side and top, blended where they
//  meet, so the thing's own layout, made for its own pictures, doesn't matter.
//  As large as it says, in metres, on whatever it's on; it goes and turns with
//  the thing. A model's comes in sizes, and with its bumps and how rough and
//  metal it is where, drawn from Medium up.

import { Color, Matrix4, NoColorSpace, Quaternion, RepeatWrapping, SRGBColorSpace, Vector2, Vector3 } from '../vendor/three/build/three.module.js';
import { inColour } from './look_colours.js';

//  pictures kept when nothing wears them, for the next time
const Kept = 8;
const One = new Vector3(1, 1, 1);
//  the largest side asked for, by Detail
const Sides = { debug: 512, low: 512, medium: 1024, high: 2048, ultra: 2048 };
const Picture = /^\/assets\/[0-9a-f]{64}$/;

const Head = `
varying vec3 vLaidAt;
varying vec3 vLaidWay;
`;
const Look = `${Head}
uniform sampler2D laidMap;
uniform vec3 laidTint;
uniform vec2 laidSize;
uniform float laidHere;
#ifdef LAID_BUMPS
uniform sampler2D laidBumps;
uniform float laidBumpsHere;
uniform mat4 laidBack;
#endif
#ifdef LAID_ROUGH
uniform sampler2D laidRough;
uniform float laidRoughHere;
#endif
vec3 laidParts() {
    vec3 way = vLaidWay;
    //  (a shape with no way of its own: across the face)
    if (dot(way, way) < 0.01) {
        way = cross(dFdx(vLaidAt), dFdy(vLaidAt));
    }
    vec3 part = pow(abs(normalize(way)), vec3(6.0));
    return part / (part.x + part.y + part.z);
}
vec3 laidOn(sampler2D map) {
    vec3 part = laidParts();
    return texture2D(map, vLaidAt.zy / laidSize).rgb * part.x + texture2D(map, vLaidAt.xz / laidSize).rgb * part.y + texture2D(map, vLaidAt.xy / laidSize).rgb * part.z;
}
#ifdef LAID_BUMPS
//  how far its bumps lean the surface, as the view sees it
vec3 laidLean() {
    vec3 part = laidParts();
    vec2 x = texture2D(laidBumps, vLaidAt.zy / laidSize).xy * 2.0 - 1.0;
    vec2 y = texture2D(laidBumps, vLaidAt.xz / laidSize).xy * 2.0 - 1.0;
    vec2 z = texture2D(laidBumps, vLaidAt.xy / laidSize).xy * 2.0 - 1.0;
    vec3 lean = vec3(0.0, x.y, x.x) * part.x + vec3(y.x, 0.0, y.y) * part.y + vec3(z.x, z.y, 0.0) * part.z;
    return mat3(viewMatrix) * mat3(laidBack) * lean;
}
#endif
`;

//  Of |sides| ({pixels a side: its file}), the largest no larger than |most|,
//  or the least there is
export function sideFor(sides, most) {
    const all = Object.keys(sides || {}).map(Number).sort((a, b) => a - b);
    const best = all.filter(n => n <= most).pop() ?? all[0];
    return undefined === best ? null : sides[best];
}

export class Textures {
    constructor(v) {
        this.v = v;
        //  by its file: { map, here, uses }
        this.had = new Map();
    }

    //  The picture at |url|, one for all that wear it; |data|: numbers, not
    //  colours
    picture(url, data = false) {
        let p = this.had.get(url);
        if (!p) {
            p = { here: { value: 0 }, map: { value: null }, uses: 0 };
            this.had.set(url, p);
            p.map.value = this.v.textures.load(url, () => {
                p.here.value = 1;
            });
            Object.assign(p.map.value, { colorSpace: data ? NoColorSpace : SRGBColorSpace, wrapS: RepeatWrapping, wrapT: RepeatWrapping, anisotropy: Math.min(8, this.v.renderer.capabilities.getMaxAnisotropy()) });
        }
        return p;
    }

    //  |coat|'s texture on |material|, a copy for this alone, worn by what |root|
    //  has in it: the coat's colour till the picture is here
    lay(material, coat, root) {
        const { texture } = coat;
        const most = Sides[this.v.detail] || 1024;
        const of = what => {
            const url = texture.pictures && sideFor(texture.pictures[what], most);
            return Picture.test(url || '') ? url : null;
        };
        const url = texture && (of('colour') || texture.url);
        //  (one that draws its own way, VRM's, is left its colour)
        if (!texture || !Picture.test(url) || material.isShaderMaterial) {
            return;
        }
        const fine = 'roughness' in material && this.v.draws().lit;
        //  (its finish painted on too: where it's rough and metal; left off,
        //  the thing's own stays)
        const all = { laidMap: this.picture(url), ...(fine && of('bumps') ? { laidBumps: this.picture(of('bumps'), true) } : {}), ...(fine && undefined !== coat.rough && of('rough') ? { laidRough: this.picture(of('rough'), true) } : {}) };
        for (const p of Object.values(all)) {
            p.uses++;
        }
        material.addEventListener('dispose', () => Object.values(all).forEach(p => this.left(p)));
        const from = new Matrix4();
        const back = new Matrix4();
        const held = { at: new Vector3(), turn: new Quaternion(), size: new Vector3() };
        //  where its root is as it's drawn, but not how large: a brick is a brick
        material.onBeforeRender = () => {
            root.matrixWorld.decompose(held.at, held.turn, held.size);
            back.compose(held.at, held.turn, One);
            from.copy(back).invert();
        };
        const across = texture.metres || 1;
        const uniforms = {
            laidMap: all.laidMap.map,
            laidHere: all.laidMap.here,
            laidFrom: { value: from },
            laidSize: { value: new Vector2(across, texture.up || across).multiplyScalar(texture.scale || 1) },
            laidTint: { value: new Color(coat.tint ? coat.colour : 0xffffff) },
            ...(all.laidBumps ? { laidBumps: all.laidBumps.map, laidBumpsHere: all.laidBumps.here, laidBack: { value: back } } : {}),
            ...(all.laidRough ? { laidRough: all.laidRough.map, laidRoughHere: all.laidRough.here } : {}),
        };
        const defines = `${all.laidBumps ? '#define LAID_BUMPS\n' : ''}${all.laidRough ? '#define LAID_ROUGH\n' : ''}`;
        //  (its own bumps would show through)
        if (all.laidBumps) {
            material.normalMap = null;
            material.bumpMap = null;
        }
        material.onBeforeCompile = shader => {
            Object.assign(shader.uniforms, uniforms);
            shader.vertexShader = `${Head}uniform mat4 laidFrom;\n${shader.vertexShader}`.replace(
                '#include <project_vertex>',
                '#include <project_vertex>\n\tmat4 laidTo = laidFrom * modelMatrix;\n\tvLaidAt = (laidTo * vec4(transformed, 1.0)).xyz;\n\tvLaidWay = mat3(laidTo) * normal;'
            );
            shader.fragmentShader = `${defines}${Look}${shader.fragmentShader}`
                .replace('#include <color_fragment>', `#include <color_fragment>\n\tif (laidHere > 0.5) {\n\t\tdiffuseColor.rgb = ${coat.tint ? inColour('laidTint', 'laidOn(laidMap)') : 'laidOn(laidMap)'};\n\t}`)
                .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n#ifdef LAID_BUMPS\n\tif (laidBumpsHere > 0.5) {\n\t\tnormal = normalize(normal + laidLean());\n\t}\n#endif')
                .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n#ifdef LAID_ROUGH\n\tif (laidRoughHere > 0.5) {\n\t\tvec3 laidIs = laidOn(laidRough);\n\t\troughnessFactor = laidIs.g;\n\t\tmetalnessFactor = laidIs.b;\n\t}\n#endif');
        };
        material.customProgramCacheKey = () => `laid${coat.tint ? '|tint' : ''}${defines}`;
        material.userData.laid = { ...texture, scale: texture.scale || 1, colour: coat.colour, tint: !!coat.tint };
    }

    //  Off one thing: the longest unused let go, past a few
    left(p) {
        p.uses--;
        const idle = [...this.had].filter(([, x]) => !x.uses);
        for (const [url, x] of idle.slice(0, Math.max(0, idle.length - Kept))) {
            x.map.value.dispose();
            this.had.delete(url);
        }
    }

    stop() {
        for (const p of this.had.values()) {
            p.map.value.dispose();
        }
        this.had.clear();
    }
}
