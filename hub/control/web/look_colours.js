//  An avatar's parts given colours of their own (build_inspect.md §4): a
//  part is one of its file's materials, by its name. What's painted on it
//  stays as light and dark, so a dark feather may be made red and its
//  markings still show; one with no colour set is as its maker made it.

import { Color } from '../vendor/three/build/three.module.js';

const HexRe = /^#[0-9a-f]{6}$/;

//  In a shader: |was| in the colour |to|: how light it is there, its darkest
//  lifted, times the colour (a texture in a colour does the same:
//  space_textures.js)
export const inColour = (to, was) => `${to} * min(1.0, 0.12 + 1.1 * sqrt(max(0.0, dot(${was}, vec3(0.2126, 0.7152, 0.0722)))))`;

//  |material|'s own copy, coloured |hex|
export function coloured(material, hex) {
    const own = material.clone();
    //  (for the eyedropper: space_paint.js)
    own.userData.painted = hex;
    const to = new Color(hex);
    const before = material.onBeforeCompile;
    const keyed = material.customProgramCacheKey;
    //  (a material that draws its own way, VRM's cartoon one, is only dyed:
    //  its colour times this)
    if (own.isShaderMaterial) {
        if (own.color) {
            own.color.copy(to);
        }
        return own;
    }
    own.onBeforeCompile = function (shader, renderer) {
        if (before) {
            before.call(this, shader, renderer);
        }
        shader.uniforms.hubPart = { value: to };
        shader.fragmentShader = `uniform vec3 hubPart;\n${shader.fragmentShader}`.replace(
            '#include <color_fragment>',
            `#include <color_fragment>\n\tdiffuseColor.rgb = ${inColour('hubPart', 'diffuseColor.rgb')};`
        );
    };
    own.customProgramCacheKey = function () {
        return `${keyed ? keyed.call(material) : ''}|hub-part`;
    };
    return own;
}

//  each mesh recoloured, with what it wore as made
const asMade = new WeakMap();

//  |colours| put on |model| in place of any put on it before: for a page
//  where they're being chosen
export function recolour(model, colours) {
    const old = new Set();
    model.traverse(o => {
        if (!o.isMesh || !o.material) {
            return;
        }
        if (asMade.has(o)) {
            for (const m of [].concat(o.material)) {
                old.add(m);
            }
            o.material = asMade.get(o);
        } else {
            asMade.set(o, o.material);
        }
    });
    colourParts(model, colours);
    model.traverse(o => {
        for (const m of o.isMesh && o.material ? [].concat(o.material, asMade.get(o)) : []) {
            old.delete(m);
        }
    });
    for (const m of old) {
        m.dispose();
    }
}

//  |colours| ({part: '#rrggbb'}) put on |model|, on this copy alone
export function colourParts(model, colours) {
    if (!colours || 'object' !== typeof colours) {
        return;
    }
    const made = new Map();
    const of = m => {
        const hex = m && Object.hasOwn(colours, m.name) ? colours[m.name] : null;
        if ('string' !== typeof hex || !HexRe.test(hex)) {
            return m;
        }
        if (!made.has(m)) {
            made.set(m, coloured(m, hex));
        }
        return made.get(m);
    };
    model.traverse(o => {
        if (!o.isMesh || !o.material) {
            return;
        }
        const was = o.material;
        o.material = Array.isArray(was) ? was.map(of) : of(was);
        if (Array.isArray(was) ? was.some((m, i) => m !== o.material[i]) : was !== o.material) {
            o.userData.ownMaterial = true;
        }
    });
}
