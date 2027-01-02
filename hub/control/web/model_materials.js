//  A thing's model drawn with its materials changed (building_materials.ts):
//  everywhere it has one, or on one part alone. A material is known by its
//  place in its file's list. Each changed is a copy, on this model alone.

import { coloured } from './look_colours.js';

//  |m| as its file has it, where the view drew its glass or metal more simply
//  (model_load.js plainGlass and plainMetal: done again to the copy after)
function asFiled(m) {
    const own = m.clone();
    Object.assign(own, own.userData.glass || {});
    if (undefined !== own.userData.metal) {
        own.metalness = own.userData.metal;
    }
    delete own.userData.glass;
    delete own.userData.metal;
    return own;
}

//  A copy of |m| with |change| made to it
export function changedMaterial(m, change) {
    let own = asFiled(m);
    if (change.colour && 'paint' === change.how) {
        const plain = own;
        own = coloured(plain, change.colour);
        plain.dispose();
    } else if (change.colour && own.color) {
        own.color.set(change.colour);
    }
    if ('plain' === change.how) {
        own.map = null;
        own.vertexColors = false;
    }
    //  (for the eyedropper, where it's drawn too simply to show it)
    own.userData.finish = { ...own.userData.finish, ...(undefined !== change.metal ? { metal: change.metal } : {}), ...(undefined !== change.rough ? { rough: change.rough } : {}) };
    if ('metalness' in own) {
        //  (a picture that says how much, where, would only lessen it)
        if (undefined !== change.metal) {
            own.metalness = change.metal;
            own.metalnessMap = null;
        }
        if (undefined !== change.rough) {
            own.roughness = change.rough;
            own.roughnessMap = null;
        }
    }
    if (own.emissive) {
        if (change.glow) {
            own.emissive.set(change.glow);
        }
        if (undefined !== change.bright) {
            own.emissiveIntensity = change.bright;
        }
        if (change.evenly) {
            own.emissiveMap = null;
        }
    }
    if (undefined !== change.clear) {
        own.opacity = 1 - change.clear;
        own.transparent = change.clear > 0;
        //  what's inside glass is seen through it
        own.depthWrite = !(change.clear > 0);
        own.alphaTest = 0;
        if ('transmission' in own) {
            own.transmission = 0;
        }
    }
    return own;
}

//  What a paint gun's |coat| makes of |m|, over what its builders changed:
//  glowing in the paint's colour, all over
export function coatOn(m, coat, built = null) {
    //  a texture is of what it's of, not the metal or glass it's laid on
    const change = { ...built, ...(coat.texture ? { metal: 0, rough: 0.85, clear: 0, bright: 0 } : {}), ...coat };
    if (coat.bright > 0) {
        change.glow = coat.colour;
        change.evenly = true;
    }
    //  (solid already: a leaf cut out by its picture stays so)
    if (0 === change.clear && !(built && built.clear) && !(m.transmission > 0 || m.opacity < 1 || m.userData.glass)) {
        delete change.clear;
    }
    return change;
}

//  |whole| ({material: change}) and each part's own (|parts|, {part: {materials}})
//  put on |model|, a copy as made: a part's own in place of the whole's; and
//  |paint| (a paint gun's, {material or all: {colour, how, and its finish}}) over either:
//  its textures by |lay| (space_textures.js), where there's one
export function applyMaterials(model, whole, parts, paint = null, lay = null) {
    const made = new Map();
    model.traverse(o => {
        if (!o.isMesh || !o.material) {
            return;
        }
        const n = o.userData.hubNode ?? (o.parent && o.parent.userData.hubNode);
        const its = (parts && parts[n] && parts[n].materials) || {};
        const of = m => {
            const at = m && m.userData.hubMaterial;
            const built = Number.isInteger(at) ? its[at] || (whole && whole[at]) : null;
            const coat = paint && m ? paint[at] || paint.all : null;
            const change = coat ? coatOn(m, coat, built) : built;
            if (!change) {
                return m;
            }
            const key = `${m.uuid} ${JSON.stringify(change)}`;
            if (!made.has(key)) {
                const own = changedMaterial(m, change);
                if (lay && coat && coat.texture) {
                    lay(own, coat, model);
                }
                made.set(key, own);
            }
            return made.get(key);
        };
        const was = o.material;
        const now = Array.isArray(was) ? was.map(of) : of(was);
        if (Array.isArray(was) ? was.some((m, i) => m !== now[i]) : was !== now) {
            o.material = now;
            o.userData.ownMaterial = true;
        }
    });
    return made.size;
}
