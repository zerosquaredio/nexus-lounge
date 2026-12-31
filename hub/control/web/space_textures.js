//  A library picture painted on a thing (build_textures.md): laid on it from
//  its front, side and top, blended where they meet, so the thing's own layout,
//  made for its own pictures, doesn't matter. As large as the library says, in
//  metres, on whatever it's on; it goes and turns with the thing.

import { Color, Matrix4, Quaternion, RepeatWrapping, SRGBColorSpace, Vector3 } from '../vendor/three/build/three.module.js';

//  pictures kept when nothing wears them, for the next time
const Kept = 8;
const One = new Vector3(1, 1, 1);

const Head = `
varying vec3 vLaidAt;
varying vec3 vLaidWay;
`;
const Look = `${Head}
uniform sampler2D laidMap;
uniform vec3 laidTint;
uniform float laidSize;
uniform float laidHere;
vec3 laidOn() {
    vec3 way = vLaidWay;
    //  (a shape with no way of its own: across the face)
    if (dot(way, way) < 0.01) {
        way = cross(dFdx(vLaidAt), dFdy(vLaidAt));
    }
    vec3 part = pow(abs(normalize(way)), vec3(6.0));
    part /= part.x + part.y + part.z;
    vec3 at = vLaidAt / laidSize;
    return texture2D(laidMap, at.zy).rgb * part.x + texture2D(laidMap, at.xz).rgb * part.y + texture2D(laidMap, at.xy).rgb * part.z;
}
`;

export class Textures {
    constructor(v) {
        this.v = v;
        //  by its file: { map, here, uses }
        this.had = new Map();
    }

    //  The picture at |url|, one for all that wear it
    picture(url) {
        let p = this.had.get(url);
        if (!p) {
            p = { here: { value: 0 }, map: { value: null }, uses: 0 };
            this.had.set(url, p);
            p.map.value = this.v.textures.load(url, () => {
                p.here.value = 1;
            });
            Object.assign(p.map.value, { colorSpace: SRGBColorSpace, wrapS: RepeatWrapping, wrapT: RepeatWrapping, anisotropy: Math.min(8, this.v.renderer.capabilities.getMaxAnisotropy()) });
        }
        return p;
    }

    //  |coat|'s texture on |material|, a copy for this alone, worn by what |root|
    //  has in it: the coat's colour till the picture is here
    lay(material, coat, root) {
        const { texture } = coat;
        //  (one that draws its own way, VRM's, is left its colour)
        if (!texture || !/^\/assets\/[0-9a-f]{64}$/.test(texture.url) || material.isShaderMaterial) {
            return;
        }
        const p = this.picture(texture.url);
        p.uses++;
        material.addEventListener('dispose', () => this.left(p));
        const from = new Matrix4();
        const held = { at: new Vector3(), turn: new Quaternion(), size: new Vector3() };
        //  where its root is as it's drawn, but not how large: a brick is a brick
        material.onBeforeRender = () => {
            root.matrixWorld.decompose(held.at, held.turn, held.size);
            from.compose(held.at, held.turn, One).invert();
        };
        const uniforms = {
            laidMap: p.map,
            laidHere: p.here,
            laidFrom: { value: from },
            laidSize: { value: (texture.metres || 1) * (texture.scale || 1) },
            laidTint: { value: new Color(coat.tint ? coat.colour : 0xffffff) },
        };
        material.onBeforeCompile = shader => {
            Object.assign(shader.uniforms, uniforms);
            shader.vertexShader = `${Head}uniform mat4 laidFrom;\n${shader.vertexShader}`.replace(
                '#include <project_vertex>',
                '#include <project_vertex>\n\tmat4 laidTo = laidFrom * modelMatrix;\n\tvLaidAt = (laidTo * vec4(transformed, 1.0)).xyz;\n\tvLaidWay = mat3(laidTo) * normal;'
            );
            shader.fragmentShader = `${Look}${shader.fragmentShader}`.replace('#include <color_fragment>', '#include <color_fragment>\n\tif (laidHere > 0.5) {\n\t\tdiffuseColor.rgb = laidTint * laidOn();\n\t}');
        };
        material.customProgramCacheKey = () => 'laid';
        material.userData.laid = { name: texture.name, n: texture.n, scale: texture.scale || 1, colour: coat.colour, tint: !!coat.tint };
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
