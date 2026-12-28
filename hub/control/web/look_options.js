//  A look's options (H43, build_avatars.md): what its maker lets its wearer
//  choose, written in the file as its own extras (hubLookOptions, by
//  looks/tools/make_vrm.ts): a list of options, each a list of choices, the
//  first its default. A choice sets shape keys full, and shows or hides
//  parts. A part some choice of an option shows is hidden but where chosen
//  (an alternative tail, say). The wearer's choices travel with their look
//  (space 1.28, options: a choice for each option in order), and the same
//  are drawn on the page they choose on (chooser.js) and in the world
//  (space_3d.js).
//
//  The file comes from outside: what's read here is held to its shape and
//  sizes, and anything else left out. Nothing is fetched or kept.

export const MaxOptions = 16;
export const MaxChoices = 8;
const MaxNames = 16;
const MaxText = 80;

const text = v => 'string' === typeof v && v.length > 0 && v.length <= MaxText && !/[\u0000-\u001f]/.test(v);
const names = v => (Array.isArray(v) ? v.filter(text).slice(0, MaxNames) : []);

//  A look's parts one may colour: its file's materials, by their maker's
//  names for them (web/look_colours.js)
export const MaxParts = 16;
export const isPart = v => text(v) && '' !== v.trim() && '__proto__' !== v;
export function readParts(materials) {
    const given = Array.isArray(materials) ? materials.map(m => m && m.name).filter(isPart) : [];
    return [...new Set(given)].slice(0, MaxParts);
}

//  A file's options, from its extras (gltf.userData), held to their shape:
//  [] where it has none or they're not as they should be
export function readOptions(extras) {
    const given = extras && extras.hubLookOptions;
    if (!Array.isArray(given)) {
        return [];
    }
    const out = [];
    for (const o of given.slice(0, MaxOptions)) {
        if (!o || !text(o.name) || !Array.isArray(o.choices)) {
            return [];
        }
        const choices = o.choices.slice(0, MaxChoices).map(c => (c && text(c.label) ? { label: c.label, shapes: names(c.shapes), show: names(c.show), hide: names(c.hide) } : null));
        if (choices.length < 2 || choices.includes(null)) {
            return [];
        }
        out.push({ name: o.name, choices });
    }
    return out;
}

//  Someone's choices for |options|: theirs where it's one of the option's,
//  else its default
export function choicesFor(options, chosen) {
    return options.map((o, i) => {
        const n = Array.isArray(chosen) ? chosen[i] : 0;
        return Number.isInteger(n) && n >= 0 && n < o.choices.length ? n : 0;
    });
}

//  a node's name as three.js's loader gives it (PropertyBinding's
//  sanitizeNodeName: spaces to underscores, its reserved marks left out)
const nodeName = name => name.replace(/\s/g, '_').replace(/[[\].:/]/g, '');

//  |chosen| drawn on |root|, a model read with its file's |options|: every
//  shape key an option names set to its choice's (full or none), and the
//  parts its choices show or hide shown or hidden. Its other shape keys
//  (expressions, the face) are left as they are
export function applyOptions(root, options, chosen) {
    if (!root || !options.length) {
        return;
    }
    const picks = choicesFor(options, chosen);
    const weights = new Map();
    const visible = new Map();
    options.forEach((o, i) => {
        const pick = o.choices[picks[i]];
        for (const c of o.choices) {
            for (const k of c.shapes) {
                weights.set(k, weights.get(k) || 0);
            }
            for (const n of c.show) {
                visible.set(nodeName(n), visible.get(nodeName(n)) || false);
            }
            //  a part a choice hides is shown unless the one chosen hides it
            for (const n of c.hide) {
                if (!visible.has(nodeName(n))) {
                    visible.set(nodeName(n), true);
                }
            }
        }
        for (const k of pick.shapes) {
            weights.set(k, 1);
        }
        for (const n of pick.show) {
            visible.set(nodeName(n), true);
        }
        for (const n of pick.hide) {
            visible.set(nodeName(n), false);
        }
    });
    root.traverse(o => {
        if (o.morphTargetDictionary && o.morphTargetInfluences) {
            for (const [k, w] of weights) {
                const at = o.morphTargetDictionary[k];
                if (undefined !== at) {
                    o.morphTargetInfluences[at] = w;
                }
            }
        }
        if (visible.has(o.name)) {
            o.visible = visible.get(o.name);
        }
    });
}
